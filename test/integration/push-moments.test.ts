import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { pushRegistrations } from '../../server/db/schema'
import { memoryPushSender } from '../../server/utils/push-sender'
import { createTestApp, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { hostStartsSession, setUpEvent, type Rig, type ScenarioEvent, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// The Push messages that follow a Host's write (#1087, spec #1085 § Sending, stories 10 to 12, 14 to 18, 20 to 22): the push service is faked at the
// edge of the sending module (`memoryPushSender`). Who gets one and the texts are pinned in test/unit/push-message.test.ts; here each write sends,
// a refused one does not, a failing push service never fails the write, and „gone“ deletes the registration.

const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  kim: { provider: 'discord', id: '2', name: 'Kim', email: 'kim@example.com', image: undefined },
  lu: { provider: 'twitch', id: '3', name: 'Lu', email: 'lu@example.com', image: undefined },
} as const
const outsiders = { ola: { provider: 'twitch', id: '4', name: 'Ola', email: 'ola@example.com', image: undefined } } as const

const P256DH = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
const AUTH = 'BTBZMqHH6r4Tts7J_aSIgg'
const device = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`
const HOST_PHONE = device('host-phone')
const KIM_PHONE = device('kim-phone')
const KIM_LAPTOP = 'https://updates.push.services.mozilla.com/wpush/v2/kim-laptop'
const OLA_PHONE = device('ola-phone')

type World = ScenarioEvent<keyof typeof players, never, keyof typeof outsiders>

describe('Push messages after a Host\'s write', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  let rig: Rig
  const pushes = memoryPushSender()

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db, { pushSender: pushes })
    rig = { request, db: testDb.db }
  })
  afterAll(async () => {
    await testDb.client.close()
  })
  beforeEach(async () => {
    stubAuthEnv()
    pushes.clear()
    await resetDatabase(testDb.db)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const send = sendVia(() => request)

  async function register(who: Signed, endpoint: string) {
    expect((await send('POST', '/api/me/push', who.cookie, { endpoint, keys: { p256dh: P256DH, auth: AUTH } })).status).toBe(200)
  }

  /** The Host, Kim (two devices) and Lu (none) are Members; Ola has a device and is no Member. Two Sessions, `confirmed` of them dated (then Kim and Lu are seated). */
  async function world(confirmed: number): Promise<World> {
    const event = await setUpEvent(rig, { host, players, outsiders, seats: confirmed > 0 ? [['kim', 1], ['lu', 2]] : [], sessions: 2, confirmed, extraSlots: ['2090-11-02T19:00'] })
    await register(event.host, HOST_PHONE)
    await register(event.players.kim, KIM_PHONE)
    await register(event.players.kim, KIM_LAPTOP)
    await register(event.outsiders.ola, OLA_PHONE)
    pushes.clear()
    return event
  }

  const sessionIds = async (event: World) => {
    const view = await (await send('GET', `/api/e/${event.slug}`, event.host.cookie)).json() as { sessions: { id: string, startsAt: string | null }[] }
    return view.sessions
  }

  const sentTo = () => pushes.sends().map(sent => sent.endpoint).sort()
  const registered = async () => (await testDb.db.select({ endpoint: pushRegistrations.endpoint }).from(pushRegistrations)).map(row => row.endpoint).sort()

  it('tells every device of the other Members when the Host sets a Date, the Host\'s own and an outsider\'s left out', async () => {
    const event = await world(0)

    const response = await send('POST', `/api/e/${event.slug}/confirm`, event.host.cookie, { slotId: event.slotIds[0] })

    expect(response.status).toBe(200)
    expect(sentTo()).toEqual([KIM_PHONE, KIM_LAPTOP].sort())
    expect(pushes.sends()[0]!.message).toMatchObject({ title: 'Freitags-Zocken', body: 'Termin steht: Mo 30.10. um 20:30 Uhr.', url: `/e/${event.slug}` })
  })

  it('tells them when the Host adds a Session with a Date', async () => {
    const event = await world(2)

    const response = await send('POST', `/api/e/${event.slug}/sessions`, event.host.cookie, { startsAt: '2090-11-03T18:00' })

    expect(response.status).toBe(200)
    const { id } = await response.json() as { id: string }
    expect(sentTo()).toEqual([KIM_PHONE, KIM_LAPTOP].sort())
    expect(pushes.sends()[0]!.message).toMatchObject({ body: 'Termin steht: Fr 03.11. um 18:00 Uhr.', tag: `session-${id}` })
  })

  it('sends nothing when the Host adds a Session that waits for the Date poll', async () => {
    const event = await world(2)

    expect((await send('POST', `/api/e/${event.slug}/sessions`, event.host.cookie, {})).status).toBe(200)

    expect(pushes.sends()).toEqual([])
  })

  it('tells them the new Date of a Reschedule', async () => {
    const event = await world(2)
    const [first] = await sessionIds(event)

    const response = await send('POST', `/api/e/${event.slug}/sessions/${first!.id}/reschedule`, event.host.cookie, { startsAt: '2090-11-04T21:15' })

    expect(response.status).toBe(200)
    expect(sentTo()).toEqual([KIM_PHONE, KIM_LAPTOP].sort())
    expect(pushes.sends()[0]!.message).toMatchObject({ body: 'Neuer Termin: Sa 04.11. um 21:15 Uhr.', tag: `session-${first!.id}` })
  })

  it('tells them that a new search for the Date has begun on a Reopen', async () => {
    const event = await world(2)
    const [first] = await sessionIds(event)

    const response = await send('POST', `/api/e/${event.slug}/sessions/${first!.id}/reopen`, event.host.cookie)

    expect(response.status).toBe(200)
    expect(sentTo()).toEqual([KIM_PHONE, KIM_LAPTOP].sort())
    expect(pushes.sends()[0]!.message).toMatchObject({ body: 'Neue Terminsuche: Der Termin ist wieder offen.', tag: `session-${first!.id}` })
  })

  it('tells them when the Host starts a Session', async () => {
    const event = await world(2)
    const [first] = await sessionIds(event)

    await hostStartsSession(rig, event)

    expect(sentTo()).toEqual([KIM_PHONE, KIM_LAPTOP].sort())
    expect(pushes.sends()[0]!.message).toMatchObject({ body: 'Die Session hat begonnen.', tag: `session-${first!.id}` })
  })

  it('sends nothing for a write that is refused', async () => {
    const event = await world(0)

    const response = await send('POST', `/api/e/${event.slug}/confirm`, event.host.cookie, { slotId: '00000000-0000-4000-8000-000000000000' })

    expect(response.status).toBe(404)
    expect(pushes.sends()).toEqual([])
  })

  it('sends a removed Member nothing', async () => {
    const event = await world(0)
    expect((await send('POST', `/api/e/${event.slug}/remove-member`, event.host.cookie, { userId: event.players.kim.id, rotateInvite: false })).status).toBe(200)

    expect((await send('POST', `/api/e/${event.slug}/confirm`, event.host.cookie, { slotId: event.slotIds[0] })).status).toBe(200)

    expect(pushes.sends()).toEqual([])
  })

  it('answers the write when the push service fails, and still sends to the other devices', async () => {
    const event = await world(0)
    pushes.answer(KIM_PHONE, 'failed')
    pushes.answer(KIM_LAPTOP, 'throws')
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const response = await send('POST', `/api/e/${event.slug}/confirm`, event.host.cookie, { slotId: event.slotIds[0] })

    expect(response.status).toBe(200)
    expect(sentTo()).toEqual([KIM_PHONE, KIM_LAPTOP].sort())
    expect(await registered()).toEqual([KIM_PHONE, HOST_PHONE, KIM_LAPTOP, OLA_PHONE].sort())
  })

  it('deletes a registration the push service reports as gone, and only that one', async () => {
    const event = await world(0)
    pushes.answer(KIM_LAPTOP, 'gone')

    expect((await send('POST', `/api/e/${event.slug}/confirm`, event.host.cookie, { slotId: event.slotIds[0] })).status).toBe(200)

    await vi.waitFor(async () => expect(await registered()).toEqual([HOST_PHONE, KIM_PHONE, OLA_PHONE].sort()))
  })

  it('sends nothing without the app\'s private key, says so once, and the write goes through', async () => {
    const bare = createTestApp(testDb.db)
    const event = await world(0)
    vi.stubEnv('VAPID_PRIVATE_KEY', '')
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})

    for (const slotId of event.slotIds.slice(0, 2)) {
      const response = await bare(`/api/e/${event.slug}/confirm`, { method: 'POST', headers: { 'content-type': 'application/json', 'cookie': event.host.cookie }, body: JSON.stringify({ slotId }) })
      expect(response.status).toBe(200)
    }

    expect(log.mock.calls.filter(call => String(call[0]).includes('VAPID_PRIVATE_KEY'))).toHaveLength(1)
    expect(pushes.sends()).toEqual([])
  })
})
