import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { activity, events, games as gamesTable, pickbanChoices, pickbanTurns } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { takeOutOfPool } from '../../server/utils/pick-ban'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import type { ActivityEntry } from '../../shared/activity'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { hostEndsSession, hostEntersResult, hostFinishes, hostPutsBack, hostSets, readEvent, readFeed, startRunningEvent, type Rig, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// The platform's random source with an override the draw's tests set: otherwise it is the real one.
const source = vi.hoisted(() => ({ override: null as ((n: number) => number) | null }))
vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>()
  const randomInt = ((...args: unknown[]) => (source.override && args.length === 1 ? source.override(args[0] as number) : (real.randomInt as (...a: unknown[]) => unknown)(...args))) as typeof real.randomInt
  return { ...real, default: { ...real, randomInt }, randomInt }
})

// The turns of Pick & Ban (#1068, spec #1066 § Turns and § The Activity feed), through the HTTP API with the in-memory room and a test clock: a
// Ban turn and a Pick turn from start to reveal, the draw, a turn that times out with nobody acting, a cancel, a Session's end and the Finish
// inside a turn, every refusal, and the Activity entries. The secrecy before the reveal is pick-ban-secrecy.test.ts.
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
const SECOND = 1000
const MINUTE = 60 * SECOND
const LINEAR_3 = { preset: 'linear', values: [2, 1, 0] } as const
const settings = { teamCount: 3, teamSize: 2, pointsTable: LINEAR_3, gameCount: 4, selectionMode: 'pick_ban', turnSeconds: 45 } as const
const seats = [['a1', 1], ['a2', 1], ['b1', 2], ['b2', 2], ['c1', 3], ['c2', 3], ['stands', 'stands']] as const
const POOL = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'] as const
type GameKey = (typeof POOL)[number] | 'Library'
const games = [...POOL.map(name => ({ key: name, values: { name }, pool: true })), { key: 'Library' as const, values: { name: 'Library' }, pool: false }]
const CLEAR = [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }]

