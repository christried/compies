import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { activity, catchupTurns, draws, rounds } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import type { ActivityEntry } from '../../shared/activity'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { clockToEnd, hostEntersResult, hostSets, hostSpins, playerVetoes, readEvent, readFeed, startRunningEvent, type Rig, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// Loser's Pick (#665, spec #1060 stories 23 to 36): the Trailing Party picks every next game from the Game pool, and the Lucky Wheel decides
// while no single Party trails. Through the HTTP API with the in-memory room and a test clock: whose turn it is, the pick and its Draw, the Veto
// on it, every refusal, the spin, the Host's set, the Event read, the Activity feed and the Tie's last game.
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  a1: { provider: 'discord', id: '2', name: 'Anna', email: 'a1@example.com', image: undefined },
  a2: { provider: 'discord', id: '3', name: 'Arne', email: 'a2@example.com', image: undefined },
  b1: { provider: 'twitch', id: '4', name: 'Bea', email: 'b1@example.com', image: undefined },
  b2: { provider: 'twitch', id: '5', name: 'Ben', email: 'b2@example.com', image: undefined },
  c1: { provider: 'twitch', id: '6', name: 'Cem', email: 'c1@example.com', image: undefined },
  c2: { provider: 'twitch', id: '7', name: 'Cleo', email: 'c2@example.com', image: undefined },
  stands: { provider: 'twitch', id: '8', name: 'Susi', email: 's@example.com', image: undefined },
} as const
const T0 = '2090-10-30T10:00:00.000Z'
const MINUTE = 60_000
const LINEAR_3 = { preset: 'linear', values: [2, 1, 0] } as const
const settings = { teamCount: 3, teamSize: 2, pointsTable: LINEAR_3, gameCount: 6, selectionMode: 'losers_pick', vetoAllowance: 1 } as const
const seats = [['a1', 1], ['a2', 1], ['b1', 2], ['b2', 2], ['c1', 3], ['c2', 3], ['stands', 'stands']] as const
const POOL = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'] as const
type GameKey = (typeof POOL)[number] | 'Library'
const games = [...POOL.map(name => ({ key: name, values: { name, youtubeId: 'abcdefghijk', clipStart: 0, clipLength: 30 }, pool: true })), { key: 'Library' as const, values: { name: 'Library' }, pool: false }]

/** Team 1 first, team 2 second, team 3 last: team 3 trails alone. */
const CLEAR = [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }]
/** Team 1 first, teams 2 and 3 share the second Place: both trail together. */
const SHARED_LAST = [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 2 }]
/** Every Party on the first Place: all level, nobody trails. */
const LEVEL = [{ team: 1, place: 1 }, { team: 2, place: 1 }, { team: 3, place: 1 }]

