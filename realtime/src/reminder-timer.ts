import { DurableObject } from 'cloudflare:workers'
import { PUSH_REMINDERS_PATH } from '../../shared/realtime'
import { isRecord } from '../../shared/record'
import { ROOM_CALL_SIGNATURE_HEADER, ROOM_CALL_TIMESTAMP_HEADER, signRoomCall } from '../../shared/room-auth'

/** The one timer's name: one per Worker, so one per environment. */
export const REMINDER_TIMER_NAME = 'reminders'

/** After a failed call the timer tries again this much later, twice as late after each further failure ... */
export const RETRY_AFTER_MS = 5 * 60_000
/** ... but at least every fifteen minutes, so a reminder still goes out inside its hour once the app answers again. */
export const RETRY_AT_MOST_MS = 15 * 60_000
/** The Worker's hourly tick makes the timer call the app when it has not rung for this long: once a day while nothing is due. */
export const RING_AT_LEAST_EVERY_MS = 24 * 60 * 60_000
/** A `next` the app answers that has come already (a Session it could not claim yet) rings no sooner than this, so the two never call each other in a loop. */
const AGAIN_AT_THE_EARLIEST_MS = 60_000

/** A wake that came while the alarm called the app: its Date may be newer than what the app read. */
const WOKEN_KEY = 'woken'
/** How many calls in a row failed, for the next try's delay. */
const FAILURES_KEY = 'failures'
/** When the alarm last rang (ms since the epoch); none before the first ring after the class was deployed. */
const RUNG_KEY = 'rung'

/** What the app's reminder route answered: when the next reminder is due, or that the call failed. */
type ReminderCallAnswer = { ok: true, next: number | null } | { ok: false }

/** The timer of the reminders (#1088, ADR 0013, amendment of 2026-12-10): one per Worker, in the rooms' jurisdiction. */
export function reminderTimerOf(env: Cloudflare.Env) {
  const namespace = env.JURISDICTION ? env.ReminderTimer.jurisdiction(env.JURISDICTION) : env.ReminderTimer
  return namespace.get(namespace.idFromName(REMINDER_TIMER_NAME))
}

/**
 * The timer of the reminders (#1088, ADR 0013, amendment of 2026-12-10). Its one alarm calls the app's reminder route, signed with PUSH_REMINDER_SECRET,
 * when the next reminder is due: the app's answer says when that is, a write that sets a Date wakes it earlier (`wake`), and the Worker's hourly tick
 * makes it ring when it has not for a day (`tick`), which also starts it after its first deploy. It stores an instant, never a Session, so Nuxt alone decides what is due and Postgres stays the one record of it: a lost alarm costs
 * at most a reminder that goes out late or not at all, never a second one. While nothing is due it sleeps, and so do the app and its database.
 */
export class ReminderTimer extends DurableObject<Cloudflare.Env> {
  /** Makes the alarm ring at `at` at the latest (at once when `at` has passed). */
  async wake(at: number): Promise<void> {
    const ringAt = Math.max(at, Date.now())
    const woken = await this.ctx.storage.get<number>(WOKEN_KEY)
    await this.ctx.storage.put(WOKEN_KEY, Math.min(woken ?? ringAt, ringAt))
    const alarm = await this.ctx.storage.getAlarm()
    if (alarm === null || alarm > ringAt) await this.ctx.storage.setAlarm(ringAt)
  }

  /**
   * The Worker's hourly tick: rings at once when the alarm has not rung for RING_AT_LEAST_EVERY_MS, or never (the class was just deployed). The call
   * makes up a wake that got lost; between such calls the tick reads storage only, so it wakes neither the app nor its database.
   */
  async tick(): Promise<void> {
    const rung = await this.ctx.storage.get<number>(RUNG_KEY)
    if (rung === undefined || Date.now() - rung >= RING_AT_LEAST_EVERY_MS) await this.wake(Date.now())
  }

  /**
   * Calls the app and rings again when it says, or after a failure later and later. A wake during the call is kept: the app may have read the Sessions
   * before the write that woke the timer committed. Without PUSH_REMINDER_SECRET or APP_URL the timer does nothing (decision 1 of 0.34).
   */
  async alarm(): Promise<void> {
    await this.ctx.storage.delete(WOKEN_KEY)
    await this.ctx.storage.put(RUNG_KEY, Date.now())
    const answer = await callReminders(this.env)
    if (answer === null) return
    const now = Date.now()
    let ringAt: number | null
    if (answer.ok) {
      await this.ctx.storage.delete(FAILURES_KEY)
      ringAt = answer.next === null ? null : Math.max(answer.next, now + AGAIN_AT_THE_EARLIEST_MS)
    }
    else {
      const failures = (await this.ctx.storage.get<number>(FAILURES_KEY) ?? 0) + 1
      await this.ctx.storage.put(FAILURES_KEY, failures)
      ringAt = now + Math.min(RETRY_AFTER_MS * 2 ** (failures - 1), RETRY_AT_MOST_MS)
    }
    const woken = await this.ctx.storage.get<number>(WOKEN_KEY)
    if (woken !== undefined) ringAt = Math.min(ringAt ?? woken, Math.max(woken, now))
    await this.ctx.storage.delete(WOKEN_KEY)
    if (ringAt !== null) await this.ctx.storage.setAlarm(ringAt)
  }
}

/**
 * Posts to the app's reminder route, signed like Nuxt's call to a room. Staging sits behind Vercel Authentication, so the staging Worker also sends the
 * project's Protection Bypass for Automation. Every call is logged, a refusal or a failure as an error; none throws. Null: the timer is not set up.
 */
async function callReminders(env: Cloudflare.Env): Promise<ReminderCallAnswer | null> {
  if (!env.PUSH_REMINDER_SECRET || !env.APP_URL) return null
  const body = ''
  const call = await signRoomCall(body, env.PUSH_REMINDER_SECRET, Date.now())
  const headers: Record<string, string> = { [ROOM_CALL_TIMESTAMP_HEADER]: call.timestamp, [ROOM_CALL_SIGNATURE_HEADER]: call.signature }
  if (env.VERCEL_PROTECTION_BYPASS) headers['x-vercel-protection-bypass'] = env.VERCEL_PROTECTION_BYPASS
  try {
    const response = await fetch(new URL(PUSH_REMINDERS_PATH, env.APP_URL), { method: 'POST', headers, body, redirect: 'manual' })
    if (!response.ok) {
      console.error(`The reminder call was answered with HTTP ${response.status}`)
      return { ok: false }
    }
    const next = nextOf(await response.json().catch(() => null))
    // Logged, unlike a room's publish: the calls are rare, and scripts/push-setup.sh (check 3) looks for this line.
    console.log(`The reminder call went through; the next reminder is due ${next === null ? 'never yet' : new Date(next).toISOString()}`)
    return { ok: true, next }
  }
  catch (error) {
    console.error(`The reminder call failed: ${error instanceof Error ? error.name : 'unknown error'}`)
    return { ok: false }
  }
}

/** The answer's `next` in ms, or null: none is due, or an app older than `next` answered (the tick then makes the timer ring within a day). */
function nextOf(answer: unknown): number | null {
  if (!isRecord(answer) || typeof answer.next !== 'string') return null
  const next = Date.parse(answer.next)
  return Number.isNaN(next) ? null : next
}
