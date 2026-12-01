import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { eventMembers, pushRegistrations, users } from '../db/schema'
import { pushMessageOf, pushRecipients, type PushEventFacts, type PushMessage, type PushMoment, type PushRegistrationRow } from '../domain/push'
import { keepRunningAfterResponse } from './after-response'
import { dbAfterResponse, type Db } from './db'
import { webPushSender } from './web-push'

// Sending Push messages (#1087, spec #1085 § Sending, GLOSSARY: Push message). A write calls `preparePush` in its transaction, under its Event
// lock: it reads the registrations of the Event's live Members and builds each device's message (server/domain/push.ts decides who and what).
// After the commit, `sendPushAfterResponse` sends them after the response, as the room publish goes (ADR 0005's `keepRunningAfterResponse`): the
// request's Pool is ended by then (risk R1), which is why the recipients are read before it. A registration the push service reports as gone is
// deleted on a Pool of its own (`dbAfterResponse`). Nothing here fails the write. A Host's write goes through `EventChange.push`
// (server/utils/event-access.ts); a moment without a causer (#1088's reminder) calls the two functions itself.

/** A device a Push message goes to: the push service's address and the device's keys. */
export type PushDevice = Pick<PushRegistrationRow, 'endpoint' | 'p256dh' | 'auth'>

/** What a push service made of a message: delivered, the registration is gone (to be deleted), or anything else (logged by the sender). */
export type PushOutcome = 'sent' | 'gone' | 'failed'

/** Sends one Push message to one device. It never throws. */
export interface PushSender {
  send(device: PushDevice, message: PushMessage): Promise<PushOutcome>
}

/** One message for one device, read in the write's transaction and sent after its response. */
export interface PushDelivery {
  device: PushDevice
  message: PushMessage
}

declare module 'h3' {
  interface H3EventContext {
    pushSender?: PushSender
  }
}

/** One send the memory sender took. */
export interface PushSend {
  endpoint: string
  message: PushMessage
}

/**
 * Records the messages, for tests: the push service faked at the edge of the sending module. Every device answers `sent` unless a test tells
 * its address another answer, `throws` included (a sender that breaks its promise). It records each send when it is called, before the response.
 * @public Only tests call it, so knip would report it; the test doubles live next to the interface they stand in for.
 */
export function memoryPushSender(): PushSender & { sends(): PushSend[], answer(endpoint: string, outcome: PushOutcome | 'throws'): void, clear(): void } {
  const sent: PushSend[] = []
  const answers = new Map<string, PushOutcome | 'throws'>()
  return {
    async send(device, message) {
      sent.push({ endpoint: device.endpoint, message })
      const answer = answers.get(device.endpoint) ?? 'sent'
      if (answer === 'throws') throw new Error('The push service double was told to throw')
      return answer
    },
    sends: () => [...sent],
    answer: (endpoint, outcome) => void answers.set(endpoint, outcome),
    clear: () => {
      sent.length = 0
      answers.clear()
    },
  }
}

let toldKeyMissing = false

/**
 * The push sender of this request: the one a test put into the context, else Web Push when the app's key pair is set, else none (decision 1 of
 * 0.34: push is inert while its variables are missing), which is said once per instance.
 */
function usePushSender(event: H3Event): PushSender | null {
  if (event.context.pushSender) return event.context.pushSender
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (publicKey && privateKey) return webPushSender({ keys: { publicKey, privateKey } })
  if (!toldKeyMissing) {
    toldKeyMissing = true
    console.warn('Push messages are not sent: VAPID_PRIVATE_KEY or VAPID_PUBLIC_KEY is not set')
  }
  return null
}

/** The registrations of the Event's Members whose User is not deleted. A removed Member has no membership row left, so none of theirs. */
async function memberRegistrations(tx: Db, eventId: string): Promise<PushRegistrationRow[]> {
  return await tx
    .select({ userId: pushRegistrations.userId, endpoint: pushRegistrations.endpoint, p256dh: pushRegistrations.p256dh, auth: pushRegistrations.auth })
    .from(pushRegistrations)
    .innerJoin(eventMembers, and(eq(eventMembers.userId, pushRegistrations.userId), eq(eventMembers.eventId, eventId)))
    .innerJoin(users, eq(users.id, pushRegistrations.userId))
    .where(isNull(users.deletedAt))
}

/**
 * The messages of a moment, one per device that gets it: read in the write's transaction (one select), to be handed to `sendPushAfterResponse`
 * after the commit. `moment.causedBy` is left out; null leaves nobody out.
 */
export async function preparePush(tx: Db, eventRow: PushEventFacts & { id: string }, moment: PushMoment): Promise<PushDelivery[]> {
  const recipients = pushRecipients(eventRow, await memberRegistrations(tx, eventRow.id), moment.causedBy)
  if (recipients.length === 0) return []
  const message = pushMessageOf(moment, eventRow)
  return recipients.map(({ endpoint, p256dh, auth }) => ({ device: { endpoint, p256dh, auth }, message }))
}

/** Sends every message, then deletes the registrations reported as gone. Logs what it did not expect and never throws. */
async function sendAll(sender: PushSender, deliveries: readonly PushDelivery[], afterResponse: ReturnType<typeof dbAfterResponse>): Promise<void> {
  const outcomes = await Promise.all(deliveries.map(({ device, message }) => sender.send(device, message).catch((error: unknown): PushOutcome => {
    console.error(`A push sender threw: ${error instanceof Error ? error.name : 'unknown error'}`)
    return 'failed'
  })))
  const gone = deliveries.filter((_, index) => outcomes[index] === 'gone').map(({ device }) => device.endpoint)
  if (gone.length === 0) return
  try {
    await afterResponse(db => db.delete(pushRegistrations).where(inArray(pushRegistrations.endpoint, gone)))
  }
  catch (error) {
    console.error(`Deleting ${gone.length} gone push registration(s) failed: ${error instanceof Error ? error.name : 'unknown error'}`)
  }
}

/** Sends the prepared messages after the response (story 22: a Member with the Event open gets them all the same). Call it after the commit. */
export function sendPushAfterResponse(event: H3Event, deliveries: readonly PushDelivery[]): void {
  if (deliveries.length === 0) return
  const sender = usePushSender(event)
  if (!sender) return
  keepRunningAfterResponse(sendAll(sender, deliveries, dbAfterResponse(event)))
}
