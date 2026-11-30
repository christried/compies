import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { draws, rounds } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { hostSets, hostStartsSession, readEvent, setUpEvent, startRunningEvent, type Rig, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// Pick & Ban as a Selection mode and its settings (#664, spec #1066 stories 1 to 4 and 27): the server accepts the mode with its turn time, refuses
// the Vetoes, the wheel options and a Pool preview that is off, every Member reads the Game pool, no Veto window opens on a set game and the Bonus
// Veto is refused. The turns are #1068's. Through the HTTP API with the in-memory room and a test clock.
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  a1: { provider: 'discord', id: '2', name: 'Anna', email: 'a1@example.com', image: undefined },
  b1: { provider: 'twitch', id: '3', name: 'Bea', email: 'b1@example.com', image: undefined },
  c1: { provider: 'twitch', id: '4', name: 'Cem', email: 'c1@example.com', image: undefined },
  stands: { provider: 'twitch', id: '5', name: 'Susi', email: 's@example.com', image: undefined },
} as const
const T0 = '2090-10-30T10:00:00.000Z'
const LINEAR_3 = { preset: 'linear', values: [2, 1, 0] } as const
const settings = { teamCount: 3, teamSize: 1, pointsTable: LINEAR_3, gameCount: 4, selectionMode: 'pick_ban' } as const
const seats = [['a1', 1], ['b1', 2], ['c1', 3], ['stands', 'stands']] as const
const POOL = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'] as const
const games = POOL.map(name => ({ key: name, values: { name, youtubeId: 'abcdefghijk', clipStart: 0, clipLength: 30 }, pool: true }))

