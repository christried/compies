import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import type { ActivityEntry } from '../../shared/activity'
import { createTestApp, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { hostStartsSession, readFeed, setUpEvent, startRunningEvent, type Rig } from './scenario'
import { stubAuthEnv } from './sign-in'

// A change of the Vetoes after the first Session has started goes into the Activity feed (#1051, spec #1048 stories 29 to 31): one
// entry per save of the settings, naming the Party when exactly one Party's number changed. Before the first start nothing is written,
// since the Members do not know the numbers then. Through the HTTP API with the in-memory room and a test clock.
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  a: { provider: 'discord', id: '2', name: 'Eins', email: 'a@example.com', image: undefined },
  b: { provider: 'twitch', id: '3', name: 'Zwei', email: 'b@example.com', image: undefined },
  c: { provider: 'twitch', id: '4', name: 'Drei', email: 'c@example.com', image: undefined },
} as const
const T0 = '2090-10-30T10:00:00.000Z'
const settings = { teamCount: 3, pointsTable: { preset: 'linear', values: [2, 1, 0] }, teamSize: 1, gameCount: 6, selectionMode: 'lucky_wheel', vetoAllowance: 2, hiddenWheel: false } as const
const options = { host, players, seats: [['a', 1], ['b', 2], ['c', 3]] as const, settings, quiet: 'room-and-feed' as const }

describe('The Activity feed tells of changed Vetoes (#1051)', () => {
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
  type Ev = Awaited<ReturnType<typeof startRunningEvent<keyof typeof players>>>

  async function save(ev: Ev, change: Record<string, unknown>) {
    expect((await send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: change })).status).toBe(200)
  }
  /** The entries of the changed Vetoes as a Player reads them, oldest first. */
  async function changes(ev: Ev) {
    return (await readFeed(rig, ev.players.a.cookie, ev.slug, 'limit=100')).filter(entry => entry.type === 'vetoes_changed').reverse() as Extract<ActivityEntry, { type: 'vetoes_changed' }>[]
  }

  it('writes nothing before the first start, for the common number and for the Handicap, nor at the start', async () => {
    const ev = await setUpEvent(rig, options)

    await save(ev, { vetoAllowance: 4 })
    await save(ev, { handicap: [4, 1, 4] })
    await save(ev, { handicap: null })
    await hostStartsSession(rig, ev)

    expect(await changes(ev)).toEqual([])
  })

  it('writes one entry for a changed common number, with the number every Party has now', async () => {
    const ev = await startRunningEvent(rig, options)

    await save(ev, { vetoAllowance: 3 })

    const [entry, ...more] = await changes(ev)
    expect(more).toEqual([])
    expect(entry).toMatchObject({ actor: { id: ev.host.id }, params: { handicap: false, parties: [{ team: 1, vetoes: 3 }, { team: 2, vetoes: 3 }, { team: 3, vetoes: 3 }], teamNames: {} } })
  })

  it('writes one entry naming the Party when exactly one Party\'s number changed', async () => {
    const ev = await startRunningEvent(rig, options)

    await save(ev, { handicap: [2, 5, 2] })

    expect((await changes(ev)).map(entry => entry.params)).toEqual([{ handicap: true, parties: [{ team: 2, vetoes: 5 }], teamNames: { 2: null } }])
  })

  it('writes one entry for several changed numbers, naming no Party', async () => {
    const ev = await startRunningEvent(rig, { ...options, settings: { ...settings, handicap: [2, 2, 2] } })

    await save(ev, { handicap: [1, 2, 4] })

    expect((await changes(ev)).map(entry => entry.params)).toEqual([{ handicap: true, parties: [{ team: 1, vetoes: 1 }, { team: 3, vetoes: 4 }], teamNames: {} }])
  })

  it('writes one entry for the Handicap\'s switch alone, on and off, though no Party\'s number changed', async () => {
    const ev = await startRunningEvent(rig, options)

    await save(ev, { handicap: [2, 2, 2] })
    await save(ev, { handicap: null })

    expect((await changes(ev)).map(entry => entry.params)).toEqual([
      { handicap: true, parties: [], teamNames: {} },
      { handicap: false, parties: [], teamNames: {} },
    ])
  })

  it('writes nothing for a save that changes no Veto: other settings, the numbers as they are, or the common number under a Handicap', async () => {
    const ev = await startRunningEvent(rig, { ...options, settings: { ...settings, handicap: [1, 2, 3] } })

    await save(ev, { gameCount: 8 })
    await save(ev, { handicap: [1, 2, 3], vetoAllowance: 2 })
    await save(ev, { vetoAllowance: 5 })

    expect(await changes(ev)).toEqual([])
  })

  it('publishes the entry to the room as the feed holds it', async () => {
    const ev = await startRunningEvent(rig, options)

    await save(ev, { handicap: [2, 2, 0] })

    const added = notifier.messages(ev.eventId).flatMap(message => (message.type === 'activity.added' && message.entry.type === 'vetoes_changed' ? [message.entry] : []))
    expect(added.map(entry => entry.params)).toEqual((await changes(ev)).map(entry => entry.params))
    expect(added).toHaveLength(1)
  })
})
