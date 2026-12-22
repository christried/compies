import { and, eq, inArray } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { activity, draws, eventPoolGames, events, rounds } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import { shareImageSource } from '../../server/utils/share-image'
import type { ArchiveView } from '../../shared/archive'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { clockToEnd, clockToStop, hostEndsSession, hostEntersResult, hostFinishes, hostPutsBack, hostSets, hostSpins, hostStartsCeremony, hostStartsSession, playerVetoes, readEvent, readFeed, setUpEvent, startRunningEvent, type Rig, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// The platform's random source with an override the tests set: the seeding is then the Parties in their order, so Seed n is Party n.
const source = vi.hoisted(() => ({ override: null as ((n: number) => number) | null }))
vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>()
  const randomInt = ((...args: unknown[]) => (source.override && args.length === 1 ? source.override(args[0] as number) : (real.randomInt as (...a: unknown[]) => unknown)(...args))) as typeof real.randomInt
  return { ...real, default: { ...real, randomInt }, randomInt }
})

// The League (#694, docs/design_handoff_compies/31-turnierbaum-und-liga.md, ADR 0022), through the HTTP API with the in-memory room and a test clock: from
// the settings over the Matchdays, level Results, Walkovers and Corrections to the Finish and the Tie, the ceremony, the Archive and the Share image, in
// every Selection mode. The Matchdays, the table and the end are shared/league.ts (league.test.ts in unit).
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const person = (n: number) => ({ provider: 'discord', id: String(n + 1), name: `Person ${n}`, email: `p${n}@example.com`, image: undefined }) as const
const players = { p1: person(1), p2: person(2), p3: person(3), p4: person(4), p5: person(5), p6: person(6) }
type Key = keyof typeof players
const T0 = '2090-10-30T10:00:00.000Z'
const MINUTE = 60_000
const GAMES = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10'] as const
type Game = (typeof GAMES)[number]
const games = GAMES.map(key => ({ key, values: { name: `Spiel ${key}`, clipLength: 20 }, pool: true }))

