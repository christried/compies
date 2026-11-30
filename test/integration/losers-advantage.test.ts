import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { activity, bans, catchupTurns } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import type { ActivityEntry } from '../../shared/activity'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { clockToEnd, clockToStop, hostEntersResult, hostPutsBack, hostSets, hostSpins, playerVetoes, readEvent, readFeed, startRunningEvent, type Rig, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// Loser's Advantage (#666, spec #1060 stories 5 to 21): before a Round is drawn, each Trailing Party may ban one game from the wheel, once the
// game before has its Result (the turn timing, #665). Through
// the HTTP API with the in-memory room and a test clock: the ban and the pass, every refusal, the turn in the Event read, the Activity feed and
// the Host's pool warning.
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
const settings = { teamCount: 3, teamSize: 2, pointsTable: LINEAR_3, gameCount: 6, selectionMode: 'lucky_wheel', vetoAllowance: 1, hiddenWheel: false, loserAdvantage: true } as const
const seats = [['a1', 1], ['a2', 1], ['b1', 2], ['b2', 2], ['c1', 3], ['c2', 3], ['stands', 'stands']] as const
const POOL = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'] as const
type GameKey = (typeof POOL)[number] | 'Library'
const games = [...POOL.map(name => ({ key: name, values: { name }, pool: true })), { key: 'Library' as const, values: { name: 'Library' }, pool: false }]

/** Team 1 first, team 2 second, team 3 last: team 3 trails alone. */
const CLEAR = [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }]
/** Team 1 first, teams 2 and 3 share the second Place: both trail together. */
const SHARED_LAST = [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 2 }]
/** Every Party on the first Place: all level, nobody trails. */
const LEVEL = [{ team: 1, place: 1 }, { team: 2, place: 1 }, { team: 3, place: 1 }]

