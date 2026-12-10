import { and, asc, eq, gt, inArray, isNull, lte, min, sql } from 'drizzle-orm'
import { events, sessions } from '../db/schema'
import { inReminderWindow, REMINDER_LEAD_MS, type PushEventFacts } from '../domain/push'
import type { Db } from './db'
import { liveEvent } from './library'

/** A Session the reminder's route claimed, with what the message and its recipients need of its Event. */
export interface ClaimedReminder {
  sessionId: string
  startsAt: Date
  event: PushEventFacts & { id: string }
}

/** A Session that waits for its reminder at `now`: a Date later than now, not started, not removed, not yet reminded for this Date. */
function waitingAt(now: Date) {
  return and(
    isNull(sessions.removedAt),
    isNull(sessions.startedAt),
    gt(sessions.startsAt, now),
    sql`${sessions.remindedFor} IS DISTINCT FROM ${sessions.startsAt}`,
  )
}

/**
 * A Session whose reminder is due at `now`: one that waits for it (`waitingAt`) with a Date at most an hour ahead.
 * The window is `inReminderWindow`'s in SQL; both read REMINDER_LEAD_MS. `pushRecipients` checks the live rule again for every moment, this one too.
 */
function dueAt(now: Date) {
  return and(waitingAt(now), lte(sessions.startsAt, new Date(now.getTime() + REMINDER_LEAD_MS)))
}

/**
 * Claims the Sessions whose reminder is due at `now` and marks them (#1088, decision 8 of 0.34): due (`dueAt`, so a Reschedule makes a Session due again
 * through `reminded_for`) in a live Event (`liveEvent`). The marking is the claim: of two calls at once, the second waits for the first's locks, then
 * finds the rows marked and claims none.
 *
 * It keeps the one lock order of every write (CODING_STANDARDS § Database): the Events of the due Sessions are read without a lock, then locked in id order
 * in one statement, and only then are their Sessions marked, so a Host's write in one of them (which holds the Event and then its Sessions) queues up
 * instead of crossing it, and so does an account's deletion. The marking reads the rows again under the locks (READ COMMITTED): a Session that a write
 * moved or started meanwhile is no longer due, and one that became due in another Event is left to the next call.
 */
export async function claimDueReminders(tx: Db, now: Date): Promise<ClaimedReminder[]> {
  const due = await tx.selectDistinct({ id: sessions.eventId }).from(sessions).innerJoin(events, eq(events.id, sessions.eventId)).where(and(dueAt(now), liveEvent))
  if (due.length === 0) return []
  const locked = (await tx.select({ id: events.id }).from(events).where(inArray(events.id, due.map(row => row.id))).orderBy(asc(events.id)).for('update')).map(row => row.id)
  const rows = await tx
    .update(sessions)
    .set({ remindedFor: sql`${sessions.startsAt}` })
    .from(events)
    .where(and(eq(events.id, sessions.eventId), inArray(events.id, locked), liveEvent, dueAt(now)))
    .returning({
      sessionId: sessions.id,
      startsAt: sessions.startsAt,
      eventId: events.id,
      name: events.name,
      slug: events.slug,
      phase: events.phase,
      deletedAt: events.deletedAt,
    })
  return rows.map(({ sessionId, startsAt, eventId, ...event }) => ({ sessionId, startsAt: startsAt!, event: { id: eventId, ...event } }))
}

/**
 * When the next reminder is due after a call at `now` claimed the due ones: an hour before the earliest Date of a live Event that still waits for its
 * reminder, null when none does. The Worker's timer calls again then (ADR 0013, amendment of 2026-12-10). A Session that is still due (one that became due
 * in another Event while the call held its locks) makes it `now` or earlier: the timer calls again soon.
 */
export async function nextReminderAt(tx: Db, now: Date): Promise<Date | null> {
  const [row] = await tx.select({ startsAt: min(sessions.startsAt) }).from(sessions).innerJoin(events, eq(events.id, sessions.eventId)).where(and(waitingAt(now), liveEvent))
  return row?.startsAt ? new Date(row.startsAt.getTime() - REMINDER_LEAD_MS) : null
}

/**
 * What a write that sets or moves a Session's Date writes besides it (story 19, decision 8 of 0.34): a Date in the reminder's window counts as reminded at
 * once, so the write's own Push message is the only one. Any other Date leaves the mark alone; it no longer matches the new Date anyway.
 */
export function remindedAtOnce(startsAt: Date | null, now: Date): { remindedFor?: Date } {
  return startsAt !== null && inReminderWindow(startsAt, now) ? { remindedFor: startsAt } : {}
}