describe('the League (#694)', () => {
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
    source.override = n => n - 1
    await resetDatabase(testDb.db)
  })
  afterEach(() => vi.unstubAllEnvs())

  const send = sendVia(() => request)
  type Ev = Awaited<ReturnType<typeof startRunningEvent<Key, Game>>>

  /** The options of a free-for-all League of `count` Parties, Player n on Seat n; the Game count and the Points table follow from the plan and are not sent. */
  const leagueOf = (count: number, settings: Record<string, unknown> = {}) => {
    const keys = Object.keys(players).slice(0, count) as Key[]
    return {
      host,
      players: Object.fromEntries(keys.map(key => [key, players[key]])) as typeof players,
      seats: keys.map((key, index) => [key, index + 1] as const),
      settings: { format: 'ffa', teamCount: count, teamSize: 1, gameCount: undefined, pointsTable: undefined, vetoAllowance: 0, pairingPlan: { kind: 'league' }, ...settings },
      games,
      sessions: 2,
    }
  }
  const running = (...args: Parameters<typeof leagueOf>): Promise<Ev> => startRunningEvent(rig, leagueOf(...args))

  const pass = (ms: number = MINUTE) => clock.set(new Date(clock.now().getTime() + ms))
  const read = (ev: Ev, viewer: Signed = ev.host) => readEvent(rig, viewer.cookie, ev.slug)
  const plan = async (ev: Ev, viewer: Signed = ev.host) => (await read(ev, viewer)).pairingPlan!
  const parties = async (ev: Ev) => (await plan(ev)).pairings.map(({ sides }) => sides.map(side => side.team))
  const set = (ev: Ev, game: Game) => send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games[game].id })
  const wins = (winner: number, loser: number) => [{ team: winner, place: 1 }, { team: loser, place: 2 }]
  const level = (one: number, two: number) => [{ team: one, place: 1 }, { team: two, place: 1 }]
  const enter = (ev: Ev, roundId: string, places: readonly { team: number, place: number, score?: string }[]) => send('PUT', `/api/e/${ev.slug}/rounds/${roundId}/result`, ev.host.cookie, { places })
  const walkover = (ev: Ev, number: number, team: number) => send('PUT', `/api/e/${ev.slug}/pairings/${number}/walkover`, ev.host.cookie, { team })
  const takeBack = (ev: Ev, number: number) => send('DELETE', `/api/e/${ev.slug}/pairings/${number}/walkover`, ev.host.cookie)
  const patch = (ev: Ev, settings: Record<string, unknown>) => send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings })
  const swap = (ev: Ev, who: Signed, from: number, to: number, other: Signed) => send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: who.id, from: { zone: 'team', team: from }, to: { zone: 'team', team: to }, swapWith: other.id })
  const standings = async (ev: Ev) => (await read(ev)).standings!.map(({ team, rank, points }) => [team, rank, points])
  const stored = async (ev: Ev) => (await testDb.db.select().from(events).where(eq(events.id, ev.eventId)))[0]!
  const feed = async (ev: Ev) => (await testDb.db.select().from(activity).where(eq(activity.eventId, ev.eventId)).orderBy(activity.at)).map(entry => entry.type)
  /** The next Pairing's game to its Result, set by the Host. */
  async function play(ev: Ev, game: Game, places: ReturnType<typeof wins>) {
    const roundId = await hostSets(rig, ev, ev.games[game].id)
    pass()
    await hostEntersResult(rig, ev, roundId, places)
    return roundId
  }

  describe('the settings', () => {
    it('stores the plan with its three points, and works out the Game count', async () => {
      const ev = await setUpEvent(rig, leagueOf(5, { pairingPlan: { kind: 'league', points: { win: 2, level: 1, lost: 0 } } }))

      expect(await stored(ev)).toMatchObject({ pairingPlan: { kind: 'league', points: { win: 2, level: 1, lost: 0 } }, gameCount: 10, pointsTable: { preset: 'custom', values: [2, 0, 0, 0, 0] }, seeding: null, walkovers: null })
      expect((await read(ev)).settings).toMatchObject({ pairingPlan: { kind: 'league' }, gameCount: 10 })
    })

    it('suggests 3, 1 and 0, takes other points until the first Session starts, and refuses a League it cannot count', async () => {
      const ev = await setUpEvent(rig, leagueOf(4))
      const points = (win: number, even: number, lost: number) => ({ pairingPlan: { kind: 'league', points: { win, level: even, lost } } })
      expect((await read(ev)).settings!.pairingPlan).toEqual({ kind: 'league', points: { win: 3, level: 1, lost: 0 } })

      expect(await errorOf(await patch(ev, points(1, 1, 0)))).toEqual({ status: 400, code: 'league_points' })
      expect(await errorOf(await patch(ev, points(100, 1, 0)))).toEqual({ status: 400, code: 'league_points' })
      expect(await errorOf(await patch(ev, { teamCount: 2 }))).toEqual({ status: 400, code: 'league_too_small' })
      expect((await patch(ev, points(2, 1, 0))).status).toBe(200)
      expect((await patch(ev, { selectionMode: 'losers_pick' })).status).toBe(200)

      await hostStartsSession(rig, ev)
      expect(await errorOf(await patch(ev, points(3, 1, 0)))).toEqual({ status: 409, code: 'setting_locked' })
    })
  })

  describe('the Matchdays', () => {
    it('stand empty before the first Session, are drawn at its start, and name who has the day off', async () => {
      const ev = await setUpEvent(rig, leagueOf(3))
      expect(await plan(ev)).toMatchObject({ kind: 'league', drawn: false, next: null, league: { points: { win: 3, level: 1, lost: 0 }, daysOff: [null, null, null] }, host: { give: [], takeBack: [] } })
      expect(await parties(ev)).toEqual([[null, null], [null, null], [null, null]])

      await hostStartsSession(rig, ev)
      expect((await stored(ev)).seeding).toEqual([1, 2, 3])
      expect((await feed(ev)).slice(-2)).toEqual(['session_started', 'pairings_drawn'])
      const drawn = await plan(ev, ev.players.p1)
      expect(drawn).toMatchObject({ drawn: true, next: 1, host: null, league: { daysOff: [1, 2, 3] } })
      expect(drawn.pairings.map(({ number, matchday, stage, sides, state }) => [number, matchday, stage, ...sides.map(side => side.team), state])).toEqual([[1, 1, null, 2, 3, 'ready'], [2, 2, null, 1, 3, 'ready'], [3, 3, null, 1, 2, 'ready']])
    })

    it('have no day off with an even number of Parties', async () => {
      const ev = await running(4)
      expect((await plan(ev)).league!.daysOff).toEqual([null, null, null])
      expect(await parties(ev)).toEqual([[1, 4], [2, 3], [1, 3], [2, 4], [1, 2], [3, 4]])
    })
  })

  describe('from the first Pairing to the Finish', () => {
    it('plays four Parties: level games, points, open Rounds side by side, the table, the Winner', async () => {
      const ev = await running(4)
      const first = await play(ev, 'g1', wins(1, 4))
      await play(ev, 'g2', level(2, 3))
      let view = await read(ev, ev.players.p2)
      expect(view.results.map(({ places }) => places.map(({ team, place, points }) => [team, place, points]))).toEqual([[[1, 1, 3], [4, 2, 0]], [[2, 1, 1], [3, 1, 1]]])
      expect(view.pairingPlan!.pairings[1]).toMatchObject({ state: 'decided', winner: null, level: true, walkover: false })
      expect(view.pairingPlan!.league!.table).toEqual([
        { team: 1, rank: 1, points: 3, won: 1, level: 0, lost: 0 },
        { team: 2, rank: 2, points: 1, won: 0, level: 1, lost: 0 },
        { team: 3, rank: 2, points: 1, won: 0, level: 1, lost: 0 },
        { team: 4, rank: 4, points: 0, won: 0, level: 0, lost: 1 },
      ])
      expect(await standings(ev)).toEqual([[1, 1, 3], [2, 2, 1], [3, 2, 1], [4, 4, 0]])

      // No Pairing waits for another: the whole second Matchday stands open at once, and its Results come in any order.
      const third = await hostSets(rig, ev, ev.games.g3.id)
      pass()
      const fourth = await hostSets(rig, ev, ev.games.g4.id)
      pass()
      expect(await plan(ev)).toMatchObject({ next: 5 })
      await hostEntersResult(rig, ev, fourth, wins(2, 4))
      await hostEntersResult(rig, ev, third, wins(3, 1))
      expect((await testDb.db.select().from(rounds).where(eq(rounds.eventId, ev.eventId)).orderBy(rounds.startedAt)).map(round => round.pairing)).toEqual([1, 2, 3, 4])
      expect(await standings(ev)).toEqual([[2, 1, 4], [3, 1, 4], [1, 3, 3], [4, 4, 0]])

      await play(ev, 'g5', wins(1, 2))
      expect((await read(ev)).end).toMatchObject({ played: 5, gameCount: 6, complete: false, decided: false, finish: { rejection: 'results_missing' } })
      await play(ev, 'g6', wins(4, 3))
      view = await read(ev)
      expect(view.end).toEqual({ played: 6, gameCount: 6, complete: true, decided: true, tie: null, finish: { rejection: null }, lastGame: { rejection: 'no_tie' } })
      // 2 and 3 drew and have a win each: they share the second rank. 4 has three points.
      expect(await standings(ev)).toEqual([[1, 1, 6], [2, 2, 4], [3, 2, 4], [4, 4, 3]])
      expect(await errorOf(await set(ev, 'g7'))).toEqual({ status: 409, code: 'game_count_reached' })
      expect((await feed(ev)).filter(type => type === 'result_entered')).toHaveLength(6)

      expect(await hostFinishes(rig, ev, { outcome: 'winner', winners: [1] })).toEqual({ phase: 'finished', winners: [1] })
      expect(await errorOf(await enter(ev, first, level(1, 4)))).toMatchObject({ status: 409 })
    })

    it('can end before the last Pairing once the first rank is decided and no Round waits', async () => {
      const ev = await running(3)
      await play(ev, 'g1', level(2, 3))
      await play(ev, 'g2', wins(1, 3))
      // 1 has three points and 2 one, with their own game left.
      expect((await read(ev)).end).toMatchObject({ decided: false, finish: { rejection: 'results_missing' } })

      const four = await running(4)
      for (const [game, places] of [['g1', wins(1, 4)], ['g2', wins(2, 3)], ['g3', wins(1, 3)], ['g4', wins(4, 2)], ['g5', wins(1, 2)]] as const) await play(four, game, places)
      expect((await read(four)).end).toMatchObject({ played: 5, gameCount: 6, complete: false, decided: true, finish: { rejection: null } })
      const last = await hostSets(rig, four, four.games.g6.id)
      pass()
      expect((await read(four)).end).toMatchObject({ finish: { rejection: 'round_waiting' } })
      await hostPutsBack(rig, four, last)
      expect(await hostFinishes(rig, four, { outcome: 'winner', winners: [1] })).toMatchObject({ winners: [1] })
      // The Pairing that is left is played no more.
      expect(await plan(four)).toMatchObject({ next: null })
    })

    it('ends with several Winners when the first rank is shared, and has no last game', async () => {
      const ev = await running(3)
      await play(ev, 'g1', wins(2, 3))
      await play(ev, 'g2', wins(3, 1))
      await play(ev, 'g3', wins(1, 2))

      expect((await read(ev)).end).toMatchObject({ complete: true, tie: [1, 2, 3], decided: false, finish: { rejection: null }, lastGame: { rejection: 'no_last_game' } })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/last-game`, ev.host.cookie))).toEqual({ status: 409, code: 'no_last_game' })
      expect((await stored(ev)).gameCount).toBe(3)
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/finish`, ev.host.cookie, { outcome: 'winner', winners: [1] }))).toMatchObject({ status: 409, code: 'standings_changed' })
      expect(await hostFinishes(rig, ev, { outcome: 'tie', winners: [1, 2, 3] })).toEqual({ phase: 'finished', winners: [1, 2, 3] })
    })
  })

  describe('the Result', () => {
    it('takes the Pairing\'s two Parties on Places 1 and 2 or both on Place 1, with Scores', async () => {
      const ev = await running(4)
      const roundId = await hostSets(rig, ev, ev.games.g1.id)
      pass()
      for (const places of [[{ team: 1, place: 2 }, { team: 4, place: 2 }], [{ team: 1, place: 1 }], level(1, 2), [{ team: 1, place: 1 }, { team: 4, place: 3 }], [...level(1, 4), { team: 2, place: 3 }]]) {
        expect(await errorOf(await enter(ev, roundId, places))).toEqual({ status: 400, code: 'invalid_result' })
      }
      expect((await enter(ev, roundId, [{ team: 1, place: 1, score: '2:2' }, { team: 4, place: 1, score: '2:2' }])).status).toBe(200)
      expect((await read(ev)).results[0]!.places).toEqual([{ team: 1, place: 1, points: 1, score: '2:2' }, { team: 4, place: 1, points: 1, score: '2:2' }])
      expect((await readFeed(rig, ev.players.p2.cookie, ev.slug))[0]).toMatchObject({ type: 'result_entered', params: { first: [1, 4], level: true } })
    })

    it('is corrected any time until the Finish, however far the League is', async () => {
      const ev = await running(3)
      const first = await play(ev, 'g1', wins(2, 3))
      await play(ev, 'g2', wins(1, 3))
      await play(ev, 'g3', level(1, 2))
      expect((await read(ev)).end).toMatchObject({ tie: [1, 2] })

      expect((await enter(ev, first, level(2, 3))).status).toBe(200)
      expect((await read(ev)).end).toMatchObject({ complete: true, tie: null, decided: true })
      expect(await standings(ev)).toEqual([[1, 1, 4], [2, 2, 2], [3, 3, 1]])
      expect((await enter(ev, first, wins(3, 2))).status).toBe(200)
      expect(await standings(ev)).toEqual([[1, 1, 4], [3, 2, 3], [2, 3, 1]])
      expect((await feed(ev)).filter(type => type === 'result_corrected')).toHaveLength(2)
      await hostEndsSession(rig, ev)
      expect((await enter(ev, first, wins(2, 3))).status).toBe(200)
    })
  })

  describe('the Walkover', () => {
    it('counts as a win with its points, takes a Round off, changes sides and goes away again at any time', async () => {
      const ev = await running(3)
      expect((await walkover(ev, 1, 2)).status).toBe(200)
      expect(await plan(ev)).toMatchObject({ next: 2, pairings: [{ state: 'decided', winner: 2, level: false, walkover: true, roundId: null }, {}, {}], host: { give: [2, 3], takeBack: [1] } })
      expect(await standings(ev)).toEqual([[2, 1, 3], [1, 2, 0], [3, 2, 0]])
      expect((await read(ev)).end).toMatchObject({ played: 0, gameCount: 2 })

      await play(ev, 'g1', wins(1, 3))
      await play(ev, 'g2', level(1, 2))
      // Every other Pairing has been played, and the Walkover still changes sides.
      expect((await walkover(ev, 1, 3)).status).toBe(200)
      expect(await standings(ev)).toEqual([[1, 1, 4], [3, 2, 3], [2, 3, 1]])
      expect((await takeBack(ev, 1)).status).toBe(200)
      expect(await plan(ev)).toMatchObject({ next: 1, pairings: [{ state: 'ready', winner: null, walkover: false }, {}, {}], host: { give: [1], takeBack: [] } })
      expect((await feed(ev)).filter(type => type.startsWith('walkover'))).toEqual(['walkover_given', 'walkover_given', 'walkover_revoked'])
    })

    it('lets the League go on when a Party leaves: its open Pairings are Walkovers, and what it played stays', async () => {
      const ev = await running(4)
      await play(ev, 'g1', wins(4, 1))
      expect((await send('POST', `/api/e/${ev.slug}/remove-member`, ev.host.cookie, { userId: ev.players.p4.id, rotateInvite: false })).status).toBe(200)
      await play(ev, 'g2', wins(2, 3))
      await play(ev, 'g3', wins(1, 3))
      // Its next Pairing needs somebody on the empty Seat, or a Walkover.
      expect((await read(ev)).setGame).toMatchObject({ rejection: 'teams_empty' })
      expect(await errorOf(await set(ev, 'g4'))).toEqual({ status: 409, code: 'teams_empty' })
      expect((await walkover(ev, 4, 2)).status).toBe(200)
      expect((await walkover(ev, 6, 3)).status).toBe(200)
      expect(await plan(ev)).toMatchObject({ next: 5 })
      await hostEndsSession(rig, ev)
      // The next Session starts without the Party that has nothing left to play.
      expect((await read(ev)).start).toMatchObject({ rejection: null })
      await hostStartsSession(rig, ev)
      await play(ev, 'g4', wins(1, 2))

      // 1 and 2 have six points, and 1 won their game; 3 and 4 have three, and 3 has the Walkover.
      expect(await standings(ev)).toEqual([[1, 1, 6], [2, 2, 6], [3, 3, 3], [4, 4, 3]])
      expect((await read(ev)).end).toMatchObject({ played: 4, gameCount: 4, complete: true, tie: null })
      expect(await hostFinishes(rig, ev, { outcome: 'winner', winners: [1] })).toMatchObject({ winners: [1] })
    })
  })

  describe('the Selection modes', () => {
    /** After three of a League's six Pairings: 1 leads with six points, 2 has three, 3 and 4 none; next is 2 against 4. */
    async function threePlayed(ev: Ev) {
      await play(ev, 'g1', wins(1, 4))
      await play(ev, 'g2', wins(2, 3))
      await play(ev, 'g3', wins(1, 3))
    }

    it('Lucky Wheel: the wheel spins for the next Pairing, and its two Parties alone cast Vetoes', async () => {
      const ev = await running(4, { selectionMode: 'lucky_wheel', vetoAllowance: 1 })
      const { drawId } = await hostSpins(rig, ev)
      await clockToStop(rig, drawId)
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/draws/${drawId}/veto`, ev.players.p2.cookie))).toEqual({ status: 409, code: 'not_in_pairing' })
      await playerVetoes(rig, ev, drawId, ev.players.p4)
      await clockToEnd(rig, drawId)
      expect(await plan(ev)).toMatchObject({ next: 1, pairings: [{ state: 'running' }, { state: 'ready' }, {}, {}, {}, {}] })
    })

    it('Loser\'s Advantage: the Party of the next Pairing that stands lower bans, and nobody while the two are level', async () => {
      const ev = await running(4, { selectionMode: 'lucky_wheel', loserAdvantage: true })
      const ban = (who: Signed, game: Game) => send('POST', `/api/e/${ev.slug}/bans`, who.cookie, { gameId: ev.games[game].id })
      const trailing = async () => (await read(ev)).bans!.parties.map(({ team }) => team)
      expect(await trailing()).toEqual([])
      await play(ev, 'g1', wins(1, 4))
      // 2 against 3: both share the second rank.
      expect(await trailing()).toEqual([])
      await play(ev, 'g2', wins(2, 3))
      // 1 against 3, although 4 stands no higher than 3.
      expect(await trailing()).toEqual([3])
      expect(await errorOf(await ban(ev.players.p4, 'g5'))).toEqual({ status: 409, code: 'not_trailing' })
      expect((await ban(ev.players.p3, 'g5')).status).toBe(200)
      expect((await read(ev)).wheel!.slices).toHaveLength(7)
      await play(ev, 'g3', wins(1, 3))
      expect(await trailing()).toEqual([4])
    })

    it('Loser\'s Pick: the Party that stands lower picks for its Pairing, a Veto by the other repeats the pick, and level Parties leave it to the wheel', async () => {
      const ev = await running(4, { selectionMode: 'losers_pick', vetoAllowance: 1 })
      const pick = (who: Signed, game: Game) => send('POST', `/api/e/${ev.slug}/picks`, who.cookie, { gameId: ev.games[game].id })
      expect((await read(ev)).picks).toMatchObject({ picker: null, trailing: [] })
      expect((await read(ev)).setGame).toMatchObject({ rejection: null })
      await threePlayed(ev)

      expect((await read(ev)).picks).toMatchObject({ picker: 4 })
      expect(await errorOf(await pick(ev.players.p3, 'g4'))).toEqual({ status: 409, code: 'not_picking' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/rounds/spin`, ev.host.cookie))).toMatchObject({ status: 409 })
      const response = await pick(ev.players.p4, 'g4')
      expect(response.status).toBe(200)
      const { drawId, roundId } = await response.json() as { drawId: string, roundId: string }
      expect((await testDb.db.select().from(rounds).where(eq(rounds.id, roundId)))[0]).toMatchObject({ pairing: 4 })
      await playerVetoes(rig, ev, drawId, ev.players.p2)
      await clockToEnd(rig, drawId)
      expect((await read(ev)).picks).toMatchObject({ picker: 4 })
      // The other Party of the Pairing has no Veto left: 1 and 3 have one each, and still no window opens.
      const second = await (await pick(ev.players.p4, 'g5')).json() as { drawId: string, roundId: string }
      expect(second.roundId).toBe(roundId)
      expect((await testDb.db.select().from(draws).where(eq(draws.id, second.drawId)))[0]).toMatchObject({ vetoEndsAt: null })
      expect((await testDb.db.select().from(rounds).where(eq(rounds.id, roundId)))[0]).toMatchObject({ gameId: ev.games.g5.id })
    })

    it('Pick & Ban: each Pairing has its own turn for one place, also when nobody else is done yet', async () => {
      const ev = await running(3, { selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 45 })
      expect((await read(ev)).pickBan).toMatchObject({ places: 1, parties: [2, 3], start: { ban: null, pick: null } })
      const { turnId } = await (await send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind: 'pick' })).json() as { turnId: string }
      const choose = (who: Signed, game: Game) => send('POST', `/api/e/${ev.slug}/turns/${turnId}/choice`, who.cookie, { gameId: ev.games[game].id })
      expect(await errorOf(await choose(ev.players.p1, 'g1'))).toEqual({ status: 409, code: 'party_not_counted' })
      expect((await choose(ev.players.p2, 'g1')).status).toBe(200)
      expect(await (await choose(ev.players.p3, 'g2')).json()).toMatchObject({ revealed: true })
      pass()
      await hostSets(rig, ev, (await read(ev)).pickBan!.waiting[0]!.gameId)
      pass()
      expect((await read(ev)).pickBan).toMatchObject({ places: 1, parties: [1, 3], start: { ban: null, pick: null } })
    })

    // 31-turnierbaum-und-liga.md § A turn and its Pairing. Four Parties: 1–4, 2–3 · 1–3, 2–4 · 1–2, 3–4.
    describe('Pick & Ban: a turn and its pick stay their Pairing\'s', () => {
      const pickBan = { selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 45 }
      const startTurn = async (ev: Ev) => (await (await send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind: 'pick' })).json() as { turnId: string }).turnId
      const choose = (ev: Ev, turnId: string, who: Signed, game: Game) => send('POST', `/api/e/${ev.slug}/turns/${turnId}/choice`, who.cookie, { gameId: ev.games[game].id })
      const next = async (ev: Ev) => (await plan(ev)).next

      it('ends the running turn with a Walkover for its Pairing, says why, and goes on with the Matchday\'s next one', async () => {
        const ev = await running(4, pickBan)
        const turnId = await startTurn(ev)
        expect((await walkover(ev, 1, 4)).status).toBe(200)

        expect((await read(ev)).pickBan).toMatchObject({ turn: null, last: { id: turnId, outcome: 'dropped' }, parties: [2, 3], start: { pick: null } })
        expect(await next(ev)).toBe(2)
        expect(await feed(ev)).toContain('turn_dropped')
      })

      it('keeps the turn when any other Pairing is decided, corrected or open again', async () => {
        const ev = await running(4, pickBan)
        const first = await play(ev, 'g1', wins(1, 4))
        expect((await walkover(ev, 2, 2)).status).toBe(200)
        const turnId = await startTurn(ev)
        // The Pairing before it needs a game again, another winner stands in the table, and the one after it is given away.
        expect((await takeBack(ev, 2)).status).toBe(200)
        expect((await enter(ev, first, level(1, 4))).status).toBe(200)
        expect((await walkover(ev, 4, 2)).status).toBe(200)

        expect((await read(ev)).pickBan!.turn).toMatchObject({ id: turnId, parties: [1, 3] })
        expect(await next(ev)).toBe(3)
        expect((await choose(ev, turnId, ev.players.p1, 'g2')).status).toBe(200)
        expect(await (await choose(ev, turnId, ev.players.p3, 'g2')).json()).toMatchObject({ revealed: true })
        pass()
        expect(await next(ev)).toBe(3)
        const roundId = await hostSets(rig, ev, ev.games.g2.id)
        expect((await plan(ev)).pairings[2]).toMatchObject({ roundId })
        expect(await next(ev)).toBe(2)
      })

      it('opens the game of a waiting pick again when its Pairing gets a Walkover', async () => {
        const ev = await running(4, pickBan)
        const turnId = await startTurn(ev)
        await choose(ev, turnId, ev.players.p1, 'g2')
        await choose(ev, turnId, ev.players.p4, 'g2')
        pass()
        expect((await read(ev)).pickBan).toMatchObject({ places: 0, start: { pick: 'pick_waits' } })

        expect((await walkover(ev, 1, 1)).status).toBe(200)
        const { pickBan: now } = await read(ev)
        expect(now).toMatchObject({ waiting: [], places: 1, parties: [2, 3], start: { pick: null } })
        expect(now!.open).toContain(ev.games.g2.id)
      })
    })
  })

  describe('the pool warning', () => {
    it('counts the Pairings that are left and one ban for each that can still have a Trailing Party', async () => {
      const ev = await running(4, { selectionMode: 'lucky_wheel', loserAdvantage: true })
      const warning = async () => (await read(ev)).setGame!.poolWarning
      // Six Rounds, and a ban in each but the first, whose two Parties are level.
      expect(await warning()).toEqual({ needed: 11, have: 10 })
      await walkover(ev, 6, 4)
      expect(await warning()).toBeNull()
      await play(ev, 'g1', wins(1, 4))
      await play(ev, 'g2', wins(2, 3))
      await testDb.db.delete(eventPoolGames).where(and(eq(eventPoolGames.eventId, ev.eventId), inArray(eventPoolGames.gameId, [ev.games.g8.id, ev.games.g9.id, ev.games.g10.id])))
      // Three Rounds with a ban each; then the first of the bans is passed.
      expect(await warning()).toEqual({ needed: 6, have: 5 })
      expect((await send('POST', `/api/e/${ev.slug}/bans/pass`, ev.players.p3.cookie)).status).toBe(200)
      expect(await warning()).toBeNull()
    })
  })

  describe('the Host\'s swap on the Game board (#1120)', () => {
    it('lets each Player keep their Pairings, their Results, their Walkover and their day off', async () => {
      const ev = await running(5)
      await play(ev, 'g1', wins(5, 2))
      await play(ev, 'g2', level(3, 4))
      expect((await walkover(ev, 3, 1)).status).toBe(200)
      const who = async () => {
        const { members, pairingPlan, standings } = await read(ev)
        const nameOf = (team: number | null) => members.find(member => member.zone === 'team' && member.team === team)?.name ?? null
        return {
          pairings: pairingPlan!.pairings.map(({ sides, winner, level, walkover }) => ({ sides: sides.map(({ team, seed }) => [nameOf(team), seed]), winner: nameOf(winner), level, walkover })),
          daysOff: pairingPlan!.league!.daysOff.map(nameOf),
          table: Object.fromEntries(pairingPlan!.league!.table.map(({ team, ...row }) => [nameOf(team), row])),
          standings: Object.fromEntries(standings!.map(({ team, rank, points }) => [nameOf(team), [rank, points]])),
        }
      }
      const before = await who()
      expect(before.daysOff).toEqual(['Person 1', 'Person 4', 'Person 2', 'Person 5', 'Person 3'])

      expect((await swap(ev, ev.players.p1, 1, 5, ev.players.p5)).status).toBe(200)
      expect((await parties(ev))[0]).toEqual([2, 1])
      expect(await who()).toEqual(before)
    })
  })

  describe('teams', () => {
    it('play a League too, and only the Pairing\'s two teams have to be equal', async () => {
      const seats = [['p1', 1], ['p4', 1], ['p2', 2], ['p5', 2], ['p3', 3], ['p6', 3]] as const
      const ev = await startRunningEvent(rig, { ...leagueOf(6, { format: 'teams', teamCount: 3, teamSize: 2 }), seats })
      expect((await send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: ev.players.p4.id, to: { zone: 'stands' } })).status).toBe(200)
      // Team 1 has the day off.
      await play(ev, 'g1', level(2, 3))
      expect(await errorOf(await set(ev, 'g2'))).toEqual({ status: 409, code: 'teams_uneven' })
    })
  })

  describe('after the Finish', () => {
    it('gives the ceremony, the Archive and the Share image the League\'s Winners, ranks and points', async () => {
      const ev = await running(3, { pairingPlan: { kind: 'league', points: { win: 5, level: 2, lost: 1 } } })
      await play(ev, 'g1', wins(2, 3))
      await play(ev, 'g2', wins(1, 3))
      await play(ev, 'g3', level(1, 2))
      await hostFinishes(rig, ev, { outcome: 'tie', winners: [1, 2] })
      await hostStartsCeremony(rig, ev)
      pass(60 * MINUTE)

      const entryOf = async (who: Signed) => (await (await send('GET', '/api/archive', who.cookie)).json() as ArchiveView).events[0]
      expect(await entryOf(ev.players.p3)).toMatchObject({ gameCount: 3, winners: [{ position: 1 }, { position: 2 }], rank: 3 })
      const source = await shareImageSource(testDb.db, await stored(ev), { id: ev.players.p1.id, isHost: false }, clock.now())
      expect(source).toMatchObject({ standings: [{ team: 1, rank: 1, points: 7 }, { team: 2, rank: 1, points: 7 }, { team: 3, rank: 3, points: 2 }], pairingPlan: { kind: 'league', host: null } })
    })
  })
})
