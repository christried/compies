import { and, eq, inArray, isNull } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { activity, draws, eventPoolGames, events, rounds } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import { shareImageSource } from '../../server/utils/share-image'
import type { ArchiveView } from '../../shared/archive'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { clockToEnd, hostEndsSession, hostEntersResult, hostFinishes, hostPutsBack, hostSets, hostSpins, hostStartsCeremony, hostStartsSession, playerVetoes, readEvent, readFeed, setUpEvent, startRunningEvent, type Rig, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// The platform's random source with an override the tests set: the seeding is then the Parties in their order, so Seed n is Party n.
const source = vi.hoisted(() => ({ override: null as ((n: number) => number) | null }))
vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>()
  const randomInt = ((...args: unknown[]) => (source.override && args.length === 1 ? source.override(args[0] as number) : (real.randomInt as (...a: unknown[]) => unknown)(...args))) as typeof real.randomInt
  return { ...real, default: { ...real, randomInt }, randomInt }
})

// The Tournament bracket (#693, docs/design_handoff_compies/31-turnierbaum-und-liga.md, ADR 0022), through the HTTP API with the in-memory room and a
// test clock: from the settings and the draw of the seeding over the Pairings, Vetoes, Results, Corrections, Walkovers and Sessions to the Finish, the
// ceremony and the Archive, in both Formats and every Selection mode a bracket takes. The layout itself is shared/bracket.ts (bracket.test.ts in unit).
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const person = (n: number) => ({ provider: 'discord', id: String(n + 1), name: `Person ${n}`, email: `p${n}@example.com`, image: undefined }) as const
const players = { p1: person(1), p2: person(2), p3: person(3), p4: person(4), p5: person(5), p6: person(6), p7: person(7), p8: person(8) }
type Key = keyof typeof players
const T0 = '2090-10-30T10:00:00.000Z'
const MINUTE = 60_000
const GAMES = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10'] as const
type Game = (typeof GAMES)[number]
const games = GAMES.map(key => ({ key, values: { name: `Spiel ${key}`, clipLength: 20 }, pool: true }))

