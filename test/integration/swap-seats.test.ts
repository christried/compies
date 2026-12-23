import { getTableColumns, getTableName, is } from 'drizzle-orm'
import { PgTable } from 'drizzle-orm/pg-core'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import type { Place } from '../../shared/board'
import type { EventView } from '../../shared/event'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { clockToEnd, clockToStop, hostEntersResult, hostFinishes, hostSets, hostSpins, hostStartsSession, playerVetoes, readEvent, readFeed, setUpEvent, startRunningEvent, type Rig, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// The Host puts somebody onto a taken Seat of a free-for-all Event (#1120, ADR 0021): from another Seat the two change places and take everything of
// their Party along, from the Stands the Seat's Player goes there. Everything stored of a Party is stored under its position, so each test asks by
// Player: whose points, whose Vetoes, whose ban, whose pick, before and after.
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  one: { provider: 'discord', id: '2', name: 'Eins', email: 'one@example.com', image: undefined },
  two: { provider: 'discord', id: '3', name: 'Zwei', email: 'two@example.com', image: undefined },
  three: { provider: 'twitch', id: '4', name: 'Drei', email: 'three@example.com', image: undefined },
  four: { provider: 'twitch', id: '5', name: 'Vier', email: 'four@example.com', image: undefined },
} as const
type Key = keyof typeof players
const T0 = '2090-10-30T10:00:00.000Z'
const GAMES = (['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'] as const).map(name => ({ key: name, values: { name }, pool: true }))
const ffa = { format: 'ffa', teamCount: 3, teamSize: 1, pointsTable: { preset: 'linear', values: [2, 1, 0] }, selectionMode: 'admin_pick', gameCount: 5, vetoAllowance: 2 }
const SEATS = [['one', 1], ['two', 2], ['three', 3], ['four', 'stands']] as const

const STANDS: Place = { zone: 'stands' }
const seat = (n: number): Place => ({ zone: 'team', team: n })

