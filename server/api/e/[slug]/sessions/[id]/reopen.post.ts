import { eq, sql } from 'drizzle-orm'
import { defineEventHandler, getRouterParam } from 'h3'
import { sessions } from '../../../../../db/schema'
import { reopenRejection } from '../../../../../domain/phase'
import { recordActivity } from '../../../../../utils/activity'
import { apiError } from '../../../../../utils/errors'
import { changeSessions, findSession, shownNumber } from '../../../../../utils/sessions'
import { isoInstant } from '../../../../../../shared/activity'
import type { SessionReopened } from '../../../../../../shared/event'
import { isStarted } from '../../../../../../shared/session-state'

// Reopen of one Session (#14, #55, ADR 0011): the Host withdraws that Session's set Date. The old Date is kept
// as its previousStartsAt, so every Member sees the notice to delete it from their calendar. The Session's
// Slot is freed, so the Slot is back in the poll with its Votes. The other Sessions keep their Dates and Slots.
// The Event row is locked, so a Reopen that races a confirm or another change cannot write over it. Every
// Session whose entry changed gets its calendar SEQUENCE raised, the withdrawn one included. The other Members get a Push message that a new search for the Date has begun (#1087).
export default defineEventHandler((event): Promise<SessionReopened> => changeSessions(event, async ({ tx, now, eventRow, user, publish, push, sessions: before }) => {
  const session = findSession(before, getRouterParam(event, 'id'))
  const rejection = reopenRejection({ phase: eventRow.phase, hasDate: session.startsAt !== null, started: isStarted(session) })
  if (rejection) throw apiError(rejection)

  // The number the Session was shown with, before it loses its Date (#159); reopenRejection saw that it had one.
  const number = await shownNumber(tx, eventRow.id, session.id)
  // The old Date is read in the same UPDATE that clears it: Postgres evaluates SET against the old row.
  await tx
    .update(sessions)
    .set({ startsAt: null, slotId: null, previousStartsAt: sql`${sessions.startsAt}` })
    .where(eq(sessions.id, session.id))
  await recordActivity(tx, publish, eventRow.id, { type: 'date_reopened', actorId: user.id, params: { sessionId: session.id, number, previousStartsAt: isoInstant(session.startsAt!) }, now })
  await push({ kind: 'date_reopened', sessionId: session.id, startsAt: null })
  return {}
}))