describe('the Tournament bracket (#693)', () => {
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

  /** The options of a free-for-all bracket of `count` Parties, Player n on Seat n; the Game count and the Points table follow from the plan and are not sent. */
  const bracketOf = (count: number, settings: Record<string, unknown> = {}, { thirdPlace = false, sessions = 2 } = {}) => {
    const keys = Object.keys(players).slice(0, count) as Key[]
    return {
      host,
      players: Object.fromEntries(keys.map(key => [key, players[key]])) as typeof players,
      seats: keys.map((key, index) => [key, index + 1] as const),
      settings: { format: 'ffa', teamCount: count, teamSize: 1, gameCount: undefined, pointsTable: undefined, vetoAllowance: 0, pairingPlan: { kind: 'bracket', thirdPlace }, ...settings },
      games,
      sessions,
    }
  }
  const running = (...args: Parameters<typeof bracketOf>): Promise<Ev> => startRunningEvent(rig, bracketOf(...args))

  const pass = (ms: number = MINUTE) => clock.set(new Date(clock.now().getTime() + ms))
  const read = (ev: Ev, viewer: Signed = ev.host) => readEvent(rig, viewer.cookie, ev.slug)
  const plan = async (ev: Ev, viewer: Signed = ev.host) => (await read(ev, viewer)).pairingPlan!
  const pairing = async (ev: Ev, number: number) => (await plan(ev)).pairings[number - 1]!
  const parties = async (ev: Ev) => (await plan(ev)).pairings.map(({ sides }) => sides.map(side => side.team))
  const set = (ev: Ev, game: Game) => send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games[game].id })
  const wins = (winner: number, loser: number) => [{ team: winner, place: 1 }, { team: loser, place: 2 }]
  const enter = (ev: Ev, roundId: string, places: readonly { team: number, place: number, score?: string }[]) => send('PUT', `/api/e/${ev.slug}/rounds/${roundId}/result`, ev.host.cookie, { places })
  const walkover = (ev: Ev, number: number, team: unknown, by: Signed = ev.host) => send('PUT', `/api/e/${ev.slug}/pairings/${number}/walkover`, by.cookie, { team })
  const takeBack = (ev: Ev, number: number, by: Signed = ev.host) => send('DELETE', `/api/e/${ev.slug}/pairings/${number}/walkover`, by.cookie)
  const patch = (ev: Ev, settings: Record<string, unknown>) => send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings })
  const standings = async (ev: Ev) => (await read(ev)).standings!.map(({ team, rank, points }) => [team, rank, points])
  const roundsOf = (ev: Ev) => testDb.db.select().from(rounds).where(eq(rounds.eventId, ev.eventId)).orderBy(rounds.startedAt)
  const feed = async (ev: Ev) => (await testDb.db.select().from(activity).where(eq(activity.eventId, ev.eventId)).orderBy(activity.at)).map(entry => entry.type)
  /** The next Pairing's game to its Result: the Host sets it, the winner is Party `winner`. */
  async function play(ev: Ev, game: Game, winner: number, loser: number) {
    const roundId = await hostSets(rig, ev, ev.games[game].id)
    pass()
    await hostEntersResult(rig, ev, roundId, wins(winner, loser))
    return roundId
  }

  describe('the settings', () => {
    it('stores the plan and works out the Game count and the Points table', async () => {
      const ev = await setUpEvent(rig, bracketOf(5, {}, { thirdPlace: true }))

      const [row] = await testDb.db.select().from(events).where(eq(events.id, ev.eventId))
      expect(row).toMatchObject({ pairingPlan: { kind: 'bracket', thirdPlace: true }, gameCount: 5, pointsTable: { preset: 'custom', values: [1, 0, 0, 0, 0] }, seeding: null, walkovers: null })
      expect((await read(ev)).settings).toMatchObject({ pairingPlan: { kind: 'bracket', thirdPlace: true }, gameCount: 5 })
    })

    it('switches a plan on and off before the first Session and locks it from then on', async () => {
      const ev = await setUpEvent(rig, { ...bracketOf(4), settings: { format: 'ffa', teamCount: 4, teamSize: 1, pointsTable: { preset: 'linear', values: [3, 2, 1, 0] } } })
      expect((await read(ev)).pairingPlan).toBeNull()

      expect((await patch(ev, { pairingPlan: { kind: 'bracket', thirdPlace: false } })).status).toBe(200)
      expect((await read(ev)).settings).toMatchObject({ gameCount: 3, pairingPlan: { kind: 'bracket' } })
      expect((await patch(ev, { pairingPlan: null, gameCount: 6, pointsTable: { preset: 'linear', values: [3, 2, 1, 0] } })).status).toBe(200)
      expect((await read(ev)).settings).toMatchObject({ gameCount: 6, pairingPlan: null })

      expect((await patch(ev, { pairingPlan: { kind: 'bracket', thirdPlace: false } })).status).toBe(200)
      await hostStartsSession(rig, ev)
      expect(await errorOf(await patch(ev, { pairingPlan: { kind: 'bracket', thirdPlace: true } }))).toEqual({ status: 409, code: 'setting_locked' })
    })

    it('refuses what a bracket cannot play', async () => {
      const ev = await setUpEvent(rig, bracketOf(4))

      expect(await errorOf(await patch(ev, { teamCount: 2 }))).toEqual({ status: 400, code: 'bracket_too_small' })
      expect(await errorOf(await patch(ev, { selectionMode: 'losers_pick' }))).toEqual({ status: 400, code: 'nobody_trails' })
      expect(await errorOf(await patch(ev, { selectionMode: 'lucky_wheel', loserAdvantage: true }))).toEqual({ status: 400, code: 'nobody_trails' })
    })
  })

  describe('the seeding', () => {
    it('shows empty places before the first Session, draws every Party once at its start, tells the feed, and is not drawn again', async () => {
      const ev = await setUpEvent(rig, bracketOf(4))
      expect(await plan(ev)).toMatchObject({ kind: 'bracket', drawn: false, next: null, host: { give: [], takeBack: [] } })
      expect(await parties(ev)).toEqual([[null, null], [null, null], [null, null]])

      // Every draw takes the first of what is left, so the order differs from the Parties' own.
      source.override = () => 0
      await hostStartsSession(rig, ev)
      const [row] = await testDb.db.select().from(events).where(eq(events.id, ev.eventId))
      expect([...row!.seeding!].sort()).toEqual([1, 2, 3, 4])
      expect(row!.seeding).not.toEqual([1, 2, 3, 4])
      const [one, two, three, four] = row!.seeding!
      expect(await parties(ev)).toEqual([[one, four], [two, three], [null, null]])
      expect((await feed(ev)).slice(-2)).toEqual(['session_started', 'pairings_drawn'])
      expect((await readFeed(rig, ev.players.p1.cookie, ev.slug))[0]).toMatchObject({ type: 'pairings_drawn', actor: null })

      await hostEndsSession(rig, ev)
      source.override = n => n - 1
      await hostStartsSession(rig, ev)
      expect((await testDb.db.select().from(events).where(eq(events.id, ev.eventId)))[0]!.seeding).toEqual(row!.seeding)
      expect((await feed(ev)).filter(type => type === 'pairings_drawn')).toHaveLength(1)
    })
  })

  describe('from the first Pairing to the Finish', () => {
    it('plays five Parties with a match for third place: Byes, open Rounds side by side, the wait for a Result, the ranks', async () => {
      const ev = await running(5, {}, { thirdPlace: true })
      // Seeds 1 to 3 have a Bye. 1: 4 against 5 · 2: 1 against its winner · 3: 2 against 3 · 4: third place · 5: the final.
      expect(await parties(ev)).toEqual([[4, 5], [1, null], [2, 3], [null, null], [null, null]])
      expect((await plan(ev)).next).toBe(1)
      expect(await standings(ev)).toEqual([[1, 1, 0], [2, 1, 0], [3, 1, 0], [4, 1, 0], [5, 1, 0]])

      const first = await hostSets(rig, ev, ev.games.g1.id)
      pass()
      // Pairing 2 waits for the first one, Pairing 3 does not.
      const third = await hostSets(rig, ev, ev.games.g2.id)
      expect((await roundsOf(ev)).map(round => [round.id, round.pairing])).toEqual([[first, 1], [third, 3]])
      pass()
      expect(await plan(ev)).toMatchObject({ next: null, pairings: [{ state: 'running', roundId: first }, { state: 'waiting' }, { state: 'running', roundId: third }, { state: 'waiting' }, { state: 'waiting' }] })
      expect((await read(ev)).setGame).toMatchObject({ rejection: 'pairing_waits' })
      expect(await errorOf(await set(ev, 'g3'))).toEqual({ status: 409, code: 'pairing_waits' })

      await hostEntersResult(rig, ev, first, wins(5, 4))
      expect(await parties(ev)).toEqual([[4, 5], [1, 5], [2, 3], [null, null], [null, null]])
      expect(await standings(ev)).toEqual([[1, 1, 0], [2, 1, 0], [3, 1, 0], [5, 1, 1], [4, 5, 0]])
      await hostEntersResult(rig, ev, third, [{ team: 2, place: 1, score: '3:1' }, { team: 3, place: 2, score: '1:3' }])
      await play(ev, 'g3', 1, 5)
      expect(await parties(ev)).toEqual([[4, 5], [1, 5], [2, 3], [5, 3], [1, 2]])
      await play(ev, 'g4', 3, 5)
      expect((await read(ev)).end).toMatchObject({ played: 4, gameCount: 5, complete: false, decided: false, tie: null, finish: { rejection: 'results_missing' } })
      await play(ev, 'g5', 2, 1)

      const view = await read(ev)
      expect(view.end).toEqual({ played: 5, gameCount: 5, complete: true, decided: true, tie: null, finish: { rejection: null }, lastGame: { rejection: 'no_tie' } })
      expect(await standings(ev)).toEqual([[2, 1, 2], [1, 2, 1], [3, 3, 1], [5, 4, 1], [4, 5, 0]])
      expect(view.results.map(result => result.places.map(({ team, place, points }) => [team, place, points]))[1]).toEqual([[2, 1, 1], [3, 2, 0]])
      expect(await errorOf(await set(ev, 'g6'))).toEqual({ status: 409, code: 'game_count_reached' })

      expect(await hostFinishes(rig, ev, { outcome: 'winner', winners: [2] })).toEqual({ phase: 'finished', winners: [2] })
      expect(await plan(ev, ev.players.p4)).toMatchObject({ drawn: true, next: null, host: null })
      expect((await plan(ev)).host).toEqual({ give: [], takeBack: [] })
      expect(await errorOf(await walkover(ev, 1, 4))).toMatchObject({ status: 409 })
    })

    it.each([[3, false], [4, true], [6, false], [7, true], [8, true]] as const)('comes to one Winner with %i Parties (match for third place: %s), however the Pairings fall', async (count, thirdPlace) => {
      const ev = await running(count, {}, { thirdPlace })
      const total = count - 1 + (thirdPlace ? 1 : 0)
      for (let played = 0; played < total; played++) {
        const { next, pairings } = await plan(ev)
        const [one, two] = pairings[next! - 1]!.sides.map(side => side.team!)
        // The higher number wins, so the worst Seed goes through to the end.
        await play(ev, GAMES[played]!, Math.max(one!, two!), Math.min(one!, two!))
      }
      const view = await read(ev)
      expect(view.end).toMatchObject({ played: total, gameCount: total, complete: true, tie: null })
      expect(view.standings!.filter(row => row.rank === 1).map(row => row.team)).toEqual([count])
      expect(view.standings).toHaveLength(count)
      await hostFinishes(rig, ev, { outcome: 'winner', winners: [count] })
    })

    it('ends early once the final has its Result: the match for third place falls away and both are third', async () => {
      const ev = await running(4, {}, { thirdPlace: true })
      await play(ev, 'g1', 1, 4)
      await play(ev, 'g2', 2, 3)
      const third = await hostSets(rig, ev, ev.games.g3.id)
      pass()
      await play(ev, 'g4', 1, 2)
      // Its Round is open: the Finish waits until it has its Result or is put back.
      expect((await read(ev)).end).toMatchObject({ decided: true, complete: false, finish: { rejection: 'round_waiting' } })
      await hostPutsBack(rig, ev, third)
      expect((await read(ev)).end).toMatchObject({ finish: { rejection: null } })
      expect(await standings(ev)).toEqual([[1, 1, 2], [2, 2, 1], [3, 3, 0], [4, 3, 0]])
      await hostFinishes(rig, ev, { outcome: 'winner', winners: [1] })
    })

    it('plays a put-back Round\'s Pairing again, before the ones after it', async () => {
      const ev = await running(4)
      const first = await hostSets(rig, ev, ev.games.g1.id)
      pass()
      await hostSets(rig, ev, ev.games.g2.id)
      await hostPutsBack(rig, ev, first)
      expect((await plan(ev)).next).toBe(1)
      const again = await hostSets(rig, ev, ev.games.g3.id)
      expect(await pairing(ev, 1)).toMatchObject({ roundId: again, state: 'running' })
    })
  })

  describe('the Result', () => {
    it('takes the Pairing\'s two Parties on Places 1 and 2 and nothing else', async () => {
      const ev = await running(4)
      const roundId = await hostSets(rig, ev, ev.games.g1.id)
      const invalid = { status: 400, code: 'invalid_result' }

      expect(await errorOf(await enter(ev, roundId, [{ team: 1, place: 1 }, { team: 4, place: 1 }]))).toEqual(invalid)
      expect(await errorOf(await enter(ev, roundId, wins(1, 2)))).toEqual(invalid)
      expect(await errorOf(await enter(ev, roundId, [...wins(1, 4), { team: 2, place: 3 }, { team: 3, place: 4 }]))).toEqual(invalid)
      expect(await errorOf(await enter(ev, roundId, [{ team: 1, place: 1, score: 'x'.repeat(200) }, { team: 4, place: 2 }]))).toEqual(invalid)
      expect((await enter(ev, roundId, wins(4, 1))).status).toBe(200)
    })

    it('corrects the winner until the Pairing they went on to has begun, and the Score after that too', async () => {
      const ev = await running(4)
      const first = await play(ev, 'g1', 4, 1)
      expect((await enter(ev, first, wins(1, 4))).status).toBe(200)
      expect((await pairing(ev, 3)).sides[0]).toMatchObject({ team: 1, seed: 1 })
      await play(ev, 'g2', 2, 3)
      const final = await hostSets(rig, ev, ev.games.g3.id)

      expect(await errorOf(await enter(ev, first, wins(4, 1)))).toEqual({ status: 409, code: 'pairing_begun' })
      expect((await enter(ev, first, [{ team: 1, place: 1, score: '2' }, { team: 4, place: 2, score: '0' }])).status).toBe(200)
      // The way out the spec names: put the later Round back, correct, set the game again.
      await hostPutsBack(rig, ev, final)
      expect((await enter(ev, first, wins(4, 1))).status).toBe(200)
      expect(await parties(ev)).toEqual([[1, 4], [2, 3], [4, 2]])
    })
  })

  describe('the Walkover', () => {
    it('is refused when somebody else sits on the Party\'s Seat than the Host saw there (#1120), and writes nothing', async () => {
      const ev = await running(4)
      const give = (team: number, seen: unknown) => send('PUT', `/api/e/${ev.slug}/pairings/1/walkover`, ev.host.cookie, { team, seen })
      const seenBefore = [{ team: 1, userId: ev.players.p1.id }, { team: 4, userId: ev.players.p4.id }]
      const swapped = await send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: ev.players.p1.id, from: { zone: 'team', team: 1 }, to: { zone: 'team', team: 2 }, swapWith: ev.players.p2.id })
      expect(swapped.status).toBe(200)

      expect(await errorOf(await give(1, seenBefore))).toEqual({ status: 409, code: 'seat_changed' })
      expect(await errorOf(await give(1, 'nobody'))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await pairing(ev, 1)).toMatchObject({ winner: null, walkover: false })

      // The Pairing kept its two Players, so Player 1 is on Seat 2 now.
      expect((await give(2, [{ team: 2, userId: ev.players.p1.id }, { team: 4, userId: ev.players.p4.id }])).status).toBe(200)
      expect(await pairing(ev, 1)).toMatchObject({ winner: 2, walkover: true })
    })

    it('lets a Party go on without a game, is the Host\'s, changes sides and goes away again until the next Pairing begins', async () => {
      const ev = await running(4)
      expect((await plan(ev)).host).toEqual({ give: [1, 2], takeBack: [] })
      expect((await plan(ev, ev.players.p1)).host).toBeNull()
      expect(await errorOf(await walkover(ev, 1, 1, ev.players.p1))).toEqual({ status: 403, code: 'not_host' })
      expect(await errorOf(await walkover(ev, 9, 1))).toEqual({ status: 404, code: 'pairing_not_found' })
      expect(await errorOf(await walkover(ev, 3, 1))).toEqual({ status: 409, code: 'pairing_waits' })
      expect(await errorOf(await walkover(ev, 1, 2))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await errorOf(await walkover(ev, 1, '1'))).toEqual({ status: 400, code: 'invalid_value' })

      notifier.clear()
      const given = await walkover(ev, 1, 4)
      expect(await given.json()).toEqual({ pairing: 1, winner: 4 })
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(expect.arrayContaining(['event.changed', 'activity.added']))
      // A second press writes nothing more.
      expect((await walkover(ev, 1, 4)).status).toBe(200)
      expect(await pairing(ev, 1)).toMatchObject({ winner: 4, walkover: true, roundId: null, state: 'decided' })
      expect(await plan(ev)).toMatchObject({ next: 2, host: { give: [2], takeBack: [1] } })
      expect((await read(ev)).end).toMatchObject({ played: 0, gameCount: 2 })
      expect(await standings(ev)).toEqual([[2, 1, 0], [3, 1, 0], [4, 1, 0], [1, 3, 0]])

      expect(await (await walkover(ev, 1, 1)).json()).toEqual({ pairing: 1, winner: 1 })
      expect((await takeBack(ev, 1)).status).toBe(200)
      expect((await takeBack(ev, 1)).status).toBe(200)
      expect(await pairing(ev, 1)).toMatchObject({ winner: null, walkover: false, state: 'ready' })
      expect((await feed(ev)).filter(type => type.startsWith('walkover'))).toEqual(['walkover_given', 'walkover_given', 'walkover_revoked'])
      const [, given2] = (await readFeed(rig, ev.players.p2.cookie, ev.slug)).filter(entry => entry.type.startsWith('walkover'))
      expect(given2).toMatchObject({ type: 'walkover_given', params: { pairing: 1, team: 1, partyPlayers: { 1: ev.players.p1.id } } })

      await walkover(ev, 1, 1)
      await play(ev, 'g1', 2, 3)
      await hostSets(rig, ev, ev.games.g2.id)
      expect(await errorOf(await walkover(ev, 1, 4))).toEqual({ status: 409, code: 'pairing_begun' })
      expect(await errorOf(await takeBack(ev, 1))).toEqual({ status: 409, code: 'pairing_begun' })
      expect(await errorOf(await walkover(ev, 2, 3))).toEqual({ status: 409, code: 'pairing_begun' })
    })

    it('is refused while the Pairing\'s game is open, and works between two Sessions', async () => {
      const ev = await running(4)
      const roundId = await hostSets(rig, ev, ev.games.g1.id)
      expect(await errorOf(await walkover(ev, 1, 1))).toEqual({ status: 409, code: 'pairing_begun' })
      await hostPutsBack(rig, ev, roundId)
      await hostEndsSession(rig, ev)
      expect((await walkover(ev, 1, 1)).status).toBe(200)
    })

    it('ends an Event that nobody plays on, also without a single game', async () => {
      const ev = await running(3)
      expect((await walkover(ev, 1, 3)).status).toBe(200)
      expect((await walkover(ev, 2, 3)).status).toBe(200)
      expect((await read(ev)).end).toMatchObject({ played: 0, gameCount: 0, complete: true, finish: { rejection: null } })
      await hostFinishes(rig, ev, { outcome: 'winner', winners: [3] })
      await hostStartsCeremony(rig, ev)
      pass(60 * MINUTE)
      const archive = await (await send('GET', '/api/archive', ev.players.p2.cookie)).json() as ArchiveView
      expect(archive.events[0]).toMatchObject({ gameCount: 0, resultOpen: true, winners: [{ position: 3, player: { name: 'Person 3' } }], rank: 3 })
    })
  })

  describe('the Vetoes', () => {
    it('are cast by the Pairing\'s two Parties alone, and a window opens only while one of them has one left', async () => {
      const ev = await running(4, { selectionMode: 'lucky_wheel', vetoAllowance: null, handicap: [1, 1, 1, 0] })
      // Pairing 1: Party 1 with a Veto against Party 4 without one.
      const spun = await hostSpins(rig, ev)
      const { stopAt } = (await read(ev)).wheel!.spin!
      clock.set(new Date(stopAt))
      expect((await read(ev, ev.players.p2)).vetoes!.own).toMatchObject({ rejection: 'not_in_pairing' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/draws/${spun.drawId}/veto`, ev.players.p2.cookie))).toEqual({ status: 409, code: 'not_in_pairing' })
      await playerVetoes(rig, ev, spun.drawId, ev.players.p1)
      await clockToEnd(rig, spun.drawId)

      // The Pairing's Round waits for its respin, and nobody in it has a Veto left now, although Parties 2 and 3 do.
      expect((await read(ev)).setGame).toMatchObject({ rejection: null, respin: true })
      expect(await pairing(ev, 1)).toMatchObject({ roundId: spun.roundId, state: 'running' })
      const respun = await hostSpins(rig, ev)
      expect(respun.roundId).toBe(spun.roundId)
      const [draw] = await testDb.db.select().from(draws).where(eq(draws.id, respun.drawId))
      expect(draw!.vetoEndsAt).toBeNull()
    })

    it('leave a Round that waits for a respin, which a Walkover takes along for good', async () => {
      const ev = await running(4, { selectionMode: 'lucky_wheel', vetoAllowance: 1 })
      const spun = await hostSpins(rig, ev)
      clock.set(new Date((await read(ev)).wheel!.spin!.stopAt))
      await playerVetoes(rig, ev, spun.drawId, ev.players.p4)
      await clockToEnd(rig, spun.drawId)

      expect((await plan(ev)).host!.give).toEqual([1, 2])
      // Taking back what was never given leaves the Round alone.
      expect((await takeBack(ev, 1)).status).toBe(200)
      expect((await roundsOf(ev))[0]!.putBackAt).toBeNull()
      expect((await walkover(ev, 1, 1)).status).toBe(200)
      const [round] = await roundsOf(ev)
      expect(round).toMatchObject({ id: spun.roundId, setAt: null, gameId: null })
      expect(round!.putBackAt).not.toBeNull()
      expect(await plan(ev)).toMatchObject({ next: 2 })
      expect((await read(ev)).setGame).toMatchObject({ rejection: null, respin: false })
      // The next spin is the second Pairing's, over the pool without the vetoed game.
      await hostSpins(rig, ev)
      expect((await roundsOf(ev))[1]).toMatchObject({ pairing: 2 })
      expect((await read(ev)).setGame!.left).toHaveLength(GAMES.length - 2)
      // Taken back, the Pairing is played after all.
      expect((await takeBack(ev, 1)).status).toBe(200)
    })

    it('leave a final that waits for a respin, which a Correction of the semi-final takes along', async () => {
      const ev = await running(3, { selectionMode: 'lucky_wheel', vetoAllowance: 1 })
      const semi = await play(ev, 'g1', 2, 3)
      const spun = await hostSpins(rig, ev)
      // While the game is drawn and vetoed, the final has begun.
      expect(await errorOf(await enter(ev, semi, wins(3, 2)))).toEqual({ status: 409, code: 'pairing_begun' })
      clock.set(new Date((await read(ev)).wheel!.spin!.stopAt))
      await playerVetoes(rig, ev, spun.drawId, ev.players.p1)
      await clockToEnd(rig, spun.drawId)
      expect(await pairing(ev, 2)).toMatchObject({ roundId: spun.roundId, state: 'running' })

      // The Score alone leaves the Round alone.
      expect((await enter(ev, semi, [{ team: 2, place: 1, score: '1' }, { team: 3, place: 2 }])).status).toBe(200)
      expect(await pairing(ev, 2)).toMatchObject({ roundId: spun.roundId })
      expect((await enter(ev, semi, wins(3, 2))).status).toBe(200)
      expect(await parties(ev)).toEqual([[2, 3], [1, 3]])
      expect(await pairing(ev, 2)).toMatchObject({ roundId: null, state: 'ready' })
      expect((await read(ev)).setGame).toMatchObject({ rejection: null, respin: false })
      expect((await roundsOf(ev)).find(round => round.id === spun.roundId)!.putBackAt).not.toBeNull()
      // The vetoed game stays gone and the Veto spent; the final gets a Round of its own.
      const again = await hostSpins(rig, ev)
      expect(again.roundId).not.toBe(spun.roundId)
      expect(await pairing(ev, 2)).toMatchObject({ roundId: again.roundId })
    })
  })

  describe('the Host\'s swap on the Game board (#1120)', () => {
    it('lets each Player keep their place in the bracket, their Results and their Walkover', async () => {
      const ev = await running(4)
      await play(ev, 'g1', 1, 4)
      expect((await walkover(ev, 2, 2)).status).toBe(200)
      const who = async () => {
        const { members, pairingPlan, standings } = await read(ev)
        const nameOf = (team: number | null) => members.find(member => member.zone === 'team' && member.team === team)?.name ?? null
        return {
          pairings: pairingPlan!.pairings.map(({ sides, winner, walkover }) => ({ sides: sides.map(({ team, seed }) => [nameOf(team), seed]), winner: nameOf(winner), walkover })),
          standings: Object.fromEntries(standings!.map(({ team, rank, points }) => [nameOf(team), [rank, points]])),
        }
      }
      const before = await who()
      expect(before.pairings[2]!.sides).toEqual([['Person 1', 1], ['Person 2', 2]])

      const seat = (team: number) => ({ zone: 'team', team })
      expect((await send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: ev.players.p2.id, from: seat(2), to: seat(4), swapWith: ev.players.p4.id })).status).toBe(200)

      expect(await parties(ev)).toEqual([[1, 2], [4, 3], [1, 4]])
      expect(await who()).toEqual(before)
    })

    it('gives the place to whoever takes over a Seat from the Stands', async () => {
      const ev = await running(4)
      await play(ev, 'g1', 1, 4)
      expect((await send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: ev.host.id, from: { zone: 'stands' }, to: { zone: 'team', team: 1 }, swapWith: ev.players.p1.id })).status).toBe(200)

      expect(await parties(ev)).toEqual([[1, 4], [2, 3], [1, null]])
    })
  })

  describe('the pool warning', () => {
    it('counts the Pairings that are left and the Vetoes of the Parties still in', async () => {
      const ev = await running(4, { selectionMode: 'lucky_wheel', vetoAllowance: 2 }, { thirdPlace: false })
      const warning = async () => (await read(ev)).setGame!.poolWarning
      // Three Rounds and four Parties with two Vetoes each, for ten games.
      expect(await warning()).toEqual({ needed: 11, have: 10 })
      // One Round less, and Party 4 is out with its Vetoes.
      await walkover(ev, 1, 1)
      expect(await warning()).toBeNull()
      await testDb.db.delete(eventPoolGames).where(and(eq(eventPoolGames.eventId, ev.eventId), inArray(eventPoolGames.gameId, [ev.games.g1.id, ev.games.g2.id, ev.games.g3.id])))
      expect(await warning()).toEqual({ needed: 8, have: 7 })
    })
  })

  describe('Pick & Ban', () => {
    it('gives each Pairing its own turn: its two Parties choose, for one place', async () => {
      const ev = await running(3, { selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 45 })
      const turn = (kind: 'ban' | 'pick') => send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind })
      const choose = (turnId: string, who: Signed, game: Game) => send('POST', `/api/e/${ev.slug}/turns/${turnId}/choice`, who.cookie, { gameId: ev.games[game].id })
      expect((await read(ev)).pickBan).toMatchObject({ places: 1, parties: [2, 3], start: { ban: null, pick: null } })

      const { turnId } = await (await turn('pick')).json() as { turnId: string }
      expect(await errorOf(await choose(turnId, ev.players.p1, 'g1'))).toEqual({ status: 409, code: 'party_not_counted' })
      expect((await choose(turnId, ev.players.p2, 'g1')).status).toBe(200)
      expect(await (await choose(turnId, ev.players.p3, 'g2')).json()).toMatchObject({ revealed: true })
      const [waiting, ...more] = (await read(ev)).pickBan!.waiting
      expect(more).toEqual([])
      expect((await read(ev)).pickBan).toMatchObject({ places: 0, start: { ban: 'pick_waits', pick: 'pick_waits' } })
      pass()

      // The final waits for its Party, so no turn starts for it before the Result.
      const roundId = await hostSets(rig, ev, waiting!.gameId)
      pass()
      expect((await read(ev)).pickBan).toMatchObject({ places: 0, parties: [], start: { ban: 'pairing_waits', pick: 'pairing_waits' } })
      await hostEntersResult(rig, ev, roundId, wins(3, 2))
      expect((await read(ev)).pickBan).toMatchObject({ places: 1, parties: [1, 3], start: { ban: null, pick: null } })
    })

    // A turn and the pick that waits from it belong to the Pairing the turn was started for (31-turnierbaum-und-liga.md § A turn and its Pairing).
    const pickBan = { selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 45 }
    const startTurn = async (ev: Ev, kind: 'ban' | 'pick' = 'pick') => {
      const response = await send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind })
      expect(response.status).toBe(200)
      return (await response.json() as { turnId: string }).turnId
    }
    const choose = (ev: Ev, turnId: string, who: Signed, game: Game) => send('POST', `/api/e/${ev.slug}/turns/${turnId}/choice`, who.cookie, { gameId: ev.games[game].id })
    /** Both Parties of the turn pick the same game, so it waits. */
    async function pickTogether(ev: Ev, game: Game, one: Signed, two: Signed) {
      const turnId = await startTurn(ev)
      expect((await choose(ev, turnId, one, game)).status).toBe(200)
      expect(await (await choose(ev, turnId, two, game)).json()).toMatchObject({ revealed: true })
      pass()
      return turnId
    }
    /** Five Parties with Pairing 1 (4 against 5) open: the next turn is Pairing 3's (2 against 3). */
    async function fiveWithFirstOpen() {
      const ev = await running(5, pickBan)
      const first = await hostSets(rig, ev, ev.games.g1.id)
      pass()
      return { ev, first }
    }

    it('plays a turn\'s pick in the Pairing the turn was for, although an earlier Pairing can be played meanwhile', async () => {
      const { ev, first } = await fiveWithFirstOpen()
      const turnId = await startTurn(ev)
      expect((await choose(ev, turnId, ev.players.p2, 'g2')).status).toBe(200)

      // Pairing 2 (1 against 5) can be played from now on, but the turn is Pairing 3's to its end, and so is its pick.
      await hostEntersResult(rig, ev, first, wins(5, 4))
      expect(await plan(ev, ev.players.p1)).toMatchObject({ next: 3 })
      expect((await read(ev)).pickBan).toMatchObject({ turn: { id: turnId, parties: [2, 3] } })
      expect(await (await choose(ev, turnId, ev.players.p3, 'g2')).json()).toMatchObject({ revealed: true })
      pass()
      expect(await plan(ev)).toMatchObject({ next: 3 })
      expect((await read(ev)).pickBan).toMatchObject({ places: 0, waiting: [{ gameId: ev.games.g2.id, by: [2, 3] }] })

      const roundId = await hostSets(rig, ev, ev.games.g2.id)
      expect(await pairing(ev, 3)).toMatchObject({ roundId, state: 'running' })
      expect(await plan(ev)).toMatchObject({ next: 2 })
      // Put back, its game waits for the same Pairing again.
      await hostPutsBack(rig, ev, roundId)
      expect(await plan(ev)).toMatchObject({ next: 3 })
      expect((await read(ev)).pickBan!.waiting).toHaveLength(1)
    })

    it('gives the Pairing the game the Host sets in place of its pick, which waits no more', async () => {
      const { ev, first } = await fiveWithFirstOpen()
      await pickTogether(ev, 'g2', ev.players.p2, ev.players.p3)
      await hostEntersResult(rig, ev, first, wins(5, 4))

      const roundId = await hostSets(rig, ev, ev.games.g3.id)
      expect(await pairing(ev, 3)).toMatchObject({ roundId })
      const { pickBan: now } = await read(ev)
      expect(now).toMatchObject({ waiting: [], places: 1, parties: [1, 5], start: { pick: null } })
      expect(now!.open).toContain(ev.games.g2.id)
    })

    it('ends the running turn when the Host decides its Pairing without a game, and tells the feed', async () => {
      const { ev } = await fiveWithFirstOpen()
      const turnId = await startTurn(ev)
      expect((await choose(ev, turnId, ev.players.p2, 'g2')).status).toBe(200)
      pass(1000)

      expect((await walkover(ev, 3, 3)).status).toBe(200)
      expect((await read(ev)).pickBan).toMatchObject({ turn: null, last: { id: turnId, outcome: 'cancelled', choices: [] }, waiting: [] })
      expect(await errorOf(await choose(ev, turnId, ev.players.p3, 'g3'))).toEqual({ status: 409, code: 'turn_over' })
      const entries = (await readFeed(rig, ev.players.p1.cookie, ev.slug)).filter(entry => ['walkover_given', 'turn_dropped'].includes(entry.type))
      expect(entries.map(entry => entry.type).sort()).toEqual(['turn_dropped', 'walkover_given'])
      expect(entries.find(entry => entry.type === 'turn_dropped')).toMatchObject({ actor: null, params: { turnId, kind: 'pick', pairing: 3 } })
    })

    it('leaves the turn alone when the Host decides another Pairing', async () => {
      const ev = await running(5, pickBan)
      const turnId = await startTurn(ev)
      expect((await walkover(ev, 3, 3)).status).toBe(200)
      expect((await read(ev)).pickBan!.turn).toMatchObject({ id: turnId, parties: [4, 5] })
      expect(await feed(ev)).not.toContain('turn_dropped')
    })

    it('ends the running turn when a Correction or a changed Walkover gives its Pairing another Party, not when only the Score changes', async () => {
      const ev = await running(3, pickBan)
      const semi = await play(ev, 'g1', 2, 3)
      const turnId = await startTurn(ev, 'ban')
      expect((await choose(ev, turnId, ev.players.p2, 'g2')).status).toBe(200)
      pass(1000)
      expect((await enter(ev, semi, [{ team: 2, place: 1, score: '3' }, { team: 3, place: 2, score: '1' }])).status).toBe(200)
      expect((await read(ev)).pickBan!.turn).toMatchObject({ id: turnId })

      expect((await enter(ev, semi, wins(3, 2))).status).toBe(200)
      expect((await read(ev)).pickBan).toMatchObject({ turn: null, banned: [], parties: [1, 3], start: { ban: null } })
      expect((await readFeed(rig, ev.players.p1.cookie, ev.slug)).find(entry => entry.type === 'turn_dropped')).toMatchObject({ params: { turnId, kind: 'ban', pairing: 2 } })

      const other = await running(3, pickBan)
      expect((await walkover(other, 1, 2)).status).toBe(200)
      await startTurn(other)
      expect((await walkover(other, 1, 3)).status).toBe(200)
      expect((await read(other)).pickBan).toMatchObject({ turn: null, parties: [1, 3] })
      await startTurn(other)
      expect((await takeBack(other, 1)).status).toBe(200)
      expect((await read(other)).pickBan).toMatchObject({ turn: null, parties: [2, 3] })
    })

    it('lets a pick wait only while its Pairing has the Parties that made it', async () => {
      const ev = await running(3, pickBan)
      const semi = await play(ev, 'g1', 2, 3)
      await pickTogether(ev, 'g2', ev.players.p1, ev.players.p2)

      expect((await enter(ev, semi, wins(3, 2))).status).toBe(200)
      const { pickBan: now } = await read(ev)
      expect(now).toMatchObject({ waiting: [], places: 1, parties: [1, 3], start: { pick: null } })
      expect(now!.open).toContain(ev.games.g2.id)
      // The Correction taken back, the final has the Parties of the pick again.
      expect((await enter(ev, semi, wins(2, 3))).status).toBe(200)
      expect((await read(ev)).pickBan!.waiting).toHaveLength(1)
      expect((await walkover(ev, 2, 1)).status).toBe(200)
      expect((await read(ev)).pickBan!.waiting).toEqual([])
    })

    it('plays each of two waiting picks in its own Pairing, whichever the Host starts first', async () => {
      const ev = await running(4, pickBan)
      await pickTogether(ev, 'g1', ev.players.p1, ev.players.p4)
      // The Walkover opens the pick's game again and the next Pairing gets its turn; taken back, both picks wait.
      expect((await walkover(ev, 1, 1)).status).toBe(200)
      await pickTogether(ev, 'g2', ev.players.p2, ev.players.p3)
      expect((await takeBack(ev, 1)).status).toBe(200)
      expect((await read(ev)).pickBan!.waiting.map(pick => pick.gameId)).toEqual([ev.games.g1.id, ev.games.g2.id])

      const second = await hostSets(rig, ev, ev.games.g2.id)
      expect(await pairing(ev, 2)).toMatchObject({ roundId: second })
      const first = await hostSets(rig, ev, ev.games.g1.id)
      expect(await pairing(ev, 1)).toMatchObject({ roundId: first })
    })
  })

  describe('a Player who leaves while their Pairing plays', () => {
    const seat = (team: number) => ({ zone: 'team', team })
    const leave = (ev: Ev, who: Signed) => send('POST', `/api/e/${ev.slug}/remove-member`, ev.host.cookie, { userId: who.id, rotateInvite: false })
    const takeSeat = (ev: Ev, team: number) => send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: ev.host.id, from: { zone: 'stands' }, to: seat(team) })

    it('hands the open game, its Result and the place in the final to whoever takes the Seat over', async () => {
      const ev = await running(4)
      const roundId = await hostSets(rig, ev, ev.games.g1.id)
      expect((await leave(ev, ev.players.p4)).status).toBe(200)
      expect((await read(ev)).setGame).toMatchObject({ rejection: null })
      expect((await takeSeat(ev, 4)).status).toBe(200)
      // A sheet the Host opened before names the Player who left.
      const seen = [{ team: 1, userId: ev.players.p1.id }, { team: 4, userId: ev.players.p4.id }]
      expect(await errorOf(await send('PUT', `/api/e/${ev.slug}/rounds/${roundId}/result`, ev.host.cookie, { places: wins(4, 1), seen }))).toEqual({ status: 409, code: 'seat_changed' })

      await hostEntersResult(rig, ev, roundId, wins(4, 1))
      expect(await parties(ev)).toEqual([[1, 4], [2, 3], [4, null]])
      expect((await readFeed(rig, ev.host.cookie, ev.slug)).find(entry => entry.type === 'result_entered')).toMatchObject({ params: { first: [4], partyPlayers: { 4: ev.host.id } } })
    })

    it('does not hold up a running turn, and the Player who takes the Seat over chooses for the Party', async () => {
      const ev = await running(4, { selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 45 })
      const { turnId } = await (await send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind: 'pick' })).json() as { turnId: string }
      expect((await leave(ev, ev.players.p4)).status).toBe(200)
      expect((await takeSeat(ev, 4)).status).toBe(200)
      expect((await read(ev)).pickBan!.turn).toMatchObject({ id: turnId, parties: [1, 4], own: { team: 4, state: 'open' } })
      const choose = (who: Signed) => send('POST', `/api/e/${ev.slug}/turns/${turnId}/choice`, who.cookie, { gameId: ev.games.g1.id })
      expect((await choose(ev.host)).status).toBe(200)
      expect(await (await choose(ev.players.p1)).json()).toMatchObject({ revealed: true })
      const roundId = await hostSets(rig, ev, ev.games.g1.id)
      expect(await pairing(ev, 1)).toMatchObject({ roundId })
    })
  })

  describe('a Correction and the next game at the same moment', () => {
    it.each([['the Correction', true], ['the game', false]] as const)('never put a Party into a game it is out of (%s first)', async (_name, correctionFirst) => {
      const ev = await running(3)
      const semi = await play(ev, 'g1', 2, 3)
      const correct = () => enter(ev, semi, wins(3, 2))
      const next = () => set(ev, 'g2')
      const answers = correctionFirst ? await Promise.all([correct(), next()]) : (await Promise.all([next(), correct()])).reverse()
      const [corrected, started] = answers as [Response, Response]

      expect(started.status).toBe(200)
      const final = await pairing(ev, 2)
      expect(final.state).toBe('running')
      if (corrected.status === 200) expect(final.sides.map(side => side.team)).toEqual([1, 3])
      else {
        expect(await errorOf(corrected)).toEqual({ status: 409, code: 'pairing_begun' })
        expect(final.sides.map(side => side.team)).toEqual([1, 2])
      }
    })
  })

  describe('teams and Sessions', () => {
    /** Three teams of two; the second Session comes after the semi-final. */
    const teams = { format: 'teams', teamCount: 3, teamSize: 2 }
    const seats = [['p1', 1], ['p4', 1], ['p2', 2], ['p5', 2], ['p3', 3], ['p6', 3]] as const

    it('asks only the Pairing\'s two teams to be equal, and a later Session start only those still in', async () => {
      const ev = await startRunningEvent(rig, { ...bracketOf(6, teams), seats })
      const stands = (who: Signed) => send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: who.id, to: { zone: 'stands' } })

      // Team 1 has the Bye: it may be short while 2 and 3 play.
      expect((await stands(ev.players.p4)).status).toBe(200)
      expect((await read(ev)).setGame).toMatchObject({ rejection: null })
      await play(ev, 'g1', 3, 2)
      expect((await read(ev)).setGame).toMatchObject({ rejection: 'teams_uneven' })
      expect(await errorOf(await set(ev, 'g2'))).toEqual({ status: 409, code: 'teams_uneven' })
      await hostEndsSession(rig, ev)

      expect((await read(ev)).start).toMatchObject({ rejection: 'teams_uneven' })
      expect((await send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: ev.players.p4.id, to: { zone: 'team', team: 1 } })).status).toBe(200)
      // Team 2 is out: that it has nobody any more holds nothing up.
      await stands(ev.players.p2)
      await stands(ev.players.p5)
      expect((await read(ev)).start).toMatchObject({ rejection: null })
      await hostStartsSession(rig, ev)
      await play(ev, 'g2', 1, 3)
      expect((await read(ev)).end).toMatchObject({ complete: true })
      expect(await hostFinishes(rig, ev, { outcome: 'winner', winners: [1] })).toMatchObject({ winners: [1] })
    })

    it('asks every team at the first start', async () => {
      const ev = await setUpEvent(rig, { ...bracketOf(6, teams), seats: seats.slice(0, 4) })
      expect((await read(ev)).start).toMatchObject({ rejection: 'teams_empty' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/sessions/start`, ev.host.cookie))).toEqual({ status: 409, code: 'teams_empty' })
      expect((await testDb.db.select().from(events).where(eq(events.id, ev.eventId)))[0]!.seeding).toBeNull()
    })
  })

  describe('after the Finish', () => {
    it('gives the ceremony, the Archive and the Share image the bracket\'s one Winner and its ranks', async () => {
      const ev = await running(4)
      await play(ev, 'g1', 4, 1)
      await play(ev, 'g2', 3, 2)
      await play(ev, 'g3', 4, 3)
      await hostFinishes(rig, ev, { outcome: 'winner', winners: [4] })
      await hostStartsCeremony(rig, ev)
      pass(60 * MINUTE)

      const entryOf = async (who: Signed) => (await (await send('GET', '/api/archive', who.cookie)).json() as ArchiveView).events[0]
      expect(await entryOf(ev.players.p1)).toMatchObject({ gameCount: 3, winners: [{ position: 4, player: { name: 'Person 4' } }], rank: 3 })
      expect(await entryOf(ev.players.p3)).toMatchObject({ rank: 2 })
      const row = (await testDb.db.select().from(events).where(eq(events.id, ev.eventId)))[0]!
      expect(await shareImageSource(testDb.db, row, { id: ev.players.p1.id, isHost: false }, clock.now())).toMatchObject({ standings: [{ team: 4, rank: 1, points: 2 }, { team: 3, rank: 2, points: 1 }, { team: 1, rank: 3 }, { team: 2, rank: 3 }], pairingPlan: { kind: 'bracket', host: null } })
      expect(await errorOf(await takeBack(ev, 1))).toMatchObject({ status: 409 })
    })
  })

  describe('an Event without a plan', () => {
    it('is what it was: no Pairings, no seeding, no Pairing on its Rounds, every Party in every Round', async () => {
      const ev = await startRunningEvent(rig, { ...bracketOf(3), settings: { format: 'ffa', teamCount: 3, teamSize: 1, gameCount: 2, pointsTable: { preset: 'linear', values: [2, 1, 0] } } })
      const view = await read(ev)
      expect(view.pairingPlan).toBeNull()
      expect(view.settings!.pairingPlan).toBeNull()
      const roundId = await hostSets(rig, ev, ev.games.g1.id)
      expect(await errorOf(await enter(ev, roundId, wins(1, 2)))).toEqual({ status: 400, code: 'invalid_result' })
      await hostEntersResult(rig, ev, roundId, [{ team: 1, place: 1 }, { team: 2, place: 1 }, { team: 3, place: 3 }])
      expect(await standings(ev)).toEqual([[1, 1, 2], [2, 1, 2], [3, 3, 0]])
      expect(await errorOf(await walkover(ev, 1, 1))).toEqual({ status: 404, code: 'pairing_not_found' })
      expect(await feed(ev)).not.toContain('pairings_drawn')
      const [row] = await testDb.db.select().from(events).where(eq(events.id, ev.eventId))
      expect(row).toMatchObject({ pairingPlan: null, seeding: null, walkovers: null })
      expect(await testDb.db.select().from(rounds).where(and(eq(rounds.eventId, ev.eventId), isNull(rounds.pairing)))).toHaveLength(1)
    })
  })
})
