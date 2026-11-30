import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { activity, pickbanChoices } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import type { EventView } from '../../shared/event'
import { createTestApp, sendVia, type TestRequest } from './app'
import { sweepGets } from './hidden-wheel-world'
import { createTestDb, resetDatabase } from './harness'
import { readEvent, readEventText, readFeedText, startRunningEvent, type Rig, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// The secrecy of a turn of Pick & Ban before its reveal (#1068, spec #1066 § Secrecy), through the HTTP API with the in-memory room: a choice
// reaches only the person who made it, the rest of their Party learns that the Party has chosen, and nobody else learns anything, from a read,
// a room message, the Activity feed or any GET route. „Nothing“ is checked as sameness: what another Party, the Stands and a Host outside the
// Parties read is the same text before and after the choice, so no field, count or reason can depend on it. After the reveal, a cancel or a
// discard, who chose is gone from the database.
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  a1: { provider: 'discord', id: '2', name: 'Anna', email: 'a1@example.com', image: undefined },
  a2: { provider: 'discord', id: '3', name: 'Arne', email: 'a2@example.com', image: undefined },
  b1: { provider: 'twitch', id: '4', name: 'Bea', email: 'b1@example.com', image: undefined },
  b2: { provider: 'twitch', id: '5', name: 'Ben', email: 'b2@example.com', image: undefined },
  stands: { provider: 'twitch', id: '8', name: 'Susi', email: 's@example.com', image: undefined },
} as const
const T0 = '2090-10-30T10:00:00.000Z'
const settings = { teamCount: 2, teamSize: 3, gameCount: 4, selectionMode: 'pick_ban', turnSeconds: 60 } as const
const seats = [['a1', 1], ['a2', 1], ['b1', 2], ['b2', 2], ['stands', 'stands']] as const
const POOL = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'] as const
type GameKey = (typeof POOL)[number]
const games = POOL.map(name => ({ key: name, values: { name }, pool: true }))

