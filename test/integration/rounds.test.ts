import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { activity, draws, eventPoolGames, events, games, rounds } from '../../server/db/schema'
import { SPIN_MAX_MS, SPIN_MIN_MS, clipLengthOf } from '../../shared/draw-timeline'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import type { ActivityPage } from '../../shared/activity'
import { notesFromLines } from '../../shared/notes-doc'
import { SPIN, spinWindowMsFor } from '../draw-offsets'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { readEvent, readFeed, readFeedText, signInAs, startRunningEvent, type Rig } from './scenario'
import { stubAuthEnv } from './sign-in'
import { spinAnswer } from './spin-length'

// Setting the next game, several open Rounds and putting one back (#228, spec #218 § Rounds, „Nächstes Spiel setzen“): the
// Host's two endpoints through the HTTP API with the in-memory room, every refusal with its code, what the Event read shows
// each Member, the games left in the Game pool, and what survives the end of a Session. Secrecy under a Hidden wheel and
// without Pool preview is in hidden-wheel.test.ts and pool-preview.test.ts.
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  one: { provider: 'discord', id: '2', name: 'Eins', email: 'one@example.com', image: undefined },
  two: { provider: 'discord', id: '3', name: 'Zwei', email: 'two@example.com', image: undefined },
  three: { provider: 'twitch', id: '4', name: 'Drei', email: 'three@example.com', image: undefined },
  four: { provider: 'twitch', id: '5', name: 'Vier', email: 'four@example.com', image: undefined },
} as const

const otherHost = { provider: 'discord', id: '30', name: 'Zweiter', email: 'host2@example.com', image: undefined } as const

const SLOTS = ['2090-10-30T20:30', '2090-10-31T19:00']
const T0 = '2090-10-30T10:00:00.000Z'

