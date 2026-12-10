import { eq } from 'drizzle-orm'
import { getRouterParam, readBody, type H3Event } from 'h3'
import { events } from '../db/schema'
import { eventAccessRejection } from '../domain/access'
import type { PushMoment } from '../domain/push'
import type { AuthUser } from '../../shared/auth'
import { beforeFinish } from '../../shared/event'
import { envelope, type RoomMessage } from '../../shared/realtime'
import { useClock } from './clock'
import { apiError, eventDeleted, eventNotFound } from './errors'
import { isMember, writerMembership } from './invite'
import { useDb, type Db } from './db'
import { preparePush, sendPushAfterResponse, type PushDelivery } from './push-sender'
import { wakeRemindersAfterResponse } from './reminder-timer'
import { closeAfterResponse, publishAfterResponse } from './room-notifier'
import { settleDue } from './settle'
import { requireUser, signInRequired } from './user'

export type EventRow = typeof events.$inferSelect

export interface ChangeEventOptions extends LoadEventOptions {
  /**
   * Runs once the User is known and before the body is read, e.g. a rate limit. It throws to refuse. `now` is the request's clock, for a limiter a test must
   * move (the Messages', #758); it is not the change's `now`, which is read after the lock.
   */
  beforeBody?: (user: AuthUser, now: Date) => void
  /**
   * Whether the change may run in a finished Event (default false: a finished Event is read-only for good, #277). Only the Host rotating
   * the Invite link, starting the Award ceremony, uncovering the Hidden wheel (#1028) and deleting the Event, and a Message's deleter (the Host any, a Member their own, #760) do (#309); every other change answers `wrong_phase` there, so no write route can forget the rule.
   */
  allowFinished?: boolean
  /**
   * Whether the commit broadcasts `event.changed` to the whole room (default true). A change that must not tell every Party
   * that it happened sets `false` (a sealed Veto, #231): then only the messages the change queued itself go out, the named
   * sends included.
   */
  broadcast?: boolean
}

/** What a change of an Event gets. `body` is `unknown` until the handler's parser has checked it. */
export interface EventChange {
  tx: Db
  eventRow: EventRow
  user: AuthUser
  body: unknown
  /** The request's clock, read once (ADR 0013). Every instant a change stamps or compares comes from here, never from `useClock` in a handler. */
  now: Date
  /** Queues messages for after the commit. A change that throws drops them with its transaction. */
  publish: (...messages: RoomMessage[]) => void
  /** Queues messages for after the commit that only these Users' sockets get (#227, the sealed Vetoes of 0.7). A change that throws drops them too. */
  publishTo: (userIds: readonly string[], ...messages: RoomMessage[]) => void
  /**
   * Queues last messages for after the commit: these Users' sockets get them, then are closed (#681, ADR 0013's amendment of 2026-11-20). For a
   * User the change made no Member of the Event any more. A change that throws drops them too.
   */
  publishLast: (userIds: readonly string[], ...messages: RoomMessage[]) => void
  /**
   * Queues a Push message for the moment (#1087): reads in the transaction which devices of the Event's Members get it, the User of the change
   * left out, and sends after the response. A change that throws sends none.
   */
  push: (moment: Omit<PushMoment, 'causedBy'>) => Promise<void>
  /**
   * Queues the Dates the change set for the Worker's timer of the reminders (ADR 0013, amendment of 2026-12-10): after the commit it is woken for the
   * earliest reminder among them, so the timer's call finds them in Postgres. A change that throws wakes nothing.
   */
  remind: (dates: readonly (Date | null)[]) => void
}

/** What a rule function of a change reads: the transaction, the locked Event, the User, the queue and the request's clock (#288). */
export type ChangeCore = Pick<EventChange, 'tx' | 'eventRow' | 'user' | 'publish' | 'now'>

/** Messages of a change that go to the sockets of named Users only (#227). */
interface NamedMessages {
  to: readonly string[]
  messages: RoomMessage[]
}

/** Last messages of a change for Users whose sockets are closed after them (#681). */
interface ClosingMessages {
  users: readonly string[]
  messages: RoomMessage[]
}

/**
 * The one way to change an Event (#183). Order matters and the tests pin it: 401 first, then the body is read (before
 * the lock), then one transaction in which `loadEvent` answers 404, 410 or 403 before the change runs any rule, the request's
 * clock is read once (`EventChange.now`) and, for a `lock: 'update'` change, due draws are settled (#259).
 * After the transaction commits, `afterCommit` runs with the messages the change queued, the Push messages it queued are sent (#1087) and the
 * reminders' timer is woken for the Dates it queued; a change that throws never reaches any of them. Joining through the Invite link loads the Event by its token instead and calls `afterCommit` itself.
 * The publish runs after the response (#202), so the change answers without waiting for the Worker.
 */