describe('a turn of Pick & Ban is secret until its reveal (#1068)', () => {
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

  /** A running Event with a turn of this kind started and the room cleared: nothing has been chosen. */
  async function inTurn(kind: 'ban' | 'pick' = 'ban', hostPlaysIn: number | null = null) {
    const ev = await startRunningEvent(rig, { host, players, seats, settings, games, sessions: 2, quiet: 'room-and-feed' })
    if (hostPlaysIn !== null) expect((await send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: ev.host.id, to: { zone: 'team', team: hostPlaysIn } })).status).toBe(200)
    const response = await send('POST', `/api/e/${ev.slug}/turns`, ev.host.cookie, { kind })
    expect(response.status).toBe(200)
    await testDb.db.delete(activity)
    notifier.clear()
    return { ev, turnId: (await response.json() as { turnId: string }).turnId }
  }
  const choose = (ev: Ev, turnId: string, player: Signed, game: GameKey) => send('POST', `/api/e/${ev.slug}/turns/${turnId}/choice`, player.cookie, { gameId: ev.games[game].id })
  const text = (ev: Ev, viewer: Signed) => readEventText(rig, viewer.cookie, ev.slug)
  const ownOf = async (ev: Ev, viewer: Signed) => (await readEvent(rig, viewer.cookie, ev.slug)).pickBan!.turn!.own
  /** A read without the one part that may differ for a Party's own Players. */
  const withoutOwn = (raw: string) => {
    const view = JSON.parse(raw) as EventView
    return { ...view, pickBan: { ...view.pickBan!, turn: { ...view.pickBan!.turn!, own: null } } }
  }

  it('control: the chooser reads their own choice, and their request answers it', async () => {
    const { ev, turnId } = await inTurn()

    const response = await choose(ev, turnId, ev.players.a1, 'Charlie')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ turnId, team: 1, gameId: ev.games.Charlie.id, revealed: false })
    expect(await ownOf(ev, ev.players.a1)).toEqual({ team: 1, state: 'chosen', gameId: ev.games.Charlie.id })
  })

  it('a teammate reads that the Party has chosen, and neither who nor which game', async () => {
    const { ev, turnId } = await inTurn()
    const before = await text(ev, ev.players.a2)
    expect(await ownOf(ev, ev.players.a2)).toEqual({ team: 1, state: 'open', gameId: null })

    await choose(ev, turnId, ev.players.a1, 'Charlie')

    const after = await text(ev, ev.players.a2)
    expect(await ownOf(ev, ev.players.a2)).toEqual({ team: 1, state: 'party_chose', gameId: null })
    // Nothing else in the teammate's read moved: no field names the game or the chooser.
    expect(withoutOwn(after)).toEqual(withoutOwn(before))
  })

  it.each([
    ['a Player of another Party', 'b1'],
    ['a Member on the Stands', 'stands'],
  ] as const)('%s reads the same before and after the choice', async (_who, key) => {
    const { ev, turnId } = await inTurn()
    const before = await text(ev, ev.players[key])

    expect((await choose(ev, turnId, ev.players.a1, 'Charlie')).status).toBe(200)

    expect(await text(ev, ev.players[key])).toBe(before)
  })

  it.each(['ban', 'pick'] as const)('a Host outside the Parties reads the same before and after a choice in a %s turn: no Party\'s state, no count, no reason', async (kind) => {
    const { ev, turnId } = await inTurn(kind)
    const before = await text(ev, ev.host)
    expect((JSON.parse(before) as EventView).pickBan).toMatchObject({ turn: { own: null }, start: { ban: 'turn_running', pick: 'turn_running' } })

    expect((await choose(ev, turnId, ev.players.a1, 'Charlie')).status).toBe(200)
    expect((await choose(ev, turnId, ev.players.a2, 'Delta')).status).toBe(409)

    expect(await text(ev, ev.host)).toBe(before)
  })

  it('a Host who plays in a Party reads what a Player of that Party reads', async () => {
    const { ev, turnId } = await inTurn('pick', 2)
    const before = await text(ev, ev.host)
    expect(await ownOf(ev, ev.host)).toEqual({ team: 2, state: 'open', gameId: null })

    expect((await choose(ev, turnId, ev.players.b1, 'Delta')).status).toBe(200)

    expect(await ownOf(ev, ev.host)).toEqual({ team: 2, state: 'party_chose', gameId: null })
    expect(withoutOwn(await text(ev, ev.host))).toEqual(withoutOwn(before))
  })

  it('the room tells the choosing Party\'s Users alone, with no game and no Player, and nobody anything else', async () => {
    const { ev, turnId } = await inTurn()

    expect((await choose(ev, turnId, ev.players.a1, 'Charlie')).status).toBe(200)

    const sends = notifier.sends(ev.eventId)
    expect(sends).toHaveLength(1)
    expect([...sends[0]!.to!].sort()).toEqual([ev.players.a1.id, ev.players.a2.id].sort())
    expect(sends[0]!.messages.map(({ type, ...rest }) => ({ type, ...rest }))).toMatchObject([{ type: 'turn.chosen', turnId, team: 1 }])
    const heard = JSON.stringify(sends)
    expect(heard).not.toContain(ev.games.Charlie.id)
    expect(heard).not.toContain('event.changed')
    // A refused second choice tells nobody anything.
    notifier.clear()
    expect((await choose(ev, turnId, ev.players.a2, 'Delta')).status).toBe(409)
    expect(notifier.sends(ev.eventId)).toEqual([])
  })

  it('the room tells a Host who plays in the choosing Party, and no Host outside it', async () => {
    const { ev, turnId } = await inTurn('ban', 2)

    await choose(ev, turnId, ev.players.a1, 'Charlie')
    expect(notifier.sends(ev.eventId).flatMap(sent => sent.to)).not.toContain(ev.host.id)

    notifier.clear()
    await choose(ev, turnId, ev.players.b1, 'Delta')
    // Team 2's choice completes the turn of two Parties: it is revealed, which everybody hears.
    expect(notifier.sends(ev.eventId).every(sent => sent.to === null)).toBe(true)
  })

  it('the feed and every GET route answer another Party, the Stands and the Host the same before and after the choice', async () => {
    const { ev, turnId } = await inTurn()
    const viewers = [{ who: 'the other Party', cookie: ev.players.b1.cookie }, { who: 'the Stands', cookie: ev.players.stands.cookie }, { who: 'the Host', cookie: ev.host.cookie }]
    const sweep = () => sweepGets(request, { viewers, event: { slug: ev.slug, inviteToken: ev.inviteToken }, games: [] })
    const before = await sweep()
    expect(before.length).toBeGreaterThan(15)
    expect(await readFeedText(rig, ev.players.b1.cookie, ev.slug, 'limit=100')).toBe(JSON.stringify({ entries: [], next: null }))

    expect((await choose(ev, turnId, ev.players.a1, 'Charlie')).status).toBe(200)

    const after = await sweep()
    for (const [index, entry] of after.entries()) expect(entry.body, `${entry.label} as ${entry.who}`).toBe(before[index]!.body)
    // No entry is written before the reveal, for the chooser either.
    expect(await readFeedText(rig, ev.players.a1.cookie, ev.slug, 'limit=100')).toBe(JSON.stringify({ entries: [], next: null }))
    expect(await testDb.db.select().from(activity)).toEqual([])
  })

  it('a Player who chose and then changed Party reads their new Party\'s part, not their old choice', async () => {
    const { ev, turnId } = await inTurn()
    await choose(ev, turnId, ev.players.a1, 'Charlie')

    expect((await send('POST', `/api/e/${ev.slug}/move`, ev.host.cookie, { userId: ev.players.a1.id, to: { zone: 'team', team: 2 } })).status).toBe(200)

    expect(await ownOf(ev, ev.players.a1)).toEqual({ team: 2, state: 'open', gameId: null })
    expect(await ownOf(ev, ev.players.a2)).toEqual({ team: 1, state: 'party_chose', gameId: null })
  })

  it('after the reveal every Member reads every choice with its Party, and who chose is gone from the database', async () => {
    const { ev, turnId } = await inTurn()
    await choose(ev, turnId, ev.players.a2, 'Charlie')
    expect((await testDb.db.select().from(pickbanChoices)).map(row => row.userId)).toEqual([ev.players.a2.id])

    expect(await (await choose(ev, turnId, ev.players.b1, 'Delta')).json()).toMatchObject({ revealed: true })

    for (const viewer of [ev.players.a1, ev.players.b2, ev.players.stands, ev.host]) {
      const raw = await text(ev, viewer)
      expect((JSON.parse(raw) as EventView).pickBan!.last).toMatchObject({ outcome: 'revealed', choices: [{ team: 1, game: { name: 'Charlie' }, result: 'banned' }, { team: 2, game: { name: 'Delta' }, result: 'banned' }] })
      // The reveal names Parties: no Player's id stands with a choice.
      expect(JSON.stringify((JSON.parse(raw) as EventView).pickBan)).not.toContain(ev.players.a2.id)
    }
    expect((await testDb.db.select().from(pickbanChoices)).map(row => row.userId)).toEqual([null, null])
  })

  it('after a cancel nothing of the turn is left: no choice in a read, and no row', async () => {
    const { ev, turnId } = await inTurn('pick')
    await choose(ev, turnId, ev.players.a2, 'Charlie')

    expect((await send('DELETE', `/api/e/${ev.slug}/turns/${turnId}`, ev.host.cookie)).status).toBe(200)

    expect(await testDb.db.select().from(pickbanChoices)).toEqual([])
    for (const viewer of [ev.players.a1, ev.players.a2, ev.players.b1, ev.host]) {
      expect((await readEvent(rig, viewer.cookie, ev.slug)).pickBan).toMatchObject({ turn: null, waiting: [], banned: [], last: { outcome: 'cancelled', choices: [], draw: null } })
    }
  })
})
