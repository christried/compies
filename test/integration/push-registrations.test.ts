import { asc, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { pushRegistrations } from '../../server/db/schema'
import { deleteUser } from '../../server/utils/delete-user'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { signInAs, type Rig, type Signed } from './scenario'
import { stubAuthEnv } from './sign-in'

// A device's registration for Push messages (#672, spec #1085 stories 9, 23 to 25): the signed-in User registers the device they are on and deletes its
// registration; the same address again replaces its row; the deletion of a User deletes all of theirs. Signing out deletes the device's from the page
// (test/nuxt/sign-out-push.test.ts).

const NOW = new Date('2090-10-30T11:00:00.000Z')
const P256DH = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
const OTHER_P256DH = `B${'A'.repeat(86)}`
const AUTH = 'BTBZMqHH6r4Tts7J_aSIgg'
const OTHER_AUTH = 'A'.repeat(22)
const PHONE = 'https://fcm.googleapis.com/fcm/send/phone'
const LAPTOP = 'https://updates.push.services.mozilla.com/wpush/v2/laptop'

const kittyP = { provider: 'discord', id: '1', name: 'Kitty', email: 'kitty@example.com', image: undefined } as const
const quokkaP = { provider: 'twitch', id: '2', name: 'Quokka', email: 'quokka@example.com', image: undefined } as const

const subscription = (endpoint: string, p256dh = P256DH, auth = AUTH) => ({ endpoint, expirationTime: null, keys: { p256dh, auth } })

describe('registering a device for Push messages', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  let rig: Rig

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db)
    rig = { request, db: testDb.db }
  })
  afterAll(async () => {
    await testDb.client.close()
  })
  beforeEach(async () => {
    stubAuthEnv()
    await resetDatabase(testDb.db)
  })
  afterEach(() => vi.unstubAllEnvs())

  const send = sendVia(() => request)
  const register = (who: Signed | undefined, body: unknown) => send('POST', '/api/me/push', who?.cookie, body)
  const forget = (who: Signed | undefined, endpoint: unknown) => send('DELETE', '/api/me/push', who?.cookie, { endpoint })
  const registrations = () => testDb.db
    .select({ userId: pushRegistrations.userId, endpoint: pushRegistrations.endpoint, p256dh: pushRegistrations.p256dh, auth: pushRegistrations.auth })
    .from(pushRegistrations)
    .orderBy(asc(pushRegistrations.endpoint))

  it('stores the device of the signed-in User with its address and its two keys', async () => {
    const kitty = await signInAs(rig, kittyP)

    const response = await register(kitty, subscription(PHONE))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ registered: true })
    expect(await registrations()).toEqual([{ userId: kitty.id, endpoint: PHONE, p256dh: P256DH, auth: AUTH }])
  })

  it('keeps one row per device: the same address again replaces its keys', async () => {
    const kitty = await signInAs(rig, kittyP)
    await register(kitty, subscription(PHONE))

    const response = await register(kitty, subscription(PHONE, OTHER_P256DH, OTHER_AUTH))

    expect(response.status).toBe(200)
    expect(await registrations()).toEqual([{ userId: kitty.id, endpoint: PHONE, p256dh: OTHER_P256DH, auth: OTHER_AUTH }])
  })

  it('keeps a row for each of two devices', async () => {
    const kitty = await signInAs(rig, kittyP)
    await register(kitty, subscription(PHONE))
    await register(kitty, subscription(LAPTOP))

    expect((await registrations()).map(row => [row.userId, row.endpoint])).toEqual([[kitty.id, PHONE], [kitty.id, LAPTOP]])
  })

  it('keeps at most ten devices of a User: the eleventh replaces the one registered first, and another User\'s stay', async () => {
    const kitty = await signInAs(rig, kittyP)
    const quokka = await signInAs(rig, quokkaP)
    await register(quokka, subscription(`${PHONE}-quokka`))
    const devices = Array.from({ length: 11 }, (_, index) => `${PHONE}-${String(index).padStart(2, '0')}`)
    for (const device of devices.slice(0, 10)) expect((await register(kitty, subscription(device))).status).toBe(200)
    // The first device again keeps its row: the same address replaces its row and adds none.
    await register(kitty, subscription(devices[0]!))
    expect((await registrations()).filter(row => row.userId === kitty.id).map(row => row.endpoint)).toEqual(devices.slice(0, 10))

    expect((await register(kitty, subscription(devices[10]!))).status).toBe(200)

    expect((await registrations()).filter(row => row.userId === kitty.id).map(row => row.endpoint)).toEqual(devices.slice(1))
    expect((await registrations()).filter(row => row.userId === quokka.id).map(row => row.endpoint)).toEqual([`${PHONE}-quokka`])
  })

  it('gives a device to the User who registers it now: a browser another User signed in on before is theirs no more', async () => {
    const kitty = await signInAs(rig, kittyP)
    const quokka = await signInAs(rig, quokkaP)
    await register(kitty, subscription(PHONE))

    await register(quokka, subscription(PHONE))

    expect((await registrations()).map(row => [row.userId, row.endpoint])).toEqual([[quokka.id, PHONE]])
  })

  it('refuses an address that is no push service with invalid_value and stores nothing', async () => {
    const kitty = await signInAs(rig, kittyP)

    const response = await register(kitty, subscription('https://example.com/inbox'))

    expect(await errorOf(response)).toEqual({ status: 400, code: 'invalid_value' })
    expect(await registrations()).toEqual([])
  })

  it('refuses a signed-out request with 401, for registering and for deleting', async () => {
    const kitty = await signInAs(rig, kittyP)
    await register(kitty, subscription(PHONE))

    expect((await register(undefined, subscription(LAPTOP))).status).toBe(401)
    expect((await forget(undefined, PHONE)).status).toBe(401)
    expect((await registrations()).map(row => row.endpoint)).toEqual([PHONE])
  })

  it('deletes the registration of the device and keeps the User\'s other one', async () => {
    const kitty = await signInAs(rig, kittyP)
    await register(kitty, subscription(PHONE))
    await register(kitty, subscription(LAPTOP))

    const response = await forget(kitty, PHONE)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ registered: false })
    expect((await registrations()).map(row => row.endpoint)).toEqual([LAPTOP])
  })

  it('answers a device that has no registration alike, so deleting twice is fine', async () => {
    const kitty = await signInAs(rig, kittyP)

    const response = await forget(kitty, PHONE)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ registered: false })
  })

  it('cannot delete another User\'s registration', async () => {
    const kitty = await signInAs(rig, kittyP)
    const quokka = await signInAs(rig, quokkaP)
    await register(kitty, subscription(PHONE))

    const response = await forget(quokka, PHONE)

    expect(response.status).toBe(200)
    expect(await registrations()).toEqual([{ userId: kitty.id, endpoint: PHONE, p256dh: P256DH, auth: AUTH }])
  })

  it('refuses a deletion without a push service address with invalid_value', async () => {
    const kitty = await signInAs(rig, kittyP)

    expect(await errorOf(await forget(kitty, 'https://example.com/inbox'))).toEqual({ status: 400, code: 'invalid_value' })
  })

  it('deletes every registration of a User with the User, and no one else\'s', async () => {
    const kitty = await signInAs(rig, kittyP)
    const quokka = await signInAs(rig, quokkaP)
    await register(kitty, subscription(PHONE))
    await register(kitty, subscription(LAPTOP))
    await register(quokka, subscription(`${PHONE}-quokka`))

    await deleteUser(testDb.db, kitty.id, NOW)

    expect(await testDb.db.select({ endpoint: pushRegistrations.endpoint }).from(pushRegistrations).where(eq(pushRegistrations.userId, kitty.id))).toEqual([])
    expect((await registrations()).map(row => [row.userId, row.endpoint])).toEqual([[quokka.id, `${PHONE}-quokka`]])
  })
})