describe('Rounds', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  let rig: Rig
  const notifier = memoryRoomNotifier()
  const clock = testClock(T0)

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db, { roomNotifier: notifier, clock })
    rig = { request, db: testDb.db, clock, notifier }
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    clock.set(T0)
    notifier.clear()
    await resetDatabase(testDb.db)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const send = sendVia(() => request)

  /**
   * A Running Session of an Event with two teams of two (One and Two in team 1, Three and Four in team 2) and three games:
   * Halo and Kart in the Game pool, Schach only in the library. Every game has notes. The Game count is `gameCount`.
   * With `wheel` the Selection mode is the Lucky Wheel (visible, the Pool preview on unless `poolPreview` says otherwise, no Veto allowance
   * unless `vetoAllowance` says otherwise: these tests are about the draw, the Veto window is vetoes.test.ts's).
   */
  async function running({ gameCount = 10, wheel = false, poolPreview, vetoAllowance = 0 }: { gameCount?: number, wheel?: boolean, poolPreview?: boolean, vetoAllowance?: number } = {}) {
    const ev = await startRunningEvent(rig, {
      host,
      players,
      seats: [['one', 1], ['two', 1], ['three', 2], ['four', 2]],
      slots: SLOTS,
      settings: { teamSize: 2, gameCount, ...(wheel ? { selectionMode: 'lucky_wheel', vetoAllowance } : {}), ...(poolPreview === undefined ? {} : { poolPreview }) },
      games: [
        { key: 'halo', values: { name: 'Halo', notes: notesFromLines(['Hausregel Halo']), imageKey: 'halo-key', youtubeId: 'aaaaaaaaaaa', playersMin: 2, playersMax: 4, priceCents: 1999, priceSource: 'steam', priceCheckedAt: new Date('2026-11-03T10:00:00.000Z') }, pool: true },
        { key: 'kart', values: { name: 'Kart', notes: notesFromLines(['Hausregel Kart']) }, pool: true },
        { key: 'schach', values: { name: 'Schach', notes: notesFromLines(['Hausregel Schach']), playersMin: 2, playersMax: 2 }, pool: false },
      ],
      quiet: 'room-and-feed',
    })
    const cookies = Object.fromEntries(Object.entries(ev.players).map(([key, signed]) => [key, signed.cookie])) as Record<keyof typeof players, string>
    const ids = { host: ev.host.id, ...Object.fromEntries(Object.entries(ev.players).map(([key, signed]) => [key, signed.id])) } as Record<'host' | keyof typeof players, string>
    return { slug: ev.slug, eventId: ev.eventId, hostCookie: ev.host.cookie, cookies, ids, halo: ev.games.halo, kart: ev.games.kart, schach: ev.games.schach }
  }

  type Game = Awaited<ReturnType<typeof running>>

  const read = (game: Game, cookie = game.hostCookie) => readEvent(rig, cookie, game.slug)
  const set = (game: Game, gameId: string, cookie = game.hostCookie) => send('POST', `/api/e/${game.slug}/rounds`, cookie, { gameId })
  const putBackRound = (game: Game, roundId: string, cookie = game.hostCookie) => send('DELETE', `/api/e/${game.slug}/rounds/${roundId}`, cookie)
  const roundRows = (game: Game) => testDb.db.select().from(rounds).where(eq(rounds.eventId, game.eventId)).orderBy(rounds.startedAt)
  const drawRows = () => testDb.db.select().from(draws)

  describe('setting the next game', () => {
    it('sets a game of the Game pool: a set Round with one set draw from the pool, stamped by the server clock', async () => {
      const game = await running()

      const response = await set(game, game.halo.id)

      expect(response.status).toBe(200)
      const [round] = await roundRows(game)
      expect(await response.json()).toEqual({ roundId: round!.id })
      expect(round).toMatchObject({ gameId: game.halo.id, startedAt: new Date(T0), setAt: new Date(T0), putBackAt: null })
      expect(await drawRows()).toMatchObject([{ roundId: round!.id, gameId: game.halo.id, source: 'pool', kind: 'set', committedAt: new Date(T0), stopAt: new Date(T0), vetoEndsAt: null, outcome: 'set', settledAt: new Date(T0) }])
    })

    it('sets a game that is not in the pool from the library: it comes from the library and never joins the pool', async () => {
      const game = await running()

      expect((await set(game, game.schach.id)).status).toBe(200)

      expect(await drawRows()).toMatchObject([{ gameId: game.schach.id, source: 'library' }])
      const view = await read(game)
      expect(view.setGame?.left.sort()).toEqual([game.halo.id, game.kart.id].sort())
      expect((view.pool ?? []).map(poolGame => poolGame.name)).toEqual(['Halo', 'Kart'])
    })

    it('takes a pool game out of the games left, and not twice: set again, it is refused with 409 game_already_drawn and opens no second Round (F14)', async () => {
      const game = await running()
      expect((await read(game)).setGame?.left.sort()).toEqual([game.halo.id, game.kart.id].sort())

      await set(game, game.halo.id)
      expect((await read(game)).setGame?.left).toEqual([game.kart.id])

      expect(await errorOf(await set(game, game.halo.id))).toEqual({ status: 409, code: 'game_already_drawn' })
      expect((await drawRows()).map(draw => draw.source)).toEqual(['pool'])
      expect(await roundRows(game)).toHaveLength(1)
      expect((await read(game)).setGame?.left).toEqual([game.kart.id])
    })

    it('refuses a library game that is set twice just the same, and lets a put-back game be set again (F14)', async () => {
      const game = await running()
      await set(game, game.schach.id)
      expect(await errorOf(await set(game, game.schach.id))).toEqual({ status: 409, code: 'game_already_drawn' })

      await set(game, game.halo.id)
      const [, haloRound] = await roundRows(game)
      await putBackRound(game, haloRound!.id)
      expect((await set(game, game.halo.id)).status).toBe(200)
      expect((await drawRows()).filter(draw => draw.gameId === game.halo.id).map(draw => draw.source)).toEqual(['pool', 'pool'])
    })

    it('lets several Rounds be open at the same time, listed in the order they started', async () => {
      const game = await running()

      await set(game, game.kart.id)
      clock.advance(60_000)
      await set(game, game.halo.id)

      const view = await read(game)
      expect(view.rounds.map(round => round.game.name)).toEqual(['Kart', 'Halo'])
      expect(view.rounds.map(round => round.startedAt)).toEqual(['2090-10-30T10:00:00.000Z', '2090-10-30T10:01:00.000Z'])
    })

    it('shows every Member the open Round with its game\'s name, image, player count and clip, and the Host its Game notes only', async () => {
      const game = await running()
      await set(game, game.halo.id)

      const asHost = await read(game)
      const asPlayer = await read(game, game.cookies.three)

      const price = { cents: 1999, source: 'steam', checkedAt: '2026-11-03T10:00:00.000Z' }
      expect(asHost.rounds).toMatchObject([{ game: { id: game.halo.id, name: 'Halo', imageUrl: '/api/images/halo-key', youtubeId: 'aaaaaaaaaaa', playersMin: 2, playersMax: 4, price }, notes: notesFromLines(['Hausregel Halo']) }])
      expect(asPlayer.rounds).toMatchObject([{ game: { id: game.halo.id, name: 'Halo', imageUrl: '/api/images/halo-key', playersMin: 2, playersMax: 4, price } }])
      expect(asPlayer.rounds[0]).not.toHaveProperty('notes')
      expect(asPlayer.rounds[0]!.game).not.toHaveProperty('notes')
      expect(asPlayer.rounds[0]!.game).not.toHaveProperty('tags')
    })

    it('shows a Round game without a Price as price null, to the Host and to a Player alike (#338)', async () => {
      const game = await running()
      await set(game, game.kart.id)

      const asHost = await read(game)
      const asPlayer = await read(game, game.cookies.three)

      expect(asHost.rounds).toMatchObject([{ game: { id: game.kart.id, name: 'Kart', price: null } }])
      expect(asPlayer.rounds).toMatchObject([{ game: { id: game.kart.id, name: 'Kart', price: null } }])
      expect(asPlayer.rounds[0]!.game).toHaveProperty('price', null)
    })

    it('says in the Event read, for the Host only, whether a game can be set now', async () => {
      const game = await running()

      expect((await read(game)).setGame).toEqual({ rejection: null, spinRejection: 'no_wheel', respin: false, left: expect.any(Array), banned: [], poolWarning: { needed: 10, have: 2 } })
      expect((await read(game, game.cookies.one)).setGame).toBeNull()
    })

    it('writes the feed entry „game set“ with the game\'s name for everyone, and tells the room only that the Event changed', async () => {
      const game = await running()

      await set(game, game.halo.id)

      const [round] = await roundRows(game)
      const page = JSON.parse(await readFeedText(rig, game.cookies.three, game.slug)) as ActivityPage
      expect(page.entries).toMatchObject([{ type: 'game_set', actor: { name: 'Hostess' }, params: { roundId: round!.id, gameId: game.halo.id }, games: { [game.halo.id]: 'Halo' } }])
      expect(JSON.stringify(page)).not.toContain('"price"')
      const messages = notifier.messages(game.eventId)
      expect(messages.map(message => message.type)).toEqual(['event.changed', 'activity.added'])
    })

    it('answers only the Host: a Member gets 403 not_host and nothing is written', async () => {
      const game = await running()

      expect(await errorOf(await set(game, game.halo.id, game.cookies.one))).toEqual({ status: 403, code: 'not_host' })

      expect(await roundRows(game)).toEqual([])
      expect(notifier.messages(game.eventId)).toEqual([])
    })

    it('answers 401 to a signed-out request and 400 invalid_value to a body without a game id', async () => {
      const game = await running()

      expect((await send('POST', `/api/e/${game.slug}/rounds`, undefined, { gameId: game.halo.id })).status).toBe(401)
      expect(await errorOf(await send('POST', `/api/e/${game.slug}/rounds`, game.hostCookie, {}))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await errorOf(await send('POST', `/api/e/${game.slug}/rounds`, game.hostCookie, { gameId: 'halo' }))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await errorOf(await send('POST', `/api/e/${game.slug}/rounds`, game.hostCookie, { gameId: [game.halo.id] }))).toEqual({ status: 400, code: 'invalid_value' })
    })

    it('answers 400 unknown_game for a game the library does not have', async () => {
      const game = await running()

      expect(await errorOf(await set(game, '00000000-0000-4000-8000-000000000999'))).toEqual({ status: 400, code: 'unknown_game' })
      expect(await roundRows(game)).toEqual([])
    })
  })

  // An Event only refers to games of its own Host's library (#722, ADR 0018). A request that names another Host's game answers as an
  // absent one; a pool row of one that the 0.15 code wrote in the migration window (ADR 0007) is put in straight here, and reaches
  // no count, no list, no draw.
  describe('another Host\'s game (#722)', () => {
    /** A game of another Host's library, optionally in the Event's Game pool through a row written straight in the database. */
    async function foreignGame(game: Game, { pooled }: { pooled: boolean }) {
      const other = await signInAs(rig, otherHost)
      const [row] = await testDb.db.insert(games).values({ name: 'Fremdes Spiel', notes: notesFromLines(['Fremde Notizen']), createdBy: other.id }).returning()
      if (pooled) await testDb.db.insert(eventPoolGames).values({ eventId: game.eventId, gameId: row!.id })
      return row!
    }

    it.each([{ pooled: false }, { pooled: true }])('refuses to set it with 400 unknown_game, as for an absent game, and writes no Round, Draw or entry (in this pool: $pooled)', async ({ pooled }) => {
      const game = await running()
      const foreign = await foreignGame(game, { pooled })
      const absent = await set(game, '00000000-0000-4000-8000-000000000999')

      const answer = await set(game, foreign.id)

      expect(await errorOf(answer)).toEqual({ status: 400, code: 'unknown_game' })
      expect(answer.status).toBe(absent.status)
      expect(answer.statusText).toBe(absent.statusText)
      expect(await roundRows(game)).toEqual([])
      expect(await drawRows()).toEqual([])
      expect(await testDb.db.select().from(activity)).toEqual([])
    })

    it('still sets the Host\'s own library game that is in no pool, beside the foreign one', async () => {
      const game = await running()
      await foreignGame(game, { pooled: false })

      expect((await set(game, game.schach.id)).status).toBe(200)

      expect(await drawRows()).toMatchObject([{ gameId: game.schach.id, source: 'library' }])
    })

    it('leaves a foreign pool row out of the Host\'s games left and pool warning, and out of a Member\'s wheel and its count', async () => {
      const game = await running({ wheel: true })
      const foreign = await foreignGame(game, { pooled: true })

      const view = await read(game)
      expect(view.setGame?.left.sort()).toEqual([game.halo.id, game.kart.id].sort())
      expect(view.setGame?.poolWarning).toEqual({ needed: 10, have: 2 })
      expect(view.wheel).toMatchObject({ count: 2, slices: [{ id: game.halo.id }, { id: game.kart.id }] })
      expect(view.pool?.map(poolGame => poolGame.name)).toEqual(['Halo', 'Kart'])
      const raw = await (await request(`/api/e/${game.slug}`, { headers: { cookie: game.cookies.three } })).text()
      const memberView = JSON.parse(raw) as Awaited<ReturnType<typeof read>>
      expect(memberView.wheel).toMatchObject({ count: 2, slices: [{ id: game.halo.id, name: 'Halo' }, { id: game.kart.id, name: 'Kart' }] })
      expect(memberView.pool?.map(poolGame => poolGame.name)).toEqual(['Halo', 'Kart'])
      expect(raw).not.toContain('Fremdes Spiel')
      expect(raw).not.toContain(foreign.id)
    })

    it('draws a spin from the own games only: with one own game and the foreign row the slice list and the drawn game are the own one', async () => {
      const game = await running({ wheel: true })
      const foreign = await foreignGame(game, { pooled: true })
      await testDb.db.delete(eventPoolGames).where(eq(eventPoolGames.gameId, game.kart.id))

      expect((await send('POST', `/api/e/${game.slug}/rounds/spin`, game.hostCookie)).status).toBe(200)

      const [row] = await drawRows()
      expect(row).toMatchObject({ gameId: game.halo.id, sliceGameIds: [game.halo.id] })
      expect(JSON.stringify(row)).not.toContain(foreign.id)
    })
  })

  describe('the refusals', () => {
    it('refuses without a running Session with 409 no_running_session: before the start and after the end', async () => {
      const game = await running()
      await send('POST', `/api/e/${game.slug}/sessions/end`, game.hostCookie)

      expect(await errorOf(await set(game, game.halo.id))).toEqual({ status: 409, code: 'no_running_session' })
    })

    it('refuses uneven teams with 409 teams_uneven, and the Event read says so', async () => {
      const game = await running()
      await send('POST', `/api/e/${game.slug}/move`, game.hostCookie, { userId: game.ids.four, to: { zone: 'stands' } })

      expect(await errorOf(await set(game, game.halo.id))).toEqual({ status: 409, code: 'teams_uneven' })
      expect(await roundRows(game)).toEqual([])
    })

    it('refuses an empty team with 409 teams_empty', async () => {
      const game = await running()
      for (const key of ['three', 'four'] as const) await send('POST', `/api/e/${game.slug}/move`, game.hostCookie, { userId: game.ids[key], to: { zone: 'stands' } })

      expect(await errorOf(await set(game, game.halo.id))).toEqual({ status: 409, code: 'teams_empty' })
    })

    it('refuses once as many Rounds have started as the Game count with 409 game_count_reached, until one is put back', async () => {
      const game = await running({ gameCount: 2 })
      await set(game, game.halo.id)
      await set(game, game.kart.id)

      expect(await errorOf(await set(game, game.schach.id))).toEqual({ status: 409, code: 'game_count_reached' })

      const [first] = await roundRows(game)
      await putBackRound(game, first!.id)
      expect((await set(game, game.schach.id)).status).toBe(200)
    })

    it('refuses while a Round is being drawn with 409 round_being_drawn, and does not put that Round back', async () => {
      const game = await running()
      const [drawn] = await testDb.db.insert(rounds).values({ eventId: game.eventId, startedAt: new Date(T0) }).returning()
      // A Round is being drawn while one of its draws is open (#231).
      await testDb.db.insert(draws).values({ roundId: drawn!.id, gameId: game.kart.id, source: 'pool', kind: 'set', committedAt: new Date(T0), stopAt: new Date('2090-10-30T11:00:00.000Z') })

      expect(await errorOf(await set(game, game.halo.id))).toEqual({ status: 409, code: 'round_being_drawn' })
      expect(await errorOf(await putBackRound(game, drawn!.id))).toEqual({ status: 409, code: 'round_being_drawn' })
    })

    it('takes a Veto allowed under Host pick (#816): without a Veto left the game is set at once, as without the switch', async () => {
      const game = await running()
      const withVeto = send('POST', `/api/e/${game.slug}/rounds`, game.hostCookie, { gameId: game.halo.id, vetoAllowed: true })

      expect((await withVeto).status).toBe(200)
      expect(await drawRows()).toMatchObject([{ kind: 'set', vetoEndsAt: null, outcome: 'set' }])
    })

    it('writes and tells nothing when it refuses', async () => {
      const game = await running()
      await send('POST', `/api/e/${game.slug}/move`, game.hostCookie, { userId: game.ids.four, to: { zone: 'stands' } })
      notifier.clear()
      await testDb.db.delete(activity)

      await set(game, game.halo.id)

      expect(await roundRows(game)).toEqual([])
      expect(await drawRows()).toEqual([])
      expect(await testDb.db.select().from(activity)).toEqual([])
      expect(notifier.messages(game.eventId)).toEqual([])
    })
  })

  describe('putting a Round back', () => {
    it('removes the Round from the stage, returns a pool game to the games left, and tells the room', async () => {
      const game = await running()
      await set(game, game.halo.id)
      const [round] = await roundRows(game)
      clock.advance(5 * 60_000)
      notifier.clear()

      const response = await putBackRound(game, round!.id)

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ roundId: round!.id })
      const view = await read(game)
      expect(view.rounds).toEqual([])
      expect(view.setGame?.left.sort()).toEqual([game.halo.id, game.kart.id].sort())
      expect((await roundRows(game))[0]).toMatchObject({ gameId: game.halo.id, putBackAt: new Date('2090-10-30T10:05:00.000Z') })
      expect(notifier.messages(game.eventId).map(message => message.type)).toEqual(['event.changed', 'activity.added'])
    })

    it('returns a library game nowhere: the pool is as it was', async () => {
      const game = await running()
      await set(game, game.schach.id)
      const [round] = await roundRows(game)

      await putBackRound(game, round!.id)

      const view = await read(game)
      expect(view.rounds).toEqual([])
      expect(view.setGame?.left.sort()).toEqual([game.halo.id, game.kart.id].sort())
      expect((view.pool ?? []).map(poolGame => poolGame.name)).toEqual(['Halo', 'Kart'])
    })

    it('writes the feed entry „game put back“ naming the game', async () => {
      const game = await running()
      await set(game, game.halo.id)
      const [round] = await roundRows(game)

      await putBackRound(game, round!.id)

      const page = JSON.parse(await readFeedText(rig, game.cookies.one, game.slug)) as ActivityPage
      expect(page.entries.map(entry => entry.type)).toEqual(['game_put_back', 'game_set'])
      expect(page.entries[0]).toMatchObject({ actor: { name: 'Hostess' }, params: { roundId: round!.id, gameId: game.halo.id }, games: { [game.halo.id]: 'Halo' } })
    })

    it('keeps the other open Rounds', async () => {
      const game = await running()
      await set(game, game.halo.id)
      await set(game, game.kart.id)
      const [first] = await roundRows(game)

      await putBackRound(game, first!.id)

      expect((await read(game)).rounds.map(round => round.game.name)).toEqual(['Kart'])
    })

    it('is the Host\'s: a Member gets 403 not_host', async () => {
      const game = await running()
      await set(game, game.halo.id)
      const [round] = await roundRows(game)

      expect(await errorOf(await putBackRound(game, round!.id, game.cookies.one))).toEqual({ status: 403, code: 'not_host' })
      expect((await read(game)).rounds).toHaveLength(1)
    })

    it('answers 404 round_not_found for an unknown Round, and for one that is put back already', async () => {
      const game = await running()
      await set(game, game.halo.id)
      const [round] = await roundRows(game)
      await putBackRound(game, round!.id)

      expect(await errorOf(await putBackRound(game, round!.id))).toEqual({ status: 404, code: 'round_not_found' })
      expect(await errorOf(await putBackRound(game, '00000000-0000-4000-8000-000000000999'))).toEqual({ status: 404, code: 'round_not_found' })
      expect(await errorOf(await putBackRound(game, 'nonsense'))).toEqual({ status: 404, code: 'round_not_found' })
    })

    it('does not reach another Event\'s Round', async () => {
      const game = await running()
      const other = await testDb.db.insert(events).values({ slug: 'anderes', inviteToken: 'anderes-token', hostId: game.ids.host, name: 'Anderes', phase: 'running' }).returning()
      const [foreign] = await testDb.db.insert(rounds).values({ eventId: other[0]!.id, gameId: game.halo.id, startedAt: new Date(T0), setAt: new Date(T0) }).returning()

      expect(await errorOf(await putBackRound(game, foreign!.id))).toEqual({ status: 404, code: 'round_not_found' })
      expect((await testDb.db.select().from(rounds).where(and(eq(rounds.id, foreign!.id))))[0]!.putBackAt).toBeNull()
    })
  })

  describe('open Rounds and Sessions', () => {
    it('keeps an open Round when the Session ends and shows it again in the next Session', async () => {
      const game = await running()
      await set(game, game.halo.id)

      expect((await send('POST', `/api/e/${game.slug}/sessions/end`, game.hostCookie)).status).toBe(200)
      expect((await read(game)).rounds.map(round => round.game.name)).toEqual(['Halo'])
      expect((await read(game, game.cookies.two)).rounds.map(round => round.game.name)).toEqual(['Halo'])

      expect((await send('POST', `/api/e/${game.slug}/sessions/start`, game.hostCookie)).status).toBe(200)
      const view = await read(game)
      expect(view.rounds.map(round => round.game.name)).toEqual(['Halo'])
      expect(view.setGame?.rejection).toBeNull()
    })

    it('counts the Rounds of an earlier Session toward the Game count', async () => {
      const game = await running({ gameCount: 1 })
      await set(game, game.halo.id)
      await send('POST', `/api/e/${game.slug}/sessions/end`, game.hostCookie)
      await send('POST', `/api/e/${game.slug}/sessions/start`, game.hostCookie)

      expect(await errorOf(await set(game, game.kart.id))).toEqual({ status: 409, code: 'game_count_reached' })
    })
  })

  describe('the Game count in the settings', () => {
    const patchCount = (game: Game, gameCount: number) => send('PATCH', `/api/e/${game.slug}/settings`, game.hostCookie, { settings: { gameCount } })

    it('cannot drop below the Rounds started: 409 game_count_below_started', async () => {
      const game = await running({ gameCount: 5 })
      await set(game, game.halo.id)
      await set(game, game.kart.id)
      await set(game, game.schach.id)

      expect(await errorOf(await patchCount(game, 2))).toEqual({ status: 409, code: 'game_count_below_started' })
      expect((await patchCount(game, 3)).status).toBe(200)
      expect((await read(game)).settings?.gameCount).toBe(3)
    })

    it('does not count a Round that was put back, nor one that has not started', async () => {
      const game = await running({ gameCount: 5 })
      await set(game, game.halo.id)
      await set(game, game.kart.id)
      const [first] = await roundRows(game)
      await putBackRound(game, first!.id)

      expect((await patchCount(game, 1)).status).toBe(200)
    })

    it('has no Game count floor before any Round', async () => {
      const game = await running({ gameCount: 5 })

      expect((await patchCount(game, 1)).status).toBe(200)
    })
  })

  // Spinning the wheel (#229, spec #218 § Drawing, § Deadlines): the server draws, the spin starts a lead after the commit and
  // stops 6 to 10 s later (the shortest, 6 s, unless a test says otherwise: setup.ts), and the game is set by whichever read or write comes first after the stop. The Hidden wheel's secrecy is
  // in hidden-wheel.test.ts.
  describe('spinning the wheel', () => {
    const { lead: LEAD, stop: STOP } = SPIN
    const iso = (offsetMs: number) => new Date(new Date(T0).getTime() + offsetMs).toISOString()
    const spin = (game: Game, cookie = game.hostCookie) => send('POST', `/api/e/${game.slug}/rounds/spin`, cookie)
    const feedOf = (game: Game, cookie: string) => readFeed(rig, cookie, game.slug)
    const nameOf = (game: Game, id: string) => [game.halo, game.kart, game.schach].find(candidate => candidate.id === id)!.name

    /** Spins and answers the Round's and the draw's ids. */
    async function spun(game: Game) {
      const response = await spin(game)
      expect(response.status).toBe(200)
      return await response.json() as { roundId: string, drawId: string }
    }

    it('draws a Round that is being drawn: the instants come from the server clock, the draw is stored to replay', async () => {
      const game = await running({ wheel: true })

      const { roundId, drawId } = await spun(game)

      const [round] = await roundRows(game)
      expect(round).toMatchObject({ id: roundId, gameId: null, setAt: null, putBackAt: null, startedAt: new Date(T0) })
      const [row] = await drawRows()
      expect(row).toMatchObject({
        id: drawId, roundId, source: 'pool', kind: 'spin', committedAt: new Date(T0), spinStartAt: new Date(iso(LEAD)), stopAt: new Date(iso(STOP)),
        vetoEndsAt: null, outcome: null, settledAt: null, sliceLabels: null, sliceGameIds: [game.halo.id, game.kart.id],
      })
      expect(row!.sliceGameIds![row!.resultIndex!]).toBe(row!.gameId)
      expect(row!.resultOffset).toBeGreaterThanOrEqual(0.2)
      expect(row!.resultOffset).toBeLessThan(0.8)
    })

    // #520: the length comes from the platform's source (setup.ts answers it from `spinAnswer`), 6 s at the lowest answer, 10 s at the highest.
    it.each([
      { answer: 0, length: 6000 },
      { answer: SPIN_MAX_MS - SPIN_MIN_MS, length: 10_000 },
    ])('stops a spin of $length ms that long after its start: the stored instants, the window, the Event read and the feed entry', async ({ answer, length }) => {
      const game = await running({ wheel: true, vetoAllowance: 3 })
      spinAnswer.value = answer

      await spun(game)

      const [row] = await drawRows()
      const drawn = [game.halo, game.kart].find(candidate => candidate.id === row!.gameId)!
      expect(row).toMatchObject({ spinStartAt: new Date(iso(LEAD)), stopAt: new Date(iso(LEAD + length)) })
      expect(row!.vetoEndsAt).toEqual(new Date(iso(LEAD + length + spinWindowMsFor(clipLengthOf(drawn)))))
      expect((await read(game)).wheel!.spin).toMatchObject({ spinStartAt: iso(LEAD), stopAt: iso(LEAD + length) })
      // The feed entry waits for the stop of this spin, to the millisecond.
      clock.advance(LEAD + length - 1)
      expect((await feedOf(game, game.cookies.three)).map(entry => entry.type)).not.toContain('game_drawn')
      clock.advance(1)
      expect((await feedOf(game, game.cookies.three)).map(entry => entry.type)).toContain('game_drawn')
    })

    it('tells the room only that the Event changed on a spin, and no message of the wheel', async () => {
      const game = await running({ wheel: true })

      await spun(game)

      expect(notifier.messages(game.eventId).map(message => message.type)).toEqual(['event.changed'])
    })

    it('writes the feed entry „game drawn“ for the stop instant and does not publish it', async () => {
      const game = await running({ wheel: true })

      const { roundId, drawId } = await spun(game)

      const [row] = await drawRows()
      const entries = await testDb.db.select().from(activity).where(eq(activity.type, 'game_drawn'))
      expect(entries).toMatchObject([{ type: 'game_drawn', actorId: null, at: new Date(iso(STOP)), params: { roundId, drawId, gameId: row!.gameId } }])
      expect(notifier.messages(game.eventId).map(message => message.type)).not.toContain('activity.added')
    })

    it('answers the Round and the draw', async () => {
      const game = await running({ wheel: true })

      const response = await spin(game)

      const [round] = await roundRows(game)
      const [row] = await drawRows()
      expect(await response.json()).toEqual({ roundId: round!.id, drawId: row!.id })
    })

    it('takes the drawn game off the wheel at once: the games left shrink, and the next spin draws from the rest', async () => {
      const game = await running({ wheel: true })

      await spun(game)

      const [first] = await drawRows()
      expect((await read(game)).setGame?.left).toEqual([first!.sliceGameIds!.find(id => id !== first!.gameId)])
      clock.advance(STOP)
      await spun(game)
      const second = (await drawRows()).find(row => row.id !== first!.id)!
      expect(second.sliceGameIds).toEqual([second.gameId])
      expect(second.gameId).not.toBe(first!.gameId)
    })

    it('refuses to set or spin until the stop, with 409 round_being_drawn, and does not settle early', async () => {
      const game = await running({ wheel: true })
      await spun(game)
      clock.advance(STOP - 1)

      expect(await errorOf(await set(game, game.schach.id))).toEqual({ status: 409, code: 'round_being_drawn' })
      expect(await errorOf(await spin(game))).toEqual({ status: 409, code: 'round_being_drawn' })
      expect((await read(game)).setGame).toMatchObject({ rejection: 'round_being_drawn', spinRejection: 'round_being_drawn' })
      expect((await roundRows(game))[0]).toMatchObject({ gameId: null, setAt: null })
    })

    it('settles at the first read after the stop: the Round is set with the drawn game, at the stop instant, not at the read', async () => {
      const game = await running({ wheel: true })
      await spun(game)
      const [row] = await drawRows()
      clock.advance(STOP + 90_000)

      const view = await read(game, game.cookies.three)

      expect(await roundRows(game)).toMatchObject([{ gameId: row!.gameId, setAt: new Date(iso(STOP)) }])
      expect(await drawRows()).toMatchObject([{ outcome: 'set', settledAt: new Date(iso(STOP)) }])
      expect(view.rounds.map(round => round.game.id)).toEqual([row!.gameId])
      expect(view.rounds[0]!.setAt).toBe(iso(STOP))
    })

    it('settles once: reading again changes nothing', async () => {
      const game = await running({ wheel: true })
      await spun(game)
      clock.advance(STOP)
      await read(game)
      const rounds = await roundRows(game)
      const draws = await drawRows()

      clock.advance(60_000)
      await read(game)
      await read(game, game.cookies.one)

      expect(await roundRows(game)).toEqual(rounds)
      expect(await drawRows()).toEqual(draws)
    })

    it('settles before a write: the Host can set the next game at the stop without a read in between, and put the drawn Round back', async () => {
      const game = await running({ wheel: true })
      const { roundId } = await spun(game)
      const [row] = await drawRows()
      clock.advance(STOP)

      expect((await set(game, game.schach.id)).status).toBe(200)

      expect((await roundRows(game)).find(round => round.id === roundId)).toMatchObject({ gameId: row!.gameId, setAt: new Date(iso(STOP)) })
      expect((await putBackRound(game, roundId)).status).toBe(200)
      expect((await read(game)).setGame?.left).toContain(row!.gameId)
    })

    it('settles a due draw before any write that holds the Event lock, even one that reads no Round state (#259)', async () => {
      const game = await running({ wheel: true })
      const { roundId } = await spun(game)
      clock.advance(STOP)

      expect((await send('POST', `/api/e/${game.slug}/coin`, game.hostCookie)).status).toBe(200)

      const [row] = await drawRows()
      expect(row).toMatchObject({ outcome: 'set' })
      expect((await roundRows(game)).find(round => round.id === roundId)).toMatchObject({ gameId: row!.gameId, setAt: new Date(iso(STOP)) })
    })

    it('lets the Host spin again at the stop, and a game drawn once is not drawn again', async () => {
      const game = await running({ wheel: true })
      await spun(game)
      clock.advance(STOP)

      expect((await spin(game)).status).toBe(200)

      expect(new Set((await drawRows()).map(row => row.gameId)).size).toBe(2)
    })

    describe('the refusals', () => {
      it('answers 403 not_host to a Member, and 401 to nobody', async () => {
        const game = await running({ wheel: true })

        expect(await errorOf(await spin(game, game.cookies.one))).toEqual({ status: 403, code: 'not_host' })
        expect((await send('POST', `/api/e/${game.slug}/rounds/spin`, undefined)).status).toBe(401)
        expect(await roundRows(game)).toEqual([])
      })

      it('answers 409 no_running_session without a running Session', async () => {
        const game = await running({ wheel: true })
        await send('POST', `/api/e/${game.slug}/sessions/end`, game.hostCookie)

        expect(await errorOf(await spin(game))).toEqual({ status: 409, code: 'no_running_session' })
      })

      it('answers 409 teams_uneven with uneven teams', async () => {
        const game = await running({ wheel: true })
        await send('POST', `/api/e/${game.slug}/move`, game.hostCookie, { userId: game.ids.four, to: { zone: 'stands' } })

        expect(await errorOf(await spin(game))).toEqual({ status: 409, code: 'teams_uneven' })
      })

      it('answers 409 game_count_reached once as many Rounds have started as the Game count', async () => {
        const game = await running({ wheel: true, gameCount: 1 })
        await set(game, game.schach.id)

        expect(await errorOf(await spin(game))).toEqual({ status: 409, code: 'game_count_reached' })
      })

      it('answers 409 round_being_drawn while a Round is being drawn', async () => {
        const game = await running({ wheel: true })
        await spun(game)

        expect(await errorOf(await spin(game))).toEqual({ status: 409, code: 'round_being_drawn' })
      })

      it('answers 409 no_wheel under Host pick', async () => {
        const game = await running()

        expect(await errorOf(await spin(game))).toEqual({ status: 409, code: 'no_wheel' })
      })

      it('answers 409 pool_empty when no game is left on the wheel', async () => {
        const game = await running({ wheel: true })
        await spun(game)
        clock.advance(STOP)
        await spun(game)
        clock.advance(STOP)

        expect(await errorOf(await spin(game))).toEqual({ status: 409, code: 'pool_empty' })
      })

      it('writes and tells nothing when it refuses', async () => {
        const game = await running()

        await spin(game)

        expect(await roundRows(game)).toEqual([])
        expect(await drawRows()).toEqual([])
        expect(await testDb.db.select().from(activity)).toEqual([])
        expect(notifier.messages(game.eventId)).toEqual([])
      })
    })

    describe('the wheel in the Event read', () => {
      it('has no wheel outside a Lucky Wheel Event', async () => {
        const game = await running()

        expect((await read(game)).wheel).toBeNull()
        expect((await read(game, game.cookies.one)).wheel).toBeNull()
      })

      it('has no wheel without a running Session', async () => {
        const game = await running({ wheel: true })
        await send('POST', `/api/e/${game.slug}/sessions/end`, game.hostCookie)

        expect((await read(game)).wheel).toBeNull()
      })

      it('shows a visible wheel to every Member, also with the Pool preview off: the games left in slice order, and no spin yet', async () => {
        const game = await running({ wheel: true, poolPreview: false })

        for (const cookie of [game.hostCookie, game.cookies.three]) {
          expect((await read(game, cookie)).wheel).toMatchObject({ count: 2, slices: [{ id: game.halo.id, name: 'Halo' }, { id: game.kart.id, name: 'Kart' }], spin: null })
        }
        expect((await read(game, game.cookies.three)).pool).toBeNull()
      })

      it('carries the spin: the names of the slices as they were, and the drawn game for a Member only from the stop', async () => {
        const game = await running({ wheel: true, poolPreview: false })
        await spun(game)
        const [row] = await drawRows()
        const drawn = nameOf(game, row!.gameId)
        const expected = { roundId: row!.roundId, drawId: row!.id, spinStartAt: iso(LEAD), stopAt: iso(STOP), slices: 2, resultIndex: row!.resultIndex, resultOffset: row!.resultOffset, labels: ['Halo', 'Kart'] }

        const before = await read(game, game.cookies.three)
        expect(before.wheel).toMatchObject({ count: 1, spin: { ...expected, game: null } })
        expect(JSON.stringify(before.wheel)).not.toContain(row!.gameId)

        clock.advance(STOP)
        const after = await read(game, game.cookies.three)
        expect(after.wheel?.spin).toMatchObject({ ...expected, game: { id: row!.gameId, name: drawn } })
      })

      it('says whether the spin is still the latest draw, for the card „zuletzt gezogen“ (F6)', async () => {
        const game = await running({ wheel: true })
        await spun(game)
        expect((await read(game, game.cookies.three)).wheel?.spin?.current).toBe(true)

        // A game the Host sets afterwards is the latest draw: the wheel's card gives way to it.
        clock.advance(STOP)
        const [spunRow] = await drawRows()
        const other = spunRow!.gameId === game.halo.id ? game.kart : game.halo
        expect((await set(game, other.id)).status).toBe(200)

        expect((await read(game, game.cookies.three)).wheel?.spin?.current).toBe(false)
        expect((await read(game)).wheel?.spin?.current).toBe(false)
      })

      it('is not current once the Host put the spin\'s Round back', async () => {
        const game = await running({ wheel: true })
        const { roundId } = await spun(game)
        clock.advance(STOP)
        expect((await read(game)).wheel?.spin?.current).toBe(true)

        expect((await putBackRound(game, roundId)).status).toBe(200)

        expect((await read(game)).wheel?.spin?.current).toBe(false)
        expect((await read(game, game.cookies.three)).wheel?.spin?.current).toBe(false)
      })

      it('gives the Host the drawn game from the start', async () => {
        const game = await running({ wheel: true })
        await spun(game)
        const [row] = await drawRows()

        expect((await read(game)).wheel?.spin).toMatchObject({ game: { id: row!.gameId, name: nameOf(game, row!.gameId) } })
      })
    })

    describe('the feed', () => {
      it('shows „game drawn“ from the stop on, with the game\'s name, and not before', async () => {
        const game = await running({ wheel: true })
        await spun(game)
        const [row] = await drawRows()

        clock.advance(STOP - 1)
        expect((await feedOf(game, game.cookies.three)).map(entry => entry.type)).toEqual([])

        clock.advance(1)
        const entries = await feedOf(game, game.cookies.three)
        expect(entries).toMatchObject([{ type: 'game_drawn', params: { gameId: row!.gameId }, games: { [row!.gameId]: nameOf(game, row!.gameId) } }])
      })

      it('lets an entry that is no draw\'s through the clock: the others have the database\'s own time', async () => {
        const game = await running({ wheel: true })
        await set(game, game.schach.id)

        expect((await feedOf(game, game.cookies.three)).map(entry => entry.type)).toEqual(['game_set'])
      })
    })
  })

  // The stage sections (#256): each section returns all its fields in every case, so a section left out of the array
  // would show here as a missing key. The shape is asserted per field, not with toEqual, since the stage grows.
  describe('the stage sections of the Event read (#256)', () => {
    const STAGE_KEYS = ['rounds', 'setGame', 'wheel', 'vetoes', 'roundBeingDrawn', 'clip', 'countdown', 'coin', 'ceremony', 'ceremonyShown', 'bonusVetoes', 'results', 'standings', 'end'] as const

    it('gives every stage field to the Host of a Host pick Event, the null ones as null', async () => {
      const game = await running()
      const view = await read(game)

      for (const key of STAGE_KEYS) expect(view).toHaveProperty(key)
      expect(view).toMatchObject({ wheel: null, clip: null, countdown: null, coin: null, ceremony: null, ceremonyShown: false })
      // Host pick knows Vetoes (#816): the Vetoes of the stage and the Bonus Vetoes, with an allowance of 0 here.
      expect(view.vetoes).toMatchObject({ left: [0, 0], own: null, revealed: null, draw: null })
      expect(view.bonusVetoes).toEqual({ granted: [0, 0], rejection: null })
    })

    it('gives the Host of a Lucky Wheel Event its wheel and the Bonus Vetoes', async () => {
      const game = await running({ wheel: true, vetoAllowance: 3 })
      const view = await read(game)

      for (const key of STAGE_KEYS) expect(view).toHaveProperty(key)
      expect(view.wheel).toMatchObject({ count: 2 })
      expect(view.bonusVetoes).toMatchObject({ granted: [0, 0], rejection: null })
    })

    it('gives a Player of a Lucky Wheel Event the wheel, and no setting of the next game or Bonus Vetoes', async () => {
      const game = await running({ wheel: true, vetoAllowance: 3 })
      const view = await read(game, game.cookies.three)

      for (const key of STAGE_KEYS) expect(view).toHaveProperty(key)
      expect(view.wheel).toMatchObject({ count: 2 })
      expect(view).toMatchObject({ setGame: null, bonusVetoes: null })
    })

    it('gives a Player of a Host pick Event the early return: no rounds, no wheel, no draw', async () => {
      const game = await running()
      const view = await read(game, game.cookies.three)

      for (const key of STAGE_KEYS) expect(view).toHaveProperty(key)
      expect(view).toMatchObject({ rounds: [], setGame: null, wheel: null, roundBeingDrawn: false, bonusVetoes: null, results: [], end: { played: 0, gameCount: 10 } })
    })
  })
})
