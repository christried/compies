import { createError, defineEventHandler, getHeader, readRawBody, type H3Event } from 'h3'
import { useClock } from '../../utils/clock'
import { useDb } from '../../utils/db'
import { claimDueReminders, nextReminderAt } from '../../utils/push-reminders'
import { preparePush, sendPushAfterResponse, type PushDelivery } from '../../utils/push-sender'
import { warnOnce } from '../../utils/warn-once'
import type { PushRemindersSent } from '../../../shared/push'
import { ROOM_CALL_SIGNATURE_HEADER, ROOM_CALL_TIMESTAMP_HEADER, verifyRoomCall } from '../../../shared/room-auth'

// The reminder an hour before a Session (#1088, spec #1085 § The reminder, stories 13, 15, 19). The realtime Worker's timer calls this when the next
// reminder is due, signed with PUSH_REMINDER_SECRET as Nuxt signs a call to a room; Nuxt decides (ADR 0013), and the answer says when the next one is due
// (amendment of 2026-12-10). Without the secret, or with a wrong or stale signature, the
// route refuses before it reads anything (decision 1 of 0.34: push is inert while its variables are missing). It claims the due Sessions and marks them
// in one statement (claimDueReminders), reads each one's recipients in the same transaction, and sends after the commit and the response: every Member's
// device, the Host's included (story 15). Two calls send one reminder.

const tellSecretMissing = warnOnce('The reminder route refuses every call: PUSH_REMINDER_SECRET is not set')

/** Whether the call carries a fresh signature of the secret. The signature keeps the real clock, as a room call does (server/utils/clock.ts). */
async function signedByTheWorker(event: H3Event): Promise<boolean> {
  const secret = process.env.PUSH_REMINDER_SECRET
  if (!secret) {
    tellSecretMissing()
    return false
  }
  return await verifyRoomCall({
    body: await readRawBody(event) ?? '',
    timestamp: getHeader(event, ROOM_CALL_TIMESTAMP_HEADER) ?? null,
    signature: getHeader(event, ROOM_CALL_SIGNATURE_HEADER) ?? null,
    secrets: [secret],
    now: Date.now(),
  })
}

export default defineEventHandler(async (event): Promise<PushRemindersSent> => {
  if (!await signedByTheWorker(event)) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  const now = useClock(event).now()
  const { reminded, next, deliveries } = await useDb(event).transaction(async (tx) => {
    const claimed = await claimDueReminders(tx, now)
    const deliveries: PushDelivery[] = []
    for (const { sessionId, startsAt, event: eventRow } of claimed) {
      deliveries.push(...await preparePush(tx, eventRow, { kind: 'reminder', sessionId, startsAt, causedBy: null }))
    }
    return { reminded: claimed.length, next: await nextReminderAt(tx, now), deliveries }
  })
  sendPushAfterResponse(event, deliveries)
  return { reminded, next: next?.toISOString() ?? null }
})
