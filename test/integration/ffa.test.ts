import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { activity, events, users } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import type { Place } from '../../shared/board'
import { settingsFromRow } from '../../shared/settings'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { clockToEnd, clockToStop, hostEntersResult, hostFinishes, hostSpins, hostStartsSession, playerVetoes, readEvent, readFeed, setUpEvent, startRunningEvent, type Rig } from './scenario'
import { stubAuthEnv } from './sign-in'

// Free-for-all (#663, spec #1053 § The Format's rules, ADR 0021): Parties of one Player on the structure of teams, through the HTTP API with
// the in-memory room. An Event from its settings through a Session start, a Draw with a Veto, a Result with a Shared place and the Finish;
// the start and the draw refused while a Seat is empty; the Team word refused; and what a changed Format and a lowered number of Parties do
// to the Seats before the first Session start and after it.
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  one: { provider: 'discord', id: '2', name: 'Eins', email: 'one@example.com', image: undefined },
  two: { provider: 'discord', id: '3', name: 'Zwei', email: 'two@example.com', image: undefined },
  three: { provider: 'twitch', id: '4', name: 'Drei', email: 'three@example.com', image: undefined },
  four: { provider: 'twitch', id: '5', name: 'Vier', email: 'four@example.com', image: undefined },
} as const
type Key = keyof typeof players

const T0 = '2090-10-30T10:00:00.000Z'
const LINEAR_2 = { preset: 'linear', values: [1, 0] }
const LINEAR_3 = { preset: 'linear', values: [2, 1, 0] }
const LINEAR_4 = { preset: 'linear', values: [3, 2, 1, 0] }
const GAMES = [
  { key: 'halo', values: { name: 'Halo' }, pool: true },
  { key: 'kart', values: { name: 'Kart' }, pool: true },
  { key: 'schach', values: { name: 'Schach' }, pool: true },
] as const

const STANDS: Place = { zone: 'stands' }
const seat = (n: number): Place => ({ zone: 'team', team: n })

