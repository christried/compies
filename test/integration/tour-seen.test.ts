import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { users } from '../../server/db/schema'
import { DEMO_TOUR_VERSION, HOST_TOUR_VERSION, TOUR_VERSION } from '../../shared/tour'
import { createTestApp, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { signIn, stubAuthEnv } from './sign-in'

// The Tour version a User last saw lives on the User, so every device agrees (#646, spec #622): one route raises it and
// never lowers it, one sets it back to 0 for the Profil row.
describe('the Tour version a User has seen', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db)
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    await resetDatabase(testDb.db)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const kitty = { provider: 'discord', id: '1', name: 'Kitty', email: 'kitty@example.com', image: undefined } as const
  const dom = { provider: 'discord', id: '2', name: 'Dom', email: 'dom@example.com', image: undefined } as const

  function post(path: string, cookie: string, body: unknown) {
    return request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    })
  }

  const markSeen = (cookie: string, version: unknown) => post('/api/me/tour-seen', cookie, { version })
  const reset = (cookie: string) => post('/api/me/tour-reset', cookie, {})
  const markHostSeen = (cookie: string, version: unknown) => post('/api/me/tour-seen', cookie, { version, tour: 'host' })
  const resetHost = (cookie: string) => post('/api/me/tour-reset', cookie, { tour: 'host' })
  const markDemoSeen = (cookie: string, version: unknown) => post('/api/me/tour-seen', cookie, { version, tour: 'demo' })
  const resetDemo = (cookie: string) => post('/api/me/tour-reset', cookie, { tour: 'demo' })

  async function meOf(cookie: string) {
    const { user } = await (await request('/api/me', { headers: { cookie } })).json()
    return user
  }

  async function tourSeenOf(cookie: string) {
    return (await meOf(cookie)).tourSeen
  }

  async function hostTourSeenOf(cookie: string) {
    return (await meOf(cookie)).hostTourSeen
  }

  async function demoSeenOf(cookie: string) {
    return (await meOf(cookie)).demoSeen
  }

  async function rowOf(email: string) {
    const [row] = await testDb.db.select().from(users).where(eq(users.email, email))
    return row!
  }

  it('starts a new User at 0, so they get the Tour', async () => {
    const { cookie } = await signIn(testDb.db, kitty)

    expect(await tourSeenOf(cookie)).toBe(0)
  })

  it('stores the Tour version a User has seen', async () => {
    const { cookie } = await signIn(testDb.db, kitty)

    const response = await markSeen(cookie, 1)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ tourSeen: 1, hostTourSeen: 0, demoSeen: 0 })
    expect(await tourSeenOf(cookie)).toBe(1)
    expect((await rowOf(kitty.email)).tourSeen).toBe(1)
  })

  it('never lowers the number, which a newer deployment can have stored', async () => {
    const { cookie } = await signIn(testDb.db, kitty)
    await testDb.db.update(users).set({ tourSeen: 5 })

    const response = await markSeen(cookie, 1)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ tourSeen: 5, hostTourSeen: 0, demoSeen: 0 })
    expect((await rowOf(kitty.email)).tourSeen).toBe(5)
  })

  it('touches only the signed-in User', async () => {
    const first = await signIn(testDb.db, kitty)
    const second = await signIn(testDb.db, dom)

    await markSeen(first.cookie, 1)
    expect(await tourSeenOf(second.cookie)).toBe(0)

    await testDb.db.update(users).set({ tourSeen: 1 }).where(eq(users.email, dom.email))
    await reset(first.cookie)
    expect(await tourSeenOf(first.cookie)).toBe(0)
    expect(await tourSeenOf(second.cookie)).toBe(1)
  })

  it('sets the number back to 0, and a second reset is fine', async () => {
    const { cookie } = await signIn(testDb.db, kitty)
    await markSeen(cookie, 1)

    const response = await reset(cookie)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ tourSeen: 0, hostTourSeen: 0, demoSeen: 0 })
    expect(await tourSeenOf(cookie)).toBe(0)

    const again = await reset(cookie)
    expect(again.status).toBe(200)
    expect(await again.json()).toEqual({ tourSeen: 0, hostTourSeen: 0, demoSeen: 0 })
  })

  it('refuses a version that is no whole number from 1 up to the current Tour', async () => {
    const { cookie } = await signIn(testDb.db, kitty)

    for (const version of [0, -1, 1.5, '1', null, true, [], {}, undefined, TOUR_VERSION + 1, 2 ** 31]) {
      expect((await markSeen(cookie, version)).status, String(version)).toBe(400)
    }
    expect((await post('/api/me/tour-seen', cookie, {})).status).toBe(400)
    expect((await rowOf(kitty.email)).tourSeen).toBe(0)
  })

  it('requires sign-in', async () => {
    expect((await markSeen('', 1)).status).toBe(401)
    expect((await reset('')).status).toBe(401)
    expect((await markHostSeen('', 1)).status).toBe(401)
    expect((await resetHost('')).status).toBe(401)
  })

  // The Host tour (#462): its own number beside the Members' Tour's, written by the same two routes when the body names `tour: 'host'`.
  describe('the Host tour\'s number', () => {
    it('starts a new User at 0, so every Host gets it once', async () => {
      const { cookie } = await signIn(testDb.db, kitty)

      expect(await hostTourSeenOf(cookie)).toBe(0)
    })

    it('is stored and read, and leaves the Members\' Tour\'s number alone', async () => {
      const { cookie } = await signIn(testDb.db, kitty)

      const response = await markHostSeen(cookie, HOST_TOUR_VERSION)

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ tourSeen: 0, hostTourSeen: HOST_TOUR_VERSION, demoSeen: 0 })
      expect(await hostTourSeenOf(cookie)).toBe(HOST_TOUR_VERSION)
      expect(await tourSeenOf(cookie)).toBe(0)
      expect((await rowOf(kitty.email)).hostTourSeen).toBe(HOST_TOUR_VERSION)
    })

    it('stays where it is when the Members\' Tour is seen, and the Members\' Tour without a kind keeps meaning the Members\' (brief decision 3)', async () => {
      const { cookie } = await signIn(testDb.db, kitty)

      await markSeen(cookie, TOUR_VERSION)
      expect(await hostTourSeenOf(cookie)).toBe(0)

      expect((await post('/api/me/tour-seen', cookie, { version: TOUR_VERSION, tour: 'member' })).status).toBe(200)
      expect(await hostTourSeenOf(cookie)).toBe(0)
      expect(await tourSeenOf(cookie)).toBe(TOUR_VERSION)
    })

    it('never lowers the number', async () => {
      const { cookie } = await signIn(testDb.db, kitty)
      await testDb.db.update(users).set({ hostTourSeen: 5 })

      const response = await markHostSeen(cookie, 1)

      expect(await response.json()).toEqual({ tourSeen: 0, hostTourSeen: 5, demoSeen: 0 })
    })

    it('is set back to 0 by its own reset, which leaves the Members\' Tour seen, and the plain reset leaves it seen', async () => {
      const { cookie } = await signIn(testDb.db, kitty)
      await markSeen(cookie, TOUR_VERSION)
      await markHostSeen(cookie, HOST_TOUR_VERSION)

      const response = await resetHost(cookie)
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ tourSeen: TOUR_VERSION, hostTourSeen: 0, demoSeen: 0 })
      expect(await tourSeenOf(cookie)).toBe(TOUR_VERSION)
      expect(await hostTourSeenOf(cookie)).toBe(0)

      await markHostSeen(cookie, HOST_TOUR_VERSION)
      expect(await (await reset(cookie)).json()).toEqual({ tourSeen: 0, hostTourSeen: HOST_TOUR_VERSION, demoSeen: 0 })
      expect(await hostTourSeenOf(cookie)).toBe(HOST_TOUR_VERSION)
    })

    it('touches only the signed-in User', async () => {
      const first = await signIn(testDb.db, kitty)
      const second = await signIn(testDb.db, dom)
      await testDb.db.update(users).set({ hostTourSeen: 1 }).where(eq(users.email, dom.email))

      await markHostSeen(first.cookie, 1)
      await resetHost(first.cookie)

      expect(await hostTourSeenOf(second.cookie)).toBe(1)
    })

    it('refuses a version that is no whole number from 1 up to the current Host tour', async () => {
      const { cookie } = await signIn(testDb.db, kitty)

      for (const version of [0, -1, 1.5, '1', null, undefined, HOST_TOUR_VERSION + 1]) {
        expect((await markHostSeen(cookie, version)).status, String(version)).toBe(400)
      }
      expect((await rowOf(kitty.email)).hostTourSeen).toBe(0)
    })

    it('refuses a Tour that is no kind, on both routes', async () => {
      const { cookie } = await signIn(testDb.db, kitty)
      await markSeen(cookie, TOUR_VERSION)

      for (const tour of ['admin', 'Host', '', null, 1, true, [], {}]) {
        expect((await post('/api/me/tour-seen', cookie, { version: 1, tour })).status, JSON.stringify(tour)).toBe(400)
        expect((await post('/api/me/tour-reset', cookie, { tour })).status, JSON.stringify(tour)).toBe(400)
      }
      expect(await tourSeenOf(cookie)).toBe(TOUR_VERSION)
      expect(await hostTourSeenOf(cookie)).toBe(0)
    })
  })
  // The second chapter, the demo (#1098, spec #1095 § The offer): its own „seen“ beside the two Tours', written by the same two routes when the body
  // names `tour: 'demo'`. The first chapter's number is never touched: nobody sees the first chapter again because a second exists.
  describe('the demo chapter\'s number', () => {
    it('starts a new User at 0, so every Member gets the offer once', async () => {
      const { cookie } = await signIn(testDb.db, kitty)

      expect(await demoSeenOf(cookie)).toBe(0)
    })

    it('is stored and read, and leaves both Tours\' numbers alone', async () => {
      const { cookie } = await signIn(testDb.db, kitty)
      await markSeen(cookie, TOUR_VERSION)

      const response = await markDemoSeen(cookie, DEMO_TOUR_VERSION)

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ tourSeen: TOUR_VERSION, hostTourSeen: 0, demoSeen: DEMO_TOUR_VERSION })
      expect(await demoSeenOf(cookie)).toBe(DEMO_TOUR_VERSION)
      expect(await tourSeenOf(cookie)).toBe(TOUR_VERSION)
      expect(await hostTourSeenOf(cookie)).toBe(0)
      expect((await rowOf(kitty.email)).demoSeen).toBe(DEMO_TOUR_VERSION)
    })

    it('stays at 0 when the first chapter is seen or set back', async () => {
      const { cookie } = await signIn(testDb.db, kitty)

      await markSeen(cookie, TOUR_VERSION)
      await markHostSeen(cookie, HOST_TOUR_VERSION)
      await reset(cookie)

      expect(await demoSeenOf(cookie)).toBe(0)
    })

    it('never lowers the number', async () => {
      const { cookie } = await signIn(testDb.db, kitty)
      await testDb.db.update(users).set({ demoSeen: 5 })

      expect(await (await markDemoSeen(cookie, 1)).json()).toEqual({ tourSeen: 0, hostTourSeen: 0, demoSeen: 5 })
    })

    it('is set back to 0 by its own reset, which leaves the first chapter seen', async () => {
      const { cookie } = await signIn(testDb.db, kitty)
      await markSeen(cookie, TOUR_VERSION)
      await markDemoSeen(cookie, DEMO_TOUR_VERSION)

      const response = await resetDemo(cookie)

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ tourSeen: TOUR_VERSION, hostTourSeen: 0, demoSeen: 0 })
      expect(await tourSeenOf(cookie)).toBe(TOUR_VERSION)
    })

    it('touches only the signed-in User', async () => {
      const first = await signIn(testDb.db, kitty)
      const second = await signIn(testDb.db, dom)

      await markDemoSeen(first.cookie, DEMO_TOUR_VERSION)

      expect(await demoSeenOf(second.cookie)).toBe(0)
    })

    it('refuses a version that is no whole number from 1 up to the current chapter', async () => {
      const { cookie } = await signIn(testDb.db, kitty)

      for (const version of [0, -1, 1.5, '1', null, undefined, DEMO_TOUR_VERSION + 1]) {
        expect((await markDemoSeen(cookie, version)).status, String(version)).toBe(400)
      }
      expect((await rowOf(kitty.email)).demoSeen).toBe(0)
    })

    it('requires sign-in', async () => {
      expect((await markDemoSeen('', 1)).status).toBe(401)
      expect((await resetDemo('')).status).toBe(401)
    })
  })
})