describe('Pick & Ban: the mode and its settings (#664)', () => {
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
  const options = (overrides: Record<string, unknown> = {}) => ({ host, players, seats, settings: { ...settings, ...overrides }, games, sessions: 1, quiet: 'room-and-feed' as const })
  const running = (overrides: Record<string, unknown> = {}) => startRunningEvent(rig, options(overrides))
  const read = (ev: { slug: string, host: Signed }, viewer: Signed = ev.host) => readEvent(rig, viewer.cookie, ev.slug)
  const patch = (ev: { slug: string, host: Signed }, change: Record<string, unknown>) => send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: change })

  describe('the settings', () => {
    it('are accepted for a new Event: no Vetoes, no wheel options, the Pool preview on and a turn time of 60 seconds', async () => {
      const ev = await running()

      expect((await read(ev)).settings).toMatchObject({ selectionMode: 'pick_ban', vetoAllowance: null, handicap: null, hiddenWheel: false, loserAdvantage: false, poolPreview: true, turnSeconds: 60 })
    })

    it('take a turn time of their own, and refuse one off the range or the step', async () => {
      const ev = await running({ turnSeconds: 45 })
      expect((await read(ev)).settings?.turnSeconds).toBe(45)

      expect(await errorOf(await patch(ev, { turnSeconds: 200 }))).toEqual({ status: 400, code: 'turn_time_range' })
      expect(await errorOf(await patch(ev, { turnSeconds: 50 }))).toEqual({ status: 400, code: 'turn_time_range' })
    })

    it('refuse a Veto allowance, a Handicap, a Hidden wheel, Loser\'s Advantage and a Pool preview that is off', async () => {
      const ev = await running()

      expect(await errorOf(await patch(ev, { vetoAllowance: 2 }))).toEqual({ status: 400, code: 'veto_allowance_without_vetoes' })
      expect(await errorOf(await patch(ev, { handicap: [1, 1, 1] }))).toEqual({ status: 400, code: 'veto_allowance_without_vetoes' })
      expect(await errorOf(await patch(ev, { hiddenWheel: true }))).toEqual({ status: 400, code: 'wheel_options_without_wheel' })
      expect(await errorOf(await patch(ev, { loserAdvantage: true }))).toEqual({ status: 400, code: 'wheel_options_without_wheel' })
      expect(await errorOf(await patch(ev, { poolPreview: false }))).toEqual({ status: 400, code: 'pool_preview_fixed' })
    })

    it('refuse a turn time in another mode', async () => {
      const ev = await running({ selectionMode: 'admin_pick', turnSeconds: undefined })

      expect((await read(ev)).settings?.turnSeconds).toBeNull()
      expect(await errorOf(await patch(ev, { turnSeconds: 60 }))).toEqual({ status: 400, code: 'turn_time_without_turns' })
    })

    it('change the turn time during a Running Session, and keep it through a change of another setting', async () => {
      const ev = await running()

      expect((await patch(ev, { turnSeconds: 120 })).status).toBe(200)
      expect((await read(ev)).settings?.turnSeconds).toBe(120)
      expect((await patch(ev, { gameCount: 6 })).status).toBe(200)
      expect((await read(ev, ev.players.a1)).settings).toMatchObject({ gameCount: 6, turnSeconds: 120 })
    })

    it('work in free-for-all with 2 and with 8 Parties', async () => {
      for (const teamCount of [2, 8]) {
        await resetDatabase(testDb.db)
        const values = Array.from({ length: teamCount }, (_, place) => teamCount - 1 - place)
        const ev = await setUpEvent(rig, { ...options({ format: 'ffa', teamCount, pointsTable: { preset: 'linear', values } }), seats: [] })
        expect((await read(ev)).settings).toMatchObject({ format: 'ffa', teamCount, selectionMode: 'pick_ban', turnSeconds: 60 })
      }
    })
  })

  describe('the Event read', () => {
    it('carries the Game pool for every Member: a Player, the Stands and the Host', async () => {
      const ev = await running()

      for (const viewer of [ev.players.a1, ev.players.stands, ev.host]) {
        expect((await read(ev, viewer)).pool?.map(game => game.name)).toEqual([...POOL])
      }
    })

    it('carries no Veto, no wheel and no Bonus Vetoes', async () => {
      const ev = await running()

      for (const viewer of [ev.players.a1, ev.host]) {
        expect(await read(ev, viewer)).toMatchObject({ vetoes: null, wheel: null, bonusVetoes: null, vetoAllowanceHidden: false })
      }
    })
  })

  describe('a game the Host sets', () => {
    it('opens no Veto window', async () => {
      const ev = await running()

      const roundId = await hostSets(rig, ev, ev.games.Alpha.id)

      const [draw] = await testDb.db.select({ vetoEndsAt: draws.vetoEndsAt }).from(draws).innerJoin(rounds, eq(draws.roundId, rounds.id)).where(eq(rounds.id, roundId))
      expect(draw).toEqual({ vetoEndsAt: null })
      expect(await read(ev, ev.players.a1)).toMatchObject({ vetoes: null, wheel: null })
    })

    it('refuses „Veto erlauben“', async () => {
      const ev = await running()

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.Alpha.id, vetoAllowed: true }))).toEqual({ status: 409, code: 'no_vetoes' })
    })
  })

  describe('the Bonus Veto', () => {
    it('is refused', async () => {
      const ev = await running()

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/bonus-vetoes`, ev.host.cookie, { team: 1 }))).toEqual({ status: 409, code: 'no_vetoes' })
    })

    it('granted before the mode changed to Pick & Ban counts nothing', async () => {
      const ev = await setUpEvent(rig, options({ selectionMode: 'lucky_wheel' }))
      expect((await send('POST', `/api/e/${ev.slug}/bonus-vetoes`, ev.host.cookie, { team: 1 })).status).toBe(200)

      expect((await patch(ev, { selectionMode: 'pick_ban' })).status).toBe(200)
      expect((await read(ev)).settings).toMatchObject({ selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 60 })
      await hostStartsSession(rig, ev)
      await hostSets(rig, ev, ev.games.Alpha.id)

      expect(await read(ev)).toMatchObject({ vetoes: null, bonusVetoes: null })
      const [draw] = await testDb.db.select({ vetoEndsAt: draws.vetoEndsAt }).from(draws).innerJoin(rounds, eq(draws.roundId, rounds.id)).where(eq(rounds.eventId, ev.eventId))
      expect(draw).toEqual({ vetoEndsAt: null })
    })
  })
})
