import type { H3Event } from 'h3'
import { REMINDER_TIMER_PATH, type ReminderWake } from '../../shared/realtime'
import { reminderDueAt } from '../domain/push'
import { keepRunningAfterResponse } from './after-response'
import { postToWorker, realtimeUrl, type WorkerCallOptions } from './room-notifier'

/**
 * The Worker's timer of the reminders (#1088, ADR 0013, amendment of 2026-12-10). It calls the reminder route when the next reminder is due, which the
 * route's answer tells it; a write that sets a Date wakes it for that Date, since the timer would not know of it until then. The timer holds an instant
 * only, never a Session: Postgres stays the one place that knows what is due. Waking it never throws: a missed wake is made up by the timer's daily tick.
 */
export interface ReminderTimer {
  /** Makes the timer call the reminder route at `at` at the latest. */
  wake(at: Date): Promise<void>
}

declare module 'h3' {
  interface H3EventContext {
    reminderTimer?: ReminderTimer
  }
}

/**
 * Records every wake, for tests (like the in-memory room notifier).
 * @public Only tests call it, so knip would report it; the test doubles live next to the interface they stand in for.
 */
export function memoryReminderTimer(): ReminderTimer & { wakes(): Date[], clear(): void } {
  const woken: Date[] = []
  return {
    async wake(at) {
      woken.push(at)
    },
    wakes: () => [...woken],
    clear: () => void woken.splice(0),
  }
}

/** Signs the instant and posts it to the Worker's timer (`postToWorker`, which logs a refusal or a failure and never throws). */
export function httpReminderTimer(options: WorkerCallOptions): ReminderTimer {
  return {
    async wake(at) {
      const body: ReminderWake = { at: at.getTime() }
      await postToWorker(options, REMINDER_TIMER_PATH, body, 'The reminder timer\'s wake')
    },
  }
}

/**
 * The reminder timer of this request: the one a test put into the context, else the Worker's when its address and the internal secret are set, else one
 * that does nothing (local dev without `wrangler`, where nothing calls the reminder route either).
 */
export function useReminderTimer(event: H3Event): ReminderTimer {
  if (event.context.reminderTimer) return event.context.reminderTimer
  const url = realtimeUrl()
  const secret = process.env.ROOM_INTERNAL_SECRET
  return url && secret ? httpReminderTimer({ url, secret }) : { async wake() {} }
}

/**
 * Wakes the timer, after the response, for the earliest reminder of the Dates a committed write set (`reminderDueAt`); nothing when none of them has one.
 * Call it only after the commit: the timer's call must find the Dates in Postgres.
 */
export function wakeRemindersAfterResponse(event: H3Event, dates: readonly (Date | null)[], now: Date): void {
  const at = reminderDueAt(dates, now)
  if (!at) return
  const woken = useReminderTimer(event).wake(at).catch((error: unknown) => {
    console.error('The reminder timer threw', error)
  })
  keepRunningAfterResponse(woken)
}
