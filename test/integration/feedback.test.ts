import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { users } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { CURRENT_RELEASE } from '../../server/utils/release'
import { createTestApp, errorOf, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { signIn, stubAuthEnv } from './sign-in'

// Feedback from a signed-in User (#1144, spec #1143 § COMPIES' Feedback route): `POST /api/feedback` forwards it to christried-feedback with
// COMPIES' Caller's key, and `GET /api/feedback` says only whether there is a key. The service is faked where a request leaves COMPIES: a stubbed
// `fetch` for FEEDBACK_URL that records what was sent and answers as its contract does (christried-feedback docs/integrating.md). The limit runs on
// a test clock. Prior art: push-reminders.test.ts. Made-up text and addresses only (agent-home docs/personal-data.md).

const SERVICE = 'https://feedback.example.test'
const KEY = 'test-caller-key-0123456789abcdef0123456789abcdef'
const START = '2090-10-01T10:00:00Z'

/** What the fake service answers: a status of its contract, or a call that never answers (until it is aborted), or a network error. */
type Answer = 200 | 400 | 401 | 413 | 502 | 'silent' | 'network'

const lea = { provider: 'discord', id: '11', name: 'Lea', email: 'lea@example.com', image: undefined } as const

describe('Feedback from a signed-in User', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  const clock = testClock(START)

  /** What reached the fake service, one entry per call. */
  let calls: { url: string, headers: Headers, body: unknown }[]
  let answer: Answer

  /** Stubs `fetch` for the service's address only: any other address the route would call fails the test. Called after sign-in, which stubs it too. */
  function fakeService() {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (!url.startsWith(`${SERVICE}/`)) throw new Error(`Unexpected fetch in test: ${url}`)
      calls.push({ url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) })
      if (answer === 'network') throw new TypeError('fetch failed')
      if (answer === 'silent') {
        return await new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
      }
      if (answer === 200) return Response.json({ status: 'delivered' })
      if (answer === 400) return Response.json({ error: 'invalid', field: 'text' }, { status: 400 })
      if (answer === 401) return Response.json({ error: 'unauthorized' }, { status: 401 })
      if (answer === 413) return Response.json({ error: 'payload-too-large' }, { status: 413 })
      return Response.json({ error: 'delivery-failed' }, { status: 502 })
    }))
  }

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db, { clock })
  })
  afterAll(async () => {
    await testDb.client.close()
  })
  beforeEach(async () => {
    stubAuthEnv()
    vi.stubEnv('FEEDBACK_URL', SERVICE)
    vi.stubEnv('FEEDBACK_KEY', KEY)
    clock.set(START)
    calls = []
    answer = 200
    await resetDatabase(testDb.db)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  /** Signs Lea in and puts the fake service in place; answers her cookie. */
  async function signedIn(): Promise<string> {
    const { cookie } = await signIn(testDb.db, lea)
    fakeService()
    return cookie
  }

  function send(cookie: string | undefined, body: unknown): Promise<Response> {
    return request('/api/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    })
  }

  it('forwards a Bug report with COMPIES\' key, the page and the version, nothing about the sender, and answers that it arrived', async () => {
    const cookie = await signedIn()

    const response = await send(cookie, { kind: 'bug-report', text: '  Das Glücksrad bleibt hängen.\n', page: '/e/:slug' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'arrived' })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(`${SERVICE}/v1/feedback`)
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${KEY}`)
    expect(calls[0]!.headers.get('content-type')).toBe('application/json')
    expect(calls[0]!.body).toEqual({ kind: 'bug-report', text: '  Das Glücksrad bleibt hängen.\n', page: '/e/:slug', appVersion: CURRENT_RELEASE })
  })

  it('sends the Reply address of a Feedback message as typed, trimmed, and leaves out what is empty', async () => {
    const cookie = await signedIn()

    expect((await send(cookie, { kind: 'message', text: 'Danke für den Abend!', replyAddress: ' kim.rot@post.example.org ' })).status).toBe(200)
    expect((await send(cookie, { kind: 'message', text: 'Ganz anonym', replyAddress: '', page: '' })).status).toBe(200)

    expect(calls.map(call => call.body)).toEqual([
      { kind: 'message', text: 'Danke für den Abend!', replyAddress: 'kim.rot@post.example.org', appVersion: CURRENT_RELEASE },
      { kind: 'message', text: 'Ganz anonym', appVersion: CURRENT_RELEASE },
    ])
  })

  it('sends nothing that identifies the sender: no name, no id, no email from the sign-in, no session, no IP address, no user agent', async () => {
    const cookie = await signedIn()

    await request('/api/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'user-agent': 'Testbrowser/1.0', 'x-forwarded-for': '203.0.113.7' },
      body: JSON.stringify({ kind: 'idea', text: 'Ein Emote für Jubel', page: '/profil' }),
    })

    expect(calls).toHaveLength(1)
    const sent = JSON.stringify(calls[0]!.body)
    const [{ id }] = await testDb.db.select({ id: users.id }).from(users) as [{ id: string }]
    const sessionValues = cookie.split('; ').map(pair => decodeURIComponent(pair.slice(pair.indexOf('=') + 1))).filter(Boolean)
    expect(sessionValues).not.toEqual([])
    for (const trace of ['Lea', 'lea@example.com', id, '203.0.113.7', 'Testbrowser', ...sessionValues]) expect(sent, trace).not.toContain(trace)
    expect([...calls[0]!.headers.keys()].sort()).toEqual(['authorization', 'content-type'])
  })

  it.each([
    [400, 'christried-feedback refused a field'],
    [401, 'the key is wrong'],
    [413, 'the body is too large'],
    [502, 'neither an issue nor an email went out'],
    ['network', 'the call failed on the way'],
  ] as const)('answers that it did not arrive when the service answers %s (%s), and logs no word of the Feedback', async (given, _why) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const logs = vi.spyOn(console, 'log').mockImplementation(() => {})
    const cookie = await signedIn()
    answer = given

    const response = await send(cookie, { kind: 'message', text: 'Geheime Worte', replyAddress: 'mo@example.org', page: '/bibliothek/:id' })

    expect(await errorOf(response)).toEqual({ status: 502, code: 'feedback_not_arrived' })
    expect(calls).toHaveLength(1)
    const logged = JSON.stringify([...errors.mock.calls, ...warnings.mock.calls, ...logs.mock.calls])
    for (const word of ['Geheime Worte', 'mo@example.org', '/bibliothek/:id']) expect(logged).not.toContain(word)
    if (typeof given === 'number') expect(errors).toHaveBeenCalledWith(expect.any(String), { status: given, field: given === 400 ? 'text' : null })
  })

  it('waits 12 s for the service, then answers that it did not arrive', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const cookie = await signedIn()
    answer = 'silent'
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      let answered: Response | undefined
      const pending = send(cookie, { kind: 'idea', text: 'Langsamer Dienst' }).then(response => (answered = response))
      await vi.waitFor(() => expect(calls).toHaveLength(1))

      await vi.advanceTimersByTimeAsync(11_000)
      expect(answered).toBeUndefined()
      await vi.advanceTimersByTimeAsync(1_000)
      await pending

      expect(await errorOf(answered!)).toEqual({ status: 502, code: 'feedback_not_arrived' })
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('calls nothing without COMPIES\' key and answers that it did not arrive', async () => {
    const cookie = await signedIn()
    vi.stubEnv('FEEDBACK_KEY', '')

    expect(await errorOf(await send(cookie, { kind: 'idea', text: 'Mehr Emotes' }))).toEqual({ status: 503, code: 'feedback_unavailable' })
    expect(calls).toEqual([])
  })

  it('says whether COMPIES has a key, never the key, signed in or not', async () => {
    const cookie = await signedIn()

    for (const who of [cookie, undefined]) {
      const response = await request('/api/feedback', { headers: who ? { cookie: who } : {} })
      expect(response.status).toBe(200)
      const text = await response.text()
      expect(JSON.parse(text)).toEqual({ open: true })
      expect(text).not.toContain(KEY)
    }
    vi.stubEnv('FEEDBACK_KEY', '')
    expect(await (await request('/api/feedback')).json()).toEqual({ open: false })
    vi.stubEnv('FEEDBACK_KEY', KEY)
    vi.stubEnv('FEEDBACK_URL', '')
    expect(await (await request('/api/feedback')).json()).toEqual({ open: false })
  })

  it.each([
    ['kind', { kind: 'question', text: 'Hallo' }],
    ['text', { kind: 'idea', text: '   ' }],
    ['text', { kind: 'idea', text: 'a'.repeat(5001) }],
    ['replyAddress', { kind: 'message', text: 'Hallo', replyAddress: 'kein Mail' }],
    ['replyAddress', { kind: 'bug-report', text: 'Kaputt', replyAddress: 'mo@example.org' }],
    ['page', { kind: 'idea', text: 'Neu', page: '/e/abc-def?invite=1' }],
    ['appVersion', { kind: 'idea', text: 'Neu', appVersion: '9.9.9' }],
    ['body', ['Neu']],
  ] as const)('refuses a broken %s with that field\'s name and calls nothing', async (field, body) => {
    const cookie = await signedIn()

    const response = await send(cookie, body)

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ statusMessage: 'invalid_feedback', data: { field } })
    expect(calls).toEqual([])
  })

  it('refuses a body that is no JSON at the body', async () => {
    const cookie = await signedIn()

    const response = await request('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{"kind":' })

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ statusMessage: 'invalid_feedback', data: { field: 'body' } })
    expect(calls).toEqual([])
  })

  it('refuses a sender who is not signed in, for now (0.36.2-2 opens it), and calls nothing', async () => {
    await signedIn()

    const response = await send(undefined, { kind: 'bug-report', text: 'Die Anmeldung klappt nicht' })

    expect(response.status).toBe(401)
    expect(calls).toEqual([])
  })

  describe('the limit of 5 an hour per User', () => {
    const MINUTE = 60_000

    it('takes five within the hour, refuses the sixth with the seconds until the next try without calling the service, and takes it again once the first left the hour', async () => {
      const cookie = await signedIn()
      for (let sent = 0; sent < 5; sent++) {
        expect((await send(cookie, { kind: 'idea', text: `Idee ${sent + 1}` })).status).toBe(200)
        clock.advance(10 * MINUTE)
      }
      // 50 minutes after the first: it leaves the hour in 10.

      const refused = await send(cookie, { kind: 'idea', text: 'Idee 6' })

      expect(refused.status).toBe(429)
      expect(await refused.json()).toMatchObject({ statusMessage: 'rate_limited', data: { retryAfter: 600 } })
      expect(calls).toHaveLength(5)

      clock.advance(10 * MINUTE)
      expect((await send(cookie, { kind: 'idea', text: 'Idee 6' })).status).toBe(200)
      expect(calls).toHaveLength(6)
    })

    it('counts each User on their own', async () => {
      const cookie = await signedIn()
      for (let sent = 0; sent < 5; sent++) await send(cookie, { kind: 'idea', text: `Idee ${sent + 1}` })
      const other = (await signIn(testDb.db, { provider: 'twitch', id: '12', name: 'Mo', email: 'mo@example.com', image: undefined })).cookie
      fakeService()

      expect((await send(cookie, { kind: 'idea', text: 'Noch eine' })).status).toBe(429)
      expect((await send(other, { kind: 'idea', text: 'Meine erste' })).status).toBe(200)
    })

    it('counts only what arrived: a Feedback the service did not take is given back', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const cookie = await signedIn()
      answer = 502
      for (let tried = 0; tried < 6; tried++) expect((await send(cookie, { kind: 'bug-report', text: 'Ausfall' })).status).toBe(502)

      answer = 200
      for (let sent = 0; sent < 5; sent++) expect((await send(cookie, { kind: 'bug-report', text: 'Ausfall' })).status).toBe(200)
      expect((await send(cookie, { kind: 'bug-report', text: 'Ausfall' })).status).toBe(429)
      expect(calls).toHaveLength(11)
    })

    it('counts nothing for a refused field', async () => {
      const cookie = await signedIn()
      for (let tried = 0; tried < 6; tried++) expect((await send(cookie, { kind: 'idea', text: '' })).status).toBe(400)

      for (let sent = 0; sent < 5; sent++) expect((await send(cookie, { kind: 'idea', text: 'Jetzt richtig' })).status).toBe(200)
    })
  })
})
