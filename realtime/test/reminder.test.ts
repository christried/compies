import { createExecutionContext, createScheduledController, env, waitOnExecutionContext } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PUSH_REMINDERS_PATH } from '../../shared/realtime'
import { ROOM_CALL_SIGNATURE_HEADER, ROOM_CALL_TIMESTAMP_HEADER, verifyRoomCall } from '../../shared/room-auth'
import worker from '../src/index'

// The Worker's timer (#1088, ADR 0013): every five minutes it calls the app's reminder route, signed with PUSH_REMINDER_SECRET; Nuxt decides the rest.

const APP_URL = 'https://app.test'
const REMINDER_SECRET = 'test-reminder-secret'

/** Runs the scheduled handler with `bindings` over the test's, and waits for what it left running. */
async function tick(bindings: Partial<Cloudflare.Env> = {}) {
  const ctx = createExecutionContext()
  await worker.scheduled(createScheduledController({ cron: '*/5 * * * *' }), { ...env, ...bindings }, ctx)
  await waitOnExecutionContext(ctx)
}

function fakeApp(response = new Response('{"reminded":0}', { status: 200 })) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(response)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the Worker\'s timer', () => {
  it('calls the app\'s reminder route with a fresh signature of the secret', async () => {
    const app = fakeApp()

    await tick()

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

  it('passes staging\'s Vercel Authentication with the bypass secret when it is set', async () => {
    const app = fakeApp()

    await tick({ VERCEL_PROTECTION_BYPASS: 'bypass-secret' })

    expect(new Request(...app.mock.calls[0]!).headers.get('x-vercel-protection-bypass')).toBe('bypass-secret')
  })

  it('does nothing without the secret or the app\'s address', async () => {
    const app = fakeApp()

    await tick({ PUSH_REMINDER_SECRET: '' })
    await tick({ APP_URL: '' })

    expect(app).not.toHaveBeenCalled()
  })

  it('logs a refusal and a failed call, without throwing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeApp(new Response('Unauthorized', { status: 401 }))
    await tick()
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network down'))
    await tick()

    expect(log.mock.calls.map(call => String(call[0]))).toEqual([
      'The reminder call was answered with HTTP 401',
      'The reminder call failed: TypeError',
    ])
  })
})