describe('Loser\'s Pick (#665)', () => {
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
  afterEach(() => vi.unstubAllEnvs())

  const send = sendVia(() => request)
  type Ev = Awaited<ReturnType<typeof startRunningEvent<keyof typeof players, GameKey>>>

  const running = (overrides: Record<string, unknown> = {}, pool: readonly GameKey[] = POOL) => startRunningEvent(rig, {
    host, players, seats, settings: { ...settings, ...overrides }, games: games.filter(game => game.key === 'Library' || pool.includes(game.key)), sessions: 1, quiet: 'room-and-feed',
  })

  /** A minute passes: two Rounds never begin at the same instant. */
  const tick = () => clock.set(new Date(clock.now().getTime() + MINUTE))

  /** The Host sets the game and enters its Result: a played Round. */
  async function play(ev: Ev, game: GameKey, places: readonly { team: number, place: number }[] = CLEAR) {
    tick()
    const roundId = await hostSets(rig, ev, ev.games[game].id)
    await hostEntersResult(rig, ev, roundId, places)
    return roundId
  }

  const pick = (ev: Ev, player: Signed, game: GameKey) => send('POST', `/api/e/${ev.slug}/picks`, player.cookie, { gameId: ev.games[game].id })
  /** The Player picks the game; answers the Round and the Draw. */
  async function picks(ev: Ev, player: Signed, game: GameKey) {
    tick()
    const response = await pick(ev, player, game)
    expect(response.status, await response.clone().text()).toBe(200)
    return await response.json() as { roundId: string, drawId: string, team: number }
  }
  const spin = (ev: Ev) => send('POST', `/api/e/${ev.slug}/rounds/spin`, ev.host.cookie)
  const read = (ev: Ev, viewer: Signed = ev.host) => readEvent(rig, viewer.cookie, ev.slug)
  const turnOf = async (ev: Ev, viewer: Signed = ev.host) => (await read(ev, viewer)).picks
  const wheelNames = async (ev: Ev, viewer: Signed = ev.host) => (await read(ev, viewer)).wheel?.slices?.map(slice => slice.name)
  const drawRows = async (ev: Ev) => (await testDb.db.select({ draw: draws }).from(draws).innerJoin(rounds, eq(draws.roundId, rounds.id)).where(eq(rounds.eventId, ev.eventId)).orderBy(draws.committedAt)).map(row => row.draw)
  /** The entries of these types as a Player of team 1 reads them, oldest first. */
  async function entries<T extends ActivityEntry['type']>(ev: Ev, ...types: T[]) {
    return (await readFeed(rig, ev.players.a1.cookie, ev.slug, 'limit=100')).filter(entry => (types as string[]).includes(entry.type)).reverse() as Extract<ActivityEntry, { type: T }>[]
  }

  describe('the settings', () => {
    it('are accepted for a new Event: the Game pool open to everyone, the Veto allowance as the Lucky Wheel\'s', async () => {
      const ev = await running({ vetoAllowance: undefined })

      expect((await read(ev)).settings).toMatchObject({ selectionMode: 'losers_pick', hiddenWheel: false, poolPreview: true, loserAdvantage: false, vetoAllowance: 3 })
    })

    it('refuse a Hidden wheel and a Pool preview that is off', async () => {
      const ev = await running()
      const patch = (change: Record<string, unknown>) => send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: change })

      expect(await errorOf(await patch({ hiddenWheel: true }))).toEqual({ status: 400, code: 'wheel_options_without_wheel' })
      expect(await errorOf(await patch({ poolPreview: false }))).toEqual({ status: 400, code: 'pool_preview_fixed' })
      expect(await errorOf(await patch({ loserAdvantage: true }))).toEqual({ status: 400, code: 'wheel_options_without_wheel' })
    })
  })

  describe('the Event read', () => {
    it('shows the Game pool to every Member: a Player, the Stands and the Host', async () => {
      const ev = await running()
      const names = [...POOL]

      for (const viewer of [ev.players.c1, ev.players.a1, ev.players.stands, ev.host]) {
        const view = await read(ev, viewer)
        expect(view.pool?.map(game => game.name)).toEqual(names)
        // The games still left, in the same read: the wheel's slices, for a pick as for a spin.
        expect(view.wheel?.slices?.map(slice => slice.name)).toEqual(names)
      }
    })

    it('carries no pick turn without the mode, and none while no Session runs', async () => {
      const lucky = await running({ selectionMode: 'lucky_wheel' })
      await play(lucky, 'Alpha')
      expect(await turnOf(lucky, lucky.players.c1)).toBeNull()
      expect(await errorOf(await pick(lucky, lucky.players.c1, 'Bravo'))).toEqual({ status: 409, code: 'no_losers_pick' })

      await resetDatabase(testDb.db)
      const ev = await running()
      await play(ev, 'Alpha')
      expect((await send('POST', `/api/e/${ev.slug}/sessions/end`, ev.host.cookie)).status).toBe(200)
      expect(await turnOf(ev, ev.players.c1)).toBeNull()
      expect(await errorOf(await pick(ev, ev.players.c1, 'Bravo'))).toEqual({ status: 409, code: 'no_running_session' })
    })
  })

  describe('whose turn it is', () => {
    it('is the wheel\'s for the first game: nobody trails yet, and the Host spins as under the Lucky Wheel', async () => {
      const ev = await running()

      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 1, number: 1, closed: null, trailing: [], picker: null, vetoed: 0, own: { team: 3, rejection: 'wheel_decides' } })
      expect((await read(ev)).setGame?.spinRejection).toBeNull()
      expect(await errorOf(await pick(ev, ev.players.c1, 'Alpha'))).toEqual({ status: 409, code: 'wheel_decides' })

      tick()
      const { drawId } = await hostSpins(rig, ev)
      expect((await drawRows(ev)).map(row => [row.id, row.kind, row.team])).toEqual([[drawId, 'spin', null]])
    })

    it('is the one Trailing Party\'s once a Result is in, and every Member reads who picks', async () => {
      const ev = await running()
      await play(ev, 'Alpha')

      const open = { forRound: 2, number: 2, closed: null, trailing: [3], picker: 3, vetoed: 0 }
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ ...open, own: { team: 3, rejection: null } })
      expect(await turnOf(ev, ev.players.a1)).toMatchObject({ ...open, own: { team: 1, rejection: 'not_picking' } })
      expect(await turnOf(ev, ev.players.stands)).toMatchObject({ ...open, own: null })
      expect(await turnOf(ev)).toMatchObject({ ...open, own: null })
    })

    it('is the wheel\'s while two Parties trail together, and while every Party is level', async () => {
      const ev = await running()
      await play(ev, 'Alpha', SHARED_LAST)

      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ closed: null, trailing: [2, 3], picker: null, own: { rejection: 'wheel_decides' } })
      expect(await errorOf(await pick(ev, ev.players.c1, 'Bravo'))).toEqual({ status: 409, code: 'wheel_decides' })
      expect(await errorOf(await pick(ev, ev.players.b1, 'Bravo'))).toEqual({ status: 409, code: 'wheel_decides' })
      expect((await read(ev)).setGame?.spinRejection).toBeNull()

      await resetDatabase(testDb.db)
      const level = await running()
      await play(level, 'Alpha', LEVEL)
      expect(await turnOf(level, level.players.c1)).toMatchObject({ closed: null, trailing: [], picker: null, own: { rejection: 'wheel_decides' } })
      expect((await spin(level)).status).toBe(200)
    })
  })

  describe('the spin', () => {
    it('is refused while exactly one Party trails: that Party picks', async () => {
      const ev = await running()
      await play(ev, 'Alpha')

      expect((await read(ev)).setGame).toMatchObject({ rejection: null, spinRejection: 'party_picks' })
      expect(await errorOf(await spin(ev))).toEqual({ status: 409, code: 'party_picks' })
      expect(await drawRows(ev)).toHaveLength(1)
    })

    it('is open while a drawn game awaits its Result: nobody picks then', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      tick()
      await hostSets(rig, ev, ev.games.Bravo.id)

      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ closed: 'result_awaited', picker: null, own: { rejection: 'result_awaited' } })
      expect(await errorOf(await pick(ev, ev.players.c1, 'Charlie'))).toEqual({ status: 409, code: 'result_awaited' })
      expect((await read(ev)).setGame?.spinRejection).toBeNull()
      tick()
      expect((await spin(ev)).status).toBe(200)
    })
  })

  describe('a pick', () => {
    it('opens a Draw of its own kind with the Clip and the Veto window, at once and for everyone', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      notifier.clear()

      const { roundId, drawId, team } = await picks(ev, ev.players.c2, 'Charlie')

      expect(team).toBe(3)
      const [, row] = await drawRows(ev)
      expect(row).toMatchObject({ id: drawId, roundId, kind: 'pick', team: 3, source: 'pool', gameId: ev.games.Charlie.id, spinStartAt: null, outcome: null })
      // Timed like a game the Host set: it stops at its commit, and its window ends 30 s after its Clip of 30 s.
      expect(row!.stopAt).toEqual(row!.committedAt)
      expect(row!.vetoEndsAt!.getTime() - row!.stopAt.getTime()).toBe(60_000)
      // Every Member knows the game from the commit on: the Veto window's card and the Clip.
      for (const viewer of [ev.players.a1, ev.players.c1, ev.players.stands]) {
        const view = await read(ev, viewer)
        // The window names the picking Party (#1064): its block says who picked, never the Player.
        expect(view.vetoes?.draw).toMatchObject({ drawId, kind: 'pick', team: 3, stopAt: row!.stopAt.toISOString(), game: { name: 'Charlie' } })
        expect(view.clip).toMatchObject({ drawId, startAt: row!.stopAt.toISOString(), game: { name: 'Charlie' } })
        // The pick is no spin: the wheel replays nothing.
        expect(view.wheel?.spin).toBeNull()
      }
      // The Round is being drawn, so the turn is closed for everyone and the dock's actions wait.
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ closed: 'round_being_drawn', picker: null, own: { rejection: 'round_being_drawn' } })
      expect((await read(ev)).setGame).toMatchObject({ rejection: 'round_being_drawn', spinRejection: 'round_being_drawn' })
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(['event.changed', 'activity.added'])
    })

    it('is set once its window ends without a Veto, and is the Round\'s game', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      const { roundId, drawId } = await picks(ev, ev.players.c1, 'Charlie')

      await clockToEnd(rig, drawId)

      const view = await read(ev)
      expect(view.rounds).toMatchObject([{ id: roundId, game: { name: 'Charlie' } }])
      expect(await wheelNames(ev)).toEqual(['Bravo', 'Delta', 'Echo', 'Foxtrot'])
      await hostEntersResult(rig, ev, roundId, CLEAR)
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 3, number: 3, closed: null, picker: 3 })
    })

    it('is set at once when no other Party has a Veto left: no window opens', async () => {
      // Only the picking Party has Vetoes: its own do not count for its pick.
      const ev = await running({ vetoAllowance: 0, handicap: [0, 0, 2] })
      await play(ev, 'Alpha')

      const { roundId } = await picks(ev, ev.players.c1, 'Charlie')

      const [, row] = await drawRows(ev)
      expect(row).toMatchObject({ kind: 'pick', team: 3, vetoEndsAt: null, outcome: 'set' })
      expect((await read(ev, ev.players.a1)).rounds).toMatchObject([{ id: roundId, game: { name: 'Charlie' } }])
      expect((await read(ev, ev.players.a1)).vetoes?.draw).toBeNull()
    })

    it('refuses a second Player of the Party: the first to confirm picked', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      await picks(ev, ev.players.c1, 'Charlie')

      expect(await errorOf(await pick(ev, ev.players.c2, 'Delta'))).toEqual({ status: 409, code: 'round_being_drawn' })
      expect(await drawRows(ev)).toHaveLength(2)

      // Without a window the pick is set at once, and its game awaits the Result: the teammate is refused all the same.
      await resetDatabase(testDb.db)
      const direct = await running({ vetoAllowance: 0 })
      await play(direct, 'Alpha')
      await picks(direct, direct.players.c1, 'Charlie')
      expect(await errorOf(await pick(direct, direct.players.c2, 'Delta'))).toEqual({ status: 409, code: 'result_awaited' })
      expect(await drawRows(direct)).toHaveLength(2)
    })

    it('refuses a Player of another Party, a Member on the Stands and the Host', async () => {
      const ev = await running()
      await play(ev, 'Alpha')

      expect(await errorOf(await pick(ev, ev.players.a1, 'Charlie'))).toEqual({ status: 409, code: 'not_picking' })
      expect(await errorOf(await pick(ev, ev.players.b2, 'Charlie'))).toEqual({ status: 409, code: 'not_picking' })
      expect(await errorOf(await pick(ev, ev.players.stands, 'Charlie'))).toEqual({ status: 403, code: 'not_a_player' })
      expect(await errorOf(await pick(ev, ev.host, 'Charlie'))).toEqual({ status: 403, code: 'not_a_player' })
      expect(await drawRows(ev)).toHaveLength(1)
    })

    it('refuses a game outside the Game pool: played, from the library only, or no game at all', async () => {
      const ev = await running()
      await play(ev, 'Alpha')

      expect(await errorOf(await pick(ev, ev.players.c1, 'Alpha'))).toEqual({ status: 409, code: 'game_not_in_pool' })
      expect(await errorOf(await pick(ev, ev.players.c1, 'Library'))).toEqual({ status: 409, code: 'game_not_in_pool' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/picks`, ev.players.c1.cookie, { gameId: 'kein-spiel' }))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/picks`, ev.players.c1.cookie, {}))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await drawRows(ev)).toHaveLength(1)
    })

    it('stores and names the Party, never the Player who pressed', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      await picks(ev, ev.players.c1, 'Charlie')

      const stored = await testDb.db.select().from(activity).where(eq(activity.eventId, ev.eventId))
      expect(stored.filter(row => row.type === 'game_picked').map(row => row.actorId)).toEqual([null])
      expect(JSON.stringify(await drawRows(ev))).not.toContain(ev.players.c1.id)
      expect(JSON.stringify(stored.filter(row => row.type === 'game_picked'))).not.toContain(ev.players.c1.id)
    })
  })

  describe('the Veto on a pick', () => {
    it('is refused for the picking Party, with Vetoes left or not', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      const { drawId } = await picks(ev, ev.players.c1, 'Charlie')

      expect((await read(ev, ev.players.c2)).vetoes?.own).toMatchObject({ team: 3, cast: false, rejection: 'own_pick' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/draws/${drawId}/veto`, ev.players.c1.cookie))).toEqual({ status: 409, code: 'own_pick' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/draws/${drawId}/veto`, ev.players.c2.cookie))).toEqual({ status: 409, code: 'own_pick' })
      expect((await read(ev, ev.players.a1)).vetoes?.own).toMatchObject({ team: 1, rejection: null })
    })

    it('of another Party takes the game out of the Game pool and sends the turn back to the same Party', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      const first = await picks(ev, ev.players.c1, 'Charlie')
      await playerVetoes(rig, ev, first.drawId, ev.players.a1)
      await clockToEnd(rig, first.drawId)

      expect(await wheelNames(ev, ev.players.c1)).toEqual(['Bravo', 'Delta', 'Echo', 'Foxtrot'])
      // The same Round waits: the turn is the same Party's again, for the same game number.
      expect(await turnOf(ev, ev.players.c2)).toMatchObject({ forRound: 2, number: 2, closed: null, trailing: [3], picker: 3, vetoed: 1, own: { team: 3, rejection: null } })
      expect((await read(ev)).setGame).toMatchObject({ respin: true, spinRejection: 'party_picks' })
      expect(await errorOf(await pick(ev, ev.players.c1, 'Charlie'))).toEqual({ status: 409, code: 'game_not_in_pool' })

      const second = await picks(ev, ev.players.c2, 'Delta')
      expect(second.roundId).toBe(first.roundId)
      expect((await drawRows(ev)).slice(1).map(row => [row.kind, row.team, row.outcome])).toEqual([['pick', 3, 'vetoed'], ['pick', 3, null]])
    })

    // „2. Pick“ counts the Party's own picks that were vetoed, not every Draw of the Round that waits (review of 0.30, spec finding 1).
    it('counts no vetoed Host set as a pick: the Party\'s first pick after it is its first', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      tick()
      const set = await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.Bravo.id, vetoAllowed: true })
      expect(set.status).toBe(200)
      const [, setDraw] = await drawRows(ev)
      await playerVetoes(rig, ev, setDraw!.id, ev.players.a1)
      await clockToEnd(rig, setDraw!.id)

      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 2, picker: 3, vetoed: 0, own: { rejection: null } })
    })

    it('leaves a spin\'s Veto as it is: every Party may cast on a game the wheel drew', async () => {
      const ev = await running()
      tick()
      const { drawId } = await hostSpins(rig, ev)
      const [row] = await drawRows(ev)
      clock.set(row!.stopAt)

      expect((await read(ev, ev.players.c1)).vetoes?.own).toMatchObject({ team: 3, rejection: null })
      await playerVetoes(rig, ev, drawId, ev.players.c1)
    })
  })

  describe('the Host\'s set', () => {
    it('works at any time: in the Party\'s turn, after a vetoed pick, and with a library game', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      expect((await read(ev)).setGame?.rejection).toBeNull()

      // In the Party's turn: the Host sets, and the pick for this game is over.
      tick()
      const set = await hostSets(rig, ev, ev.games.Bravo.id)
      expect((await drawRows(ev)).at(-1)).toMatchObject({ kind: 'set', team: null, roundId: set })
      await hostEntersResult(rig, ev, set, CLEAR)

      // After a vetoed pick: the Host's game goes into the Round that waits.
      const vetoed = await picks(ev, ev.players.c1, 'Charlie')
      await playerVetoes(rig, ev, vetoed.drawId, ev.players.b1)
      await clockToEnd(rig, vetoed.drawId)
      tick()
      expect(await hostSets(rig, ev, ev.games.Delta.id)).toBe(vetoed.roundId)
      await hostEntersResult(rig, ev, vetoed.roundId, CLEAR)

      // A library game works too, as in every mode.
      expect((await read(ev)).setGame?.rejection).toBeNull()
      tick()
      await hostSets(rig, ev, ev.games.Library.id)
    })

    it('may allow a Veto, which every Party may cast: the Host\'s game is nobody\'s pick', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      tick()
      const response = await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.Bravo.id, vetoAllowed: true })
      expect(response.status).toBe(200)

      expect((await read(ev, ev.players.c1)).vetoes).toMatchObject({ draw: { kind: 'set', team: null }, own: { team: 3, rejection: null } })
    })
  })

  describe('the Activity feed', () => {
    it('says which Party picked which game, with the Team name of its moment', async () => {
      const ev = await running()
      expect((await send('POST', `/api/e/${ev.slug}/team-word`, ev.players.c2.cookie, { word: 'Gurken' })).status).toBe(200)
      await play(ev, 'Alpha')
      const { roundId, drawId } = await picks(ev, ev.players.c1, 'Charlie')
      expect((await send('POST', `/api/e/${ev.slug}/teams/3/reset-name`, ev.host.cookie)).status).toBe(200)

      const [entry] = await entries(ev, 'game_picked')
      // The game is named at once: a pick stops at its commit, as a game the Host set.
      expect(entry).toMatchObject({ type: 'game_picked', actor: null, people: {}, games: { [ev.games.Charlie.id]: 'Charlie' }, params: { roundId, drawId, gameId: ev.games.Charlie.id, team: 3, teamNames: { 3: 'Gurken' } } })
      expect(JSON.stringify(entry)).not.toContain(ev.players.c1.id)
    })

    it('says that a Party is picking when its turn opens, once per Party and Round, also after a Veto', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      notifier.clear()

      // The turn opened with the Result; the first read after it writes the entry, and the room hears of it alone.
      await read(ev, ev.players.a1)
      expect(await entries(ev, 'pick_turn')).toMatchObject([{ actor: null, people: {}, params: { team: 3, number: 2, teamNames: { 3: null } } }])
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(['activity.added'])
      notifier.clear()
      await read(ev)
      await read(ev, ev.players.c1)
      expect(await entries(ev, 'pick_turn')).toHaveLength(1)
      expect(notifier.messages(ev.eventId)).toEqual([])

      // A vetoed pick sends the turn back to the same Party for the same Round: no second entry.
      const { roundId, drawId } = await picks(ev, ev.players.c1, 'Charlie')
      await playerVetoes(rig, ev, drawId, ev.players.a1)
      await clockToEnd(rig, drawId)
      await read(ev)
      expect(await entries(ev, 'pick_turn')).toHaveLength(1)

      // The Round after it has its own turn, once its game's Result is in.
      await picks(ev, ev.players.c1, 'Delta')
      await clockToEnd(rig, (await drawRows(ev)).at(-1)!.id)
      await read(ev)
      expect(await entries(ev, 'pick_turn')).toHaveLength(1)
      await hostEntersResult(rig, ev, roundId, CLEAR)
      await read(ev)
      expect((await entries(ev, 'pick_turn')).map(entry => [entry.params.team, entry.params.number])).toEqual([[3, 2], [3, 3]])
      const turns = await testDb.db.select().from(catchupTurns).where(eq(catchupTurns.eventId, ev.eventId)).orderBy(catchupTurns.forRound)
      expect(turns.map(row => [row.kind, row.forRound, row.team])).toEqual([['pick', 2, 3], ['pick', 3, 3]])
    })

    it('says that the wheel decides while several Parties trail together, once per Round', async () => {
      const ev = await running()
      await play(ev, 'Alpha', SHARED_LAST)
      notifier.clear()

      await read(ev, ev.players.b1)
      await read(ev)
      expect(await entries(ev, 'wheel_decides')).toMatchObject([{ actor: null, people: {}, games: {}, params: { number: 2 } }])
      expect(await entries(ev, 'pick_turn')).toEqual([])
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(['activity.added'])
      const turns = await testDb.db.select().from(catchupTurns).where(eq(catchupTurns.eventId, ev.eventId))
      expect(turns.map(row => [row.kind, row.forRound, row.team])).toEqual([['wheel', 2, null]])
    })

    it('says nothing for the first game, and nothing while every Party is level', async () => {
      const ev = await running()
      await read(ev)
      await play(ev, 'Alpha', LEVEL)
      await read(ev)

      expect(await entries(ev, 'wheel_decides', 'pick_turn')).toEqual([])
    })

    it('says nothing of a turn while the game before awaits its Result', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      await picks(ev, ev.players.c1, 'Charlie')
      await read(ev)
      await clockToEnd(rig, (await drawRows(ev)).at(-1)!.id)
      await read(ev)

      // The pick came before any read, so its turn was never told; the next turn waits for the Result.
      expect(await entries(ev, 'pick_turn')).toEqual([])
    })
  })

  describe('free-for-all', () => {
    const three = { one: players.a1, two: players.b1, three: players.c1 } as const
    const ffa = { format: 'ffa', teamCount: 3, teamSize: 1, pointsTable: LINEAR_3, gameCount: 6, selectionMode: 'losers_pick', vetoAllowance: 1 } as const

    it('lets the Player who trails pick, and the feed names that Player as the Party', async () => {
      const ev = await startRunningEvent(rig, { host, players: three, seats: [['one', 1], ['two', 2], ['three', 3]], settings: ffa, games, sessions: 1, quiet: 'room-and-feed' })
      tick()
      await hostEntersResult(rig, ev, await hostSets(rig, ev, ev.games.Alpha.id), CLEAR)

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/picks`, ev.players.two.cookie, { gameId: ev.games.Charlie.id }))).toEqual({ status: 409, code: 'not_picking' })
      tick()
      const response = await send('POST', `/api/e/${ev.slug}/picks`, ev.players.three.cookie, { gameId: ev.games.Charlie.id })
      expect(response.status).toBe(200)
      const { drawId } = await response.json() as { drawId: string }
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/draws/${drawId}/veto`, ev.players.three.cookie))).toEqual({ status: 409, code: 'own_pick' })

      const feed = await readFeed(rig, ev.players.one.cookie, ev.slug, 'limit=100')
      expect(feed.find(found => found.type === 'game_picked')).toMatchObject({ actor: null, people: { [ev.players.three.id]: 'Cem' }, params: { team: 3, partyPlayers: { 3: ev.players.three.id } } })
    })
  })

  describe('the Tie\'s last game', () => {
    it('follows the same rule: the Party below the tied leaders picks it', async () => {
      const ev = await running({ gameCount: 2 })
      await play(ev, 'Alpha', [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }])
      await play(ev, 'Bravo', [{ team: 2, place: 1 }, { team: 1, place: 2 }, { team: 3, place: 3 }])
      expect((await read(ev)).end).toMatchObject({ complete: true, tie: [1, 2] })
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ closed: 'game_count_reached', picker: null })

      expect((await send('POST', `/api/e/${ev.slug}/last-game`, ev.host.cookie)).status).toBe(200)

      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 3, number: 3, closed: null, trailing: [3], picker: 3, own: { rejection: null } })
      expect(await errorOf(await spin(ev))).toEqual({ status: 409, code: 'party_picks' })
      await picks(ev, ev.players.c1, 'Charlie')
    })

    it('is the wheel\'s when the tied Parties are all there are: every Party is level', async () => {
      const two = { a1: players.a1, a2: players.a2, b1: players.b1, b2: players.b2 } as const
      const ev = await startRunningEvent(rig, {
        host, players: two, seats: [['a1', 1], ['a2', 1], ['b1', 2], ['b2', 2]], settings: { ...settings, teamCount: 2, pointsTable: { preset: 'linear', values: [1, 0] }, gameCount: 2 }, games, sessions: 1, quiet: 'room-and-feed',
      })
      const result = async (game: GameKey, places: { team: number, place: number }[]) => {
        tick()
        await hostEntersResult(rig, ev, await hostSets(rig, ev, ev.games[game].id), places)
      }
      await result('Alpha', [{ team: 1, place: 1 }, { team: 2, place: 2 }])
      await result('Bravo', [{ team: 2, place: 1 }, { team: 1, place: 2 }])
      expect((await send('POST', `/api/e/${ev.slug}/last-game`, ev.host.cookie)).status).toBe(200)

      expect((await readEvent(rig, ev.players.b1.cookie, ev.slug)).picks).toMatchObject({ closed: null, trailing: [], picker: null, own: { rejection: 'wheel_decides' } })
      tick()
      await hostSpins(rig, ev)
    })
  })
})
