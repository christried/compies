import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { users } from '../../server/db/schema'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { signInAs, type Rig } from './scenario'
import { setAllowlist, signIn, stubAuthEnv } from './sign-in'

// The notice „Du darfst jetzt hosten“ (#461, spec #1092 stories 1 to 7): the User stores whether it waits. The Admin page's grant sets it, taking the
// Host permission clears it, closing the dialog clears it, and a Platform admin never has one waiting.

const admin = { provider: 'discord', id: '1', name: 'Wurzelwerk', email: 'admin@example.com', image: undefined } as const
const plain = { provider: 'twitch', id: '3', name: 'Quokka', email: 'quokka@example.com', image: undefined } as const

describe('the notice about the Host permission', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  let rig: Rig
  const send = sendVia(() => request)

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db, { roomNotifier: memoryRoomNotifier() })
    rig = { request, db: testDb.db, notifier: memoryRoomNotifier() }
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    setAllowlist({ admins: 'discord:1' })
    vi.spyOn(console, 'info').mockImplementation(() => {})
    await resetDatabase(testDb.db)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  const grant = (cookie: string, id: string, canHost: boolean) => send('PUT', `/api/admin/users/${id}/host`, cookie, { canHost })
  const close = (cookie: string) => send('POST', '/api/me/host-notice', cookie)
  const waitingFor = async (cookie: string): Promise<boolean> => (await (await send('GET', '/api/me', cookie)).json()).user.hostNoticeWaiting

  it('waits for nobody who signs in', async () => {
    const friend = await signInAs(rig, plain)
    const adminSigned = await signInAs(rig, admin)

    expect(await waitingFor(friend.cookie)).toBe(false)
    expect(await waitingFor(adminSigned.cookie)).toBe(false)
  })

  it('waits once the Admin page grants the Host permission', async () => {
    const adminSigned = await signInAs(rig, admin)
    const friend = await signInAs(rig, plain)

    expect((await grant(adminSigned.cookie, friend.id, true)).status).toBe(200)

    expect(await waitingFor(friend.cookie)).toBe(true)
  })

  it('is cleared when the permission is taken, and waits again after a second grant', async () => {
    const adminSigned = await signInAs(rig, admin)
    const friend = await signInAs(rig, plain)
    await grant(adminSigned.cookie, friend.id, true)

    await grant(adminSigned.cookie, friend.id, false)
    expect(await waitingFor(friend.cookie)).toBe(false)

    await grant(adminSigned.cookie, friend.id, true)
    expect(await waitingFor(friend.cookie)).toBe(true)
  })

  it('is cleared by closing the dialog, and a grant of the permission already held does not bring it back', async () => {
    const adminSigned = await signInAs(rig, admin)
    const friend = await signInAs(rig, plain)
    await grant(adminSigned.cookie, friend.id, true)

    const response = await close(friend.cookie)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ hostNoticeWaiting: false })
    expect(await waitingFor(friend.cookie)).toBe(false)
    await grant(adminSigned.cookie, friend.id, true)
    expect(await waitingFor(friend.cookie)).toBe(false)
  })

  it('closes with nothing waiting, and changes nothing', async () => {
    const friend = await signInAs(rig, plain)

    expect((await close(friend.cookie)).status).toBe(200)
    expect(await waitingFor(friend.cookie)).toBe(false)
  })

  it('never waits for a Platform admin: a grant to one writes nothing, and the sign-in clears one left from before the role', async () => {
    const adminSigned = await signInAs(rig, admin)
    expect((await grant(adminSigned.cookie, adminSigned.id, true)).status).toBe(200)
    expect(await waitingFor(adminSigned.cookie)).toBe(false)

    await testDb.db.update(users).set({ hostNoticeWaiting: true }).where(eq(users.id, adminSigned.id))
    const again = await signIn(testDb.db, admin)
    expect(await waitingFor(again.cookie)).toBe(false)
  })

  it('refuses a signed-out request', async () => {
    expect(await errorOf(await close(''))).toMatchObject({ status: 401 })
  })
})
