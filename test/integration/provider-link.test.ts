import { and, count, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { authAccounts, authSessions, users } from '../../server/db/schema'
import type { AuthUser } from '../../shared/auth'
import { createTestApp, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { linkAccount, oauthCallback, setAllowlist, signIn, startLink, stubAuthEnv, type ProviderProfile } from './sign-in'

// „Verbinden“ on Profil (#1080, spec #1078 stories 3 to 7, 9, 10, 19): a signed-in User links the service they are not connected with, over
// Better Auth's own link flow, and comes back to Profil; a refusal or a cancel comes back to Profil with its code, never to an error page.
describe('linking the second service from Profil', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest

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

  const kitty: ProviderProfile = { provider: 'discord', id: '80351110224678912', name: 'Kitty', email: 'kitty@example.com' }
  const kittyOnTwitch: ProviderProfile = { provider: 'twitch', id: '141981764', name: 'kitty_tv', email: 'kitty@example.com', image: 'https://example.com/kitty_tv.png' }

  async function userOf(profile: ProviderProfile) {
    const [account] = await testDb.db.select({ userId: authAccounts.userId }).from(authAccounts)
      .where(and(eq(authAccounts.providerId, profile.provider), eq(authAccounts.accountId, profile.id)))
    if (!account) return undefined
    const [user] = await testDb.db.select().from(users).where(eq(users.id, account.userId))
    return user
  }

  const providersOf = async (cookie: string) => (await (await request('/api/me/accounts', { headers: { cookie } })).json() as { providers: string[] }).providers
  const me = async (cookie: string) => (await (await request('/api/me', { headers: { cookie } })).json() as { user: AuthUser | null }).user
  const accountCount = async () => (await testDb.db.select({ n: count() }).from(authAccounts))[0]!.n

  it('links the service with the same verified email and comes back to Profil, connected with both', async () => {
    const { cookie } = await signIn(testDb.db, kitty)

    const { location } = await linkAccount(testDb.db, cookie, kittyOnTwitch)

    expect(location).toBe('/profil')
    expect((await userOf(kittyOnTwitch))!.id).toBe((await userOf(kitty))!.id)
    expect(await providersOf(cookie)).toEqual(['discord', 'twitch'])
  })

  it('signs in with the linked service afterwards as the same User, Host permission and all', async () => {
    const { cookie } = await signIn(testDb.db, kitty)
    const { id } = (await userOf(kitty))!
    await testDb.db.update(users).set({ canHost: true }).where(eq(users.id, id))
    await linkAccount(testDb.db, cookie, kittyOnTwitch)

    const twitch = await signIn(testDb.db, kittyOnTwitch)

    expect(await me(twitch.cookie)).toMatchObject({ id, canHost: true })
    expect(await testDb.db.select({ id: users.id }).from(users)).toEqual([{ id }])
  })

  it('recomputes the Platform admin role from the linked account by the sign-in\'s rule', async () => {
    setAllowlist({ admins: `twitch:${kittyOnTwitch.id}` })
    const { cookie } = await signIn(testDb.db, kitty)
    expect(await me(cookie)).toMatchObject({ isAdmin: false })

    await linkAccount(testDb.db, cookie, kittyOnTwitch)

    expect(await me(cookie)).toMatchObject({ isAdmin: true })
  })

  it('copies nothing onto the User and ends no session, on this device or another', async () => {
    const { cookie } = await signIn(testDb.db, kitty)
    const other = await signIn(testDb.db, kitty)
    const { id } = (await userOf(kitty))!
    await testDb.db.update(users).set({ displayName: 'Kat', profileImageKey: 'kitty-upload' }).where(eq(users.id, id))
    const [before] = await testDb.db.select().from(users).where(eq(users.id, id))
    const sessions = await testDb.db.select({ id: authSessions.id }).from(authSessions).where(eq(authSessions.userId, id))

    await linkAccount(testDb.db, cookie, { ...kittyOnTwitch, name: 'someone_else' })

    const [after] = await testDb.db.select().from(users).where(eq(users.id, id))
    for (const column of ['name', 'email', 'image', 'displayName', 'profileImageKey'] as const) expect(after![column]).toBe(before![column])
    expect(await testDb.db.select({ id: authSessions.id }).from(authSessions).where(eq(authSessions.userId, id))).toEqual(sessions)
    expect(await me(cookie)).toMatchObject({ id, displayName: 'Kat' })
    expect(await me(other.cookie)).toMatchObject({ id })
  })

  it('refuses a service account of another User and merges nothing', async () => {
    // The Twitch account signed in before with another email, so it made its own User; now it reports Kitty's email.
    await signIn(testDb.db, { ...kittyOnTwitch, email: 'kitty.old@example.com' })
    const { cookie } = await signIn(testDb.db, kitty)

    const { location } = await linkAccount(testDb.db, cookie, kittyOnTwitch)

    expect(new URL(location!, 'http://localhost').searchParams.get('error')).toBe('account_already_linked_to_different_user')
    expect(location).toMatch(/^\/profil\?provider=twitch&/)
    expect((await userOf(kittyOnTwitch))!.id).not.toBe((await userOf(kitty))!.id)
    expect(await accountCount()).toBe(2)
    expect(await testDb.db.select({ id: users.id }).from(users)).toHaveLength(2)
  })

  // `allowDifferentEmails` (#1081, ADR 0009 amendment): the signed-in User links whichever account they confirm at the service.
  it('links a service account with a different email, and the User keeps their own', async () => {
    const { cookie } = await signIn(testDb.db, kitty)
    const { id } = (await userOf(kitty))!

    const { location } = await linkAccount(testDb.db, cookie, { ...kittyOnTwitch, email: 'kitty.tv@example.com' })

    expect(location).toBe('/profil')
    expect(await providersOf(cookie)).toEqual(['discord', 'twitch'])
    expect(await userOf(kittyOnTwitch)).toMatchObject({ id, email: 'kitty@example.com', name: 'Kitty' })
  })

  // The library refuses an email the service does not vouch for before anything else (ADR 0008's placeholder is never verified), so a service account
  // without an email cannot be linked; Profil says why (decision 6 on spec #1078).
  it('refuses a service account with no email, back on Profil', async () => {
    const { cookie } = await signIn(testDb.db, kitty)

    const { location } = await linkAccount(testDb.db, cookie, { ...kittyOnTwitch, email: null })

    expect(new URL(location!, 'http://localhost').searchParams.get('error')).toBe('unable_to_link_account')
    expect(location).toMatch(/^\/profil\?provider=twitch&/)
    expect(await providersOf(cookie)).toEqual(['discord'])
    expect(await testDb.db.select({ id: users.id }).from(users)).toHaveLength(1)
  })

  it('comes back to Profil with nothing changed when the User cancels at the service', async () => {
    const { cookie } = await signIn(testDb.db, kitty)
    const start = await startLink(testDb.db, cookie, 'twitch')

    const { location } = await oauthCallback(testDb.db, kittyOnTwitch, start, cookie, { error: 'access_denied' })

    expect(location).toBe('/profil?provider=twitch&error=access_denied')
    expect(await providersOf(cookie)).toEqual(['discord'])
  })

  it('refuses a signed-out start', async () => {
    const response = await request('/api/auth/link-social', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'origin': 'http://localhost' },
      body: JSON.stringify({ provider: 'twitch', callbackURL: '/profil', errorCallbackURL: '/profil' }),
    })

    expect(response.status).toBe(401)
    expect(await accountCount()).toBe(0)
  })
})
