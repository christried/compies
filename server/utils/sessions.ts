import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { countdowns, events, pickbanChoices, pickbanTurns, pollSlots, sessions } from '../db/schema'
import { phaseAfterChange } from '../domain/phase'
import { numberedSessions, sequenceRaises } from '../domain/session'
import type { Phase } from '../../shared/event'
import { isStarted, runningOf } from '../../shared/session-state'
import type { AuthUser } from '../../shared/auth'
import { asRecord } from '../../shared/record'
import type { RoomMessage } from '../../shared/realtime'
import { sessionNotFound } from './errors'
import { changeEvent, type EventRow } from './event-access'
import type { Db } from './db'

// The Sessions of an Event (ADR 0011, #48, #52, #53, #55, #69). Every Session endpoint runs through changeSessions:
// it reads the body before the Event lock, reads the Sessions under the lock, lets the rule write, then reads
// the Sessions again and raises the calendar sequences and writes the Phase from that stored state.

export type SessionRow = typeof sessions.$inferSelect

/**
 * One Host change to an Event's Sessions (#69), through changeEvent. `before` and `after` are read from the database
 * under the Event lock, so the calendar sequence and the Phase never come from a hand-built copy of what was written.
 * The Session read is `eventSessions` (below), which leaves removed Sessions out (#65). Each handler reads the field of
 * `body` it needs; `body` is a record, empty when the request sent none.
 */
export function changeSessions<T extends object>(
  event: H3Event,
  change: (ctx: { tx: Db, eventRow: EventRow, user: AuthUser, now: Date, publish: (...messages: RoomMessage[]) => void, sessions: SessionRow[], body: Record<string, unknown> }) => Promise<T>,
): Promise<T & { phase: Phase }> {
  return changeEvent(event, { hostOnly: true, lock: 'update' }, async ({ tx, eventRow, user, now, publish, body }) => {
    const before = await eventSessions(tx, eventRow.id)
    const result = await change({ tx, eventRow, user, now, publish, sessions: before, body: asRecord(body) })
    const after = await eventSessions(tx, eventRow.id)
    await raiseSequences(tx, sequenceRaises(before, after))
    const phase = phaseAfterChange(eventRow.phase, after.map(row => row.startsAt))
    await tx.update(events).set({ phase }).where(eq(events.id, eventRow.id))
    return { ...result, phase }
  })
}

/**
 * What ends with a Session: the Countdown (#236), and a running turn of Pick & Ban (#1068, spec #1066 § Turns), which is discarded: nothing of it
 * counts, and its choices are deleted, so nobody learns what was chosen or by whom. A turn that had reached its end was revealed before this ran
 * (`changeEvent` settles first), and every revealed turn stays. Nothing else ends: an open Round stays open across Sessions, and its Result is
 * entered between them too (#273). `now` is the request's clock. The caller holds the Event lock.
 */
export async function onSessionEnded(tx: Db, eventRow: Pick<EventRow, 'id'>, now: Date): Promise<void> {
  await tx.delete(countdowns).where(eq(countdowns.eventId, eventRow.id))
  const discarded = await tx.update(pickbanTurns).set({ outcome: 'discarded', settledAt: now }).where(and(eq(pickbanTurns.eventId, eventRow.id), isNull(pickbanTurns.outcome))).returning({ id: pickbanTurns.id })
  if (discarded.length > 0) await tx.delete(pickbanChoices).where(inArray(pickbanChoices.turnId, discarded.map(turn => turn.id)))
}

/**
 * Withdraws one Session the Host removes or the finish closes (#55, #65, #277): a Session that has, or had, a Date stays as a removed row with
 * that Date (its notice); one that never had a Date is deleted. `now` is the request's clock (ADR 0013). The caller holds the Event lock.
 */
