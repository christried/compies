import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { draws, eventPoolGames, events, games as gamesTable, rounds } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import type { ActivityEntry } from '../../shared/activity'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { hostEndsSession, hostEntersResult, hostFinishes, hostPutsBack, hostSets, readEvent, readFeed, startRunningEvent, type Rig, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// The platform's random source with an override the tests set: otherwise it is the real one.
const source = vi.hoisted(() => ({ override: null as ((n: number) => number) | null }))
vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>()
  const randomInt = ((...args: unknown[]) => (source.override && args.length === 1 ? source.override(args[0] as number) : (real.randomInt as (...a: unknown[]) => unknown)(...args))) as typeof real.randomInt
  return { ...real, default: { ...real, randomInt }, randomInt }
})

// Playing the picks of Pick & Ban (#1070, spec #1066 § Playing), through the HTTP API with the in-memory room and a test clock: the waiting picks
// played to the Finish in the Host's order with no Veto window, a put-back, „Herausnehmen“ and the place it frees, a lowered and a raised Game count,
// a direct set, an Archived waiting pick, „Letztes Spiel“ after a Tie by the Glücksrad and without a game left, the live pool warning, and every refusal.
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  a1: { provider: 'discord', id: '2', name: 'Anna', email: 'a1@example.com', image: undefined },
  b1: { provider: 'twitch', id: '3', name: 'Bea', email: 'b1@example.com', image: undefined },
} as const
const T0 = '2090-10-30T10:00:00.000Z'
const SECOND = 1000
const MINUTE = 60 * SECOND
const LINEAR_2 = { preset: 'linear', values: [1, 0] } as const
const settings = { teamCount: 2, teamSize: 1, pointsTable: LINEAR_2, gameCount: 3, selectionMode: 'pick_ban', turnSeconds: 45 } as const
const seats = [['a1', 1], ['b1', 2]] as const
const POOL = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'] as const
type GameKey = (typeof POOL)[number] | 'Library'
const games = [...POOL.map(name => ({ key: name, values: { name, clipLength: 20 }, pool: true })), { key: 'Library' as const, values: { name: 'Library' }, pool: false }]
const ONE_WINS = [{ team: 1, place: 1 }, { team: 2, place: 2 }]
const TWO_WINS = [{ team: 1, place: 2 }, { team: 2, place: 1 }]