describe('Loser\'s Advantage (#666)', () => {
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

  const ban = (ev: Ev, player: Signed, game: GameKey) => send('POST', `/api/e/${ev.slug}/bans`, player.cookie, { gameId: ev.games[game].id })
  const pass = (ev: Ev, player: Signed) => send('POST', `/api/e/${ev.slug}/bans/pass`, player.cookie)
  const read = (ev: Ev, viewer: Signed = ev.host) => readEvent(rig, viewer.cookie, ev.slug)
  const turnOf = async (ev: Ev, viewer: Signed = ev.host) => (await read(ev, viewer)).bans
  const wheelNames = async (ev: Ev, viewer: Signed = ev.host) => (await read(ev, viewer)).wheel?.slices?.map(slice => slice.name)
  const banRows = async (ev: Ev) => (await testDb.db.select().from(bans).where(eq(bans.eventId, ev.eventId)).orderBy(bans.forRound, bans.team)).map(row => ({ team: row.team, forRound: row.forRound, gameId: row.gameId }))
  /** The entries of these types as a Player of team 1 reads them, oldest first. */
  async function entries<T extends ActivityEntry['type']>(ev: Ev, ...types: T[]) {
    return (await readFeed(rig, ev.players.a1.cookie, ev.slug, 'limit=100')).filter(entry => (types as string[]).includes(entry.type)).reverse() as Extract<ActivityEntry, { type: T }>[]
  }

  describe('the turn', () => {
    it('is not there without the option, and closed before the first Result', async () => {
      const plain = await running({ loserAdvantage: false })
      await play(plain, 'Alpha')
      expect(await turnOf(plain)).toBeNull()
      expect((await errorOf(await ban(plain, plain.players.c1, 'Bravo'))).code).toBe('no_loser_advantage')

      await resetDatabase(testDb.db)
      const ev = await running()
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 1, parties: [], own: { team: 3, rejection: 'not_trailing' } })
      expect(await errorOf(await ban(ev, ev.players.c1, 'Bravo'))).toEqual({ status: 409, code: 'not_trailing' })
    })

    it('opens for the Trailing Party once a Result is in, and every Member reads who is banning', async () => {
      const ev = await running()
      await play(ev, 'Alpha')

      const open = { forRound: 2, closed: null, parties: [{ team: 3, state: 'open', game: null }] }
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ ...open, own: { team: 3, rejection: null } })
      expect(await turnOf(ev, ev.players.a1)).toMatchObject({ ...open, own: { team: 1, rejection: 'not_trailing' } })
      expect(await turnOf(ev, ev.players.stands)).toMatchObject({ ...open, own: null })
      expect(await turnOf(ev)).toMatchObject({ ...open, own: null })
    })

    it('is open for nobody while every Party is level', async () => {
      const ev = await running()
      await play(ev, 'Alpha', LEVEL)

      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ closed: null, parties: [], own: { rejection: 'not_trailing' } })
      expect(await errorOf(await pass(ev, ev.players.c1))).toEqual({ status: 409, code: 'not_trailing' })
    })

    it('is closed while no Session runs', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      expect((await send('POST', `/api/e/${ev.slug}/sessions/end`, ev.host.cookie)).status).toBe(200)

      expect(await turnOf(ev, ev.players.c1)).toBeNull()
      expect(await errorOf(await ban(ev, ev.players.c1, 'Bravo'))).toEqual({ status: 409, code: 'no_running_session' })
    })

    it('is closed once the Game count is reached', async () => {
      const ev = await running({ gameCount: 1 })
      await play(ev, 'Alpha')

      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ closed: 'game_count_reached', parties: [], own: { rejection: 'game_count_reached' } })
    })
  })

  // The Host's picker of the next game offers no banned game (#1063, decision 26): the Host's read names every game banned in the Event, a Member's has no
  // `setGame` at all.
  it('tells the Host which games are banned for good, in every later Round', async () => {
    const ev = await running()
    await play(ev, 'Alpha')
    expect((await read(ev)).setGame?.banned).toEqual([])

    expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)
    expect((await read(ev)).setGame?.banned).toEqual([ev.games.Charlie.id])

    await play(ev, 'Bravo')
    expect((await pass(ev, ev.players.c1)).status).toBe(200)
    expect((await read(ev)).setGame?.banned).toEqual([ev.games.Charlie.id])
    expect((await read(ev, ev.players.a1)).setGame).toBeNull()
  })

  describe('a ban', () => {
    it('takes the game out of the Game pool for good: off the wheel for everyone, and the Party is named, not the Player', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      notifier.clear()

      const response = await ban(ev, ev.players.c1, 'Charlie')

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ team: 3, forRound: 2, gameId: ev.games.Charlie.id })
      expect(await banRows(ev)).toEqual([{ team: 3, forRound: 2, gameId: ev.games.Charlie.id }])
      expect(await wheelNames(ev)).toEqual(['Bravo', 'Delta', 'Echo', 'Foxtrot'])
      expect(await wheelNames(ev, ev.players.a1)).toEqual(['Bravo', 'Delta', 'Echo', 'Foxtrot'])
      expect((await read(ev)).setGame?.left).toEqual(['Bravo', 'Delta', 'Echo', 'Foxtrot'].map(name => ev.games[name as GameKey].id))
      const made = { forRound: 2, closed: null, parties: [{ team: 3, state: 'banned', game: { id: ev.games.Charlie.id, name: 'Charlie' } }] }
      expect(await turnOf(ev, ev.players.c2)).toMatchObject({ ...made, own: { team: 3, rejection: 'ban_already_made' } })
      expect(await turnOf(ev, ev.players.stands)).toMatchObject({ ...made, own: null })
      // The room hears that the Event changed, so every wheel reads again and drops the slice.
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(['event.changed', 'activity.added'])
      // No Player with it: the entry has no actor, and the ban's row has no column for one (spec #1060 story 37).
      const stored = await testDb.db.select().from(activity).where(eq(activity.eventId, ev.eventId))
      expect(stored.filter(row => row.type === 'game_banned').map(row => row.actorId)).toEqual([null])
    })

    it('is never on the wheel of a spin again, whatever the wheel draws', async () => {
      const ev = await running({ vetoAllowance: 0 })
      await play(ev, 'Alpha')
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)

      tick()
      const { drawId } = await hostSpins(rig, ev)
      await clockToStop(rig, drawId)

      const spin = (await read(ev)).wheel?.spin
      expect(spin?.labels).toHaveLength(4)
      expect(spin?.labels).not.toContain('Charlie')
    })

    it('refuses a second Player of the Party as made, the pass too', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)

      expect(await errorOf(await ban(ev, ev.players.c2, 'Delta'))).toEqual({ status: 409, code: 'ban_already_made' })
      expect(await errorOf(await pass(ev, ev.players.c2))).toEqual({ status: 409, code: 'ban_already_made' })
      expect(await banRows(ev)).toHaveLength(1)
      expect(await wheelNames(ev)).toContain('Delta')
    })

    it('refuses a Player of a Party that does not trail, and a Member on the Stands', async () => {
      const ev = await running()
      await play(ev, 'Alpha')

      expect(await errorOf(await ban(ev, ev.players.a1, 'Charlie'))).toEqual({ status: 409, code: 'not_trailing' })
      expect(await errorOf(await ban(ev, ev.players.b1, 'Charlie'))).toEqual({ status: 409, code: 'not_trailing' })
      expect(await errorOf(await ban(ev, ev.players.stands, 'Charlie'))).toEqual({ status: 403, code: 'not_a_player' })
      expect(await errorOf(await ban(ev, ev.host, 'Charlie'))).toEqual({ status: 403, code: 'not_a_player' })
      expect(await errorOf(await pass(ev, ev.players.stands))).toEqual({ status: 403, code: 'not_a_player' })
      expect(await banRows(ev)).toEqual([])
    })

    it('refuses a game that is not on the wheel: played, from the library only, or no game at all', async () => {
      const ev = await running()
      await play(ev, 'Alpha')

      expect(await errorOf(await ban(ev, ev.players.c1, 'Alpha'))).toEqual({ status: 409, code: 'game_not_on_wheel' })
      expect(await errorOf(await ban(ev, ev.players.c1, 'Library'))).toEqual({ status: 409, code: 'game_not_on_wheel' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/bans`, ev.players.c1.cookie, { gameId: 'kein-spiel' }))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/bans`, ev.players.c1.cookie, {}))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await banRows(ev)).toEqual([])
    })

    it('refuses the ban that would empty the wheel; the Party can still pass', async () => {
      const ev = await running({ gameCount: 3 }, ['Alpha', 'Bravo'])
      await play(ev, 'Alpha')

      expect(await errorOf(await ban(ev, ev.players.c1, 'Bravo'))).toEqual({ status: 409, code: 'ban_empties_wheel' })
      expect(await wheelNames(ev)).toEqual(['Bravo'])
      expect((await pass(ev, ev.players.c1)).status).toBe(200)
    })

    it('is closed with an empty wheel', async () => {
      const ev = await running({ gameCount: 3 }, ['Alpha'])
      await play(ev, 'Alpha')

      expect(await errorOf(await pass(ev, ev.players.c1))).toEqual({ status: 409, code: 'pool_empty' })
    })

    it('keeps the game out when the Host sets a game directly, and when a Round is put back', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.Charlie.id }))).toEqual({ status: 409, code: 'game_banned' })
      tick()
      const open = await hostSets(rig, ev, ev.games.Bravo.id)
      await hostPutsBack(rig, ev, open)

      expect(await wheelNames(ev)).toEqual(['Bravo', 'Delta', 'Echo', 'Foxtrot'])
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.Charlie.id }))).toEqual({ status: 409, code: 'game_banned' })
    })

    it('keeps the game out when Loser\'s Advantage is switched off afterwards', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)

      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: { loserAdvantage: false } })).status).toBe(200)

      expect(await wheelNames(ev)).toEqual(['Bravo', 'Delta', 'Echo', 'Foxtrot'])
      expect(await turnOf(ev)).toBeNull()
      // The Host's picker still offers no banned game (decisions 11 and 26): its set would be refused.
      expect((await read(ev)).setGame?.banned).toEqual([ev.games.Charlie.id])
    })
  })

  describe('a pass', () => {
    it('leaves every game on the wheel and closes the Party\'s turn', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      notifier.clear()

      const response = await pass(ev, ev.players.c2)

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ team: 3, forRound: 2, gameId: null })
      expect(await banRows(ev)).toEqual([{ team: 3, forRound: 2, gameId: null }])
      expect(await wheelNames(ev)).toEqual(['Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'])
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 2, closed: null, parties: [{ team: 3, state: 'passed', game: null }], own: { team: 3, rejection: 'ban_already_made' } })
      expect(await errorOf(await ban(ev, ev.players.c1, 'Charlie'))).toEqual({ status: 409, code: 'ban_already_made' })
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(['event.changed', 'activity.added'])
    })
  })

  describe('one ban per Round', () => {
    it('lapses with the Host\'s spin, which an open ban never blocks', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      expect((await read(ev)).setGame?.spinRejection).toBeNull()

      tick()
      await hostSpins(rig, ev)

      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 3, closed: 'round_being_drawn', parties: [], own: { rejection: 'round_being_drawn' } })
      expect(await errorOf(await ban(ev, ev.players.c1, 'Charlie'))).toEqual({ status: 409, code: 'round_being_drawn' })
      expect(await errorOf(await pass(ev, ev.players.c1))).toEqual({ status: 409, code: 'round_being_drawn' })
      expect(await banRows(ev)).toEqual([])
    })

    it('brings none for the spin repeated after a Veto, whether the first ban was made or lapsed', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      tick()
      const { drawId } = await hostSpins(rig, ev)
      await clockToStop(rig, drawId)
      await playerVetoes(rig, ev, drawId, ev.players.a1)
      await clockToEnd(rig, drawId)

      expect((await read(ev)).setGame).toMatchObject({ respin: true, spinRejection: null })
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 3, closed: 'respin_waiting', parties: [], own: { rejection: 'respin_waiting' } })
      expect(await errorOf(await ban(ev, ev.players.c1, 'Charlie'))).toEqual({ status: 409, code: 'respin_waiting' })
      expect(await errorOf(await pass(ev, ev.players.c1))).toEqual({ status: 409, code: 'respin_waiting' })
    })

    it('stays closed while the drawn game awaits its Result, and opens again for the Round after with the Result', async () => {
      const ev = await running({ vetoAllowance: 0 })
      await play(ev, 'Alpha')
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)
      tick()
      const { roundId, drawId } = await hostSpins(rig, ev)
      await clockToStop(rig, drawId)

      // The game is set and waits for its Result: nobody bans, and the Host may spin the next one all the same.
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 3, closed: 'result_awaited', parties: [], own: { team: 3, rejection: 'result_awaited' } })
      expect(await errorOf(await ban(ev, ev.players.c1, 'Delta'))).toEqual({ status: 409, code: 'result_awaited' })
      expect(await errorOf(await pass(ev, ev.players.c1))).toEqual({ status: 409, code: 'result_awaited' })
      expect((await read(ev)).setGame?.spinRejection).toBeNull()

      await hostEntersResult(rig, ev, roundId, CLEAR)
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 3, closed: null, parties: [{ team: 3, state: 'open', game: null }], own: { team: 3, rejection: null } })
      const left = (await wheelNames(ev))!
      expect((await ban(ev, ev.players.c2, left[0] as GameKey)).status).toBe(200)
      expect((await banRows(ev)).map(row => row.forRound)).toEqual([2, 3])
    })

    it('is closed by a game the Host sets with a Veto, and the Round after a direct set has its own', async () => {
      const ev = await running()
      await play(ev, 'Alpha')

      tick()
      expect((await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.Bravo.id, vetoAllowed: true })).status).toBe(200)
      expect(await errorOf(await ban(ev, ev.players.c1, 'Charlie'))).toEqual({ status: 409, code: 'round_being_drawn' })

      await resetDatabase(testDb.db)
      const direct = await running()
      await play(direct, 'Alpha')
      tick()
      const set = await hostSets(rig, direct, direct.games.Bravo.id)
      // The set game's Round got no ban, and none is open while it awaits its Result; the one that opens with the Result is for the Round after it.
      expect(await banRows(direct)).toEqual([])
      expect(await turnOf(direct, direct.players.c1)).toMatchObject({ forRound: 3, closed: 'result_awaited', own: { rejection: 'result_awaited' } })
      await hostEntersResult(rig, direct, set, CLEAR)
      expect(await turnOf(direct, direct.players.c1)).toMatchObject({ forRound: 3, closed: null, own: { rejection: null } })
    })

    it('leaves the Veto window after the spin as it is, for the banning Party too', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)
      tick()
      const { drawId } = await hostSpins(rig, ev)
      await clockToStop(rig, drawId)

      expect((await read(ev, ev.players.c1)).vetoes?.own).toMatchObject({ team: 3, rejection: null })
      await playerVetoes(rig, ev, drawId, ev.players.c1)
    })
  })

  describe('several Parties that trail together', () => {
    it('ban one game each, at the same time and in any order', async () => {
      const ev = await running()
      await play(ev, 'Alpha', SHARED_LAST)

      expect((await turnOf(ev, ev.players.b1))?.parties).toEqual([{ team: 2, state: 'open', game: null }, { team: 3, state: 'open', game: null }])
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)
      expect(await turnOf(ev, ev.players.b1)).toMatchObject({
        parties: [{ team: 2, state: 'open', game: null }, { team: 3, state: 'banned', game: { name: 'Charlie' } }],
        own: { team: 2, rejection: null },
      })
      expect((await ban(ev, ev.players.b2, 'Delta')).status).toBe(200)

      expect(await wheelNames(ev)).toEqual(['Bravo', 'Echo', 'Foxtrot'])
      expect(await banRows(ev)).toEqual([{ team: 2, forRound: 2, gameId: ev.games.Delta.id }, { team: 3, forRound: 2, gameId: ev.games.Charlie.id }])
    })

    it('may ban the same game: both bans count, and the game leaves the wheel once', async () => {
      const ev = await running()
      await play(ev, 'Alpha', SHARED_LAST)
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)

      const second = await ban(ev, ev.players.b1, 'Charlie')

      expect(second.status).toBe(200)
      expect(await banRows(ev)).toEqual([{ team: 2, forRound: 2, gameId: ev.games.Charlie.id }, { team: 3, forRound: 2, gameId: ev.games.Charlie.id }])
      expect(await wheelNames(ev)).toEqual(['Bravo', 'Delta', 'Echo', 'Foxtrot'])
      expect((await turnOf(ev))?.parties.map(party => party.state)).toEqual(['banned', 'banned'])
    })

    it('never empty the wheel between them: the second ban of the last two games is refused', async () => {
      const ev = await running({ gameCount: 3 }, ['Alpha', 'Bravo', 'Charlie'])
      await play(ev, 'Alpha', SHARED_LAST)
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)

      expect(await errorOf(await ban(ev, ev.players.b1, 'Bravo'))).toEqual({ status: 409, code: 'ban_empties_wheel' })
      // The game the other Party has just banned is still accepted: it takes nothing more off the wheel.
      expect((await ban(ev, ev.players.b1, 'Charlie')).status).toBe(200)
    })
  })

  describe('the Activity feed', () => {
    it('names the Party that banned and the game, and keeps the Team name of its moment', async () => {
      const ev = await running()
      expect((await send('POST', `/api/e/${ev.slug}/team-word`, ev.players.c2.cookie, { word: 'Gurken' })).status).toBe(200)
      await play(ev, 'Alpha')
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)

      expect((await send('POST', `/api/e/${ev.slug}/teams/3/reset-name`, ev.host.cookie)).status).toBe(200)

      const [entry] = await entries(ev, 'game_banned')
      expect(entry).toMatchObject({ type: 'game_banned', actor: null, people: {}, games: { [ev.games.Charlie.id]: 'Charlie' }, params: { team: 3, gameId: ev.games.Charlie.id, teamNames: { 3: 'Gurken' } } })
      expect(JSON.stringify(entry)).not.toContain(ev.players.c1.id)
    })

    it('names the Party that passed', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      expect((await pass(ev, ev.players.c1)).status).toBe(200)

      expect(await entries(ev, 'ban_passed')).toMatchObject([{ actor: null, people: {}, params: { team: 3, teamNames: { 3: null } } }])
    })

    it('says that a Party is banning when its turn opens, once per Party and Round', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      notifier.clear()

      // The turn opened with the Result; the first read after it writes the entry, and the room hears of it alone.
      await read(ev, ev.players.a1)
      expect(await entries(ev, 'ban_turn')).toMatchObject([{ actor: null, people: {}, params: { team: 3, teamNames: { 3: null } } }])
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(['activity.added'])

      // More reads, by anyone, write nothing more.
      notifier.clear()
      await read(ev)
      await read(ev, ev.players.c1)
      expect(await entries(ev, 'ban_turn')).toHaveLength(1)
      expect(notifier.messages(ev.eventId)).toEqual([])

      // The Round after it has its own turn, which opens with that Round's Result and not before.
      tick()
      const set = await hostSets(rig, ev, ev.games.Bravo.id)
      await read(ev)
      expect(await entries(ev, 'ban_turn')).toHaveLength(1)
      await hostEntersResult(rig, ev, set, CLEAR)
      await read(ev)
      expect((await entries(ev, 'ban_turn')).map(entry => entry.params.team)).toEqual([3, 3])
      const turns = await testDb.db.select().from(catchupTurns).where(eq(catchupTurns.eventId, ev.eventId)).orderBy(catchupTurns.forRound)
      expect(turns.map(row => [row.kind, row.forRound, row.team])).toEqual([['ban', 2, 3], ['ban', 3, 3]])
    })

    it('says it for each of two Parties that trail together, and not again for a turn that closed and opened', async () => {
      const ev = await running()
      await play(ev, 'Alpha', SHARED_LAST)
      await read(ev)
      expect((await entries(ev, 'ban_turn')).map(entry => entry.params.team)).toEqual([2, 3])

      // A Player leaves team 1: the teams are uneven, the turn is closed. Back again, it is open, and the feed stays as it was.
      const move = (to: unknown) => send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: ev.players.a1.id, to })
      expect((await move({ zone: 'stands' })).status).toBe(200)
      expect(await turnOf(ev)).toMatchObject({ closed: 'teams_uneven', parties: [] })
      expect((await move({ zone: 'team', team: 1 })).status).toBe(200)
      expect((await turnOf(ev))?.closed).toBeNull()
      expect(await entries(ev, 'ban_turn')).toHaveLength(2)
    })

    it('says nothing of a turn before the first Result, while all are level or after the Party has banned', async () => {
      const ev = await running()
      await read(ev)
      await play(ev, 'Alpha', LEVEL)
      await read(ev)
      expect(await entries(ev, 'ban_turn')).toEqual([])

      await resetDatabase(testDb.db)
      const banned = await running()
      await play(banned, 'Alpha')
      // The ban arrives before any read: the entry of the turn is not written after it.
      expect((await ban(banned, banned.players.c1, 'Charlie')).status).toBe(200)
      await read(banned)
      expect(await entries(banned, 'ban_turn')).toEqual([])
    })
  })

  describe('free-for-all', () => {
    const three = { one: players.a1, two: players.b1, three: players.c1 } as const
    const ffa = { format: 'ffa', teamCount: 3, teamSize: 1, pointsTable: LINEAR_3, gameCount: 6, selectionMode: 'lucky_wheel', vetoAllowance: 1, loserAdvantage: true } as const

    it('lets the Player who trails ban, and the feed names that Player as the Party', async () => {
      const ev = await startRunningEvent(rig, { host, players: three, seats: [['one', 1], ['two', 2], ['three', 3]], settings: ffa, games, sessions: 1, quiet: 'room-and-feed' })
      tick()
      await hostEntersResult(rig, ev, await hostSets(rig, ev, ev.games.Alpha.id), CLEAR)

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/bans`, ev.players.two.cookie, { gameId: ev.games.Charlie.id }))).toEqual({ status: 409, code: 'not_trailing' })
      expect((await send('POST', `/api/e/${ev.slug}/bans`, ev.players.three.cookie, { gameId: ev.games.Charlie.id })).status).toBe(200)

      const feed = await readFeed(rig, ev.players.one.cookie, ev.slug, 'limit=100')
      const entry = feed.find(found => found.type === 'game_banned')
      expect(entry).toMatchObject({ actor: null, people: { [ev.players.three.id]: 'Cem' }, params: { team: 3, partyPlayers: { 3: ev.players.three.id } } })
    })
  })

  describe('the Tie\'s last game', () => {
    it('follows the same rule: the Party behind the tied leaders bans before it', async () => {
      const ev = await running({ gameCount: 2 })
      await play(ev, 'Alpha', [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }])
      await play(ev, 'Bravo', [{ team: 2, place: 1 }, { team: 1, place: 2 }, { team: 3, place: 3 }])
      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ closed: 'game_count_reached' })

      expect((await send('POST', `/api/e/${ev.slug}/last-game`, ev.host.cookie)).status).toBe(200)

      expect(await turnOf(ev, ev.players.c1)).toMatchObject({ forRound: 3, closed: null, parties: [{ team: 3, state: 'open' }], own: { rejection: null } })
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)
    })
  })

  describe('the setting while a game is drawn', () => {
    it('stays as it is until the draw is over', async () => {
      const ev = await running()
      await play(ev, 'Alpha')
      tick()
      const { drawId } = await hostSpins(rig, ev)

      const refused = await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: { loserAdvantage: false } })
      expect(await errorOf(refused)).toEqual({ status: 409, code: 'locked_while_drawn' })

      await clockToEnd(rig, drawId)
      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: { loserAdvantage: false } })).status).toBe(200)
    })
  })

  describe('the Host\'s pool warning', () => {
    const warningOf = async (ev: Ev) => (await read(ev)).setGame?.poolWarning

    it('adds the bans that can still come for the Parties that trail now', async () => {
      // Six games, a Game count of 4 and no Vetoes: before a Result nobody trails, so the four Rounds need four games.
      const ev = await running({ gameCount: 4, vetoAllowance: 0 })
      expect(await warningOf(ev)).toBeNull()

      // One Round played, three to come and one Party trailing: three games and three bans against five games left.
      await play(ev, 'Alpha')
      expect(await warningOf(ev)).toEqual({ needed: 6, have: 5 })

      // The ban for the coming Round is made: a game left the wheel, and one ban fewer can come.
      expect((await ban(ev, ev.players.c1, 'Charlie')).status).toBe(200)
      expect(await warningOf(ev)).toEqual({ needed: 5, have: 4 })
    })

    it('counts every Party that trails, and a pass as a ban that will not come', async () => {
      const ev = await running({ gameCount: 3, vetoAllowance: 0 })
      await play(ev, 'Alpha', SHARED_LAST)
      // Two Rounds to come and two Parties trailing: two games and four bans against five games left.
      expect(await warningOf(ev)).toEqual({ needed: 6, have: 5 })

      expect((await pass(ev, ev.players.b1)).status).toBe(200)
      expect(await warningOf(ev)).toBeNull()
    })

    it('adds nothing without the option', async () => {
      const ev = await running({ gameCount: 4, vetoAllowance: 0, loserAdvantage: false })
      await play(ev, 'Alpha')

      expect(await warningOf(ev)).toBeNull()
    })
  })
})