export async function withdrawSession(db: Db, session: SessionRow, now: Date): Promise<void> {
  const withdrawn = session.startsAt ?? session.previousStartsAt
  if (withdrawn === null) {
    await db.delete(sessions).where(eq(sessions.id, session.id))
    return
  }
  await db.update(sessions).set({ removedAt: now, previousStartsAt: withdrawn, startsAt: null, slotId: null }).where(eq(sessions.id, session.id))
}

/**
 * Closes the Sessions of a finishing Event (#277, spec #272): the Running Session ends the way „Session beenden“ ends it (its Countdown goes
 * with it), every Session that has not started is withdrawn, and the calendar SEQUENCE of the Sessions whose number or time changed goes up.
 * It does not write the Phase: a change through changeSessions would write the Phase of the row it loaded, the one before the finish.
 */
export async function closeSessions(db: Db, eventRow: Pick<EventRow, 'id'>, now: Date): Promise<void> {
  const before = await eventSessions(db, eventRow.id)
  const running = runningOf(before)
  if (running) {
    await db.update(sessions).set({ endedAt: now }).where(eq(sessions.id, running.id))
    await onSessionEnded(db, eventRow, now)
  }
  for (const session of before) {
    if (!isStarted(session)) await withdrawSession(db, session, now)
  }
  await raiseSequences(db, sequenceRaises(before, await eventSessions(db, eventRow.id)))
}

/**
 * A Session the Host has not removed (#65). A removed Session only lives on in its notice, so it counts
 * nowhere else: every read of an Event's Sessions (here and Home) filters with this.
 */
export const sessionNotRemoved = isNull(sessions.removedAt)

/** The Sessions of an Event. A removed Session is not one of them (#65). */
export function eventSessions(db: Db, eventId: string): Promise<SessionRow[]> {
  return db.select().from(sessions).where(and(eq(sessions.eventId, eventId), sessionNotRemoved))
}

/**
 * The removed Sessions of an Event that had a Date, with that Date (#65): only for the notice that tells
 * every Member to delete the evening from their calendar. Earliest Date first.
 */
export async function removedSessionNotices(db: Db, eventId: string): Promise<{ id: string, previousStartsAt: Date }[]> {
  const rows = await db
    .select({ id: sessions.id, previousStartsAt: sessions.previousStartsAt })
    .from(sessions)
    .where(and(eq(sessions.eventId, eventId), isNotNull(sessions.removedAt), isNotNull(sessions.previousStartsAt)))
    .orderBy(asc(sessions.previousStartsAt))
  return rows.filter((row): row is { id: string, previousStartsAt: Date } => row.previousStartsAt !== null)
}

/** The number a Session is shown with right now (numberedSessions), null for a Session without a Date or the only one (#159). */
export async function shownNumber(db: Db, eventId: string, sessionId: string): Promise<number | null> {
  return numberedSessions(await eventSessions(db, eventId)).find(session => session.id === sessionId)?.number ?? null
}

/** The Session with this id, or 404 (#69). */
export function findSession<S extends { id: string }>(rows: S[], id: string | undefined): S {
  const session = rows.find(row => row.id === id)
  if (!session) throw sessionNotFound()
  return session
}

/** Raises the calendar SEQUENCE of these Sessions by one, so a re-import replaces their entries (#53, #55). */
async function raiseSequences(db: Db, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await db.update(sessions).set({ icsSequence: sql`${sessions.icsSequence} + 1` }).where(inArray(sessions.id, ids))
}

/** Whether a Session of this Event has the Slot as its Date's Slot, so the Slot is no longer open (#52). */
export async function isSlotTaken(db: Db, eventId: string, slotId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.eventId, eventId), eq(sessions.slotId, slotId)))
  return row !== undefined
}

/** The Slot of this Event that starts at this instant, or null. A Date typed in by the Host may match one. */
export async function slotAt(db: Db, eventId: string, startsAt: Date): Promise<string | null> {
  const [slot] = await db
    .select({ id: pollSlots.id })
    .from(pollSlots)
    .where(and(eq(pollSlots.eventId, eventId), eq(pollSlots.startsAt, startsAt)))
  return slot?.id ?? null
}
