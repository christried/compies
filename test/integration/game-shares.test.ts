import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { gameShareGames, gameShares } from '../../server/db/schema'
import type { GameView } from '../../shared/game'
import type { GameShareSummary } from '../../shared/game-share'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { setAllowlist, signIn, stubAuthEnv } from './sign-in'

// The Game share, the owner's side (#715, spec #1042 stories 14 to 25): made from some or all of the Host's own games that are not Archived, listed for its
// owner only, with the number of games it offers now and its link, and ended by deleting it.

const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const member = { provider: 'discord', id: '2', name: 'Gast', email: 'member@example.com', image: undefined } as const
const otherHost = { provider: 'discord', id: '3', name: 'Zweiter', email: 'host2@example.com', image: undefined } as const
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'

describe('Game shares, the owner\'s side (#715)', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  const send = sendVia(() => request)

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db)
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    setAllowlist({ hosts: 'discord:1,discord:3' })
    await resetDatabase(testDb.db)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const cookieOf = async (profile: Parameters<typeof signIn>[1]) => (await signIn(testDb.db, profile)).cookie

  async function game(cookie: string, name: string): Promise<GameView> {
    const response = await send('POST', '/api/games', cookie, { name })
    expect(response.status).toBe(200)
    return await response.json() as GameView
  }

  async function archive(cookie: string, id: string, archived = true) {
    expect((await send('PUT', `/api/games/${id}/archived`, cookie, { archived })).status).toBe(200)
  }

  async function make(cookie: string, gameIds: string[]): Promise<GameShareSummary> {
    const response = await send('POST', '/api/game-shares', cookie, { gameIds })
    expect(response.status).toBe(200)
    return await response.json() as GameShareSummary
  }

  async function listOf(cookie: string): Promise<GameShareSummary[]> {
    const response = await send('GET', '/api/game-shares', cookie)
    expect(response.status).toBe(200)
    return await response.json() as GameShareSummary[]
  }

  const rowCounts = async () => ({ shares: (await testDb.db.select().from(gameShares)).length, games: (await testDb.db.select().from(gameShareGames)).length })

  describe('making one', () => {
    it('makes a share of some games and answers its link and its count', async () => {
      const owner = await cookieOf(host)
      const [a, b] = [await game(owner, 'Mario Kart'), await game(owner, 'Tetris'), await game(owner, 'Wii Sports')]

      const share = await make(owner, [a!.id, b!.id])

      expect(share.count).toBe(2)
      expect(share.token).toMatch(/^[A-Za-z0-9]{16}$/)
      expect(share.url).toMatch(new RegExp(`^https?://[^/]+/bibliothek/teilen/${share.token}$`))
      const rows = await testDb.db.select().from(gameShareGames)
      expect(rows.map(row => row.gameId).sort()).toEqual([a!.id, b!.id].sort())
    })

    it('makes a share of every game, and a game added later is not in it', async () => {
      const owner = await cookieOf(host)
      const all = [await game(owner, 'Mario Kart'), await game(owner, 'Tetris')]

      const share = await make(owner, all.map(each => each.id))
      await game(owner, 'Später')

      expect(share.count).toBe(2)
      expect((await listOf(owner))[0]).toMatchObject({ id: share.id, count: 2 })
    })

    it('gives every share its own token, and a Host may have several', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')

      const first = await make(owner, [a.id])
      const second = await make(owner, [a.id])

      expect(first.token).not.toBe(second.token)
      expect((await listOf(owner)).map(share => share.id)).toEqual([first.id, second.id])
    })

    it.each([
      ['no list', undefined],
      ['an empty list', []],
      ['a text that is no uuid', ['abc']],
      ['an id twice', [UNKNOWN_ID, UNKNOWN_ID]],
    ])('refuses %s and writes nothing', async (_what, gameIds) => {
      const owner = await cookieOf(host)
      const response = await send('POST', '/api/game-shares', owner, gameIds === undefined ? {} : { gameIds })

      expect(await errorOf(response)).toEqual({ status: 400, code: 'invalid_share_games' })
      expect(await rowCounts()).toEqual({ shares: 0, games: 0 })
    })

    it('takes only the Host\'s own games that are not Archived: another Host\'s, an Archived and an unknown id are refused, and nothing is written', async () => {
      const owner = await cookieOf(host)
      const other = await cookieOf(otherHost)
      const own = await game(owner, 'Mario Kart')
      const archived = await game(owner, 'Alt')
      await archive(owner, archived.id)
      const foreign = await game(other, 'Fremd')

      for (const stranger of [foreign.id, archived.id, UNKNOWN_ID]) {
        const response = await send('POST', '/api/game-shares', owner, { gameIds: [own.id, stranger] })
        expect(await errorOf(response), stranger).toEqual({ status: 400, code: 'invalid_share_games' })
      }
      expect(await rowCounts()).toEqual({ shares: 0, games: 0 })
    })
  })

  describe('the list', () => {
    it('is empty without a share', async () => {
      expect(await listOf(await cookieOf(host))).toEqual([])
    })

    it('lists the owner\'s shares for the owner and for nobody else', async () => {
      const owner = await cookieOf(host)
      const other = await cookieOf(otherHost)
      const share = await make(owner, [(await game(owner, 'Mario Kart')).id])
      const theirs = await make(other, [(await game(other, 'Fremd')).id])

      expect(await listOf(owner)).toEqual([share])
      expect(await listOf(other)).toEqual([theirs])
    })

    it('counts the games a share offers now: an Archived one drops out and comes back when restored', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const b = await game(owner, 'Tetris')
      await make(owner, [a.id, b.id])

      await archive(owner, a.id)
      expect((await listOf(owner))[0]!.count).toBe(1)

      await archive(owner, a.id, false)
      expect((await listOf(owner))[0]!.count).toBe(2)
    })
  })

  describe('ending one', () => {
    it('deletes it with its games, and the others stay', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const ended = await make(owner, [a.id])
      const kept = await make(owner, [a.id])

      const response = await send('DELETE', `/api/game-shares/${ended.token}`, owner)

      expect(response.status).toBe(204)
      expect(await listOf(owner)).toEqual([kept])
      expect(await rowCounts()).toEqual({ shares: 1, games: 1 })
    })

    it('answers another Host\'s share as an unknown one and leaves it', async () => {
      const owner = await cookieOf(host)
      const other = await cookieOf(otherHost)
      const share = await make(owner, [(await game(owner, 'Mario Kart')).id])

      const foreign = await send('DELETE', `/api/game-shares/${share.token}`, other)
      const unknown = await send('DELETE', '/api/game-shares/AbCdEfGhIjKlMnOp', other)
      const malformed = await send('DELETE', `/api/game-shares/${share.token}x`, owner)

      expect(foreign.status).toBe(404)
      expect(await foreign.text()).toEqual(await unknown.text())
      expect(malformed.status).toBe(404)
      expect(await listOf(owner)).toEqual([share])
    })
  })

  describe('a User without the Host permission', () => {
    it.each([['a Member', member], ['nobody signed in', null]] as const)('is refused for %s, as a missing route', async (_who, profile) => {
      const owner = await cookieOf(host)
      const share = await make(owner, [(await game(owner, 'Mario Kart')).id])
      const cookie = profile ? await cookieOf(profile) : undefined

      expect((await send('GET', '/api/game-shares', cookie)).status).toBe(404)
      expect((await send('POST', '/api/game-shares', cookie, { gameIds: [UNKNOWN_ID] })).status).toBe(404)
      expect((await send('DELETE', `/api/game-shares/${share.token}`, cookie)).status).toBe(404)
      expect(await rowCounts()).toEqual({ shares: 1, games: 1 })
    })
  })
})
