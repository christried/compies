import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { eventPoolGames, events } from '../../server/db/schema'
import type { CreatedEvent, EventView } from '../../shared/event'
import type { GameView } from '../../shared/game'
import { notesFromLines } from '../../shared/notes-doc'
import { createTestApp, type TestRequest } from './app'
import { TEST_SETTINGS } from './fixtures'
import { createTestDb, resetDatabase } from './harness'
import { setAllowlist, signIn, stubAuthEnv } from './sign-in'

// The Game pool of an Event (#146, ADR 0014, #286): the list under `pool`, created with the Event, read back by the Host in full,
// by every other Member as picture and name only while the Pool preview is on (#148, #224, #225), and otherwise they learn
// nothing about it (#222). The pool only ever holds games of the Event's Host's library (#722, ADR 0018): another Host's game is
// refused as an absent one, and a row of one that the 0.15 code wrote in the migration window reaches no list.

const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const member = { provider: 'discord', id: '2', name: 'Gast', email: 'member@example.com', image: undefined } as const
const otherHost = { provider: 'discord', id: '3', name: 'Zweiter', email: 'host2@example.com', image: undefined } as const

describe('the pool of an Event (#146, #286)', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  let hostCookie: string
  let otherCookie: string

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db)
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    setAllowlist({ hosts: 'discord:1,discord:3', admins: 'discord:9' })
    await resetDatabase(testDb.db)
    hostCookie = (await signIn(testDb.db, host)).cookie
    otherCookie = (await signIn(testDb.db, otherHost)).cookie
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  async function newGame(name: string, extra: Record<string, unknown> = {}, cookie = hostCookie) {
    const response = await request('/api/games', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name, ...extra }),
    })
    expect(response.status).toBe(200)
    return await response.json() as GameView
  }

  function create(body: Record<string, unknown>) {
    return request('/api/e', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': hostCookie },
      body: JSON.stringify({ name: 'Freitags-Zocken', dateMode: 'poll', sessions: 1, slots: ['2090-10-30T20:30'], settings: TEST_SETTINGS, ...body }),
    })
  }

  async function createdEvent(body: Record<string, unknown>) {
    const response = await create(body)
    expect(response.status).toBe(200)
    return await response.json() as CreatedEvent
  }

  async function read(cookie: string, slug: string) {
    const response = await request(`/api/e/${slug}`, { headers: { cookie } })
    expect(response.status).toBe(200)
    return await response.json() as EventView
  }

  /** A pool row the 0.15 code could write in the migration window: a game of another Host in this Event's pool, put there straight in the database. */
  async function poolForeign(slug: string, gameId: string) {
    const [row] = await testDb.db.select().from(events).where(eq(events.slug, slug))
    await testDb.db.insert(eventPoolGames).values({ eventId: row!.id, gameId })
  }

  /** Joins the Member by the invite of a created Event. */
  async function joined(inviteUrl: string) {
    const { cookie } = await signIn(testDb.db, member)
    const invite = new URL(inviteUrl).pathname.slice('/e/'.length)
    expect((await request(`/api/invite/${invite}`, { method: 'POST', headers: { cookie } })).status).toBe(200)
    return cookie
  }

  async function poolRows() {
    return testDb.db.select().from(eventPoolGames)
  }

  describe('POST /api/e', () => {
    it('stores the Game pool with the Event', async () => {
      const kart = await newGame('Mario Kart')
      const pong = await newGame('Pong')

      const { slug } = await createdEvent({ pool: [kart.id, pong.id] })

      const [row] = await testDb.db.select().from(events).where(eq(events.slug, slug))
      const rows = (await poolRows()).map(({ eventId, gameId }) => ({ eventId, gameId }))
      expect(rows).toHaveLength(2)
      expect(rows).toEqual(expect.arrayContaining([
        { eventId: row!.id, gameId: kart.id },
        { eventId: row!.id, gameId: pong.id },
      ]))
    })

    it('allows an empty Game pool, and no pool at all', async () => {
      await createdEvent({ pool: [] })
      await createdEvent({})

      expect(await poolRows()).toEqual([])
      expect(await testDb.db.select().from(events)).toHaveLength(2)
    })

    it('refuses a game that is not in the library with unknown_game and creates no Event', async () => {
      const kart = await newGame('Mario Kart')

      const response = await create({ pool: [kart.id, '00000000-0000-4000-8000-000000000000'] })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('unknown_game')
      expect(await testDb.db.select().from(events)).toEqual([])
      expect(await poolRows()).toEqual([])
    })

    it('takes two of the Host\'s own games, beside the refusals of another Host\'s game (#722)', async () => {
      const kart = await newGame('Mario Kart')
      const pong = await newGame('Pong')

      const { slug } = await createdEvent({ pool: [kart.id, pong.id] })

      expect((await read(hostCookie, slug)).pool!.map(game => game.id).sort()).toEqual([kart.id, pong.id].sort())
    })

    it.each([
      { label: 'alone', order: (_own: string, foreign: string) => [foreign] },
      { label: 'after an own game', order: (own: string, foreign: string) => [own, foreign] },
      { label: 'before an own game', order: (own: string, foreign: string) => [foreign, own] },
    ])('refuses another Host\'s game $label with unknown_game, creates no Event and writes no pool row (#722)', async ({ order }) => {
      const own = await newGame('Mario Kart')
      const foreign = await newGame('Fremdes Spiel', {}, otherCookie)

      const response = await create({ pool: order(own.id, foreign.id) })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('unknown_game')
      expect(await testDb.db.select().from(events)).toEqual([])
      expect(await poolRows()).toEqual([])
    })

    it('answers another Host\'s game exactly as an absent one: nobody can probe another library (#722)', async () => {
      const foreign = await newGame('Fremdes Spiel', {}, otherCookie)

      const foreignAnswer = await create({ pool: [foreign.id] })
      const absentAnswer = await create({ pool: ['00000000-0000-4000-8000-000000000000'] })

      expect(foreignAnswer.status).toBe(absentAnswer.status)
      expect(foreignAnswer.statusText).toBe(absentAnswer.statusText)
      expect(await foreignAnswer.text()).toBe(await absentAnswer.text())
    })

    it('refuses a malformed Game pool with invalid_pools and creates no Event', async () => {
      const kart = await newGame('Mario Kart')

      for (const pool of ['main', { main: [kart.id] }, ['nope'], [kart.id, kart.id], [42]]) {
        const response = await create({ pool })
        expect(response.status).toBe(400)
        expect(response.statusText).toBe('invalid_pools')
      }
      expect(await testDb.db.select().from(events)).toEqual([])
    })

    it('refuses the old shape, a `pools` key of any value, with invalid_pools and creates no Event (#286)', async () => {
      const kart = await newGame('Mario Kart')

      for (const pools of [{ main: [kart.id] }, { main: [] }, [kart.id], 'main', null]) {
        const response = await create({ pools })
        expect(response.status).toBe(400)
        expect(response.statusText).toBe('invalid_pools')
      }
      const both = await create({ pool: [kart.id], pools: { main: [kart.id] } })
      expect(both.status).toBe(400)
      expect(both.statusText).toBe('invalid_pools')
      expect(await testDb.db.select().from(events)).toEqual([])
      expect(await poolRows()).toEqual([])
    })
  })

  describe('GET /api/e/:slug', () => {
    it('gives the Host the Game pool in full, as a list sorted by name', async () => {
      const zebra = await newGame('Zebra Rennen')
      const alpha = await newGame('alpha Quest', { playersMin: 2, playersMax: 4, suitabilities: ['teams'] })
      const beta = await newGame('Beta Bowl', { youtubeId: undefined })
      const { slug } = await createdEvent({ pool: [zebra.id, beta.id, alpha.id] })

      const view = await read(hostCookie, slug)

      expect(view.pool).toEqual([
        { id: alpha.id, name: 'alpha Quest', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: ['teams'], notes: null, price: null, storeUrl: null, archived: false },
        { id: beta.id, name: 'Beta Bowl', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: null, playersMax: null, suitabilities: [], notes: null, price: null, storeUrl: null, archived: false },
        { id: zebra.id, name: 'Zebra Rennen', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: null, playersMax: null, suitabilities: [], notes: null, price: null, storeUrl: null, archived: false },
      ])
    })

    it('gives the Host and a joined Member the Price of each pool game as the library has it, and a Member only the face keys (#338, #444)', async () => {
      const kart = await newGame('Mario Kart', { price: { cents: 1999, source: 'steam' } })
      const tetris = await newGame('Tetris', { price: { cents: null, source: 'free_to_play' } })
      const { slug, inviteUrl } = await createdEvent({ pool: [kart.id, tetris.id] })
      const { cookie } = await signIn(testDb.db, member)
      const invite = new URL(inviteUrl).pathname.slice('/e/'.length)
      expect((await request(`/api/invite/${invite}`, { method: 'POST', headers: { cookie } })).status).toBe(200)

      const hostPool = (await read(hostCookie, slug)).pool!
      const memberPool = (await read(cookie, slug)).pool!

      expect(kart.price).toMatchObject({ cents: 1999, source: 'steam' })
      expect(tetris.price).toMatchObject({ cents: null, source: 'free_to_play' })
      for (const game of [kart, tetris]) {
        expect(hostPool.find(item => item.id === game.id)).toMatchObject({ price: game.price })
        expect(memberPool.find(item => item.id === game.id)).toMatchObject({ price: game.price })
      }
      for (const face of memberPool) expect(Object.keys(face).sort()).toEqual(['id', 'imageUrl', 'name', 'playersMax', 'playersMin', 'price', 'storeUrl', 'suitabilities', 'youtubeId'])
    })

    it('gives a Member who may see the pool only the picture, name, players, Suitabilities and Price of each game, even when it has notes (#224, #444)', async () => {
      const kart = await newGame('Mario Kart', { notes: notesFromLines(['Settings: 3 Runden', 'Warmup: Lobby']), playersMin: 2, playersMax: 4, suitabilities: ['teams'] })
      const pong = await newGame('Pong')
      const { slug, inviteUrl } = await createdEvent({ pool: [kart.id, pong.id] })
      const { cookie } = await signIn(testDb.db, member)
      const invite = new URL(inviteUrl).pathname.slice('/e/'.length)
      expect((await request(`/api/invite/${invite}`, { method: 'POST', headers: { cookie } })).status).toBe(200)

      const pool = (await read(cookie, slug)).pool!

      expect(pool).toEqual([
        { id: kart.id, name: 'Mario Kart', imageUrl: null, youtubeId: null, price: null, storeUrl: null, playersMin: 2, playersMax: 4, suitabilities: ['teams'] },
        { id: pong.id, name: 'Pong', imageUrl: null, youtubeId: null, price: null, storeUrl: null, playersMin: null, playersMax: null, suitabilities: [] },
      ])
    })

    it('gives the Host every field of a pool game, the notes too (#224)', async () => {
      const kart = await newGame('Mario Kart', { notes: notesFromLines(['Settings: 3 Runden']), playersMin: 2, playersMax: 4 })
      const { slug } = await createdEvent({ pool: [kart.id] })

      expect((await read(hostCookie, slug)).pool!).toEqual([
        { id: kart.id, name: 'Mario Kart', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], notes: notesFromLines(['Settings: 3 Runden']), price: null, storeUrl: null, archived: false },
      ])
    })

    it('gives the Host an empty Game pool for an Event without a pool', async () => {
      const { slug } = await createdEvent({})

      expect((await read(hostCookie, slug)).pool).toEqual([])
    })

    describe('a pool row of another Host\'s game, written in the migration window (#722, ADR 0007)', () => {
      /** An Event of the Host with the games named and one of the other Host's put into its pool straight in the database, and a Member who joined. */
      async function withForeignRow(ownNames: string[]) {
        const own = await Promise.all(ownNames.map(name => newGame(name)))
        const foreign = await newGame('Fremdes Spiel', {}, otherCookie)
        const { slug, inviteUrl } = await createdEvent({ pool: own.map(game => game.id) })
        await poolForeign(slug, foreign.id)
        return { slug, own, foreign, memberCookie: await joined(inviteUrl) }
      }

      async function rawRead(cookie: string, slug: string) {
        const response = await request(`/api/e/${slug}`, { headers: { cookie } })
        expect(response.status).toBe(200)
        return await response.text()
      }

      it.each([
        { label: 'one own game and the foreign one', names: ['Mario Kart'] },
        { label: 'two own games and the foreign one', names: ['Zebra Rennen', 'alpha Quest'] },
      ])('shows the Host and a Member the own games only, sorted by name, for $label', async ({ names }) => {
        const { slug, own, foreign, memberCookie } = await withForeignRow(names)
        const expected = [...own].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())).map(game => game.id)

        for (const cookie of [hostCookie, memberCookie]) {
          const raw = await rawRead(cookie, slug)
          expect((JSON.parse(raw) as EventView).pool!.map(game => game.id)).toEqual(expected)
          expect(raw).not.toContain('Fremdes Spiel')
          expect(raw).not.toContain(foreign.id)
        }
      })

      it('shows the Host and a Member an empty list when the foreign row is the whole pool', async () => {
        const { slug, foreign, memberCookie } = await withForeignRow([])

        for (const cookie of [hostCookie, memberCookie]) {
          const raw = await rawRead(cookie, slug)
          expect((JSON.parse(raw) as EventView).pool).toEqual([])
          expect(raw).not.toContain('Fremdes Spiel')
          expect(raw).not.toContain(foreign.id)
        }
      })
    })

    it('gives every other Member nothing about the pools under a Hidden wheel, no count and not a trace of the games (the full test is hidden-wheel.test.ts, #148, #222)', async () => {
      const secret = await newGame('Geheimes Spiel')
      const other = await newGame('Anderes Spiel')
      const settings = { ...TEST_SETTINGS, selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 3 }
      const { slug, inviteUrl } = await createdEvent({ settings, pool: [secret.id, other.id] })
      const { cookie } = await signIn(testDb.db, member)
      const invite = new URL(inviteUrl).pathname.slice('/e/'.length)
      expect((await request(`/api/invite/${invite}`, { method: 'POST', headers: { cookie } })).status).toBe(200)

      const response = await request(`/api/e/${slug}`, { headers: { cookie } })
      const raw = await response.text()
      const view = JSON.parse(raw) as EventView

      expect(view.pool).toBeNull()
      expect(raw).not.toContain('Geheimes Spiel')
      expect(raw).not.toContain('Anderes Spiel')
      expect(raw).not.toContain(secret.id)
      expect(raw).not.toContain(other.id)
    })
  })
})