export async function changeEvent<T>(
  event: H3Event,
  { allowFinished, beforeBody, broadcast, ...load }: ChangeEventOptions,
  change: (ctx: EventChange) => Promise<T>,
): Promise<T> {
  const user = await requireUser(event)
  beforeBody?.(user, useClock(event).now())
  const body: unknown = await readBody(event)
  const slug = getRouterParam(event, 'slug') ?? ''
  const messages: RoomMessage[] = []
  const named: NamedMessages[] = []
  const closing: ClosingMessages[] = []
  const pushes: PushDelivery[] = []
  const reminded: (Date | null)[] = []
  const { result, eventRow, now } = await useDb(event).transaction(async (tx) => {
    const eventRow = await loadEvent(tx, slug, user.id, { ...load, live: true })
    // The one rule of a finished Event (#277): after the 404, 410 and 403 of loadEvent and before any rule of the change, every write refuses.
    if (!allowFinished && !beforeFinish(eventRow.phase)) throw apiError('wrong_phase')
    // Read after the row lock is taken, so the instants of writes queued on one Event follow the lock order.
    const now = useClock(event).now()
    // A draw whose last instant has passed is settled first, whatever the change reads (#229, #259): a writer cannot forget it, and the
    // lock on „Pseudo-Games“ is free again at the end of a draw (#231). A `share` lock (Votes) never settles: the settle writes.
    const publish = (...queued: RoomMessage[]) => void messages.push(...queued)
    if (load.lock === 'update') await settleDue(tx, eventRow, now, publish)
    const publishTo = (to: readonly string[], ...queued: RoomMessage[]) => void named.push({ to, messages: queued })
    const publishLast = (users: readonly string[], ...queued: RoomMessage[]) => void closing.push({ users, messages: queued })
    const push = async (moment: Omit<PushMoment, 'causedBy'>) => void pushes.push(...await preparePush(tx, eventRow, { ...moment, causedBy: user.id }))
    const remind = (dates: readonly (Date | null)[]) => void reminded.push(...dates)
    const result = await change({ tx, eventRow, user, body, now, publish, publishTo, publishLast, push, remind })
    return { result, eventRow, now }
  })
  afterCommit(event, eventRow, messages, named, broadcast, closing)
  sendPushAfterResponse(event, pushes)
  wakeRemindersAfterResponse(event, reminded, now)
  return result
}

/**
 * The single step that runs after a change to an Event has committed (#183): it tells the Event's room (#156). Every
 * committed change publishes `event.changed` (the client refetches the Event read) plus the messages the change
 * queued, so no endpoint can forget to (unless it opts out with `broadcast: false`, #231). The publish runs after the response (#202): the notifier never throws and a
 * missed message is made up by the client's refetch, so this never fails the request.
 */
export function afterCommit(event: H3Event, eventRow: Pick<EventRow, 'id'>, messages: RoomMessage[], named: NamedMessages[] = [], broadcast = true, closing: ClosingMessages[] = []): void {
  const now = useClock(event).now().getTime()
  const all: RoomMessage[] = !broadcast || messages.some(message => message.type === 'event.changed') ? messages : [{ type: 'event.changed' }, ...messages]
  publishAfterResponse(event, eventRow.id, all.map(message => envelope(message, now)))
  // A named send never adds `event.changed`: it reaches some Users only, and the broadcast above already says the Event changed (#227).
  for (const group of named) publishAfterResponse(event, eventRow.id, group.messages.map(message => envelope(message, now)), group.to)
  // The close of a closed User goes out with the others: the fetches are independent, so no order is kept between them. A closed User's page reads the Event again after `event.changed` either way (#681).
  for (const group of closing) closeAfterResponse(event, eventRow.id, group.users, group.messages.map(message => envelope(message, now)))
}

/**
 * A write the Event read makes before it reads (CODING_STANDARDS § One home): one transaction on the Event's row, locked `for update` as every change
 * locks it, in which `write` runs on the row as it stands under the lock. A row that is gone by then runs nothing. The caller has checked lock-free
 * that something is due and `write` checks again under the lock, so two readers write it once. Its callers are `settleBeforeRead` (a due draw) and
 * `announceTurns` (a catch-up turn's feed entry); a GET never opens its own `for('update')`.
 */
export async function writeBeforeRead(db: Db, eventId: string, write: (tx: Db, eventRow: EventRow) => Promise<void>): Promise<void> {
  await db.transaction(async (tx) => {
    const [eventRow] = await tx.select().from(events).where(eq(events.id, eventId)).for('update')
    if (eventRow) await write(tx, eventRow)
  })
}

export interface LoadEventOptions {
  /** Only the Host of this Event may go on; other Members get 403 not_host. */
  hostOnly?: boolean
  /**
   * Lock the Event row for the caller's transaction. `update` for writes that must queue up (Slot
   * edits); `share` for writes that only need the Event to hold still (Votes).
   */
  lock?: 'update' | 'share'
  /**
   * A write the User makes for themselves (#991; `changeEvent` sets it): the membership read also takes `FOR KEY SHARE` on the User's row while it is not deleted
   * (`writerMembership`), after the Event lock and before the change's first write, and a User deleted since `requireUser` gets 401 before any rule of the Event.
   */
  live?: boolean
}

/**
 * The Event a signed-in User opens by its slug, after the access rule (server/domain/access.ts):
 * 404 for unknown slugs and non-Members alike, 410 for a former Member of a deleted Event, 403
 * not_host for a host-only request by another Member. Phase rules stay with each handler.
 */
export async function loadEvent(db: Db, slug: string, userId: string, options: LoadEventOptions = {}): Promise<EventRow> {
  const query = db.select().from(events).where(eq(events.slug, slug))
  const [event] = options.lock ? await query.for(options.lock) : await query
  let member = false
  if (event && options.live) {
    const membership = await writerMembership(db, event.id, userId)
    if (membership === 'deleted') throw signInRequired()
    member = membership === 'member'
  }
  else if (event) member = await isMember(db, event.id, userId)

  const rejection = eventAccessRejection({ event: event ?? null, isMember: member, userId, hostOnly: options.hostOnly ?? false })
  if (rejection === 'not_found') throw eventNotFound()
  if (rejection === 'deleted') throw eventDeleted()
  if (rejection === 'not_host') throw apiError('not_host')
  return event!
}
