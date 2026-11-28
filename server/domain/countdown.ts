import { asRecord } from '../../shared/record'
import { COUNTDOWN_MAX_S, COUNTDOWN_MIN_S, countdownTitle } from '../../shared/countdown'

// What the Host sends to set the Countdown (#236, spec #218 § Countdown): `{ seconds, title }`. `seconds` is a whole number from 5 to 5999
// (99:59); `title` is the Countdown title (#1026, spec #1029 § Countdown title), a text `countdownTitle` takes, or left out or null for none
// (a client from before the title sends none). Anything else is `invalid_value`, the same answer as for every other bad value of the Event API.

export function parseSetCountdown(body: unknown): { ok: true, seconds: number, title: string | null } | { ok: false, error: 'invalid_value' } {
  const { seconds, title } = asRecord(body)
  if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < COUNTDOWN_MIN_S || seconds > COUNTDOWN_MAX_S) return { ok: false, error: 'invalid_value' }
  if (title === undefined || title === null) return { ok: true, seconds, title: null }
  const parsed = typeof title === 'string' ? countdownTitle(title) : { ok: false as const }
  return parsed.ok ? { ok: true, seconds, title: parsed.title } : { ok: false, error: 'invalid_value' }
}
