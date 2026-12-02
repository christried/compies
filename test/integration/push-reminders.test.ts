import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '../../server/db/schema'
import { eventMembers, events, sessions } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import type { Db } from '../../server/utils/db'
import { memoryPushSender } from '../../server/utils/push-sender'
import { PUSH_REMINDERS_PATH } from '../../shared/realtime'
import { ROOM_CALL_SIGNATURE_HEADER, ROOM_CALL_TIMESTAMP_HEADER, signRoomCall } from '../../shared/room-auth'
import { createTestApp, sendVia, type TestRequest } from './app'
import { TEST_SETTINGS } from './fixtures'
import { createTestDb, resetDatabase } from './harness'
import { hostStartsSession, setUpEvent, type Rig, type ScenarioEvent, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// The reminder an hour before a Session (#1088, spec #1085 § The reminder, stories 13, 15, 19): the realtime Worker calls the route every five minutes with
// the shared secret, and the route sends a reminder for each Session whose Date is within the next hour, to every Member's device, the Host's included.
// The push service is faked at the edge of the sending module (`memoryPushSender`), the time by a test clock. The PGlite tests run one connection, so the
// lock order of the claim is read off the statements drizzle logs (as test/integration/writes-after-deletion.test.ts reads a deletion's).

const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  kim: { provider: 'discord', id: '2', name: 'Kim', email: 'kim@example.com', image: undefined },
  lu: { provider: 'twitch', id: '3', name: 'Lu', email: 'lu@example.com', image: undefined },
} as const
const outsiders = { ola: { provider: 'twitch', id: '4', name: 'Ola', email: 'ola@example.com', image: undefined } } as const

