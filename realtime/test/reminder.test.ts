import { createExecutionContext, createScheduledController, env, runDurableObjectAlarm, runInDurableObject, waitOnExecutionContext } from 'cloudflare:test'
import { exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PUSH_REMINDERS_PATH, REMINDER_TIMER_PATH } from '../../shared/realtime'
import { ROOM_CALL_SIGNATURE_HEADER, ROOM_CALL_TIMESTAMP_HEADER, signRoomCall, verifyRoomCall } from '../../shared/room-auth'
import worker from '../src/index'
import { reminderTimerOf, RETRY_AFTER_MS, RETRY_AT_MOST_MS, RING_AT_LEAST_EVERY_MS } from '../src/reminder-timer'
import { INTERNAL_SECRET } from './room-helpers'

// The Worker's timer of the reminders (#1088, ADR 0013, amendment of 2026-12-10): one Durable Object whose alarm calls the app's reminder route, signed
// with PUSH_REMINDER_SECRET, when the next reminder is due. The app's answer says when that is; a write that sets a Date wakes it earlier; the hourly
// tick makes it ring when it has not for a day. Nuxt decides the rest.

const APP_URL = 'https://app.test'
const REMINDER_SECRET = 'test-reminder-secret'
const MINUTE = 60_000
const HOUR = 60 * MINUTE

const timer = () => reminderTimerOf(env)

const alarmOf = () => runInDurableObject(timer(), (_instance, state) => state.storage.getAlarm())

/** Runs the timer's alarm with `bindings` over the test's, as the runtime would when it is due. */
async function ring(bindings: Partial<Cloudflare.Env> = {}) {
  await runInDurableObject(timer(), async (instance) => {
    Object.assign((instance as unknown as { env: Cloudflare.Env }).env, bindings)
  })
  return await runDurableObjectAlarm(timer())
}

/** Nuxt's wake, signed with `secret` like its call to a room. */
async function wake(body: unknown, secret = INTERNAL_SECRET) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const call = await signRoomCall(text, secret, Date.now())
  return await exports.default.fetch(`https://rt.test${REMINDER_TIMER_PATH}`, {
    method: 'POST',
    headers: { [ROOM_CALL_TIMESTAMP_HEADER]: call.timestamp, [ROOM_CALL_SIGNATURE_HEADER]: call.signature },
    body: text,
  })
}

/** The app answers the reminder call with `next` (ms since the epoch, or null). */
function fakeApp(next: number | null = null) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ reminded: 0, next: next === null ? null : new Date(next).toISOString() }))
}

afterEach(async () => {
  vi.restoreAllMocks()
  await runInDurableObject(timer(), async (instance, state) => {
    await state.storage.deleteAlarm()
    await state.storage.deleteAll()
    Object.assign((instance as unknown as { env: Cloudflare.Env }).env, { PUSH_REMINDER_SECRET: REMINDER_SECRET, APP_URL, VERCEL_PROTECTION_BYPASS: undefined })
  })
})

describe('waking the timer', () => {
  it('sets its alarm to the instant Nuxt names, and an earlier instant moves it, a later one not', async () => {
    const at = Date.now() + 3 * HOUR
    expect((await wake({ at })).status).toBe(204)
    expect(await alarmOf()).toBe(at)

    expect((await wake({ at: at + HOUR })).status).toBe(204)
    expect(await alarmOf()).toBe(at)

    expect((await wake({ at: at - HOUR })).status).toBe(204)
    expect(await alarmOf()).toBe(at - HOUR)
  })

  it('rings at once for an instant that has passed', async () => {
    const next = Date.now() + 5 * HOUR
    const app = fakeApp(next)
    await wake({ at: Date.now() - HOUR })

    // The runtime rings the alarm by itself; it is done when it has set the next one.
    await vi.waitFor(async () => expect(await alarmOf()).toBe(next))
    expect(app).toHaveBeenCalledTimes(1)
  })

  it('refuses a wake that Nuxt did not sign, or that names no instant', async () => {
    expect((await wake({ at: Date.now() + HOUR }, 'another-secret')).status).toBe(401)
    expect((await exports.default.fetch(`https://rt.test${REMINDER_TIMER_PATH}`, { method: 'POST', body: '{}' })).status).toBe(401)
    expect((await wake({ at: 'soon' })).status).toBe(400)
    expect((await wake('not json')).status).toBe(400)
    expect((await exports.default.fetch(`https://rt.test${REMINDER_TIMER_PATH}`)).status).toBe(405)
    expect(await alarmOf()).toBeNull()
  })

  it('takes the previous internal secret while the key rotates', async () => {
    expect((await wake({ at: Date.now() + HOUR }, 'old-internal-secret')).status).toBe(204)
  })

})

describe('the hourly tick', () => {
  async function tick() {
    const ctx = createExecutionContext()
    await worker.scheduled(createScheduledController({ cron: '0 * * * *' }), env, ctx)
    await waitOnExecutionContext(ctx)
  }

  it('makes a timer that never rang call the app at once, so it starts after its first deploy', async () => {
    const next = Date.now() + 5 * HOUR
    const app = fakeApp(next)

    await tick()

    // The runtime rings the alarm by itself; it is done when it has set the next one.
    await vi.waitFor(async () => expect(await alarmOf()).toBe(next))
    expect(app).toHaveBeenCalledTimes(1)
  })

  it('leaves a timer alone that rang within the day, and makes it call again once it has not for a day', async () => {
    const app = fakeApp(null)
    await wake({ at: Date.now() + HOUR })
    await ring()
    expect(app).toHaveBeenCalledTimes(1)

    await tick()
    expect(await alarmOf()).toBeNull()

    await runInDurableObject(timer(), (_instance, state) => state.storage.put('rung', Date.now() - RING_AT_LEAST_EVERY_MS))
    await tick()
    await vi.waitFor(() => expect(app).toHaveBeenCalledTimes(2))
  })
})