describe('playing the picks of Pick & Ban (#1070)', () => {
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
    source.override = null
    await resetDatabase(testDb.db)
  })
  afterEach(() => vi.unstubAllEnvs())

  const send = sendVia(() => request)
  type Ev = Awaited<ReturnType<typeof startRunningEvent<keyof typeof players, GameKey>>>

  const running = (overrides: Record<string, unknown> = {}, pool: readonly GameKey[] = POOL) => startRunningEvent(rig, {
    host, players, seats, settings: { ...settings, ...overrides }, games: games.filter(game => game.key === 'Library' || pool.includes(game.key)), sessions: 2, quiet: 'room-and-feed',
  })

  const pass = (ms: number) => clock.set(new Date(clock.now().getTime() + ms))
  const id = (ev: Ev, ...keys: GameKey[]) => keys.map(key => ev.games[key].id)
  const read = (ev: Ev, viewer: Signed = ev.host) => readEvent(rig, viewer.cookie, ev.slug)
  const pickBan = async (ev: Ev, viewer: Signed = ev.host) => (await read(ev, viewer)).pickBan!
  /** A whole Pick turn in which each Party picks a game; the second pick reveals it. */
  async function picks(ev: Ev, a: GameKey, b: GameKey) {
    const response = await send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind: 'pick' })
    expect(response.status, await response.clone().text()).toBe(200)
    const { turnId } = await response.json() as { turnId: string }
    pass(SECOND)
    for (const [player, game] of [[ev.players.a1, a], [ev.players.b1, b]] as const) {
      expect((await send('POST', `/api/e/${ev.slug}/turns/${turnId}/choice`, player.cookie, { gameId: ev.games[game].id })).status).toBe(200)
    }
    pass(MINUTE)
  }
  const takeOut = (ev: Ev, game: GameKey | string, by: Signed = ev.host) => send('DELETE', `/api/e/${ev.slug}/waiting-picks/${game in ev.games ? ev.games[game as GameKey].id : game}`, by.cookie)
  const set = (ev: Ev, game: GameKey) => send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games[game].id })
  const lastGame = (ev: Ev) => send('POST', `/api/e/${ev.slug}/last-game`, ev.host.cookie)
  const spin = (ev: Ev) => send('POST', `/api/e/${ev.slug}/rounds/spin`, ev.host.cookie)
  const drawOf = async (roundId: string) => (await testDb.db.select().from(draws).where(eq(draws.roundId, roundId)))[0]!
  /** Plays a game to its Result; answers the Round. */
  async function play(ev: Ev, game: GameKey, places = ONE_WINS) {
    const roundId = await hostSets(rig, ev, ev.games[game].id)
    pass(MINUTE)
    await hostEntersResult(rig, ev, roundId, places)
    return roundId
  }
  /** Three games to a Tie on place 1: one each, then the third one shared. */
  async function tied(ev: Ev) {
    await picks(ev, 'Alpha', 'Bravo')
    await play(ev, 'Alpha', ONE_WINS)
    await play(ev, 'Bravo', TWO_WINS)
    await picks(ev, 'Charlie', 'Charlie')
    await play(ev, 'Charlie', [{ team: 1, place: 1 }, { team: 2, place: 1 }])
  }

  describe('a waiting pick the Host plays', () => {
    it('opens a Round whose Draw is set at once, with its Clip and no Veto window, in the order the Host chooses, to the Finish', async () => {
      const ev = await running()
      await picks(ev, 'Alpha', 'Bravo')
      await picks(ev, 'Charlie', 'Delta')
      // Two Pick turns brought four picks for three places: the second one's draw took one of its two.
      const waiting = (await pickBan(ev)).waiting.map(pick => pick.gameId)
      expect(waiting).toHaveLength(3)

      // The Host plays them last first.
      for (const gameId of [...waiting].reverse()) {
        const roundId = (await (await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId })).json() as { roundId: string }).roundId
        const draw = await drawOf(roundId)
        expect(draw).toMatchObject({ gameId, kind: 'set', source: 'pool', outcome: 'set', vetoEndsAt: null, vetoSeconds: null })
        expect((await read(ev, ev.players.a1)).clip).toMatchObject({ drawId: draw.id, game: { id: gameId } })
        expect((await read(ev, ev.players.a1)).vetoes).toBeNull()
        pass(MINUTE)
        await hostEntersResult(rig, ev, roundId, ONE_WINS)
      }

      expect(await pickBan(ev)).toMatchObject({ waiting: [], places: 0, started: 3 })
      expect((await read(ev)).end).toMatchObject({ complete: true, tie: null })
      await hostFinishes(rig, ev, { outcome: 'winner', winners: [1] })
    })

    it('a Veto allowed with it is refused: the mode knows none', async () => {
      const ev = await running()
      await picks(ev, 'Alpha', 'Bravo')

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.Alpha.id, vetoAllowed: true }))).toEqual({ status: 409, code: 'no_vetoes' })
    })

    it('waits again when its Round is put back', async () => {
      const ev = await running()
      await picks(ev, 'Alpha', 'Bravo')
      const roundId = await hostSets(rig, ev, ev.games.Alpha.id)
      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Bravo.id }], places: 1, started: 1 })

      await hostPutsBack(rig, ev, roundId)
      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Bravo.id }], places: 1, started: 0 })
    })

    it('set directly, an open game takes a place and makes no pick; put back, it is open again', async () => {
      const ev = await running()
      await picks(ev, 'Alpha', 'Bravo')
      const roundId = await hostSets(rig, ev, ev.games.Echo.id)

      expect(await pickBan(ev)).toMatchObject({ open: id(ev, 'Charlie', 'Delta', 'Foxtrot'), waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Bravo.id }], places: 0, started: 1 })
      await hostPutsBack(rig, ev, roundId)
      expect(await pickBan(ev)).toMatchObject({ open: id(ev, 'Charlie', 'Delta', 'Echo', 'Foxtrot'), waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Bravo.id }], places: 1 })
    })

    it('after a direct set or a lowered Game count every waiting pick stays on offer until the Game count is reached', async () => {
      const ev = await running()
      await picks(ev, 'Alpha', 'Bravo')
      await picks(ev, 'Charlie', 'Charlie')
      // A library game set directly takes a place: three picks wait for two games.
      const library = await hostSets(rig, ev, ev.games.Library.id)
      pass(MINUTE)
      await hostEntersResult(rig, ev, library, ONE_WINS)
      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Bravo.id }, { gameId: ev.games.Charlie.id }], places: 0, started: 1 })

      // The Host lowers the Game count to two: one game is left, and every pick is still on offer.
      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: { gameCount: 2 } })).status).toBe(200)
      expect((await pickBan(ev)).waiting).toHaveLength(3)
      expect((await read(ev)).setGame).toMatchObject({ rejection: null })
      await play(ev, 'Charlie')

      // The Game count is reached: the picks left over are never played.
      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Bravo.id }], places: 0 })
      expect(await errorOf(await set(ev, 'Alpha'))).toEqual({ status: 409, code: 'game_count_reached' })
    })

    it('a raised Game count frees places for further Pick turns', async () => {
      const ev = await running({ gameCount: 2 })
      await picks(ev, 'Alpha', 'Bravo')
      expect((await pickBan(ev)).start).toEqual({ ban: 'places_full', pick: 'places_full' })

      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: { gameCount: 4 } })).status).toBe(200)
      expect(await pickBan(ev)).toMatchObject({ places: 2, start: { ban: null, pick: null } })
      await picks(ev, 'Charlie', 'Delta')
      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Bravo.id }, { gameId: ev.games.Charlie.id }, { gameId: ev.games.Delta.id }], places: 0 })
    })

    it('an Archived waiting pick no longer waits, cannot be played or taken out, and waits again once restored', async () => {
      const ev = await running()
      await picks(ev, 'Alpha', 'Bravo')
      await testDb.db.update(gamesTable).set({ archivedAt: clock.now() }).where(eq(gamesTable.id, ev.games.Alpha.id))

      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Bravo.id }], places: 2 })
      expect(await errorOf(await set(ev, 'Alpha'))).toEqual({ status: 400, code: 'unknown_game' })
      expect(await errorOf(await takeOut(ev, 'Alpha'))).toEqual({ status: 409, code: 'not_waiting' })

      await testDb.db.update(gamesTable).set({ archivedAt: null }).where(eq(gamesTable.id, ev.games.Alpha.id))
      expect((await pickBan(ev)).waiting.map(pick => pick.gameId)).toEqual(id(ev, 'Alpha', 'Bravo'))
    })
  })

  describe('„Herausnehmen“', () => {
    it('takes the game out of the Game pool, frees its place for a new Pick turn, and the feed names the Host', async () => {
      const ev = await running({ gameCount: 2 })
      await picks(ev, 'Alpha', 'Bravo')
      notifier.clear()

      const response = await takeOut(ev, 'Alpha')
      expect(response.status, await response.clone().text()).toBe(200)
      expect(await response.json()).toEqual({ gameId: ev.games.Alpha.id })

      expect(await pickBan(ev)).toMatchObject({ open: id(ev, 'Charlie', 'Delta', 'Echo', 'Foxtrot'), waiting: [{ gameId: ev.games.Bravo.id }], places: 1, start: { pick: null } })
      expect(await testDb.db.select().from(eventPoolGames).where(and(eq(eventPoolGames.eventId, ev.eventId), eq(eventPoolGames.gameId, ev.games.Alpha.id)))).toEqual([])
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(['event.changed', 'activity.added'])
      const [entry] = (await readFeed(rig, ev.players.b1.cookie, ev.slug)).filter(row => row.type === 'pick_taken_out') as Extract<ActivityEntry, { type: 'pick_taken_out' }>[]
      expect(entry).toMatchObject({ actor: { id: ev.host.id, name: 'Hostess' }, params: { gameId: ev.games.Alpha.id }, games: { [ev.games.Alpha.id]: 'Alpha' } })

      // The freed place takes a new pick.
      await picks(ev, 'Charlie', 'Charlie')
      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Bravo.id }, { gameId: ev.games.Charlie.id }], places: 0 })
    })

    it('is refused for anyone but the Host, while a turn runs, for a game that does not wait, and in another mode', async () => {
      const ev = await running()
      await picks(ev, 'Alpha', 'Bravo')

      expect(await errorOf(await takeOut(ev, 'Alpha', ev.players.a1))).toEqual({ status: 403, code: 'not_host' })
      for (const game of ['Charlie', 'Library', 'kein-spiel'] as const) expect(await errorOf(await takeOut(ev, game)), game).toEqual({ status: 409, code: 'not_waiting' })
      const roundId = await hostSets(rig, ev, ev.games.Bravo.id)
      expect(await errorOf(await takeOut(ev, 'Bravo'))).toEqual({ status: 409, code: 'not_waiting' })
      await hostPutsBack(rig, ev, roundId)

      expect((await send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind: 'ban' })).status).toBe(200)
      expect(await errorOf(await takeOut(ev, 'Alpha'))).toEqual({ status: 409, code: 'turn_running' })
      expect((await pickBan(ev)).waiting).toHaveLength(2)

      const other = await running({ selectionMode: 'admin_pick', turnSeconds: null })
      expect(await errorOf(await send('DELETE', `/api/e/${other.slug}/waiting-picks/${other.games.Alpha.id}`, other.host.cookie))).toEqual({ status: 409, code: 'no_pick_ban' })
    })
  })

  describe('„Letztes Spiel“ after a Tie', () => {
    it('raises the Game count and spins the Glücksrad over the open and the waiting games; the drawn game starts with its Clip and no Veto window', async () => {
      const ev = await running()
      // Three picks wait; a library game set directly takes a place, so one of them is left over when the Tie stands.
      await picks(ev, 'Alpha', 'Bravo')
      await picks(ev, 'Charlie', 'Charlie')
      await play(ev, 'Library', ONE_WINS)
      await play(ev, 'Alpha', TWO_WINS)
      await play(ev, 'Bravo', [{ team: 1, place: 1 }, { team: 2, place: 1 }])
      expect(await pickBan(ev)).toMatchObject({ open: id(ev, 'Delta', 'Echo', 'Foxtrot'), waiting: [{ gameId: ev.games.Charlie.id }] })
      expect((await read(ev)).end).toMatchObject({ complete: true, tie: [1, 2] })
      expect(await errorOf(await spin(ev))).toEqual({ status: 409, code: 'game_count_reached' })
      source.override = n => n - 1

      const response = await lastGame(ev)
      expect(response.status, await response.clone().text()).toBe(200)
      const added = await response.json() as { gameCount: number, spin: { roundId: string, drawId: string } }
      expect(added.gameCount).toBe(4)

      const draw = await drawOf(added.spin.roundId)
      expect(draw).toMatchObject({ kind: 'spin', source: 'pool', vetoEndsAt: null, vetoSeconds: null })
      expect([...draw.sliceGameIds!].sort()).toEqual(id(ev, 'Charlie', 'Delta', 'Echo', 'Foxtrot').sort())
      expect((await testDb.db.select().from(events).where(eq(events.id, ev.eventId)))[0]!.lastGameAt).toEqual(clock.now())

      const during = await pickBan(ev, ev.players.a1)
      expect(during).toMatchObject({ tieGame: true, tieSpin: { drawId: added.spin.drawId, slices: draw.sliceGameIds, resultIndex: draw.resultIndex, stopAt: draw.stopAt.toISOString() } })
      expect((await pickBan(ev)).start).toEqual({ ban: 'tie_game_pending', pick: 'tie_game_pending' })

      // At the stop the game is set, its Clip plays and nobody can veto it.
      clock.set(draw.stopAt)
      const stopped = await read(ev, ev.players.a1)
      expect(stopped.rounds).toMatchObject([{ id: added.spin.roundId, game: { id: draw.gameId } }])
      expect(stopped.vetoes).toBeNull()
      pass(2 * SECOND)
      expect((await read(ev, ev.players.a1)).clip).toMatchObject({ drawId: added.spin.drawId })

      // Its Result ends the Tie's game.
      pass(MINUTE)
      await hostEntersResult(rig, ev, added.spin.roundId, ONE_WINS)
      expect(await pickBan(ev)).toMatchObject({ tieGame: false, tieSpin: null })
      expect((await read(ev)).end).toMatchObject({ complete: true, tie: null })
    })

    it('put back, the Tie\'s game is still to be played: no turn starts, the Host spins again or sets a game', async () => {
      const ev = await running()
      await tied(ev)
      const { spin: first } = await (await lastGame(ev)).json() as { spin: { roundId: string } }
      clock.set((await drawOf(first.roundId)).stopAt)
      pass(SECOND)
      expect(await errorOf(await spin(ev))).toEqual({ status: 409, code: 'game_count_reached' })
      await hostPutsBack(rig, ev, first.roundId)

      expect(await pickBan(ev)).toMatchObject({ tieGame: true, tieSpin: null, places: 1, start: { ban: 'tie_game_pending', pick: 'tie_game_pending' } })
      expect((await read(ev)).setGame).toMatchObject({ rejection: null, spinRejection: null })
      const again = await spin(ev)
      expect(again.status, await again.clone().text()).toBe(200)
      const { roundId } = await again.json() as { roundId: string }
      expect(await drawOf(roundId)).toMatchObject({ kind: 'spin', vetoEndsAt: null })
      expect((await pickBan(ev)).tieSpin).toMatchObject({ drawId: (await drawOf(roundId)).id })
    })

    it('without a game left it raises the Game count alone, and the Host sets the last game', async () => {
      const ev = await running({}, ['Alpha', 'Bravo', 'Charlie'])
      await tied(ev)
      expect((await pickBan(ev)).open).toEqual([])

      const response = await lastGame(ev)
      expect(await response.json()).toEqual({ gameCount: 4, spin: null })
      expect(await pickBan(ev)).toMatchObject({ tieGame: true, tieSpin: null })
      expect((await read(ev)).setGame).toMatchObject({ rejection: null, spinRejection: 'pool_empty' })

      const roundId = await hostSets(rig, ev, ev.games.Library.id)
      pass(MINUTE)
      await hostEntersResult(rig, ev, roundId, TWO_WINS)
      expect((await pickBan(ev)).tieGame).toBe(false)
    })

    it('between Sessions the read refuses it with the spin\'s reason, the POST is refused and nothing changes', async () => {
      const ev = await running()
      await tied(ev)
      await hostEndsSession(rig, ev)

      expect((await read(ev)).end).toMatchObject({ tie: [1, 2], lastGame: { rejection: 'no_running_session' } })
      expect(await errorOf(await lastGame(ev))).toEqual({ status: 409, code: 'no_running_session' })
      expect((await testDb.db.select().from(events).where(eq(events.id, ev.eventId)))[0]).toMatchObject({ gameCount: 3, lastGameAt: null })
      expect(await testDb.db.select().from(rounds).where(eq(rounds.eventId, ev.eventId))).toHaveLength(3)
    })

    it('without a game left between Sessions it raises the Game count alone, as in a Running Session', async () => {
      const ev = await running({}, ['Alpha', 'Bravo', 'Charlie'])
      await tied(ev)
      await hostEndsSession(rig, ev)

      expect((await read(ev)).end).toMatchObject({ lastGame: { rejection: null } })
      expect(await (await lastGame(ev)).json()).toEqual({ gameCount: 4, spin: null })
    })

    it('is refused while a turn runs, and the Glücksrad spins for nothing else in this mode', async () => {
      const ev = await running()
      expect(await errorOf(await spin(ev))).toEqual({ status: 409, code: 'no_wheel' })
      expect((await read(ev)).setGame).toMatchObject({ spinRejection: 'no_wheel' })

      await tied(ev)
      // The Game count is put up by hand so that a turn can start in the Tie.
      await testDb.db.update(events).set({ gameCount: 4 }).where(eq(events.id, ev.eventId))
      expect((await send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind: 'ban' })).status).toBe(200)
      await testDb.db.update(events).set({ gameCount: 3 }).where(eq(events.id, ev.eventId))
      expect(await errorOf(await lastGame(ev))).toEqual({ status: 409, code: 'turn_running' })
      expect(await testDb.db.select().from(rounds).where(eq(rounds.eventId, ev.eventId))).toHaveLength(3)
    })
  })

  describe('the live pool warning', () => {
    it('tells the Host when the open games no longer cover the free places, and nobody else', async () => {
      const ev = await running({ gameCount: 4 }, ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'])
      expect((await read(ev)).setGame?.poolWarning).toBeNull()

      await picks(ev, 'Alpha', 'Bravo')
      // Two places are free and three games are open.
      expect((await read(ev)).setGame?.poolWarning).toBeNull()
      expect((await takeOut(ev, 'Alpha')).status).toBe(200)
      // The Host took one out: three places, three open games.
      expect((await read(ev)).setGame?.poolWarning).toBeNull()
      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { pool: id(ev, 'Bravo', 'Charlie', 'Delta') })).status).toBe(200)

      expect((await read(ev)).setGame?.poolWarning).toEqual({ needed: 3, have: 2, pickBan: true })
      expect((await read(ev, ev.players.a1)).setGame).toBeNull()
    })
  })
})