describe('Free-for-all (#663)', () => {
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

  /** A free-for-all of three Parties under the Lucky Wheel with one Game, no Veto allowance chosen; `seats` as the Players take them. */
  const ffaOfThree = { format: 'ffa', teamCount: 3, teamSize: 1, pointsTable: LINEAR_3, selectionMode: 'lucky_wheel', gameCount: 1 }
  const THREE = { one: players.one, two: players.two, three: players.three }

  type Ev = { slug: string, eventId: string, host: { cookie: string, id: string }, players: Partial<Record<Key, { cookie: string, id: string }>> }
  const patch = (ev: Ev, settings: Record<string, unknown>) => send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings })
  const move = (ev: Ev, cookie: string, userId: string, to: Place) => send('POST', `/api/e/${ev.slug}/move`, cookie, { userId, to })
  const stored = async (ev: Ev) => settingsFromRow((await testDb.db.select().from(events).where(eq(events.id, ev.eventId)))[0]!)!
  const placesOf = async (ev: Ev) => Object.fromEntries((await readEvent(rig, ev.host.cookie, ev.slug)).members.map(member => [member.name, member.zone === 'team' ? seat(member.team!) : { zone: member.zone }]))
  const feedTypes = async (ev: Ev) => (await testDb.db.select().from(activity).where(eq(activity.eventId, ev.eventId))).map(entry => entry.type).sort()

  describe('an Event from the settings to the Finish', () => {
    it('stores the number of Parties as the team count with one Seat each, and starts the Veto allowance at 1', async () => {
      const ev = await setUpEvent(rig, { host, players: THREE, seats: [], settings: ffaOfThree, sessions: 1 })

      expect(await stored(ev)).toMatchObject({ format: 'ffa', teamCount: 3, teamSize: 1, pointsTable: LINEAR_3, vetoAllowance: 1, handicap: null })
      const view = await readEvent(rig, ev.host.cookie, ev.slug)
      expect(view.settings).toMatchObject({ format: 'ffa', teamCount: 3, teamSize: 1, vetoAllowance: 1 })
      expect(view.teams).toEqual([{ position: 1, name: null }, { position: 2, name: null }, { position: 3, name: null }])
    })

    it('takes 8 Parties and refuses 9, and a Team size other than 1', async () => {
      const signed = await setUpEvent(rig, { host, players: {}, seats: [], sessions: 1 })
      const create = (settings: Record<string, unknown>) => send('POST', '/api/e', signed.host.cookie, { name: 'Alle gegen alle', dateMode: 'poll', sessions: 1, slots: ['2090-11-05T19:00'], settings: { ...ffaOfThree, ...settings } })
      const linear = (n: number) => ({ preset: 'linear', values: Array.from({ length: n }, (_, place) => n - 1 - place) })

      expect((await create({ teamCount: 8, pointsTable: linear(8) })).status).toBe(200)
      expect(await errorOf(await create({ teamCount: 9, pointsTable: linear(9) }))).toEqual({ status: 400, code: 'team_count_range' })
      expect(await errorOf(await create({ teamSize: 2 }))).toEqual({ status: 400, code: 'invalid_settings' })
    })

    it('plays through a Session start, a Draw with a Veto, a Result with a Shared place and the Finish', async () => {
      const ev = await startRunningEvent(rig, { host, players: THREE, seats: [['one', 1], ['two', 2], ['three', 3]], settings: ffaOfThree, sessions: 1, games: GAMES })
      expect((await readEvent(rig, ev.host.cookie, ev.slug)).event.phase).toBe('running')

      // The Draw: Party 1's Player casts the Party's one Veto, alone.
      const first = await hostSpins(rig, ev)
      await clockToStop(rig, first.drawId)
      expect((await readEvent(rig, ev.players.one.cookie, ev.slug)).vetoes).toMatchObject({ left: [1, 1, 1], own: { team: 1, cast: false, rejection: null } })
      await playerVetoes(rig, ev, first.drawId, ev.players.one)
      await clockToEnd(rig, first.drawId)
      expect((await readEvent(rig, ev.players.two.cookie, ev.slug)).vetoes).toMatchObject({ left: [0, 1, 1], revealed: [{ team: 1 }] })

      // The next Draw into the same Round: Party 1 has no Veto left, nobody else casts one.
      const second = await hostSpins(rig, ev)
      expect(second.roundId).toBe(first.roundId)
      await clockToStop(rig, second.drawId)
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/draws/${second.drawId}/veto`, ev.players.one.cookie))).toEqual({ status: 409, code: 'no_vetoes_left' })
      await clockToEnd(rig, second.drawId)

      // The Result: one line per Party, Parties 2 and 3 on a Shared place.
      await hostEntersResult(rig, ev, second.roundId, [{ team: 1, place: 1, score: '21' }, { team: 2, place: 2 }, { team: 3, place: 2 }])
      const played = await readEvent(rig, ev.players.three.cookie, ev.slug)
      expect(played.results).toMatchObject([{ number: 1, places: [{ team: 1, place: 1, points: 2, score: '21' }, { team: 2, place: 2, points: 1 }, { team: 3, place: 2, points: 1 }] }])
      expect(played.standings).toEqual([{ team: 1, rank: 1, points: 2 }, { team: 2, rank: 2, points: 1 }, { team: 3, rank: 2, points: 1 }])
      expect(played.end).toMatchObject({ played: 1, gameCount: 1, complete: true, tie: null })

      expect(await hostFinishes(rig, ev, { outcome: 'winner', winners: [1] })).toEqual({ phase: 'finished', winners: [1] })
      const finished = await readEvent(rig, ev.players.two.cookie, ev.slug)
      expect(finished.event.phase).toBe('finished')
      expect(finished.members.filter(member => member.zone === 'team').map(member => [member.name, member.team])).toEqual(expect.arrayContaining([['Eins', 1], ['Zwei', 2], ['Drei', 3]]))
    })

    it('plays under Host pick with a Handicap per Party', async () => {
      const ev = await startRunningEvent(rig, {
        host, players: THREE, seats: [['one', 1], ['two', 2], ['three', 3]], sessions: 1, games: GAMES,
        settings: { ...ffaOfThree, selectionMode: 'admin_pick', vetoAllowance: 1, handicap: [0, 1, 3] },
      })

      expect((await readEvent(rig, ev.players.three.cookie, ev.slug)).vetoes).toMatchObject({ left: [0, 1, 3] })
      const set = await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.halo.id, vetoAllowed: false })
      expect(set.status).toBe(200)
      const { roundId } = await set.json() as { roundId: string }
      await hostEntersResult(rig, ev, roundId, [{ team: 3, place: 1 }, { team: 1, place: 2 }, { team: 2, place: 3 }])
      expect((await readEvent(rig, ev.host.cookie, ev.slug)).standings).toEqual([{ team: 3, rank: 1, points: 2 }, { team: 1, rank: 2, points: 1 }, { team: 2, rank: 3, points: 0 }])
    })
  })

  describe('an empty Seat', () => {
    it('refuses the Session start, and tells the Host why, until every Seat has its Player', async () => {
      const ev = await setUpEvent(rig, { host, players: THREE, seats: [['one', 1], ['two', 2]], settings: ffaOfThree, sessions: 1 })

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/sessions/start`, ev.host.cookie))).toEqual({ status: 409, code: 'teams_empty' })
      expect((await readEvent(rig, ev.host.cookie, ev.slug)).start).toMatchObject({ rejection: 'teams_empty' })
      expect((await readEvent(rig, ev.host.cookie, ev.slug)).event.phase).not.toBe('running')

      expect((await move(ev, ev.players.three.cookie, ev.players.three.id, seat(3))).status).toBe(200)
      expect((await readEvent(rig, ev.host.cookie, ev.slug)).start).toMatchObject({ rejection: null })
      await hostStartsSession(rig, ev)
      expect((await readEvent(rig, ev.host.cookie, ev.slug)).event.phase).toBe('running')
    })

    it('refuses a Draw while a Seat is empty in a Running Session', async () => {
      const ev = await startRunningEvent(rig, { host, players: THREE, seats: [['one', 1], ['two', 2], ['three', 3]], settings: ffaOfThree, sessions: 1, games: GAMES })
      expect((await move(ev, ev.host.cookie, ev.players.two.id, STANDS)).status).toBe(200)

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/rounds/spin`, ev.host.cookie))).toEqual({ status: 409, code: 'teams_empty' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.halo.id }))).toEqual({ status: 409, code: 'teams_empty' })
    })

    it('holds one Player: a second Player on a taken Seat is refused', async () => {
      const ev = await setUpEvent(rig, { host, players: THREE, seats: [['one', 1]], settings: ffaOfThree, sessions: 1 })

      expect(await errorOf(await move(ev, ev.players.two.cookie, ev.players.two.id, seat(1)))).toEqual({ status: 409, code: 'team_full' })
      expect(await errorOf(await move(ev, ev.host.cookie, ev.players.two.id, seat(1)))).toEqual({ status: 409, code: 'team_full' })
    })
  })

  describe('the Team word', () => {
    it('refuses a Player\'s Team word, seated or on the Stands, and stores none', async () => {
      const ev = await setUpEvent(rig, { host, players: THREE, seats: [['one', 1], ['two', 2]], settings: ffaOfThree, sessions: 1 })

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/team-word`, ev.players.one.cookie, { word: 'Wilde' }))).toEqual({ status: 409, code: 'no_team_word' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/team-word`, ev.players.three.cookie, { word: 'Wilde' }))).toEqual({ status: 409, code: 'no_team_word' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/team-word`, ev.players.one.cookie, { word: '' }))).toEqual({ status: 409, code: 'no_team_word' })

      const view = await readEvent(rig, ev.players.one.cookie, ev.slug)
      expect(view.members.map(member => member.teamWord)).toEqual([null, null, null, null])
      expect(view.teams.map(team => team.name)).toEqual([null, null, null])
    })

    it('refuses the Host\'s reset of a Team name, in a Running Session too, and writes no feed entry', async () => {
      const ev = await startRunningEvent(rig, { host, players: THREE, seats: [['one', 1], ['two', 2], ['three', 3]], settings: ffaOfThree, sessions: 1, quiet: 'room-and-feed' })

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/teams/1/reset-name`, ev.host.cookie))).toEqual({ status: 409, code: 'no_team_word' })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/team-word`, ev.players.one.cookie, { word: 'Wilde' }))).toEqual({ status: 409, code: 'no_team_word' })
      expect(await feedTypes(ev)).toEqual([])
    })
  })

  describe('a changed Format before the first Session start', () => {
    /** A Teams Event of 2 teams of 2 with every Seat taken and a Team word in each team; Dates set, no Session started. */
    async function teamsOfTwo() {
      const ev = await setUpEvent(rig, {
        host, players, seats: [['one', 1], ['two', 1], ['three', 2], ['four', 2]], sessions: 1,
        settings: { teamCount: 2, teamSize: 2, pointsTable: LINEAR_2, selectionMode: 'lucky_wheel', vetoAllowance: 4 },
      })
      for (const [key, word] of [['one', 'Wilde'], ['three', 'Rote']] as const) expect((await send('POST', `/api/e/${ev.slug}/team-word`, ev.players[key].cookie, { word })).status).toBe(200)
      await testDb.db.delete(activity)
      notifier.clear()
      return ev
    }

    it('moves every Player to the Stands when Teams becomes free-for-all, with the same number of Parties', async () => {
      const ev = await teamsOfTwo()

      const response = await patch(ev, { format: 'ffa' })

      expect(response.status).toBe(200)
      expect(await stored(ev)).toMatchObject({ format: 'ffa', teamCount: 2, teamSize: 1, vetoAllowance: 1 })
      expect(await placesOf(ev)).toEqual({ Hostess: STANDS, Eins: STANDS, Zwei: STANDS, Drei: STANDS, Vier: STANDS })
    })

    it('moves every Player to the Stands when the number of Parties grows with it, and leaves no Team word in any read', async () => {
      const ev = await teamsOfTwo()

      expect((await patch(ev, { format: 'ffa', teamCount: 4, pointsTable: LINEAR_4 })).status).toBe(200)

      expect(await placesOf(ev)).toEqual({ Hostess: STANDS, Eins: STANDS, Zwei: STANDS, Drei: STANDS, Vier: STANDS })
      const view = await readEvent(rig, ev.players.one.cookie, ev.slug)
      expect(view.members.map(member => member.teamWord)).toEqual([null, null, null, null, null])
      expect(view.teams).toEqual([1, 2, 3, 4].map(position => ({ position, name: null })))
      // A Player takes a Seat of the new Format themselves: Team choice is still open.
      expect((await move(ev, ev.players.four.cookie, ev.players.four.id, seat(4))).status).toBe(200)
    })

    it('writes each move as the Host\'s, into the feed and the room, and no Team size entry', async () => {
      const ev = await teamsOfTwo()

      await patch(ev, { format: 'ffa' })

      const entries = await testDb.db.select().from(activity).where(eq(activity.eventId, ev.eventId))
      expect(entries).toHaveLength(4)
      expect(entries).toEqual(expect.arrayContaining((['one', 'two', 'three', 'four'] as const).map(key => expect.objectContaining({
        type: 'member_moved', actorId: ev.host.id, params: expect.objectContaining({ userId: ev.players[key].id, from: seat(key === 'one' || key === 'two' ? 1 : 2), to: STANDS }),
      }))))
      const moves = notifier.messages(ev.eventId).filter(message => message.type === 'member.moved')
      expect(moves).toHaveLength(4)
      expect(moves).toEqual(expect.arrayContaining([expect.objectContaining({ userId: ev.players.three.id, from: seat(2), to: STANDS, by: ev.host.id })]))
    })

    it('moves every Player to the Stands when free-for-all becomes Teams', async () => {
      const ev = await setUpEvent(rig, { host, players: THREE, seats: [['one', 1], ['two', 2], ['three', 3]], settings: ffaOfThree, sessions: 1 })

      expect((await patch(ev, { format: 'teams', teamSize: 2 })).status).toBe(200)

      expect(await stored(ev)).toMatchObject({ format: 'teams', teamCount: 3, teamSize: 2, vetoAllowance: 3 })
      expect(await placesOf(ev)).toEqual({ Hostess: STANDS, Eins: STANDS, Zwei: STANDS, Drei: STANDS })
      // Teams again: a Team word is taken.
      expect((await move(ev, ev.players.one.cookie, ev.players.one.id, seat(1))).status).toBe(200)
      expect((await send('POST', `/api/e/${ev.slug}/team-word`, ev.players.one.cookie, { word: 'Wilde' })).status).toBe(200)
    })

    it('refuses a change to free-for-all that sends another Team size, and moves nobody', async () => {
      const ev = await teamsOfTwo()

      expect(await errorOf(await patch(ev, { format: 'ffa', teamSize: 2 }))).toEqual({ status: 400, code: 'invalid_settings' })

      expect(await stored(ev)).toMatchObject({ format: 'teams', teamSize: 2 })
      expect(await placesOf(ev)).toMatchObject({ Eins: seat(1), Zwei: seat(1), Drei: seat(2), Vier: seat(2) })
      expect(await feedTypes(ev)).toEqual([])
    })
  })

  describe('a lowered number of Parties before the first Session start', () => {
    it('moves the Players of the Seats that go to the Stands, and leaves the others on theirs', async () => {
      const ev = await setUpEvent(rig, {
        host, players, seats: [['one', 1], ['two', 2], ['three', 3], ['four', 4]], sessions: 1, quiet: 'room-and-feed',
        settings: { ...ffaOfThree, teamCount: 4, pointsTable: LINEAR_4 },
      })

      expect((await patch(ev, { teamCount: 2, pointsTable: LINEAR_2 })).status).toBe(200)

      expect(await stored(ev)).toMatchObject({ format: 'ffa', teamCount: 2, teamSize: 1 })
      expect(await placesOf(ev)).toEqual({ Hostess: STANDS, Eins: seat(1), Zwei: seat(2), Drei: STANDS, Vier: STANDS })
      expect(await feedTypes(ev)).toEqual(['member_moved', 'member_moved'])
    })

    it('moves nobody when the number grows', async () => {
      const ev = await setUpEvent(rig, { host, players, seats: [['one', 1], ['two', 2], ['three', 3]], settings: ffaOfThree, sessions: 1, quiet: 'room-and-feed' })

      expect((await patch(ev, { teamCount: 4, pointsTable: LINEAR_4 })).status).toBe(200)

      expect(await placesOf(ev)).toMatchObject({ Eins: seat(1), Zwei: seat(2), Drei: seat(3), Vier: STANDS })
      expect(await feedTypes(ev)).toEqual([])
    })
  })

  describe('after the first Session start', () => {
    it.each([
      ['the Format', { format: 'teams' }],
      ['a lowered number of Parties', { teamCount: 2, pointsTable: LINEAR_2 }],
      ['a raised number of Parties', { teamCount: 4, pointsTable: LINEAR_4 }],
    ])('refuses %s with setting_locked and moves nobody', async (_name, change) => {
      const ev = await startRunningEvent(rig, { host, players: THREE, seats: [['one', 1], ['two', 2], ['three', 3]], settings: ffaOfThree, sessions: 1, quiet: 'room-and-feed' })

      expect(await errorOf(await patch(ev, change))).toEqual({ status: 409, code: 'setting_locked' })

      expect(await stored(ev)).toMatchObject({ format: 'ffa', teamCount: 3, teamSize: 1 })
      expect(await placesOf(ev)).toMatchObject({ Eins: seat(1), Zwei: seat(2), Drei: seat(3) })
      expect(await feedTypes(ev)).toEqual([])
    })

    it('refuses a Teams Event\'s change to free-for-all with setting_locked and moves nobody', async () => {
      const ev = await startRunningEvent(rig, { host, players, seats: [['one', 1], ['two', 1], ['three', 2], ['four', 2]], settings: { teamSize: 2 }, sessions: 1, quiet: 'room-and-feed' })

      expect(await errorOf(await patch(ev, { format: 'ffa' }))).toEqual({ status: 409, code: 'setting_locked' })

      expect(await stored(ev)).toMatchObject({ format: 'teams', teamSize: 2 })
      expect(await placesOf(ev)).toMatchObject({ Eins: seat(1), Zwei: seat(1), Drei: seat(2), Vier: seat(2) })
    })

    // A Seat changes hands (#1056, spec stories 17 and 19): the Host frees it and moves another Member onto it, who takes over the Party.
    it('makes a Member the Host moves onto a Seat the Party\'s Player in the next read, with the Party\'s points', async () => {
      const ev = await startRunningEvent(rig, { host, players, seats: [['one', 1], ['two', 2], ['three', 3]], settings: { ...ffaOfThree, selectionMode: 'admin_pick' }, sessions: 1, games: GAMES })
      const set = await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.halo.id })
      const { roundId } = await set.json() as { roundId: string }
      await hostEntersResult(rig, ev, roundId, [{ team: 2, place: 1 }, { team: 1, place: 2 }, { team: 3, place: 3 }])

      // A Player cannot leave their Seat themselves once the Event runs; the Host frees it and seats another Member.
      expect(await errorOf(await move(ev, ev.players.two!.cookie, ev.players.two!.id, STANDS))).toEqual({ status: 409, code: 'teams_locked' })
      expect((await move(ev, ev.host.cookie, ev.players.two!.id, STANDS)).status).toBe(200)
      expect((await move(ev, ev.host.cookie, ev.players.four!.id, seat(2))).status).toBe(200)

      const view = await readEvent(rig, ev.players.four!.cookie, ev.slug)
      expect(view.members.filter(member => member.zone === 'team').map(member => [member.name, member.team])).toEqual(expect.arrayContaining([['Eins', 1], ['Vier', 2], ['Drei', 3]]))
      expect(view.members.find(member => member.name === 'Zwei')).toMatchObject({ zone: 'stands', team: null })
      expect(view.standings).toEqual([{ team: 2, rank: 1, points: 2 }, { team: 1, rank: 2, points: 1 }, { team: 3, rank: 3, points: 0 }])
    })

    it('refuses a Team size, and keeps the Game count and the Veto allowance changeable', async () => {
      const ev = await startRunningEvent(rig, { host, players: THREE, seats: [['one', 1], ['two', 2], ['three', 3]], settings: ffaOfThree, sessions: 1 })

      expect(await errorOf(await patch(ev, { teamSize: 2 }))).toEqual({ status: 400, code: 'invalid_settings' })
      expect((await patch(ev, { gameCount: 5, vetoAllowance: 2 })).status).toBe(200)
      expect(await stored(ev)).toMatchObject({ teamSize: 1, gameCount: 5, vetoAllowance: 2 })
    })
  })

  // The Activity feed keeps the Player of an entry's moment (#1057, spec #1053 story 27, ADR 0016).
  describe('the feed after a Seat changed hands', () => {
    it('names the earlier Player in an old entry, under their current Display name, and the new Player in a later one', async () => {
      const ev = await startRunningEvent(rig, { host, players, seats: [['one', 1], ['two', 2], ['three', 3]], settings: { ...ffaOfThree, selectionMode: 'admin_pick', gameCount: 2 }, sessions: 1, games: GAMES })
      const setGame = async (gameId: string) => (await (await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId })).json() as { roundId: string }).roundId
      await hostEntersResult(rig, ev, await setGame(ev.games.kart.id), [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }])

      // The Host takes Eins off Seat 1 and puts Vier on it; Eins then picks another Display name.
      expect((await move(ev, ev.host.cookie, ev.players.one!.id, STANDS)).status).toBe(200)
      expect((await move(ev, ev.host.cookie, ev.players.four!.id, seat(1))).status).toBe(200)
      await testDb.db.update(users).set({ displayName: 'Erste' }).where(eq(users.id, ev.players.one!.id))
      await hostEntersResult(rig, ev, await setGame(ev.games.halo.id), [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }])

      const feed = await readFeed(rig, ev.players.two!.cookie, ev.slug)
      const [later, earlier] = feed.filter(entry => entry.type === 'result_entered')
      expect(earlier).toMatchObject({ params: { number: 1, first: [1], teamNames: { 1: null }, partyPlayers: { 1: ev.players.one!.id } }, people: { [ev.players.one!.id]: 'Erste' } })
      expect(later).toMatchObject({ params: { number: 2, first: [1], partyPlayers: { 1: ev.players.four!.id } }, people: { [ev.players.four!.id]: 'Vier' } })
      // The move onto the Seat names the Seat nobody had: its colour, on the client.
      const onto = feed.find(entry => entry.type === 'member_moved' && entry.params.userId === ev.players.four!.id)
      expect(onto).toMatchObject({ params: { to: seat(1), partyPlayers: { 1: null } } })
    })

    // A Veto's reveal names who cast it (spec story 25), not who sits on the Seat when the window ends (decisions: no text names a Seat's Player as the one who did something earlier).
    it('names the Player who cast a Veto in its reveal, when the Seat changed hands inside the window', async () => {
      const ev = await startRunningEvent(rig, { host, players, seats: [['one', 1], ['two', 2], ['three', 3]], settings: ffaOfThree, sessions: 1, games: GAMES })
      const draw = await hostSpins(rig, ev)
      await clockToStop(rig, draw.drawId)
      await playerVetoes(rig, ev, draw.drawId, ev.players.one!)
      expect((await move(ev, ev.host.cookie, ev.players.one!.id, STANDS)).status).toBe(200)
      expect((await move(ev, ev.host.cookie, ev.players.four!.id, seat(1))).status).toBe(200)
      await clockToEnd(rig, draw.drawId)

      const revealed = (await readFeed(rig, ev.players.two!.cookie, ev.slug)).find(entry => entry.type === 'vetoes_revealed')
      expect(revealed).toMatchObject({ params: { vetoes: [{ team: 1 }], partyPlayers: { 1: ev.players.one!.id } }, people: { [ev.players.one!.id]: 'Eins' } })
      expect(revealed!.params.vetoes).toEqual([{ team: 1 }])
    })

    it('stores no Player in a Teams Event\'s entry', async () => {
      const ev = await startRunningEvent(rig, { host, players, seats: [['one', 1], ['two', 1], ['three', 2], ['four', 2]], settings: { teamSize: 2, selectionMode: 'admin_pick' }, sessions: 1, games: GAMES })
      const set = await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.kart.id })
      await hostEntersResult(rig, ev, (await set.json() as { roundId: string }).roundId, [{ team: 1, place: 1 }, { team: 2, place: 2 }])

      const [entered] = (await readFeed(rig, ev.players.one!.cookie, ev.slug)).filter(entry => entry.type === 'result_entered')
      expect(entered!.params).toHaveProperty('teamNames')
      expect(entered!.params).not.toHaveProperty('partyPlayers')
    })
  })

  it('lists the feed of a played free-for-all without a Team name', async () => {
    const ev = await startRunningEvent(rig, { host, players: THREE, seats: [['one', 1], ['two', 2], ['three', 3]], settings: { ...ffaOfThree, selectionMode: 'admin_pick' }, sessions: 1, games: GAMES })
    const set = await send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId: ev.games.kart.id })
    const { roundId } = await set.json() as { roundId: string }
    await hostEntersResult(rig, ev, roundId, [{ team: 2, place: 1 }, { team: 1, place: 1 }, { team: 3, place: 3 }])

    const entered = (await readFeed(rig, ev.players.one.cookie, ev.slug)).filter(entry => entry.type === 'result_entered')
    expect(entered).toMatchObject([{ params: { first: [1, 2], teamNames: { 1: null, 2: null } } }])
  })
})
