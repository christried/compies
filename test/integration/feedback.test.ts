import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { users } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { CURRENT_RELEASE } from '../../server/utils/release'
import { FEEDBACK_HONEYPOT } from '../../shared/feedback'
import { createTestApp, errorOf, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { signIn, stubAuthEnv } from './sign-in'

// Feedback, signed in (#1144) and signed out (#1145), spec #1143 § COMPIES' Feedback route: `POST /api/feedback` forwards it to christried-feedback
// with COMPIES' Caller's key, and `GET /api/feedback` says only whether there is a key. The service is faked where a request leaves COMPIES: a stubbed
// `fetch` for FEEDBACK_URL that records what was sent and answers as its contract does (christried-feedback docs/integrating.md). The limits run on
// a test clock. Prior art: push-reminders.test.ts. Made-up text, addresses and IP addresses (documentation ranges) only (agent-home
// docs/personal-data.md).

const SERVICE = 'https://feedback.example.test'
const KEY = 'test-caller-key-0123456789abcdef0123456789abcdef'
const START = '2090-10-01T10:00:00Z'
/** COMPIES' own origin in the tests: BETTER_AUTH_URL as stubAuthEnv sets it. */
const ORIGIN = 'http://localhost'
const HOUR = 60 * 60_000

/** What the fake service answers: a status of its contract, or a call that never answers (until it is aborted), or a network error. */
type Answer = 200 | 400 | 401 | 413 | 502 | 'silent' | 'network'

const lea = { provider: 'discord', id: '11', name: 'Lea', email: 'lea@example.com', image: undefined } as const

describe('Feedback', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  const clock = testClock(START)

  /** What reached the fake service, one entry per call. */
  let calls: { url: string, headers: Headers, body: unknown }[]
  let answer: Answer
  /** The limiters live in memory for the whole file, so each test starts three hours after the last one began: no count of an earlier test is in its hour. */
  let tests = 0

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
    clock.set(new Date(new Date(START).getTime() + 3 * HOUR * tests++))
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

  /** Sends as the dialog does, from COMPIES' own page. */
  function send(cookie: string | undefined, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return request('/api/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'origin': ORIGIN, ...(cookie ? { cookie } : {}), ...headers },
      body: JSON.stringify(body),
    })
  }

  /** Sends signed out from the given IP address, as Vercel passes it in `x-forwarded-for`. */
  function sendFrom(ip: string, body: unknown): Promise<Response> {
    return send(undefined, body, { 'x-forwarded-for': ip })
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
      headers: { 'content-type': 'application/json', 'origin': ORIGIN, cookie, 'user-agent': 'Testbrowser/1.0', 'x-forwarded-for': '203.0.113.7' },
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

    expect(await errorOf(await send(cookie, { kind: 'idea', text: 'Mehr Emotes' }))).toEqual({ status: 502, code: 'feedback_not_arrived' })
    expect(calls).toEqual([])
  })

  it('says whether COMPIES has a key, never the key, signed in or not', async () => {
    const cookie = await signedIn()

    for (const who of [cookie, undefined]) {
      const response = await request('/api/feedback', { headers: who ? { cookie: who } : {} })
      expect(response.status).toBe(200)
      const text = await response.text()
      expect(JSON.parse(text)).toEqual({ canSend: true })
      expect(text).not.toContain(KEY)
    }
    vi.stubEnv('FEEDBACK_KEY', '')
    expect(await (await request('/api/feedback')).json()).toEqual({ canSend: false })
    vi.stubEnv('FEEDBACK_KEY', KEY)
    vi.stubEnv('FEEDBACK_URL', '')
    expect(await (await request('/api/feedback')).json()).toEqual({ canSend: false })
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

    const response = await request('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json', 'origin': ORIGIN, cookie }, body: '{"kind":' })

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ statusMessage: 'invalid_feedback', data: { field: 'body' } })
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

    it('never takes from the counts of those signed out', async () => {
      const cookie = await signedIn()
      for (let sent = 0; sent < 5; sent++) expect((await send(cookie, { kind: 'idea', text: 'Angemeldet' }, { 'x-forwarded-for': '203.0.113.30' })).status).toBe(200)

      for (let sent = 0; sent < 3; sent++) expect((await sendFrom('203.0.113.30', { kind: 'idea', text: 'Abgemeldet' })).status).toBe(200)
    })

    it('counts nothing for a refused field', async () => {
      const cookie = await signedIn()
      for (let tried = 0; tried < 6; tried++) expect((await send(cookie, { kind: 'idea', text: '' })).status).toBe(400)

      for (let sent = 0; sent < 5; sent++) expect((await send(cookie, { kind: 'idea', text: 'Jetzt richtig' })).status).toBe(200)
    })
  })

  describe('signed out', () => {
    beforeEach(() => {
      fakeService()
    })

    it('forwards a Bug report of a visitor who is not signed in, with nothing about them, and answers that it arrived', async () => {
      const response = await request('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'origin': ORIGIN, 'user-agent': 'Testbrowser/1.0', 'x-forwarded-for': '198.51.100.4, 10.0.0.1' },
        body: JSON.stringify({ kind: 'bug-report', text: 'Die Anmeldung klappt nicht', page: '/anmelden' }),
      })

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ status: 'arrived' })
      expect(calls.map(call => call.body)).toEqual([{ kind: 'bug-report', text: 'Die Anmeldung klappt nicht', page: '/anmelden', appVersion: CURRENT_RELEASE }])
      for (const trace of ['198.51.100.4', 'Testbrowser']) expect(JSON.stringify(calls[0]!.body), trace).not.toContain(trace)
      expect([...calls[0]!.headers.keys()].sort()).toEqual(['authorization', 'content-type'])
    })

    it('logs no IP address when the Feedback did not arrive', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
      const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const logs = vi.spyOn(console, 'log').mockImplementation(() => {})
      answer = 502

      expect((await sendFrom('198.51.100.5', { kind: 'idea', text: 'Ausfall' })).status).toBe(502)
      answer = 'network'
      expect((await sendFrom('198.51.100.5', { kind: 'idea', text: 'Ausfall' })).status).toBe(502)

      expect(errors).toHaveBeenCalled()
      expect(JSON.stringify([...errors.mock.calls, ...warnings.mock.calls, ...logs.mock.calls])).not.toContain('198.51.100.5')
    })

    describe('the Origin check', () => {
      it.each([
        ['a foreign Origin', { origin: 'https://evil.example.net' }],
        ['a lookalike Origin', { origin: 'http://localhost.example.net' }],
        ['another port', { origin: 'http://localhost:8080' }],
        ['no Origin', {}],
      ] as const)('refuses %s, signed in and signed out, and calls nothing', async (_what, origin) => {
        const cookie = await signedIn()

        for (const who of [cookie, undefined]) {
          const response = await request('/api/feedback', {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...origin, ...(who ? { cookie: who } : {}) },
            body: JSON.stringify({ kind: 'idea', text: 'Von woanders' }),
          })
          expect(await errorOf(response)).toEqual({ status: 403, code: 'foreign_origin' })
        }
        expect(calls).toEqual([])
      })
    })

    describe('the honeypot', () => {
      it('answers that a Feedback with the honeypot filled arrived, forwards nothing and counts nothing', async () => {
        for (let trapped = 0; trapped < 25; trapped++) {
          const response = await sendFrom('198.51.100.6', { kind: 'idea', text: 'Billige Uhren', [FEEDBACK_HONEYPOT]: 'https://spam.example.net' })
          expect(response.status).toBe(200)
          expect(await response.json()).toEqual({ status: 'arrived' })
        }
        expect(calls).toEqual([])

        for (let sent = 0; sent < 3; sent++) expect((await sendFrom('198.51.100.6', { kind: 'idea', text: 'Echt' })).status).toBe(200)
      })

      it('takes an empty honeypot as a person\'s Feedback and never forwards the field', async () => {
        expect((await sendFrom('198.51.100.7', { kind: 'idea', text: 'Ganz normal', [FEEDBACK_HONEYPOT]: '' })).status).toBe(200)

        expect(calls.map(call => call.body)).toEqual([{ kind: 'idea', text: 'Ganz normal', appVersion: CURRENT_RELEASE }])
      })

      it('also traps a signed-in sender, without counting', async () => {
        const cookie = await signedIn()
        for (let trapped = 0; trapped < 6; trapped++) expect((await send(cookie, { kind: 'idea', text: 'Spam', [FEEDBACK_HONEYPOT]: 'x' })).status).toBe(200)
        expect(calls).toEqual([])

        for (let sent = 0; sent < 5; sent++) expect((await send(cookie, { kind: 'idea', text: 'Echt' })).status).toBe(200)
      })
    })

    describe('the limits of 3 an hour per IP address and 20 an hour for all signed out', () => {
      const MINUTE = 60_000

      it('takes three an hour from one IP address, refuses the fourth with the seconds until the next try without calling the service, and lets another address send', async () => {
        for (let sent = 0; sent < 3; sent++) {
          expect((await sendFrom('198.51.100.8', { kind: 'idea', text: `Idee ${sent + 1}` })).status).toBe(200)
          clock.advance(20 * MINUTE)
        }
        // 60 minutes after the first: it has just left the hour. The second leaves it in 20.
        expect((await sendFrom('198.51.100.8', { kind: 'idea', text: 'Idee 4' })).status).toBe(200)

        const refused = await sendFrom('198.51.100.8', { kind: 'idea', text: 'Idee 5' })

        expect(refused.status).toBe(429)
        expect(await refused.json()).toMatchObject({ statusMessage: 'rate_limited', data: { retryAfter: 1200 } })
        expect(calls).toHaveLength(4)
        expect((await sendFrom('198.51.100.9', { kind: 'idea', text: 'Andere Adresse' })).status).toBe(200)
      })

      it('gives an IP address\'s count back when its Feedback did not arrive', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        answer = 502
        for (let tried = 0; tried < 4; tried++) expect((await sendFrom('198.51.100.10', { kind: 'bug-report', text: 'Ausfall' })).status).toBe(502)

        answer = 200
        for (let sent = 0; sent < 3; sent++) expect((await sendFrom('198.51.100.10', { kind: 'bug-report', text: 'Ausfall' })).status).toBe(200)
        expect((await sendFrom('198.51.100.10', { kind: 'bug-report', text: 'Ausfall' })).status).toBe(429)
      })

      it('takes twenty an hour from all signed-out senders together, then refuses every address until the oldest leaves the hour', async () => {
        for (let sent = 0; sent < 20; sent++) {
          expect((await sendFrom(`198.51.100.${100 + sent}`, { kind: 'idea', text: 'Viele' })).status).toBe(200)
          clock.advance(MINUTE)
        }

        const refused = await sendFrom('198.51.100.200', { kind: 'idea', text: 'Eine zu viel' })

        expect(refused.status).toBe(429)
        expect(await refused.json()).toMatchObject({ statusMessage: 'rate_limited', data: { retryAfter: 40 * 60 } })
        expect(calls).toHaveLength(20)

        clock.advance(40 * MINUTE)
        expect((await sendFrom('198.51.100.200', { kind: 'idea', text: 'Jetzt wieder' })).status).toBe(200)
      })

      it('gives the shared count back when a Feedback did not arrive', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        answer = 502
        for (let tried = 0; tried < 21; tried++) expect((await sendFrom(`198.51.100.${10 + tried}`, { kind: 'idea', text: 'Ausfall' })).status).toBe(502)

        answer = 200
        for (let sent = 0; sent < 20; sent++) expect((await sendFrom(`198.51.100.${50 + sent}`, { kind: 'idea', text: 'Wieder da' })).status).toBe(200)
        expect((await sendFrom('198.51.100.99', { kind: 'idea', text: 'Eine zu viel' })).status).toBe(429)
      })

      it('lets a signed-in User send while the limits of those signed out are used up', async () => {
        for (let sent = 0; sent < 20; sent++) await sendFrom(`198.51.100.${100 + sent}`, { kind: 'idea', text: 'Viele' })
        expect((await sendFrom('198.51.100.100', { kind: 'idea', text: 'Zu viel' })).status).toBe(429)
        const cookie = await signedIn()

        const response = await send(cookie, { kind: 'idea', text: 'Ich bin angemeldet' }, { 'x-forwarded-for': '198.51.100.100' })

        expect(response.status).toBe(200)
      })

      it('counts a request without an IP address as one address of its own', async () => {
        for (let sent = 0; sent < 3; sent++) expect((await send(undefined, { kind: 'idea', text: 'Ohne Adresse' })).status).toBe(200)

        expect((await send(undefined, { kind: 'idea', text: 'Ohne Adresse' })).status).toBe(429)
      })
    })

    it('refuses in the spec\'s order: Origin, key, rules, honeypot, limits', async () => {
      for (let sent = 0; sent < 3; sent++) await sendFrom('198.51.100.11', { kind: 'idea', text: 'Voll' })
      const broken = { kind: 'idea', text: '   ', [FEEDBACK_HONEYPOT]: 'x' }

      // A foreign Origin before the missing key.
      vi.stubEnv('FEEDBACK_KEY', '')
      expect(await errorOf(await send(undefined, broken, { 'origin': 'https://evil.example.net', 'x-forwarded-for': '198.51.100.11' }))).toEqual({ status: 403, code: 'foreign_origin' })
      // The missing key before the rules.
      expect(await errorOf(await sendFrom('198.51.100.11', broken))).toEqual({ status: 502, code: 'feedback_not_arrived' })
      vi.stubEnv('FEEDBACK_KEY', KEY)
      // The rules before the honeypot.
      expect(await errorOf(await sendFrom('198.51.100.11', broken))).toEqual({ status: 400, code: 'invalid_feedback' })
      // The honeypot before the limits: the address is used up, yet the bot hears it arrived.
      expect((await sendFrom('198.51.100.11', { kind: 'idea', text: 'Spam', [FEEDBACK_HONEYPOT]: 'x' })).status).toBe(200)
      // The limits before forwarding.
      expect(await errorOf(await sendFrom('198.51.100.11', { kind: 'idea', text: 'Echt' }))).toEqual({ status: 429, code: 'rate_limited' })
      expect(calls).toHaveLength(3)
    })
  })
})