describe('swapping two Players of a free-for-all Event (#1120)', () => {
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
  interface Ev { slug: string, eventId: string, host: Signed, players: Record<Key, Signed> }
  const running = (settings: Record<string, unknown> = {}) => startRunningEvent(rig, { host, players, seats: SEATS, settings: { ...ffa, ...settings }, sessions: 1, games: GAMES, quiet: 'room-and-feed' })
  const waiting = (settings: Record<string, unknown> = {}) => setUpEvent(rig, { host, players, seats: SEATS, settings: { ...ffa, ...settings }, sessions: 1, quiet: 'room-and-feed' })
  const move = (ev: Ev, who: Key, to: Place, by: Signed = ev.host) => send('POST', `/api/e/${ev.slug}/move`, by.cookie, { userId: ev.players[who].id, to })
  /** The Host drops `who`, whom they see at `from`, on `to`, where they see `other`. */
  const swap = (ev: Ev, who: Key, from: Place, to: Place, other: Key, by: Signed = ev.host) => send('POST', `/api/e/${ev.slug}/move`, by.cookie, { userId: ev.players[who].id, to, from, swapWith: ev.players[other].id })
  async function swapped(...args: Parameters<typeof swap>) {
    const response = await swap(...args)
    expect(response.status, await response.clone().text()).toBe(200)
    return response.json()
  }
  const read = (ev: Ev, viewer: Signed = ev.host) => readEvent(rig, viewer.cookie, ev.slug)
  const placesOf = (view: EventView) => Object.fromEntries(view.members.map(member => [member.name, member.team ?? member.zone]))
  /** What the read says of each Party, by its Player's name. */
  const byPlayer = <T>(view: EventView, of: (team: number) => T) => Object.fromEntries(view.members.filter(member => member.team !== null).map(member => [member.name, of(member.team!)]))
  const standings = (view: EventView) => byPlayer(view, team => view.standings!.find(row => row.team === team)!)
  const pointsOf = (view: EventView) => byPlayer(view, team => view.standings!.find(row => row.team === team)!.points)
  const resultsOf = (view: EventView) => byPlayer(view, team => view.results.map(result => result.places.find(row => row.team === team)).map(row => [row?.place, row?.score ?? null]))
  const vetoesOf = (view: EventView) => byPlayer(view, team => view.vetoes!.left[team - 1])

  describe('who sits where', () => {
    it('changes the places of two seated Players, before the start and after it', async () => {
      const before = await waiting()
      expect(await swapped(before, 'one', seat(1), seat(3), 'three')).toEqual({ userId: before.players.one.id, to: seat(3), swapped: { userId: before.players.three.id, to: seat(1) } })
      expect(placesOf(await read(before))).toEqual({ Hostess: 'stands', Eins: 3, Zwei: 2, Drei: 1, Vier: 'stands' })

      await hostStartsSession(rig, before)
      await swapped(before, 'two', seat(2), seat(1), 'three')
      expect(placesOf(await read(before))).toEqual({ Hostess: 'stands', Eins: 3, Zwei: 1, Drei: 2, Vier: 'stands' })
    })

    it('sends the Seat\'s Player to the Stands when somebody comes from there, and the Party\'s points stay with the Seat (ADR 0021)', async () => {
      const ev = await running()
      await hostEntersResult(rig, ev, await hostSets(rig, ev, ev.games.Alpha.id), [{ team: 2, place: 1 }, { team: 1, place: 2 }, { team: 3, place: 3 }])

      await swapped(ev, 'four', STANDS, seat(2), 'two')

      const view = await read(ev)
      expect(placesOf(view)).toEqual({ Hostess: 'stands', Eins: 1, Zwei: 'stands', Drei: 3, Vier: 2 })
      expect(pointsOf(view)).toEqual({ Vier: 2, Eins: 1, Drei: 0 })
    })

    it('tells the room of both people in one message, after event.changed', async () => {
      const ev = await waiting()
      await swapped(ev, 'one', seat(1), seat(3), 'three')

      const messages = notifier.messages(ev.eventId)
      expect(messages.map(message => message.type)).toEqual(['event.changed', 'activity.added', 'member.moved'])
      expect(messages.at(-1)).toMatchObject({ userId: ev.players.one.id, from: seat(1), to: seat(3), by: ev.host.id, swapped: { userId: ev.players.three.id, to: seat(1) } })
    })

    it('writes one entry that names both, who was on the Seat included', async () => {
      const ev = await waiting()
      await swapped(ev, 'one', seat(1), seat(3), 'three')

      const feed = await readFeed(rig, ev.players.four.cookie, ev.slug)
      expect(feed).toMatchObject([{
        type: 'member_moved',
        actor: { name: 'Hostess' },
        params: { userId: ev.players.one.id, from: seat(1), to: seat(3), partyPlayers: { 3: ev.players.three.id } },
        people: { [ev.players.one.id]: 'Eins', [ev.players.three.id]: 'Drei' },
      }])
    })
  })

  describe('what goes with the Player', () => {
    it('the points, the Places and the Scores of every Result, and the Winner at the Finish', async () => {
      const ev = await running({ gameCount: 2 })
      await hostEntersResult(rig, ev, await hostSets(rig, ev, ev.games.Alpha.id), [{ team: 1, place: 1, score: '21' }, { team: 2, place: 2 }, { team: 3, place: 3, score: '3' }])
      const before = await read(ev)
      expect(pointsOf(before)).toEqual({ Eins: 2, Zwei: 1, Drei: 0 })

      await swapped(ev, 'one', seat(1), seat(3), 'three')

      const after = await read(ev)
      expect(placesOf(after)).toMatchObject({ Eins: 3, Zwei: 2, Drei: 1 })
      expect(pointsOf(after)).toEqual({ Eins: 2, Zwei: 1, Drei: 0 })
      expect(resultsOf(after)).toEqual({ Eins: [[1, '21']], Zwei: [[2, null]], Drei: [[3, '3']] })
      expect(Object.entries(standings(after)).map(([name, row]) => [name, row.rank]).sort()).toEqual([['Drei', 3], ['Eins', 1], ['Zwei', 2]])

      // The next Result counts on: the Seats of now.
      await hostEntersResult(rig, ev, await hostSets(rig, ev, ev.games.Bravo.id), [{ team: 3, place: 1 }, { team: 2, place: 2 }, { team: 1, place: 3 }])
      expect(pointsOf(await read(ev))).toEqual({ Eins: 4, Zwei: 2, Drei: 0 })
      expect(await hostFinishes(rig, ev, { outcome: 'winner', winners: [3] })).toEqual({ phase: 'finished', winners: [3] })
    })

    it('a Handicap\'s number, the Bonus Vetoes and the Vetoes spent, before and after the start', async () => {
      const ev = await waiting({ handicap: [0, 1, 3] })
      await swapped(ev, 'one', seat(1), seat(3), 'three')
      expect((await read(ev)).settings!.handicap).toEqual([3, 1, 0])

      await hostStartsSession(rig, ev)
      expect((await send('POST', `/api/e/${ev.slug}/bonus-vetoes`, ev.host.cookie, { team: 2 })).status).toBe(200)
      expect(vetoesOf(await read(ev))).toEqual({ Eins: 0, Zwei: 2, Drei: 3 })
      await swapped(ev, 'two', seat(2), seat(1), 'three')
      expect(vetoesOf(await read(ev))).toEqual({ Eins: 0, Zwei: 2, Drei: 3 })
    })

    it('a Veto cast in a window that still runs: its caster can cast no second one, the other still can, and the reveal names who cast it', async () => {
      const ev = await running({ selectionMode: 'lucky_wheel' })
      const { drawId } = await hostSpins(rig, ev)
      await clockToStop(rig, drawId)
      await playerVetoes(rig, ev, drawId, ev.players.one)

      await swapped(ev, 'one', seat(1), seat(3), 'three')

      expect((await read(ev, ev.players.one)).vetoes!.own).toMatchObject({ team: 3, cast: true })
      expect((await read(ev, ev.players.three)).vetoes!.own).toMatchObject({ team: 1, cast: false, rejection: null })
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/draws/${drawId}/veto`, ev.players.one.cookie))).toEqual({ status: 409, code: 'veto_already_cast' })
      await playerVetoes(rig, ev, drawId, ev.players.three)
      await clockToEnd(rig, drawId)

      expect(vetoesOf(await read(ev))).toEqual({ Eins: 1, Zwei: 2, Drei: 1 })
      const revealed = (await readFeed(rig, ev.players.two.cookie, ev.slug)).find(entry => entry.type === 'vetoes_revealed')
      expect(revealed!.params).toMatchObject({ vetoes: [{ team: 1 }, { team: 3 }], partyPlayers: { 1: ev.players.three.id, 3: ev.players.one.id } })
    })

    it('a ban under Loser\'s Advantage: who has banned stays done, who has not stays on turn, and the feed announces no second turn', async () => {
      const ev = await running({ selectionMode: 'lucky_wheel', loserAdvantage: true })
      const { roundId, drawId } = await hostSpins(rig, ev)
      await clockToStop(rig, drawId)
      await clockToEnd(rig, drawId)
      await hostEntersResult(rig, ev, roundId, [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 2 }])
      const left = (await read(ev)).wheel!.slices!.map(slice => slice.id).filter((id): id is string => id !== undefined)
      expect((await send('POST', `/api/e/${ev.slug}/bans`, ev.players.three.cookie, { gameId: left[0] })).status).toBe(200)
      const turnsTold = async () => (await readFeed(rig, ev.host.cookie, ev.slug)).filter(entry => entry.type === 'ban_turn').length
      const told = await turnsTold()

      await swapped(ev, 'three', seat(3), seat(2), 'two')

      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/bans/pass`, ev.players.three.cookie))).toEqual({ status: 409, code: 'ban_already_made' })
      await read(ev)
      expect(await turnsTold()).toBe(told)
      expect((await send('POST', `/api/e/${ev.slug}/bans/pass`, ev.players.two.cookie)).status).toBe(200)
    })

    it('an announced turn: the feed does not say it again for the Seat its Party left', async () => {
      const ev = await running({ selectionMode: 'lucky_wheel', loserAdvantage: true })
      const { roundId, drawId } = await hostSpins(rig, ev)
      await clockToStop(rig, drawId)
      await clockToEnd(rig, drawId)
      await hostEntersResult(rig, ev, roundId, [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }])
      const turns = async () => {
        await read(ev)
        return (await readFeed(rig, ev.host.cookie, ev.slug)).filter(entry => entry.type === 'ban_turn').map(entry => entry.params.partyPlayers)
      }
      expect(await turns()).toEqual([{ 3: ev.players.three.id }])

      await swapped(ev, 'three', seat(3), seat(1), 'one')

      expect(await turns()).toEqual([{ 3: ev.players.three.id }])
    })

    it('a pick under Loser\'s Pick', async () => {
      const ev = await running({ selectionMode: 'losers_pick' })
      const { roundId, drawId } = await hostSpins(rig, ev)
      await clockToStop(rig, drawId)
      await clockToEnd(rig, drawId)
      await hostEntersResult(rig, ev, roundId, [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }])
      const drawn = (await read(ev)).results[0]!.game!.id
      expect((await send('POST', `/api/e/${ev.slug}/picks`, ev.players.three.cookie, { gameId: Object.values(ev.games).find(game => game.id !== drawn)!.id })).status).toBe(200)

      await swapped(ev, 'three', seat(3), seat(1), 'one')

      const view = await read(ev)
      expect(byPlayer(view, team => view.vetoes!.draw!.team === team)).toEqual({ Eins: false, Zwei: false, Drei: true })
    })

    it('a choice in a running turn of Pick & Ban: it stays its chooser\'s, unseen by the other, and the turn is revealed for the right Player', async () => {
      const ev = await running({ selectionMode: 'pick_ban', vetoAllowance: null })
      const { turnId } = await (await send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind: 'pick' })).json() as { turnId: string }
      const choose = (who: Key, gameId: string) => send('POST', `/api/e/${ev.slug}/turns/${turnId}/choice`, ev.players[who].cookie, { gameId })
      expect((await choose('one', ev.games.Alpha.id)).status).toBe(200)
      const own = async (who: Key) => (await read(ev, ev.players[who])).pickBan!.turn!.own
      const [chose, open] = [await own('one'), await own('three')]

      await swapped(ev, 'one', seat(1), seat(3), 'three')

      expect(await own('one')).toEqual({ ...chose, team: 3 })
      expect(await own('three')).toEqual({ ...open, team: 1 })
      expect((await read(ev)).pickBan!.turn!.parties).toEqual([1, 2, 3])
      expect(await errorOf(await choose('one', ev.games.Bravo.id))).toEqual({ status: 409, code: 'choice_already_made' })
      expect((await choose('three', ev.games.Charlie.id)).status).toBe(200)
      expect((await choose('two', ev.games.Bravo.id)).status).toBe(200)
      const picked = (await readFeed(rig, ev.host.cookie, ev.slug)).filter(entry => entry.type === 'turn_game_picked')
      expect(Object.fromEntries(picked.map(entry => [Object.values(entry.people)[0], Object.values(entry.games)[0]]))).toEqual({ Eins: 'Alpha', Zwei: 'Bravo', Drei: 'Charlie' })
    })

    it('whether a Party counts in a running turn of Pick & Ban', async () => {
      const ev = await running({ selectionMode: 'pick_ban', vetoAllowance: null })
      expect((await move(ev, 'three', STANDS)).status).toBe(200)
      expect((await send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind: 'pick' })).status).toBe(200)
      expect((await move(ev, 'three', seat(3))).status).toBe(200)
      const parties = async () => (await read(ev)).pickBan!.turn!.parties
      expect(await parties()).toEqual([1, 2])

      await swapped(ev, 'one', seat(1), seat(3), 'three')

      // Eins counts and sits on Seat 3 now; Drei, who came after the start, does not.
      expect(await parties()).toEqual([2, 3])
    })

    it('leaves the old entries of the feed and every other Event as they were', async () => {
      const other = await running()
      await hostEntersResult(rig, other, await hostSets(rig, other, other.games.Alpha.id), [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }])
      const ev = await running()
      await hostEntersResult(rig, ev, await hostSets(rig, ev, ev.games.Alpha.id), [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }])

      await swapped(ev, 'one', seat(1), seat(3), 'three')

      const entered = (await readFeed(rig, ev.host.cookie, ev.slug)).find(entry => entry.type === 'result_entered')
      expect(entered!.params).toMatchObject({ first: [1], partyPlayers: { 1: ev.players.one.id } })
      expect(pointsOf(await read(other))).toEqual({ Eins: 2, Zwei: 1, Drei: 0 })
    })

    // A Party is a position, wherever it is stored: a table or a list that is not in `swapParties` would hand its rows to the other Player.
    it('knows every table that stores something under a Party\'s position', () => {
      const tables = Object.values(schema).flatMap((value: unknown) => is(value, PgTable) ? [value] : [])
      const named = tables.flatMap(table => Object.keys(getTableColumns(table)).filter(column => ['team', 'parties', 'handicap', 'position', 'seeding', 'walkovers'].includes(column)).map(column => `${getTableName(table)}.${column}`)).sort()

      // `event_members` is the Seat itself; `event_teams` holds Team names, which free-for-all has none of; a Tag's position is no Party's.
      expect(named).toEqual([
        'bans.team', 'bonus_vetoes.team', 'catchup_turns.team', 'draws.team', 'event_members.team', 'event_teams.position', 'events.handicap', 'events.seeding', 'events.walkovers',
        'game_tags.position', 'pickban_choices.team', 'pickban_turns.parties', 'round_places.team', 'vetoes.team',
      ])
    })
  })

  describe('a board that changed meanwhile', () => {
    it('moves nobody when the Seat\'s Player left it, or somebody else took it', async () => {
      const ev = await waiting()
      expect((await move(ev, 'three', STANDS)).status).toBe(200)
      expect(await errorOf(await swap(ev, 'one', seat(1), seat(3), 'three'))).toEqual({ status: 409, code: 'seat_changed' })

      expect((await move(ev, 'four', seat(3))).status).toBe(200)
      expect(await errorOf(await swap(ev, 'one', seat(1), seat(3), 'three'))).toEqual({ status: 409, code: 'seat_changed' })
      expect(placesOf(await read(ev))).toEqual({ Hostess: 'stands', Eins: 1, Zwei: 2, Drei: 'stands', Vier: 3 })
    })

    it('moves nobody when the one who moves sits somewhere else by now', async () => {
      const ev = await waiting()
      expect((await move(ev, 'one', STANDS)).status).toBe(200)

      expect(await errorOf(await swap(ev, 'one', seat(1), seat(3), 'three'))).toEqual({ status: 409, code: 'seat_changed' })
      expect(placesOf(await read(ev))).toMatchObject({ Eins: 'stands', Drei: 3 })
    })

    it('answers when either is no Member any more', async () => {
      const ev = await waiting()
      for (const who of ['one', 'three'] as const) expect((await send('POST', `/api/e/${ev.slug}/remove-member`, ev.host.cookie, { userId: ev.players[who].id, rotateInvite: false })).status).toBe(200)

      expect(await errorOf(await swap(ev, 'one', seat(1), seat(2), 'two'))).toEqual({ status: 404, code: 'member_not_found' })
      expect(await errorOf(await swap(ev, 'two', seat(2), seat(3), 'three'))).toEqual({ status: 409, code: 'seat_changed' })
    })

    it('takes the first of two equal swaps and refuses the second, so nobody changes back', async () => {
      const ev = await waiting()
      const answers = await Promise.all([swap(ev, 'one', seat(1), seat(3), 'three'), swap(ev, 'one', seat(1), seat(3), 'three')])

      expect(answers.map(answer => answer.status).sort()).toEqual([200, 409])
      expect(placesOf(await read(ev))).toMatchObject({ Eins: 3, Drei: 1 })
    })

    it('keeps the refusal for a Host who saw a free Seat that somebody took meanwhile', async () => {
      const ev = await waiting()

      expect(await errorOf(await move(ev, 'four', seat(1)))).toEqual({ status: 409, code: 'team_full' })
    })

    it('refuses a swap in a finished Event', async () => {
      const ev = await running({ gameCount: 1 })
      await hostEntersResult(rig, ev, await hostSets(rig, ev, ev.games.Alpha.id), [{ team: 1, place: 1 }, { team: 2, place: 2 }, { team: 3, place: 3 }])
      await hostFinishes(rig, ev, { outcome: 'winner', winners: [1] })

      expect(await errorOf(await swap(ev, 'one', seat(1), seat(3), 'three'))).toEqual({ status: 409, code: 'wrong_phase' })
    })
  })

  describe('who may swap', () => {
    it('refuses every Player, for themselves and for others', async () => {
      const ev = await waiting()

      expect(await errorOf(await swap(ev, 'four', STANDS, seat(1), 'one', ev.players.four))).toEqual({ status: 409, code: 'team_full' })
      expect(await errorOf(await swap(ev, 'one', seat(1), seat(3), 'three', ev.players.two))).toEqual({ status: 403, code: 'host_only' })
    })

    it('refuses a full team in Teams', async () => {
      const ev = await setUpEvent(rig, { host, players, seats: [['one', 1], ['two', 1], ['three', 2], ['four', 2]], settings: { teamCount: 2, teamSize: 2 }, sessions: 1 })

      expect(await errorOf(await swap(ev, 'one', seat(1), seat(2), 'three'))).toEqual({ status: 409, code: 'team_full' })
    })

    it.each([['no Player named', { swapWith: null }], ['a name that is no id', { swapWith: 'drei' }], ['no place it came from', { from: undefined }], ['the Stands as its goal', { to: STANDS }]])('refuses a swap with %s', async (_name, broken) => {
      const ev = await waiting()

      const body = { userId: ev.players.one.id, to: seat(3), from: seat(1), swapWith: ev.players.three.id, ...broken }
      expect(await errorOf(await send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, body))).toEqual({ status: 400, code: 'invalid_value' })
    })
  })

  // A sheet of the Host's that stays open names its Parties by position, while a swap from another tab puts other Players there: the Host sends along
  // whom they saw, and a write that would reach somebody else is refused.
  describe('a Host action that names a position', () => {
    const PLACES = [{ team: 1, place: 1, score: '21' }, { team: 2, place: 2 }, { team: 3, place: 3 }]
    /** Whom the Host saw on Seats 1, 2, …; null is a free Seat. */
    const saw = (ev: Ev, ...who: (Key | null)[]) => who.map((key, index) => ({ team: index + 1, userId: key && ev.players[key].id }))
    const enter = (ev: Ev, roundId: string, seen?: unknown, places: unknown = PLACES) => send('PUT', `/api/e/${ev.slug}/rounds/${roundId}/result`, ev.host.cookie, { places, seen })
    const grant = (ev: Ev, team: number, seen?: unknown) => send('POST', `/api/e/${ev.slug}/bonus-vetoes`, ev.host.cookie, { team, seen })
    const save = (ev: Ev, settings: Record<string, unknown>, seen?: unknown) => send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings, seen })
    const changed = { status: 409, code: 'seat_changed' }

    it('enters no Result for Players who changed Seats meanwhile, and takes it once the Host has seen the board of now', async () => {
      const ev = await running()
      const roundId = await hostSets(rig, ev, ev.games.Alpha.id)
      await swapped(ev, 'one', seat(1), seat(3), 'three')

      expect(await errorOf(await enter(ev, roundId, saw(ev, 'one', 'two', 'three')))).toEqual(changed)
      expect((await read(ev)).results).toEqual([])

      expect((await enter(ev, roundId, saw(ev, 'three', 'two', 'one'))).status).toBe(200)
      expect(pointsOf(await read(ev))).toEqual({ Drei: 2, Zwei: 1, Eins: 0 })
    })

    it('corrects no Result for a Player who took over a Seat meanwhile, or whose Seat is free by now', async () => {
      const ev = await running()
      const roundId = await hostSets(rig, ev, ev.games.Alpha.id)
      expect((await enter(ev, roundId, saw(ev, 'one', 'two', 'three'))).status).toBe(200)
      const other = [{ team: 2, place: 1 }, { team: 1, place: 2 }, { team: 3, place: 3 }]

      await swapped(ev, 'four', STANDS, seat(2), 'two')
      expect(await errorOf(await enter(ev, roundId, saw(ev, 'one', 'two', 'three'), other))).toEqual(changed)
      expect((await move(ev, 'four', STANDS)).status).toBe(200)
      expect(await errorOf(await enter(ev, roundId, saw(ev, 'one', 'four', 'three'), other))).toEqual(changed)
      expect(pointsOf(await read(ev))).toEqual({ Eins: 2, Drei: 0 })

      expect((await enter(ev, roundId, saw(ev, 'one', null, 'three'), other)).status).toBe(200)
      expect(pointsOf(await read(ev))).toEqual({ Eins: 1, Drei: 0 })
    })

    it('grants no Bonus Veto to somebody else than the Host saw; who sits on the other Seats does not matter', async () => {
      const ev = await running()
      await swapped(ev, 'one', seat(1), seat(3), 'three')

      expect(await errorOf(await grant(ev, 1, [{ team: 1, userId: ev.players.one.id }]))).toEqual(changed)
      expect((await read(ev)).bonusVetoes!.granted).toEqual([0, 0, 0])
      expect((await grant(ev, 2, [{ team: 2, userId: ev.players.two.id }])).status).toBe(200)
      expect((await read(ev)).bonusVetoes!.granted).toEqual([0, 1, 0])
    })

    it('saves no Handicap for Players who changed Seats meanwhile', async () => {
      const ev = await waiting({ handicap: [0, 1, 3] })
      await swapped(ev, 'one', seat(1), seat(3), 'three')

      expect(await errorOf(await save(ev, { handicap: [0, 1, 4] }, saw(ev, 'one', 'two', 'three')))).toEqual(changed)
      expect((await read(ev)).settings!.handicap).toEqual([3, 1, 0])
      expect((await save(ev, { handicap: [4, 1, 0] }, saw(ev, 'three', 'two', 'one'))).status).toBe(200)
    })

    it('takes a request that says nothing about whom the Host saw, and refuses one that says it wrongly', async () => {
      const ev = await running()
      const roundId = await hostSets(rig, ev, ev.games.Alpha.id)
      for (const seen of ['one', [{ team: 1 }], [{ team: 'x', userId: null }], [null]]) {
        expect(await errorOf(await enter(ev, roundId, seen))).toEqual({ status: 400, code: 'invalid_value' })
        expect(await errorOf(await grant(ev, 1, seen))).toEqual({ status: 400, code: 'invalid_value' })
      }

      expect((await enter(ev, roundId)).status).toBe(200)
      expect((await grant(ev, 1)).status).toBe(200)
    })

    it('asks nothing in Teams, where a Party is the team and not its Players', async () => {
      const ev = await startRunningEvent(rig, { host, players, seats: [['one', 1], ['two', 2]], settings: { teamCount: 2, teamSize: 1 }, sessions: 1, games: GAMES, quiet: 'room-and-feed' })

      expect((await grant(ev, 1, [{ team: 1, userId: ev.players.two.id }])).status).toBe(200)
    })
  })
})