describe('the timer\'s alarm', () => {
  it('calls the app\'s reminder route with a fresh signature of the secret', async () => {
    const app = fakeApp()
    await wake({ at: Date.now() + HOUR })

    expect(await ring()).toBe(true)

    expect(app).toHaveBeenCalledTimes(1)
    const request = new Request(...app.mock.calls[0]!)
    expect(request.url).toBe(`${APP_URL}${PUSH_REMINDERS_PATH}`)
    expect(request.method).toBe('POST')
    expect(request.headers.has('x-vercel-protection-bypass')).toBe(false)
    expect(await verifyRoomCall({
      body: await request.text(),
      timestamp: request.headers.get(ROOM_CALL_TIMESTAMP_HEADER),
      signature: request.headers.get(ROOM_CALL_SIGNATURE_HEADER),
      secrets: [REMINDER_SECRET],
      now: Date.now(),
    })).toBe(true)
  })

  it('rings again when the app says the next reminder is due, and not at all when none is', async () => {
    const next = Date.now() + 5 * HOUR
    fakeApp(next)
    await wake({ at: Date.now() + HOUR })
    await ring()
    expect(await alarmOf()).toBe(next)

    vi.restoreAllMocks()
    fakeApp(null)
    await runInDurableObject(timer(), (_instance, state) => state.storage.setAlarm(Date.now() + HOUR))
    await ring()
    expect(await alarmOf()).toBeNull()
  })

  it('rings no sooner than a minute later when the app names an instant that has come, so the two never call each other in a loop', async () => {
    fakeApp(Date.now() - MINUTE)
    await wake({ at: Date.now() + HOUR })

    const before = Date.now()
    await ring()

    expect(await alarmOf()).toBeGreaterThanOrEqual(before + MINUTE)
    expect(await alarmOf()).toBeLessThanOrEqual(Date.now() + MINUTE)
  })

  it('waits for a wake or the tick when an app older than `next` answers', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ reminded: 0 }))
    await wake({ at: Date.now() + HOUR })

    await ring()

    expect(await alarmOf()).toBeNull()
  })

  it('keeps a wake that comes while it calls the app, which may have read the Sessions before that Date', async () => {
    const woken = Date.now() + HOUR
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      await wake({ at: woken })
      return Response.json({ reminded: 0, next: new Date(Date.now() + 5 * HOUR).toISOString() })
    })
    await wake({ at: Date.now() + HOUR })

    await ring()

    expect(await alarmOf()).toBe(woken)
  })

  it('passes staging\'s Vercel Authentication with the bypass secret when it is set', async () => {
    const app = fakeApp()
    await wake({ at: Date.now() + HOUR })

    await ring({ VERCEL_PROTECTION_BYPASS: 'bypass-secret' })

    expect(new Request(...app.mock.calls[0]!).headers.get('x-vercel-protection-bypass')).toBe('bypass-secret')
  })

  it('does nothing without the secret or the app\'s address', async () => {
    const app = fakeApp(Date.now() + HOUR)
    await wake({ at: Date.now() + HOUR })
    await ring({ PUSH_REMINDER_SECRET: '' })
    expect(await alarmOf()).toBeNull()

    await wake({ at: Date.now() + HOUR })
    await ring({ APP_URL: '' })

    expect(app).not.toHaveBeenCalled()
    expect(await alarmOf()).toBeNull()
  })

  it('logs a refusal and a failed call, without throwing, and tries again later and later, at least every fifteen minutes', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Unauthorized', { status: 401 }))
    await wake({ at: Date.now() + HOUR })

    let before = Date.now()
    await ring()
    expect(await alarmOf()).toBeGreaterThanOrEqual(before + RETRY_AFTER_MS)
    expect(await alarmOf()).toBeLessThanOrEqual(Date.now() + RETRY_AFTER_MS)

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network down'))
    before = Date.now()
    await ring()
    expect(await alarmOf()).toBeGreaterThanOrEqual(before + 2 * RETRY_AFTER_MS)

    await ring()
    before = Date.now()
    await ring()
    expect(await alarmOf()).toBeGreaterThanOrEqual(before + RETRY_AT_MOST_MS)
    expect(await alarmOf()).toBeLessThanOrEqual(Date.now() + RETRY_AT_MOST_MS)

    expect(log.mock.calls.slice(0, 2).map(call => String(call[0]))).toEqual([
      'The reminder call was answered with HTTP 401',
      'The reminder call failed: TypeError',
    ])
  })

  it('counts its tries anew after a call that went through', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Bad gateway', { status: 502 }))
    await wake({ at: Date.now() + HOUR })
    await ring()
    await ring()

    vi.restoreAllMocks()
    fakeApp(Date.now())
    await ring()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Bad gateway', { status: 502 }))
    const before = Date.now()
    await ring()

    expect(await alarmOf()).toBeLessThanOrEqual(Date.now() + RETRY_AFTER_MS)
    expect(await alarmOf()).toBeGreaterThanOrEqual(before + RETRY_AFTER_MS)
  })
})