const SECRET = 'test-reminder-secret'
const P256DH = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
const AUTH = 'BTBZMqHH6r4Tts7J_aSIgg'
const device = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`
const HOST_PHONE = device('host-phone')
const KIM_PHONE = device('kim-phone')
const KIM_LAPTOP = 'https://updates.push.services.mozilla.com/wpush/v2/kim-laptop'
const OLA_PHONE = device('ola-phone')
const MEMBERS_DEVICES = [HOST_PHONE, KIM_PHONE, KIM_LAPTOP].sort()

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** Before every Date of the world, so the Host can set them. */
const START = '2090-10-01T10:00:00Z'

type World = ScenarioEvent<keyof typeof players, never, keyof typeof outsiders>

describe('The reminder an hour before a Session', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  let rig: Rig
  let counted: Db
  const log: { query: string, params: unknown[] }[] = []
  const pushes = memoryPushSender()
  const clock = testClock(START)

  beforeAll(async () => {
    testDb = await createTestDb()
    const logger = { logQuery: (query: string, params: unknown[]) => void log.push({ query, params }) }
    counted = drizzle({ client: testDb.client, schema, logger }) as unknown as Db
    request = createTestApp(counted, { pushSender: pushes, clock })
    rig = { request, db: counted, clock }
  })
  afterAll(async () => {
    await testDb.client.close()
  })
  beforeEach(async () => {
    stubAuthEnv()
    vi.stubEnv('PUSH_REMINDER_SECRET', SECRET)
    clock.set(START)
    pushes.clear()
    await resetDatabase(testDb.db)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const send = sendVia(() => request)

  /** The Worker's call: signed with `secret` over the empty body, at the real time (the signature keeps its own clock, server/utils/clock.ts). */
  async function remind({ secret = SECRET }: { secret?: string } = {}): Promise<Response> {
    const call = await signRoomCall('', secret, Date.now())
    return await request(PUSH_REMINDERS_PATH, { method: 'POST', headers: { [ROOM_CALL_TIMESTAMP_HEADER]: call.timestamp, [ROOM_CALL_SIGNATURE_HEADER]: call.signature } })
  }

  async function register(who: Signed, endpoint: string) {
    expect((await send('POST', '/api/me/push', who.cookie, { endpoint, keys: { p256dh: P256DH, auth: AUTH } })).status).toBe(200)
  }

  /** The Host, Kim (two devices) and Lu (none) are Members; Ola has a device and is no Member. Two Sessions, `confirmed` of them dated. */
  async function world(confirmed = 2, extraSlots: string[] = []): Promise<World> {
    const event = await setUpEvent(rig, { host, players, outsiders, seats: confirmed > 0 ? [['kim', 1], ['lu', 2]] : [], sessions: 2, confirmed, extraSlots })
    await register(event.host, HOST_PHONE)
    await register(event.players.kim, KIM_PHONE)
    await register(event.players.kim, KIM_LAPTOP)
    await register(event.outsiders.ola, OLA_PHONE)
    pushes.clear()
    return event
  }

  /** The Event's Sessions in the order of their Dates. */
  async function datesOf(event: World): Promise<{ id: string, startsAt: Date }[]> {
    const rows = await testDb.db.select({ id: sessions.id, startsAt: sessions.startsAt }).from(sessions).where(eq(sessions.eventId, event.eventId))
    return rows.filter(row => row.startsAt !== null).map(row => ({ id: row.id, startsAt: row.startsAt! })).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
  }

  const sentTo = () => pushes.sends().map(sent => sent.endpoint).sort()

  it('reminds every Member\'s device of a Session an hour ahead, the Host\'s included, and only once', async () => {
    const event = await world()
    const [first] = await datesOf(event)
    clock.set(new Date(first!.startsAt.getTime() - HOUR))

    const response = await remind()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ reminded: 1 })
    expect(sentTo()).toEqual(MEMBERS_DEVICES)
    expect(pushes.sends()[0]!.message).toEqual({ title: 'Freitags-Zocken', body: 'Bald geht’s los: Mo 30.10. um 20:30 Uhr.', url: `/e/${event.slug}`, tag: `session-${first!.id}` })

    pushes.clear()
    clock.advance(5 * MINUTE)
    expect(await (await remind()).json()).toEqual({ reminded: 0 })
    expect(pushes.sends()).toEqual([])
  })

  it('refuses a call without the secret, and the Session stays due', async () => {
    const event = await world()
    const [first] = await datesOf(event)
    clock.set(new Date(first!.startsAt.getTime() - 30 * MINUTE))

    expect((await request(PUSH_REMINDERS_PATH, { method: 'POST' })).status).toBe(401)
    expect((await remind({ secret: 'another-secret' })).status).toBe(401)
    expect(pushes.sends()).toEqual([])

    expect((await remind()).status).toBe(200)
    expect(sentTo()).toEqual(MEMBERS_DEVICES)
  })

  it('refuses every call while the app has no secret', async () => {
    const event = await world()
    const [first] = await datesOf(event)
    clock.set(new Date(first!.startsAt.getTime() - 30 * MINUTE))
    vi.stubEnv('PUSH_REMINDER_SECRET', '')
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect((await request(PUSH_REMINDERS_PATH, { method: 'POST' })).status).toBe(401)
    expect((await remind()).status).toBe(401)
    expect(pushes.sends()).toEqual([])
  })

  it('reminds a Session two hours ahead not yet, and the next Session not with the first', async () => {
    const event = await world()
    const [first, second] = await datesOf(event)
    clock.set(new Date(first!.startsAt.getTime() - 2 * HOUR))

    expect(await (await remind()).json()).toEqual({ reminded: 0 })
    expect(pushes.sends()).toEqual([])

    clock.set(new Date(first!.startsAt.getTime() - 55 * MINUTE))
    expect(await (await remind()).json()).toEqual({ reminded: 1 })
    expect(pushes.sends().every(sent => sent.message.tag === `session-${first!.id}`)).toBe(true)
    expect(second!.startsAt.getTime() - first!.startsAt.getTime()).toBeGreaterThan(HOUR)
  })

  it('sends one reminder for two calls at once', async () => {
    const event = await world()
    const [first] = await datesOf(event)
    clock.set(new Date(first!.startsAt.getTime() - HOUR))

    const answers = await Promise.all([remind(), remind()])

    expect(answers.map(answer => answer.status)).toEqual([200, 200])
    expect((await Promise.all(answers.map(answer => answer.json()))).map(body => (body as { reminded: number }).reminded).sort()).toEqual([0, 1])
    expect(sentTo()).toEqual(MEMBERS_DEVICES)
  })

  it('locks the Events of two due Sessions first, in id order, before it marks a Session, as every write does (CODING_STANDARDS § Database)', async () => {
    const event = await world()
    const other = await world()
    const [first, second] = await datesOf(event)
    const [otherFirst] = await datesOf(other)
    // Both Sessions of the first Event and one of the second fall into the same hour.
    await testDb.db.update(sessions).set({ startsAt: new Date(first!.startsAt.getTime() + 20 * MINUTE) }).where(eq(sessions.id, second!.id))
    await testDb.db.update(sessions).set({ startsAt: new Date(first!.startsAt.getTime() + 10 * MINUTE) }).where(eq(sessions.id, otherFirst!.id))
    clock.set(new Date(first!.startsAt.getTime() - 30 * MINUTE))

    log.length = 0
    expect(await (await remind()).json()).toEqual({ reminded: 3 })

    const marking = log.findIndex(entry => /^update "sessions"/i.test(entry.query))
    expect(marking).toBeGreaterThan(-1)
    const locks = log.slice(0, marking).filter(entry => /for update/i.test(entry.query))
    expect(locks).toHaveLength(1)
    expect(locks[0]!.query).toMatch(/from "events"/)
    expect(locks[0]!.query).toMatch(/order by "events"\."id"/)
    expect(new Set(locks[0]!.params)).toEqual(new Set([event.eventId, other.eventId]))
    expect(sentTo()).toHaveLength(2 * MEMBERS_DEVICES.length + 3)
  })

  it('never reminds of a Session that has started', async () => {
    const event = await world()
    const [first] = await datesOf(event)
    clock.set(new Date(first!.startsAt.getTime() - 2 * HOUR))
    await hostStartsSession(rig, event)
    pushes.clear()

    clock.set(new Date(first!.startsAt.getTime() - 30 * MINUTE))
    expect(await (await remind()).json()).toEqual({ reminded: 0 })
    expect(pushes.sends()).toEqual([])
  })

  it('reminds of a Session rescheduled after its reminder again, at its new Date', async () => {
    const event = await world()
    const [first] = await datesOf(event)
    clock.set(new Date(first!.startsAt.getTime() - HOUR))
    expect(await (await remind()).json()).toEqual({ reminded: 1 })

    expect((await send('POST', `/api/e/${event.slug}/sessions/${first!.id}/reschedule`, event.host.cookie, { startsAt: '2090-11-04T21:15' })).status).toBe(200)
    pushes.clear()
    clock.set('2090-11-04T19:20:00Z')
    expect(await (await remind()).json()).toEqual({ reminded: 1 })

    expect(sentTo()).toEqual(MEMBERS_DEVICES)
    expect(pushes.sends()[0]!.message).toMatchObject({ body: 'Bald geht’s los: Sa 04.11. um 21:15 Uhr.', tag: `session-${first!.id}` })
  })

  it('never reminds of a Session of a Deleted Event', async () => {
    const event = await world()
    const [first] = await datesOf(event)
    expect((await send('DELETE', `/api/e/${event.slug}`, event.host.cookie)).status).toBe(200)
    pushes.clear()

    clock.set(new Date(first!.startsAt.getTime() - HOUR))
    expect(await (await remind()).json()).toEqual({ reminded: 0 })
    expect(pushes.sends()).toEqual([])
  })

  it('never reminds of a Session of a finished Event', async () => {
    const event = await world()
    const [first] = await datesOf(event)
    await testDb.db.update(events).set({ phase: 'finished', finishedAt: new Date(START) }).where(eq(events.id, event.eventId))

    clock.set(new Date(first!.startsAt.getTime() - HOUR))
    expect(await (await remind()).json()).toEqual({ reminded: 0 })
    expect(pushes.sends()).toEqual([])
  })

  describe('a Date set less than an hour ahead gets no reminder besides its own message (story 19)', () => {
    const SOON = '2090-10-30T20:30'
    const soon = new Date('2090-10-30T19:30:00Z')

    it('when the Host sets it from the Date poll', async () => {
      const event = await world(0)
      clock.set(new Date(soon.getTime() - 40 * MINUTE))
      expect((await send('POST', `/api/e/${event.slug}/confirm`, event.host.cookie, { slotId: event.slotIds[0] })).status).toBe(200)
      pushes.clear()

      clock.advance(5 * MINUTE)
      expect(await (await remind()).json()).toEqual({ reminded: 0 })
      expect(pushes.sends()).toEqual([])
    })

    it('when the Host moves a Session to it', async () => {
      const event = await world()
      const [, second] = await datesOf(event)
      clock.set(new Date(soon.getTime() - 40 * MINUTE))
      expect((await send('POST', `/api/e/${event.slug}/sessions/${second!.id}/reschedule`, event.host.cookie, { startsAt: '2090-10-30T20:45' })).status).toBe(200)
      pushes.clear()

      clock.advance(5 * MINUTE)
      expect(await (await remind()).json()).toEqual({ reminded: 1 })
      expect(pushes.sends().every(sent => sent.message.tag !== `session-${second!.id}`)).toBe(true)
    })

    it('when the Host adds a Session with it', async () => {
      const event = await world(2)
      const [first] = await datesOf(event)
      expect((await send('POST', `/api/e/${event.slug}/sessions/${first!.id}/reschedule`, event.host.cookie, { startsAt: '2090-11-05T19:00' })).status).toBe(200)
      clock.set(new Date(soon.getTime() - 40 * MINUTE))
      expect((await send('POST', `/api/e/${event.slug}/sessions`, event.host.cookie, { startsAt: SOON })).status).toBe(200)
      pushes.clear()

      clock.advance(5 * MINUTE)
      expect(await (await remind()).json()).toEqual({ reminded: 0 })
      expect(pushes.sends()).toEqual([])
    })

    it('when the Host creates an Event with it, so a Player who joins gets none either', async () => {
      const event = await world()
      clock.set(new Date(soon.getTime() - 40 * MINUTE))
      const created = await send('POST', '/api/e', event.host.cookie, { name: 'Spontan', dateMode: 'direct', sessions: 1, startsAt: [SOON], settings: TEST_SETTINGS })
      expect(created.status).toBe(200)
      const { slug } = await created.json() as { slug: string }
      const [row] = await testDb.db.select({ eventId: events.id }).from(events).where(eq(events.slug, slug))
      await testDb.db.insert(eventMembers).values({ eventId: row!.eventId, userId: event.players.kim.id })
      await testDb.db.update(sessions).set({ startsAt: new Date('2090-11-05T18:00:00Z') }).where(eq(sessions.eventId, event.eventId))

      clock.advance(5 * MINUTE)
      expect(await (await remind()).json()).toEqual({ reminded: 0 })
      expect(pushes.sends()).toEqual([])
    })
  })
})
