import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { authAccounts, authSessions, users } from '../../server/db/schema'
import type { AuthUser } from '../../shared/auth'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { linkAccount, setAllowlist, signIn, stubAuthEnv, type ProviderProfile } from './sign-in'

// „Trennen“ on Profil (#1082, spec #1078 stories 11 to 17 and 19): a User with two Provider accounts disconnects one through `DELETE /api/me/accounts/:provider`.
// The last one is refused, every other login session of the User ends (#1170), the Platform admin role is recomputed by the sign-in's rule, and a Profile picture that came from the disconnected
// service gives way.
describe('DELETE /api/me/accounts/:provider', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  const send = sendVia(() => request)

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db)
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    await resetDatabase(testDb.db)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const kitty: ProviderProfile = { provider: 'twitch', id: '7', name: 'kitty_kat', email: 'kitty@example.com', image: 'https://example.com/kitty.png' }
  const kittyOnDiscord: ProviderProfile = { provider: 'discord', id: '1', name: 'KittyDiscord', email: 'kitty@example.com' }

  const disconnect = (cookie: string, provider: string) => send('DELETE', `/api/me/accounts/${provider}`, cookie)
  const providersOf = async (cookie: string) => (await (await send('GET', '/api/me/accounts', cookie)).json() as { providers: string[] }).providers
  const meOf = async (cookie: string) => (await (await send('GET', '/api/me', cookie)).json() as { user: AuthUser | null }).user

  /** Kitty signed in with Twitch, with Discord linked. */
  async function connectedTwice() {
    const { cookie } = await signIn(testDb.db, kitty)
    await linkAccount(testDb.db, cookie, kittyOnDiscord)
    const [row] = await testDb.db.select({ id: users.id }).from(users).where(eq(users.email, 'kitty@example.com'))
    return { cookie, id: row!.id }
  }

  async function userRow(id: string) {
    const [row] = await testDb.db.select().from(users).where(eq(users.id, id))
    return row!
  }

  it('disconnects one of two services, and answers the services left', async () => {
    const { cookie } = await connectedTwice()

    const response = await disconnect(cookie, 'discord')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ providers: ['twitch'] })
    expect(await providersOf(cookie)).toEqual(['twitch'])
  })

  it('lets the User sign in with the service left as the same User, and makes a new User of a sign-in with the one disconnected, the emails differing', async () => {
    const { cookie, id } = await connectedTwice()
    await disconnect(cookie, 'discord')

    expect((await meOf((await signIn(testDb.db, kitty)).cookie))!.id).toBe(id)
    const discordElsewhere = { ...kittyOnDiscord, email: 'kitty.discord@example.com' }
    expect((await meOf((await signIn(testDb.db, discordElsewhere)).cookie))!.id).not.toBe(id)
  })

  it('refuses the last service, and keeps it', async () => {
    const { cookie } = await connectedTwice()
    await disconnect(cookie, 'discord')

    expect(await errorOf(await disconnect(cookie, 'twitch'))).toEqual({ status: 409, code: 'last_provider_account' })
    expect(await providersOf(cookie)).toEqual(['twitch'])
  })

  it('refuses the last service of a User who never linked a second', async () => {
    const { cookie } = await signIn(testDb.db, kitty)

    expect(await errorOf(await disconnect(cookie, 'twitch'))).toEqual({ status: 409, code: 'last_provider_account' })
    expect(await providersOf(cookie)).toEqual(['twitch'])
  })

  // A sign-in before 0.33 could join a second account at the same service by email; since 0.33 none is created (#1081), and „Trennen“ removes one row.
  it('removes one account of a service the User has two accounts at, and keeps the other', async () => {
    const { cookie, id } = await connectedTwice()
    await disconnect(cookie, 'discord')
    await testDb.db.insert(authAccounts).values({ accountId: '8', providerId: 'twitch', userId: id })

    const response = await disconnect(cookie, 'twitch')

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ providers: ['twitch'] })
    expect(await testDb.db.select({ providerId: authAccounts.providerId }).from(authAccounts).where(eq(authAccounts.userId, id))).toEqual([{ providerId: 'twitch' }])
  })

  it('answers 404 for a service the User is not connected with and for one that is no service, and removes nothing', async () => {
    const { cookie } = await signIn(testDb.db, kitty)

    expect((await disconnect(cookie, 'discord')).status).toBe(404)
    expect((await disconnect(cookie, 'github')).status).toBe(404)
    expect(await providersOf(cookie)).toEqual(['twitch'])
  })

  it('refuses a signed-out caller', async () => {
    await connectedTwice()

    expect(await errorOf(await request('/api/me/accounts/discord', { method: 'DELETE' }))).toEqual({ status: 401, code: 'Sign-in required' })
    expect(await testDb.db.select().from(authAccounts)).toHaveLength(2)
  })

  describe('the login sessions (#1170)', () => {
    const sessionCount = async (id: string) => (await testDb.db.select().from(authSessions).where(eq(authSessions.userId, id))).length

    it('signs the User out everywhere else, whichever service the other device signed in with, and keeps the session it is done in', async () => {
      const { cookie, id } = await connectedTwice()
      const withTwitch = await signIn(testDb.db, kitty)
      const withDiscord = await signIn(testDb.db, kittyOnDiscord)

      expect((await disconnect(cookie, 'twitch')).status).toBe(200)

      expect((await meOf(cookie))!.id).toBe(id)
      expect(await meOf(withTwitch.cookie)).toBeNull()
      expect(await meOf(withDiscord.cookie)).toBeNull()
      expect(await sessionCount(id)).toBe(1)
    })

    it('leaves the sessions of other Users alone', async () => {
      const { cookie } = await connectedTwice()
      const ben = await signIn(testDb.db, { provider: 'twitch', id: '9', name: 'ben', email: 'ben@example.com' })

      await disconnect(cookie, 'twitch')

      expect(await meOf(ben.cookie)).not.toBeNull()
    })

    it('ends none when it refuses: the last service, a service that is not connected, none at all', async () => {
      const { cookie } = await signIn(testDb.db, kitty)
      const other = await signIn(testDb.db, kitty)
      const id = (await meOf(cookie))!.id

      expect((await disconnect(cookie, 'twitch')).status).toBe(409)
      expect((await disconnect(cookie, 'discord')).status).toBe(404)
      expect((await disconnect(cookie, 'github')).status).toBe(404)

      expect((await meOf(other.cookie))!.id).toBe(id)
      expect(await sessionCount(id)).toBe(2)
    })
  })

  describe('the Platform admin role', () => {
    it('goes with the disconnected service that granted it, and leaves the Host permission', async () => {
      setAllowlist({ admins: `discord:${kittyOnDiscord.id}` })
      const { cookie, id } = await connectedTwice()
      expect(await userRow(id)).toMatchObject({ isAdmin: true, canHost: true })

      await disconnect(cookie, 'discord')

      expect(await userRow(id)).toMatchObject({ isAdmin: false, canHost: true })
    })

    it('stays with the remaining service that grants it', async () => {
      setAllowlist({ admins: `twitch:${kitty.id}` })
      const { cookie, id } = await connectedTwice()

      await disconnect(cookie, 'discord')

      expect(await userRow(id)).toMatchObject({ isAdmin: true, canHost: true })
    })

    it('leaves the Host permission of a User who is no admin as it is, on and off', async () => {
      const { cookie, id } = await connectedTwice()
      await testDb.db.update(users).set({ canHost: true }).where(eq(users.id, id))

      await disconnect(cookie, 'discord')
      expect(await userRow(id)).toMatchObject({ isAdmin: false, canHost: true })

      await linkAccount(testDb.db, cookie, kittyOnDiscord)
      await testDb.db.update(users).set({ canHost: false }).where(eq(users.id, id))
      await disconnect(cookie, 'discord')
      expect(await userRow(id)).toMatchObject({ isAdmin: false, canHost: false })
    })
  })

  describe('the Profile picture', () => {
    // The Discord stub has no avatar, so Discord gives its default picture from its CDN; Twitch gives the profile's `image`.
    const discordPicture = /^https:\/\/cdn\.discordapp\.com\/embed\/avatars\//

    it('gives way to the initial when it came from the disconnected service, until a sign-in with the other brings that one\'s', async () => {
      const { cookie, id } = await connectedTwice()
      expect((await meOf(cookie))!.image).toBe(kitty.image)

      const response = await disconnect(cookie, 'twitch')

      expect(await response.json()).toEqual({ providers: ['discord'], image: null })
      expect((await meOf(cookie))!.image).toBeNull()
      expect((await userRow(id)).image).toBeNull()
      await signIn(testDb.db, kittyOnDiscord)
      expect((await meOf(cookie))!.image).toMatch(discordPicture)
    })

    it('gives way when it came from Discord too', async () => {
      const { cookie } = await connectedTwice()
      await signIn(testDb.db, kittyOnDiscord)
      expect((await meOf(cookie))!.image).toMatch(discordPicture)

      const response = await disconnect(cookie, 'discord')

      expect(await response.json()).toEqual({ providers: ['twitch'], image: null })
      expect((await meOf(cookie))!.image).toBeNull()
    })

    it('stays when it came from the service that stays', async () => {
      const { cookie } = await connectedTwice()

      const response = await disconnect(cookie, 'discord')

      expect(await response.json()).toEqual({ providers: ['twitch'], image: kitty.image })
      expect((await meOf(cookie))!.image).toBe(kitty.image)
    })

    it('stays the uploaded one, whichever service goes', async () => {
      const { cookie, id } = await connectedTwice()
      await testDb.db.update(users).set({ profileImageKey: 'own-picture' }).where(eq(users.id, id))

      const response = await disconnect(cookie, 'twitch')

      expect(await response.json()).toEqual({ providers: ['discord'], image: '/api/images/own-picture' })
      expect(await meOf(cookie)).toMatchObject({ image: '/api/images/own-picture', hasOwnImage: true })
    })
  })
})
