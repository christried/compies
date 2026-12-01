import { and, eq, gt, isNull, lte, ne, sql } from 'drizzle-orm'
import { events, sessions } from '../db/schema'
import { inReminderWindow, REMINDER_LEAD_MS } from '../domain/push'
import type { Db } from './db'
import type { Phase } from '../../shared/phase'

/** A Session the reminder's route claimed, with what the message and its recipients need of its Event. */
export interface ClaimedReminder {
  sessionId: string
  startsAt: Date
  event: { id: string, name: string, slug: string, phase: Phase, deletedAt: Date | null }
}

/**
 * Claims the Sessions whose reminder is due at `now` and marks them, in one statement (#1088, decision 8 of 0.34): a Date later than now and at most an hour
 * ahead, not started, not removed, in an Event neither deleted nor finished, and not yet reminded for this Date (`reminded_for`, so a Reschedule makes it due
 * again). The marking is the claim: of two calls at once, the second waits for the first's row locks, then finds the rows marked and claims none.
 *
 * This locks Session rows without the Event lock first, against the lock order of CODING_STANDARDS: it takes no other lock, so no cycle can form, and a Host's
 * write that holds the Event lock and changes the Session's Date makes this statement re-check the new row after the wait (READ COMMITTED).
 */
export async function claimDueReminders(tx: Db, now: Date): Promise<ClaimedReminder[]> {
  const rows = await tx
    .update(sessions)
    .set({ remindedFor: sql`${sessions.startsAt}` })
    .from(events)
    .where(and(
      eq(events.id, sessions.eventId),
      isNull(events.deletedAt),
      ne(events.phase, 'finished'),
      isNull(sessions.removedAt),
      isNull(sessions.startedAt),
      gt(sessions.startsAt, now),
      lte(sessions.startsAt, new Date(now.getTime() + REMINDER_LEAD_MS)),
      sql`${sessions.remindedFor} IS DISTINCT FROM ${sessions.startsAt}`,
    ))
    .returning({
      sessionId: sessions.id,
      startsAt: sessions.startsAt,
      eventId: events.id,
      name: events.name,
      slug: events.slug,
      phase: events.phase,
      deletedAt: events.deletedAt,
    })
  return rows.map(({ sessionId, startsAt, eventId, name, slug, phase, deletedAt }) => ({ sessionId, startsAt: startsAt!, event: { id: eventId, name, slug, phase, deletedAt } }))
}

/**
 * What a write that sets or moves a Session's Date writes besides it (story 19, decision 8 of 0.34): a Date in the reminder's window counts as reminded at
 * once, so the write's own Push message is the only one. Any other Date leaves the mark alone; it no longer matches the new Date anyway.
 */
export function remindedAtOnce(startsAt: Date | null, now: Date): { remindedFor?: Date } {
  return startsAt !== null && inReminderWindow(startsAt, now) ? { remindedFor: startsAt } : {}
}