describe('the turns of Pick & Ban (#1068)', () => {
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

  const running = (overrides: Record<string, unknown> = {}, pool: readonly GameKey[] = POOL, seated: typeof seats | readonly (readonly [keyof typeof players, number | 'stands'])[] = seats) => startRunningEvent(rig, {
    host, players, seats: seated, settings: { ...settings, ...overrides }, games: games.filter(game => game.key === 'Library' || pool.includes(game.key)), sessions: 2, quiet: 'room-and-feed',
  })

  const pass = (ms: number) => clock.set(new Date(clock.now().getTime() + ms))
  const start = (ev: Ev, kind: string, by: Signed = ev.host) => send('POST', `/api/e/${ev.slug}/turns`, by.cookie, { kind })
  /** The Host starts a turn: its id. */
  async function started(ev: Ev, kind: 'ban' | 'pick') {
    const response = await start(ev, kind)
    expect(response.status, await response.clone().text()).toBe(200)
    return (await response.json() as { turnId: string }).turnId
  }
  const choose = (ev: Ev, turnId: string, player: Signed, game: GameKey) => send('POST', `/api/e/${ev.slug}/turns/${turnId}/choice`, player.cookie, { gameId: ev.games[game].id })
  /** A Player's choice that is taken. */
  async function chosen(ev: Ev, turnId: string, player: Signed, game: GameKey) {
    const response = await choose(ev, turnId, player, game)
    expect(response.status, await response.clone().text()).toBe(200)
    return await response.json() as { revealed: boolean }
  }
  /** The Host moves a Player: to a team, or to the Stands. */
  async function move(ev: Ev, player: Signed, team: number | 'stands') {
    const to = team === 'stands' ? { zone: 'stands' } : { zone: 'team', team }
    expect((await send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: player.id, to })).status).toBe(200)
  }
  /** Team 3 loses both its Players. */
  async function emptyTeam3(ev: Ev) {
    await move(ev, ev.players.c1, 'stands')
    await move(ev, ev.players.c2, 'stands')
  }
  const cancel = (ev: Ev, turnId: string, by: Signed = ev.host) => send('DELETE', `/api/e/${ev.slug}/turns/${turnId}`, by.cookie)
  const read = (ev: Ev, viewer: Signed = ev.host) => readEvent(rig, viewer.cookie, ev.slug)
  const pickBan = async (ev: Ev, viewer: Signed = ev.host) => (await read(ev, viewer)).pickBan!
  const id = (ev: Ev, ...keys: GameKey[]) => keys.map(key => ev.games[key].id)
  const turnRows = (ev: Ev) => testDb.db.select().from(pickbanTurns).where(eq(pickbanTurns.eventId, ev.eventId)).orderBy(pickbanTurns.startedAt)
  const choiceRows = () => testDb.db.select().from(pickbanChoices).orderBy(pickbanChoices.chosenAt, pickbanChoices.team)
  /** The entries of the turn's types as a Player of team 1 reads them, oldest first. */
  async function entries(ev: Ev, viewer: Signed = ev.players.a1) {
    return (await readFeed(rig, viewer.cookie, ev.slug, 'limit=100')).filter(entry => entry.type === 'turn_game_banned' || entry.type === 'turn_game_picked').reverse() as Extract<ActivityEntry, { type: 'turn_game_banned' | 'turn_game_picked' }>[]
  }
  /** A whole turn in which each of these Players chooses; the last choice of a full turn reveals it. */
  async function turn(ev: Ev, kind: 'ban' | 'pick', choices: readonly (readonly [keyof typeof players, GameKey])[]) {
    const turnId = await started(ev, kind)
    pass(SECOND)
    for (const [player, game] of choices) await chosen(ev, turnId, ev.players[player], game)
    return turnId
  }

  describe('before the first turn', () => {
    it('every Member reads the open games, the places and no turn; the Host reads that both kinds can start', async () => {
      const ev = await running()

      expect(await pickBan(ev)).toMatchObject({ open: id(ev, ...POOL), banned: [], waiting: [], places: 4, started: 0, parties: [1, 2, 3], tieGame: false, turn: null, last: null, start: { ban: null, pick: null } })
      expect(await pickBan(ev, ev.players.c1)).toMatchObject({ open: id(ev, ...POOL), places: 4, turn: null, start: null })
      expect(await pickBan(ev, ev.players.stands)).toMatchObject({ open: id(ev, ...POOL), start: null })
    })

    it('an Event of another Selection mode reads no Pick & Ban and starts no turn', async () => {
      const ev = await running({ selectionMode: 'admin_pick', turnSeconds: null })

      expect((await read(ev)).pickBan).toBeNull()
      expect(await errorOf(await start(ev, 'ban'))).toEqual({ status: 409, code: 'no_pick_ban' })
    })
  })

  describe('a Ban turn', () => {
    it('runs for the Event\'s turn time and is the same for every Member', async () => {
      const ev = await running()
      const turnId = await started(ev, 'ban')

      const expected = { id: turnId, kind: 'ban', startedAt: T0, endsAt: '2090-10-30T10:00:45.000Z', parties: [1, 2, 3] }
      expect((await pickBan(ev)).turn).toMatchObject({ ...expected, own: null })
      expect((await pickBan(ev, ev.players.stands)).turn).toMatchObject({ ...expected, own: null })
      expect((await pickBan(ev, ev.players.b1)).turn).toMatchObject({ ...expected, own: { team: 2, state: 'open', gameId: null } })
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(['event.changed'])
      expect(await readFeed(rig, ev.host.cookie, ev.slug)).toEqual([])
    })

    it('ends when every Party has chosen: the games are banned for good, one chosen twice once', async () => {
      const ev = await running()
      const turnId = await started(ev, 'ban')
      pass(10 * SECOND)
      expect(await chosen(ev, turnId, ev.players.a1, 'Alpha')).toMatchObject({ revealed: false })
      expect(await chosen(ev, turnId, ev.players.b2, 'Alpha')).toMatchObject({ revealed: false })
      expect(await chosen(ev, turnId, ev.players.c1, 'Charlie')).toMatchObject({ revealed: true })

      const view = await pickBan(ev, ev.players.stands)
      expect(view).toMatchObject({
        open: id(ev, 'Bravo', 'Delta', 'Echo', 'Foxtrot'),
        banned: [{ id: ev.games.Alpha.id, name: 'Alpha' }, { id: ev.games.Charlie.id, name: 'Charlie' }],
        waiting: [],
        places: 4,
        turn: null,
        last: {
          id: turnId,
          kind: 'ban',
          outcome: 'revealed',
          at: '2090-10-30T10:00:10.000Z',
          choices: [
            { team: 1, game: { id: ev.games.Alpha.id, name: 'Alpha' }, result: 'banned' },
            { team: 2, game: { id: ev.games.Alpha.id, name: 'Alpha' }, result: 'banned' },
            { team: 3, game: { id: ev.games.Charlie.id, name: 'Charlie' }, result: 'banned' },
          ],
          draw: null,
        },
      })
      // The Host's picker leaves a banned game out, and the set refuses it.
      expect((await read(ev)).setGame).toMatchObject({ banned: id(ev, 'Alpha', 'Charlie'), left: id(ev, 'Bravo', 'Delta', 'Echo', 'Foxtrot') })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.Alpha.id }))).toEqual({ status: 409, code: 'game_banned' })
    })

    it('needs one more open game than Parties with a Player, as often as the Host likes', async () => {
      const ev = await running({}, ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'])
      await turn(ev, 'ban', [['a1', 'Alpha'], ['b1', 'Bravo'], ['c1', 'Bravo']])

      // Three games are open and three Parties play.
      expect((await pickBan(ev)).start).toEqual({ ban: 'too_few_open_games', pick: null })
      expect(await errorOf(await start(ev, 'ban'))).toEqual({ status: 409, code: 'too_few_open_games' })

      // Team 3 loses its Players: two Parties need three open games.
      await emptyTeam3(ev)
      expect(await pickBan(ev)).toMatchObject({ parties: [1, 2], start: { ban: null, pick: null } })
      await started(ev, 'ban')
    })
  })

  describe('a Pick turn', () => {
    it('makes its games wait, each with the Parties that picked it, and takes them out of the open games', async () => {
      const ev = await running()
      const turnId = await turn(ev, 'pick', [['a2', 'Delta'], ['b1', 'Bravo'], ['c1', 'Delta']])

      const view = await pickBan(ev, ev.players.b2)
      expect(view).toMatchObject({
        open: id(ev, 'Alpha', 'Charlie', 'Echo', 'Foxtrot'),
        banned: [],
        // The picks of one reveal by their lowest Party.
        waiting: [{ gameId: ev.games.Delta.id, by: [1, 3], at: '2090-10-30T10:00:01.000Z' }, { gameId: ev.games.Bravo.id, by: [2], at: '2090-10-30T10:00:01.000Z' }],
        places: 2,
        last: { id: turnId, kind: 'pick', outcome: 'revealed', draw: null, choices: [{ team: 1, result: 'picked' }, { team: 2, result: 'picked' }, { team: 3, result: 'picked' }] },
      })
      expect((await turnRows(ev))[0]).toMatchObject({ outcome: 'revealed', places: 4, drawn: null })
    })

    it('draws the places one by one when there are more different picks than places, and leaves the others open', async () => {
      const ev = await running({ gameCount: 2 })
      await turn(ev, 'pick', [['a1', 'Alpha'], ['b1', 'Alpha'], ['c1', 'Alpha']])
      // One place is left, and three different games are picked: the wheel holds Bravo, Charlie, Delta, and the source answers its third slice.
      const asked: number[] = []
      source.override = (n) => {
        asked.push(n)
        return 2
      }
      const turnId = await turn(ev, 'pick', [['c1', 'Delta'], ['b2', 'Charlie'], ['a1', 'Bravo']])

      expect(asked).toEqual([3])
      expect(await pickBan(ev, ev.players.stands)).toMatchObject({
        open: id(ev, 'Bravo', 'Charlie', 'Echo', 'Foxtrot'),
        waiting: [{ gameId: ev.games.Alpha.id, by: [1, 2, 3] }, { gameId: ev.games.Delta.id, by: [3] }],
        places: 0,
        last: {
          id: turnId,
          choices: [
            { team: 1, game: { name: 'Bravo' }, result: 'not_drawn' },
            { team: 2, game: { name: 'Charlie' }, result: 'not_drawn' },
            { team: 3, game: { name: 'Delta' }, result: 'picked' },
          ],
          draw: { places: 1, games: id(ev, 'Bravo', 'Charlie', 'Delta'), order: id(ev, 'Delta') },
        },
      })
      expect((await pickBan(ev)).start).toEqual({ ban: 'places_full', pick: 'places_full' })
      expect(await errorOf(await start(ev, 'pick'))).toEqual({ status: 409, code: 'places_full' })
    })

    it('counts the places at the reveal: a Game count lowered inside the turn leaves every pick open', async () => {
      const ev = await running({ gameCount: 2 })
      const turnId = await started(ev, 'pick')
      pass(SECOND)
      await chosen(ev, turnId, ev.players.a1, 'Alpha')
      await chosen(ev, turnId, ev.players.b1, 'Bravo')
      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: { gameCount: 1 } })).status).toBe(200)
      source.override = () => 0
      await chosen(ev, turnId, ev.players.c1, 'Charlie')

      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Alpha.id, by: [1] }], places: 0, last: { draw: { places: 1, order: id(ev, 'Alpha') } } })
    })

    it('a played pick no longer waits, and waits again when its Round is put back', async () => {
      const ev = await running()
      await turn(ev, 'pick', [['a1', 'Alpha'], ['b1', 'Bravo'], ['c1', 'Charlie']])
      pass(MINUTE)
      const roundId = await hostSets(rig, ev, ev.games.Bravo.id)

      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Charlie.id }], places: 1, started: 1 })
      await hostPutsBack(rig, ev, roundId)
      expect((await pickBan(ev)).waiting.map(pick => pick.gameId)).toEqual(id(ev, 'Alpha', 'Bravo', 'Charlie'))
    })

    it('a waiting pick does not wait while its game is Archived, and waits again once it is restored', async () => {
      const ev = await running()
      await turn(ev, 'pick', [['a1', 'Alpha'], ['b1', 'Bravo'], ['c1', 'Charlie']])

      await testDb.db.update(gamesTable).set({ archivedAt: clock.now() }).where(eq(gamesTable.id, ev.games.Alpha.id))
      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Bravo.id }, { gameId: ev.games.Charlie.id }], places: 2 })

      await testDb.db.update(gamesTable).set({ archivedAt: null }).where(eq(gamesTable.id, ev.games.Alpha.id))
      expect((await pickBan(ev)).waiting.map(pick => pick.gameId)).toEqual(id(ev, 'Alpha', 'Bravo', 'Charlie'))
    })

    it('a waiting pick whose game leaves the Game pool is gone for good: put back, the game is open and takes no place', async () => {
      const ev = await running()
      const turnId = await turn(ev, 'pick', [['a1', 'Alpha'], ['b1', 'Bravo'], ['c1', 'Charlie']])
      pass(MINUTE)

      // The Host edits the pool: Bravo goes.
      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { pool: id(ev, 'Alpha', 'Charlie', 'Delta', 'Echo', 'Foxtrot') })).status).toBe(200)
      expect(await pickBan(ev)).toMatchObject({ open: id(ev, 'Delta', 'Echo', 'Foxtrot'), waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Charlie.id }], places: 2 })

      // The Host puts it back: it is an open game, as any other.
      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { pool: id(ev, ...POOL) })).status).toBe(200)
      const view = await pickBan(ev)
      expect(view).toMatchObject({ open: id(ev, 'Bravo', 'Delta', 'Echo', 'Foxtrot'), waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Charlie.id }], places: 2 })
      // The reveal and its entry keep saying what happened.
      expect(view.last).toMatchObject({ id: turnId, choices: [{ team: 1, result: 'picked' }, { team: 2, game: { name: 'Bravo' }, result: 'picked' }, { team: 3, result: 'picked' }] })
      expect((await entries(ev)).map(entry => entry.params)).toMatchObject([{ team: 1, taken: true }, { team: 2, taken: true }, { team: 3, taken: true }])
      expect((await choiceRows()).map(row => ({ team: row.team, result: row.result, left: row.leftPoolAt?.toISOString() ?? null }))).toEqual([
        { team: 1, result: 'picked', left: null },
        { team: 2, result: 'picked', left: '2090-10-30T10:01:01.000Z' },
        { team: 3, result: 'picked', left: null },
      ])

      // It waits again only when a Party picks it anew.
      pass(MINUTE)
      await turn(ev, 'pick', [['a1', 'Bravo'], ['b1', 'Bravo'], ['c1', 'Bravo']])
      expect((await pickBan(ev)).waiting).toMatchObject([{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Charlie.id }, { gameId: ev.games.Bravo.id, by: [1, 2, 3] }])
    })

    it('a game taken out of the pool by the one function „Herausnehmen“ calls frees its place and never waits again', async () => {
      const ev = await running()
      await turn(ev, 'pick', [['a1', 'Alpha'], ['b1', 'Bravo'], ['c1', 'Charlie']])

      await takeOutOfPool(testDb.db, ev.eventId, ev.games.Charlie.id, clock.now())

      expect(await pickBan(ev)).toMatchObject({ open: id(ev, 'Delta', 'Echo', 'Foxtrot'), waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Bravo.id }], places: 2 })
      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { pool: id(ev, ...POOL) })).status).toBe(200)
      expect(await pickBan(ev)).toMatchObject({ open: id(ev, 'Charlie', 'Delta', 'Echo', 'Foxtrot'), waiting: [{ gameId: ev.games.Alpha.id }, { gameId: ev.games.Bravo.id }], places: 2 })
    })
  })

  describe('the end of a turn', () => {
    it('comes at its end time with nobody acting: the first read after it reveals what was chosen, stamped with the end time', async () => {
      const ev = await running()
      const turnId = await started(ev, 'ban')
      pass(10 * SECOND)
      await chosen(ev, turnId, ev.players.b1, 'Echo')
      notifier.clear()

      pass(34 * SECOND + 999)
      expect((await pickBan(ev, ev.players.stands)).turn).toMatchObject({ id: turnId })
      pass(1)
      const view = await pickBan(ev, ev.players.stands)

      expect(view).toMatchObject({
        turn: null,
        banned: [{ name: 'Echo' }],
        last: { id: turnId, outcome: 'revealed', at: '2090-10-30T10:00:45.000Z', choices: [{ team: 1, game: null, result: null }, { team: 2, game: { name: 'Echo' }, result: 'banned' }, { team: 3, game: null, result: null }] },
      })
      // The room hears the entry, and no `event.changed`: every page reads again at the end time it knows.
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(['activity.added'])
      const [entry] = await entries(ev)
      expect(new Date(entry!.at).toISOString().slice(0, 19)).toBe('2090-10-30T10:00:45')
    })

    it('is settled by the first write after the end time too, before that write\'s own rule runs', async () => {
      const ev = await running()
      const turnId = await started(ev, 'pick')
      pass(5 * SECOND)
      await chosen(ev, turnId, ev.players.a1, 'Alpha')
      pass(MINUTE)

      // The turn has ended: a late choice is refused, and the next turn starts at once.
      expect(await errorOf(await choose(ev, turnId, ev.players.b1, 'Bravo'))).toEqual({ status: 409, code: 'turn_over' })
      const next = await started(ev, 'ban')
      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Alpha.id, by: [1] }], turn: { id: next }, last: { id: turnId, outcome: 'revealed' } })
    })

    it('reveals nothing for a turn nobody chose in', async () => {
      const ev = await running()
      const turnId = await started(ev, 'pick')
      pass(45 * SECOND)

      expect(await pickBan(ev)).toMatchObject({ turn: null, waiting: [], last: { id: turnId, outcome: 'revealed', choices: [{ team: 1, game: null }, { team: 2, game: null }, { team: 3, game: null }], draw: null } })
      expect(await entries(ev)).toEqual([])
    })

    it('does not wait for a Team that lost its last Player, and tells the room when it ends early by that', async () => {
      const ev = await running()
      const turnId = await started(ev, 'ban')
      pass(SECOND)
      await chosen(ev, turnId, ev.players.a1, 'Alpha')
      await chosen(ev, turnId, ev.players.b1, 'Bravo')
      await emptyTeam3(ev)
      notifier.clear()

      // The move left every remaining Party with its choice made: the read that follows reveals the turn.
      expect(await pickBan(ev, ev.players.stands)).toMatchObject({ turn: null, banned: [{ name: 'Alpha' }, { name: 'Bravo' }], last: { id: turnId, outcome: 'revealed', at: '2090-10-30T10:00:01.000Z' } })
      expect(notifier.messages(ev.eventId).map(message => message.type).sort()).toEqual(['activity.added', 'activity.added', 'event.changed'])
    })

    it('does not count a Party that got its first Player while the turn ran', async () => {
      const ev = await running()
      await emptyTeam3(ev)
      const turnId = await started(ev, 'pick')
      expect((await pickBan(ev)).turn).toMatchObject({ parties: [1, 2] })
      await move(ev, ev.players.c1, 3)

      expect((await pickBan(ev, ev.players.c1)).turn).toMatchObject({ parties: [1, 2], own: { team: 3, state: 'not_counted', gameId: null } })
      expect(await errorOf(await choose(ev, turnId, ev.players.c1, 'Alpha'))).toEqual({ status: 409, code: 'party_not_counted' })
      await chosen(ev, turnId, ev.players.a1, 'Alpha')
      expect(await chosen(ev, turnId, ev.players.b1, 'Bravo')).toMatchObject({ revealed: true })
      expect((await pickBan(ev)).last!.choices.map(choice => choice.team)).toEqual([1, 2])
    })

    it('counts a chosen game that left the Game pool before the reveal as no choice', async () => {
      const ev = await running()
      const turnId = await started(ev, 'ban')
      pass(SECOND)
      await chosen(ev, turnId, ev.players.a1, 'Alpha')
      await chosen(ev, turnId, ev.players.b1, 'Bravo')
      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { pool: id(ev, 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot') })).status).toBe(200)
      await chosen(ev, turnId, ev.players.c1, 'Charlie')

      expect(await pickBan(ev)).toMatchObject({
        banned: [{ name: 'Bravo' }, { name: 'Charlie' }],
        last: { choices: [{ team: 1, game: null, result: null }, { team: 2, result: 'banned' }, { team: 3, result: 'banned' }] },
      })
      expect((await entries(ev)).map(entry => entry.params.team)).toEqual([2, 3])
      expect((await choiceRows()).map(row => row.result)).toEqual(['void', 'banned', 'banned'])
    })
  })

  describe('a cancel', () => {
    it('ends the turn with nothing: no ban, no pick, no entry, and the stage reads that it was cancelled', async () => {
      const ev = await running()
      const turnId = await started(ev, 'ban')
      pass(5 * SECOND)
      await chosen(ev, turnId, ev.players.a1, 'Alpha')
      notifier.clear()

      expect((await cancel(ev, turnId)).status).toBe(200)

      expect(await pickBan(ev, ev.players.a1)).toMatchObject({ open: id(ev, ...POOL), banned: [], waiting: [], turn: null, last: { id: turnId, kind: 'ban', outcome: 'cancelled', at: '2090-10-30T10:00:05.000Z', choices: [], draw: null } })
      expect(notifier.messages(ev.eventId).map(message => message.type)).toEqual(['event.changed'])
      expect(await readFeed(rig, ev.host.cookie, ev.slug)).toEqual([])
      expect(await choiceRows()).toEqual([])
      // Another turn starts at once.
      await started(ev, 'pick')
    })

    it('is the Host\'s alone, and refused for a turn that has ended or never ran', async () => {
      const ev = await running()
      const turnId = await started(ev, 'pick')

      expect(await errorOf(await cancel(ev, turnId, ev.players.a1))).toEqual({ status: 403, code: 'not_host' })
      expect(await errorOf(await cancel(ev, '00000000-0000-4000-8000-000000000000'))).toEqual({ status: 409, code: 'turn_over' })
      expect(await errorOf(await cancel(ev, 'kein-zug'))).toEqual({ status: 409, code: 'turn_over' })
      pass(45 * SECOND)
      // The settle before the change has revealed it.
      expect(await errorOf(await cancel(ev, turnId))).toEqual({ status: 409, code: 'turn_over' })
      expect((await pickBan(ev)).last).toMatchObject({ id: turnId, outcome: 'revealed' })
    })
  })

  describe('a Session\'s end and the Finish', () => {
    it('a Session ending inside a turn discards it, and every revealed turn stays', async () => {
      const ev = await running()
      await turn(ev, 'ban', [['a1', 'Alpha'], ['b1', 'Bravo'], ['c1', 'Charlie']])
      pass(MINUTE)
      const turnId = await started(ev, 'pick')
      pass(5 * SECOND)
      await chosen(ev, turnId, ev.players.a1, 'Delta')

      await hostEndsSession(rig, ev)

      expect(await pickBan(ev, ev.players.b1)).toMatchObject({ banned: [{ name: 'Alpha' }, { name: 'Bravo' }, { name: 'Charlie' }], waiting: [], turn: null, last: { id: turnId, kind: 'pick', outcome: 'discarded', choices: [] } })
      expect(await choiceRows()).toHaveLength(3)
      expect((await entries(ev)).map(entry => entry.type)).toEqual(['turn_game_banned', 'turn_game_banned', 'turn_game_banned'])
      expect(await errorOf(await start(ev, 'pick'))).toEqual({ status: 409, code: 'no_running_session' })
    })

    it('a turn that had reached its end when the Session ends is revealed, not discarded', async () => {
      const ev = await running()
      const turnId = await started(ev, 'pick')
      pass(5 * SECOND)
      await chosen(ev, turnId, ev.players.a1, 'Delta')
      pass(MINUTE)

      await hostEndsSession(rig, ev)

      expect(await pickBan(ev)).toMatchObject({ waiting: [{ gameId: ev.games.Delta.id }], last: { id: turnId, outcome: 'revealed' } })
    })

    it('the Finish inside a turn discards it', async () => {
      const ev = await running({ gameCount: 1 })
      pass(MINUTE)
      const roundId = await hostSets(rig, ev, ev.games.Alpha.id)
      await hostEntersResult(rig, ev, roundId, CLEAR)
      // The Game count is reached, so a turn has no place: the Host raises it and starts one. The count is then put back by hand, so that the Finish
      // finds every Round with its Result while the turn still runs.
      expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: { gameCount: 2 } })).status).toBe(200)
      const turnId = await started(ev, 'ban')
      pass(SECOND)
      await chosen(ev, turnId, ev.players.a1, 'Bravo')
      await testDb.db.update(events).set({ gameCount: 1 }).where(eq(events.id, ev.eventId))

      await hostFinishes(rig, ev, { outcome: 'winner', winners: [1] })

      expect(await turnRows(ev)).toMatchObject([{ id: turnId, outcome: 'discarded' }])
      expect(await choiceRows()).toEqual([])
      expect(await testDb.db.select().from(activity).where(eq(activity.type, 'turn_game_banned'))).toEqual([])
    })
  })

  describe('the refusals', () => {
    it('a turn starts only for the Host, with a known kind, in a Running Session, one at a time', async () => {
      const ev = await running()

      expect(await errorOf(await start(ev, 'pick', ev.players.a1))).toEqual({ status: 403, code: 'not_host' })
      expect(await errorOf(await start(ev, 'draft'))).toEqual({ status: 400, code: 'invalid_value' })
      await started(ev, 'ban')
      expect(await errorOf(await start(ev, 'pick'))).toEqual({ status: 409, code: 'turn_running' })
      expect((await pickBan(ev)).start).toEqual({ ban: 'turn_running', pick: 'turn_running' })
    })

    it('a turn needs a Party with a Player and an open game', async () => {
      const ev = await running({}, ['Alpha'])
      expect((await pickBan(ev)).start).toEqual({ ban: 'too_few_open_games', pick: null })
      await turn(ev, 'pick', [['a1', 'Alpha'], ['b1', 'Alpha'], ['c1', 'Alpha']])
      expect((await pickBan(ev)).start).toEqual({ ban: 'too_few_open_games', pick: 'no_open_game' })
      expect(await errorOf(await start(ev, 'pick'))).toEqual({ status: 409, code: 'no_open_game' })

      for (const player of [ev.players.a1, ev.players.a2, ev.players.b1, ev.players.b2, ev.players.c1, ev.players.c2]) await move(ev, player, 'stands')
      expect(await errorOf(await start(ev, 'pick'))).toEqual({ status: 409, code: 'no_party_playing' })
    })

    it('no turn starts while the game that decides a Tie is still to be played, also after it was put back', async () => {
      const ev = await running()
      // What „Letztes Spiel“ (#1070) stores: its instant.
      await testDb.db.update(events).set({ lastGameAt: clock.now() }).where(eq(events.id, ev.eventId))

      expect(await pickBan(ev)).toMatchObject({ tieGame: true, start: { ban: 'tie_game_pending', pick: 'tie_game_pending' } })
      expect(await errorOf(await start(ev, 'pick'))).toEqual({ status: 409, code: 'tie_game_pending' })

      pass(MINUTE)
      const putBack = await hostSets(rig, ev, ev.games.Alpha.id)
      await hostPutsBack(rig, ev, putBack)
      expect(await errorOf(await start(ev, 'ban'))).toEqual({ status: 409, code: 'tie_game_pending' })

      pass(MINUTE)
      const roundId = await hostSets(rig, ev, ev.games.Bravo.id)
      await hostEntersResult(rig, ev, roundId, CLEAR)
      expect(await pickBan(ev)).toMatchObject({ tieGame: false, start: { ban: null, pick: null } })
      await started(ev, 'pick')
    })

    it('a choice is a Player\'s: the Stands and a Host outside the Parties are refused', async () => {
      const ev = await running()
      const turnId = await started(ev, 'ban')

      expect(await errorOf(await choose(ev, turnId, ev.players.stands, 'Alpha'))).toEqual({ status: 403, code: 'not_a_player' })
      expect(await errorOf(await choose(ev, turnId, ev.host, 'Alpha'))).toEqual({ status: 403, code: 'not_a_player' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/turns/${turnId}/choice`, ev.players.a1.cookie, { gameId: 'kein-spiel' }))).toEqual({ status: 400, code: 'invalid_value' })
    })

    it('a Party\'s first choice is final: a teammate\'s and the chooser\'s second one are refused', async () => {
      const ev = await running()
      const turnId = await started(ev, 'pick')
      await chosen(ev, turnId, ev.players.a1, 'Alpha')

      expect(await errorOf(await choose(ev, turnId, ev.players.a2, 'Bravo'))).toEqual({ status: 409, code: 'choice_already_made' })
      expect(await errorOf(await choose(ev, turnId, ev.players.a1, 'Bravo'))).toEqual({ status: 409, code: 'choice_already_made' })
      expect((await choiceRows()).map(row => ({ team: row.team, gameId: row.gameId }))).toEqual([{ team: 1, gameId: ev.games.Alpha.id }])
    })

    it('a choice names its turn: a late one for an earlier turn never counts in the next', async () => {
      const ev = await running()
      const first = await turn(ev, 'ban', [['a1', 'Alpha'], ['b1', 'Bravo'], ['c1', 'Charlie']])
      pass(MINUTE)
      await started(ev, 'pick')

      expect(await errorOf(await choose(ev, first, ev.players.a1, 'Delta'))).toEqual({ status: 409, code: 'turn_over' })
      expect(await errorOf(await choose(ev, 'kein-zug', ev.players.a1, 'Delta'))).toEqual({ status: 409, code: 'turn_over' })
      expect((await choiceRows()).filter(row => row.turnId !== first)).toEqual([])
    })

    it('only an open game is chosen: not a banned one, a waiting one, a played one or one outside the pool', async () => {
      const ev = await running()
      await turn(ev, 'ban', [['a1', 'Alpha'], ['b1', 'Alpha'], ['c1', 'Alpha']])
      pass(MINUTE)
      await turn(ev, 'pick', [['a1', 'Bravo'], ['b1', 'Bravo'], ['c1', 'Bravo']])
      pass(MINUTE)
      await hostSets(rig, ev, ev.games.Charlie.id)
      pass(MINUTE)
      const turnId = await started(ev, 'pick')

      for (const game of ['Alpha', 'Bravo', 'Charlie', 'Library'] as const) {
        expect(await errorOf(await choose(ev, turnId, ev.players.a1, game)), game).toEqual({ status: 409, code: 'game_not_open' })
      }
      await chosen(ev, turnId, ev.players.a1, 'Delta')
    })

    it('the Host sets no game while a turn runs, and enters a Result all the same', async () => {
      const ev = await running()
      pass(MINUTE)
      const roundId = await hostSets(rig, ev, ev.games.Alpha.id)
      pass(MINUTE)
      const turnId = await started(ev, 'pick')

      expect((await read(ev)).setGame).toMatchObject({ rejection: 'turn_running' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.Bravo.id }))).toEqual({ status: 409, code: 'turn_running' })
      await hostEntersResult(rig, ev, roundId, CLEAR)
      expect((await pickBan(ev)).turn).toMatchObject({ id: turnId })

      expect((await cancel(ev, turnId)).status).toBe(200)
      expect((await read(ev)).setGame).toMatchObject({ rejection: null })
      await hostSets(rig, ev, ev.games.Bravo.id)
    })
  })

  describe('the Activity entries', () => {
    it('name each Party by the Team name of its moment, and nobody as the chooser', async () => {
      const ev = await running()
      expect((await send('POST', `/api/e/${ev.slug}/team-word`, ev.players.a1.cookie, { word: 'Wilde' })).status).toBe(200)
      expect((await send('POST', `/api/e/${ev.slug}/team-word`, ev.players.a2.cookie, { word: 'Gurken' })).status).toBe(200)
      await testDb.db.delete(activity)
      const turnId = await turn(ev, 'ban', [['a2', 'Alpha'], ['b1', 'Bravo'], ['c1', 'Alpha']])
      // The name changes after the reveal: the entry keeps the one of its moment.
      expect((await send('POST', `/api/e/${ev.slug}/team-word`, ev.players.a1.cookie, { word: 'Zahme' })).status).toBe(200)

      const found = await entries(ev, ev.players.b1)
      expect(found).toMatchObject([
        { type: 'turn_game_banned', actor: null, people: {}, games: { [ev.games.Alpha.id]: 'Alpha' }, params: { turnId, gameId: ev.games.Alpha.id, team: 1, teamNames: { 1: 'Wilde Gurken' } } },
        { type: 'turn_game_banned', actor: null, people: {}, games: { [ev.games.Bravo.id]: 'Bravo' }, params: { turnId, gameId: ev.games.Bravo.id, team: 2, teamNames: { 2: null } } },
        { type: 'turn_game_banned', actor: null, people: {}, games: { [ev.games.Alpha.id]: 'Alpha' }, params: { turnId, gameId: ev.games.Alpha.id, team: 3, teamNames: { 3: null } } },
      ])
      // No row names a Player: not as its actor, and not in its params.
      const rows = await testDb.db.select().from(activity).where(eq(activity.eventId, ev.eventId))
      const reveal = rows.filter(row => row.type === 'turn_game_banned')
      expect(reveal.map(row => row.actorId)).toEqual([null, null, null])
      for (const player of Object.values(ev.players)) expect(JSON.stringify(reveal)).not.toContain(player.id)
    })

    it('a pick says when the draw did not take it', async () => {
      const ev = await running({ gameCount: 1 })
      source.override = () => 1
      const turnId = await turn(ev, 'pick', [['a1', 'Alpha'], ['b1', 'Bravo'], ['c1', 'Charlie']])

      expect(await entries(ev)).toMatchObject([
        { type: 'turn_game_picked', actor: null, games: { [ev.games.Alpha.id]: 'Alpha' }, params: { turnId, team: 1, taken: false } },
        { type: 'turn_game_picked', actor: null, games: { [ev.games.Bravo.id]: 'Bravo' }, params: { turnId, team: 2, taken: true } },
        { type: 'turn_game_picked', actor: null, games: { [ev.games.Charlie.id]: 'Charlie' }, params: { turnId, team: 3, taken: false } },
      ])
    })

    it('reach the room with the reveal, in Party order', async () => {
      const ev = await running()
      const turnId = await started(ev, 'pick')
      await chosen(ev, turnId, ev.players.c1, 'Charlie')
      await chosen(ev, turnId, ev.players.a1, 'Alpha')
      notifier.clear()
      await chosen(ev, turnId, ev.players.b1, 'Bravo')

      const messages = notifier.sends(ev.eventId)
      expect(messages.every(sent => sent.to === null)).toBe(true)
      const heard = messages.flatMap(sent => sent.messages)
      expect(heard.map(message => message.type).sort()).toEqual(['activity.added', 'activity.added', 'activity.added', 'event.changed'])
      expect(heard.flatMap(message => (message.type === 'activity.added' && message.entry.type === 'turn_game_picked' ? [message.entry.params.team] : []))).toEqual([1, 2, 3])
    })

    it('in free-for-all name the Player who chose, as the Party', async () => {
      const ev = await running({ format: 'ffa', teamSize: 1 }, POOL, [['a1', 1], ['b1', 2], ['c1', 3]])
      await turn(ev, 'ban', [['a1', 'Alpha'], ['b1', 'Bravo'], ['c1', 'Charlie']])

      const found = await entries(ev)
      expect(found.map(entry => entry.params.partyPlayers)).toEqual([{ 1: ev.players.a1.id }, { 2: ev.players.b1.id }, { 3: ev.players.c1.id }])
      expect(found[0]).toMatchObject({ actor: null, people: { [ev.players.a1.id]: 'Anna' } })
    })
  })

  describe('who chose', () => {
    it('is stored while the turn runs, and gone from the database after the reveal', async () => {
      const ev = await running()
      const turnId = await started(ev, 'ban')
      await chosen(ev, turnId, ev.players.a2, 'Alpha')
      expect((await choiceRows()).map(row => row.userId)).toEqual([ev.players.a2.id])

      await chosen(ev, turnId, ev.players.b1, 'Bravo')
      await chosen(ev, turnId, ev.players.c1, 'Charlie')

      expect((await choiceRows()).map(row => ({ team: row.team, userId: row.userId, result: row.result }))).toEqual([
        { team: 1, userId: null, result: 'banned' },
        { team: 2, userId: null, result: 'banned' },
        { team: 3, userId: null, result: 'banned' },
      ])
    })

    it('is gone at once when the chooser deletes their account, and the Party keeps its choice', async () => {
      const ev = await running()
      const turnId = await started(ev, 'ban')
      await chosen(ev, turnId, ev.players.a2, 'Alpha')

      expect((await send('DELETE', '/api/me', ev.players.a2.cookie)).status).toBe(200)

      expect((await choiceRows()).map(row => ({ team: row.team, gameId: row.gameId, userId: row.userId }))).toEqual([{ team: 1, gameId: ev.games.Alpha.id, userId: null }])
      expect((await pickBan(ev, ev.players.a1)).turn).toMatchObject({ id: turnId, own: { team: 1, state: 'party_chose', gameId: null } })
    })

    it('is gone after a timed-out reveal, a cancel and a discard', async () => {
      const ev = await running()
      const timedOut = await started(ev, 'ban')
      await chosen(ev, timedOut, ev.players.a2, 'Alpha')
      pass(MINUTE)
      await read(ev)
      expect((await choiceRows()).map(row => row.userId)).toEqual([null])

      const cancelled = await started(ev, 'pick')
      await chosen(ev, cancelled, ev.players.b1, 'Bravo')
      expect((await cancel(ev, cancelled)).status).toBe(200)
      const discarded = await started(ev, 'pick')
      await chosen(ev, discarded, ev.players.c1, 'Charlie')
      await hostEndsSession(rig, ev)

      expect((await choiceRows()).map(row => ({ turnId: row.turnId, userId: row.userId }))).toEqual([{ turnId: timedOut, userId: null }])
    })
  })
})
