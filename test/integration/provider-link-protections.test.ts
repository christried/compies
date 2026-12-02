import { and, count, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { authAccounts, authVerifications, users } from '../../server/db/schema'
import type { AuthUser } from '../../shared/auth'
import { createTestApp, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { linkAccount, oauthCallback, signIn, startLink, startLinkRequest, stubAuthEnv, type ProviderProfile } from './sign-in'

// „Verbinden“ with a different email (#1081): `allowDifferentEmails` is on for the link flow of a signed-in User, so what binds a link to the User and the
// browser that started it is all that stops a link to an account somebody else controls. One test for each protection of the research
// (`docs/research/better-auth-discord-twitch.md` § 6e) and the User's email at a later sign-in (protection 9, ADR 0009 amendment).
describe('linking with a different email, and what keeps it safe', () => {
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
  const kittyOnTwitch: ProviderProfile = { provider: 'twitch', id: '141981764', name: 'kitty_tv', email: 'kitty.tv@example.com' }
  const bob: ProviderProfile = { provider: 'discord', id: '41771983423143937', name: 'Bob', email: 'bob@example.com' }

  async function userOf(profile: ProviderProfile) {
    const [account] = await testDb.db.select({ userId: authAccounts.userId }).from(authAccounts)
      .where(and(eq(authAccounts.providerId, profile.provider), eq(authAccounts.accountId, profile.id)))
    if (!account) return undefined
    const [user] = await testDb.db.select().from(users).where(eq(users.id, account.userId))
    return user
  }

  const me = async (cookie: string) => (await (await request('/api/me', { headers: { cookie } })).json() as { user: AuthUser | null }).user
  const accountCount = async () => (await testDb.db.select({ n: count() }).from(authAccounts))[0]!.n
  const errorOf = (location: string | null) => new URL(location!, 'http://localhost').searchParams.get('error')

  /** Kitty signed in with Discord, with a Twitch account of another email linked. */
  async function linkedWithAnotherEmail() {
    const { cookie } = await signIn(testDb.db, kitty)
    expect((await linkAccount(testDb.db, cookie, kittyOnTwitch)).location).toBe('/profil')
    return { cookie, id: (await userOf(kitty))!.id }
  }

  describe('the User\'s email at a sign-in (protection 9)', () => {
    it('stays the User\'s own when they sign in with the linked service of another email', async () => {
      const { id } = await linkedWithAnotherEmail()

      const twitch = await signIn(testDb.db, kittyOnTwitch)

      expect(twitch.location).toBe('/')
      expect(await me(twitch.cookie)).toMatchObject({ id })
      expect(await userOf(kittyOnTwitch)).toMatchObject({ id, email: 'kitty@example.com', emailVerified: true, name: 'kitty_tv' })
    })

    it('neither fails nor moves an email when another User holds the linked service\'s email', async () => {
      await signIn(testDb.db, { ...bob, email: kittyOnTwitch.email })
      const bobsId = (await userOf(bob))!.id
      const { id } = await linkedWithAnotherEmail()

      const twitch = await signIn(testDb.db, kittyOnTwitch)

      expect(twitch.location).toBe('/')
      expect(await me(twitch.cookie)).toMatchObject({ id })
      expect(await userOf(kittyOnTwitch)).toMatchObject({ email: 'kitty@example.com' })
      expect(await userOf(bob)).toMatchObject({ id: bobsId, email: 'kitty.tv@example.com' })
    })

    it('follows the service of a User with one, so a placeholder gives way to the email the service reports later', async () => {
      await signIn(testDb.db, { ...kitty, email: null })
      expect(await userOf(kitty)).toMatchObject({ email: `${kitty.id}@discord.placeholder.invalid`, emailVerified: false })

      await signIn(testDb.db, kitty)

      expect(await userOf(kitty)).toMatchObject({ email: 'kitty@example.com', emailVerified: true })
    })

    it('stays a single service\'s old one, without failing, when another User holds the new one', async () => {
      await signIn(testDb.db, bob)
      await signIn(testDb.db, kitty)

      const again = await signIn(testDb.db, { ...kitty, email: bob.email })

      expect(again.location).toBe('/')
      expect(await userOf(kitty)).toMatchObject({ email: 'kitty@example.com' })
    })

    it('follows the remaining service again once the other is disconnected', async () => {
      const { cookie } = await linkedWithAnotherEmail()
      const response = await request('/api/me/accounts/discord', { method: 'DELETE', headers: { cookie, origin: 'http://localhost' } })
      expect(response.ok).toBe(true)

      await signIn(testDb.db, kittyOnTwitch)

      expect(await userOf(kittyOnTwitch)).toMatchObject({ email: 'kitty.tv@example.com' })
    })

    // What „Trennen“ asks first (#1082): a later sign-in with the disconnected service makes a new account, unless it reports the User's email.
    it.each([
      ['makes a new User for the disconnected service of another email', 'twitch', false],
      ['joins the User again with the disconnected service of the User\'s email', 'discord', true],
    ] as const)('%s', async (_, provider, joins) => {
      const { cookie, id } = await linkedWithAnotherEmail()
      expect((await request(`/api/me/accounts/${provider}`, { method: 'DELETE', headers: { cookie, origin: 'http://localhost' } })).ok).toBe(true)

      const again = await signIn(testDb.db, provider === 'discord' ? kitty : kittyOnTwitch)

      expect((await me(again.cookie))!.id === id).toBe(joins)
    })
  })

  it('refuses a callback without the state cookie of the browser that started the link (protection 1)', async () => {
    const { cookie } = await signIn(testDb.db, kitty)
    const start = await startLink(testDb.db, cookie, 'twitch')

    const { location } = await oauthCallback(testDb.db, kittyOnTwitch, { ...start, cookie: '' }, cookie)

    expect(errorOf(location)).toBe('state_mismatch')
    expect(await userOf(kittyOnTwitch)).toBeUndefined()
  })

  it('refuses a start from a foreign page and stores no state (protection 2)', async () => {
    const { cookie } = await signIn(testDb.db, kitty)
    const states = async () => (await testDb.db.select({ n: count() }).from(authVerifications))[0]!.n
    const before = await states()

    const response = await startLinkRequest(testDb.db, cookie, 'twitch', {}, 'https://evil.example')

    expect(response.status).toBe(403)
    expect(await states()).toBe(before)
  })

  it('refuses an email the service does not vouch for (protection 3)', async () => {
    const { cookie } = await signIn(testDb.db, kitty)

    const { location } = await linkAccount(testDb.db, cookie, { ...kittyOnTwitch, emailVerified: false })

    expect(errorOf(location)).toBe('unable_to_link_account')
    expect(await userOf(kittyOnTwitch)).toBeUndefined()
  })

  it('still makes a new User at a sign-in whose email differs from every User\'s (protection 4)', async () => {
    const { id } = await linkedWithAnotherEmail()

    await signIn(testDb.db, bob)

    expect((await userOf(bob))!.id).not.toBe(id)
    expect(await testDb.db.select({ id: users.id }).from(users)).toHaveLength(2)
  })

  it('refuses a service account of another User whatever its email, and both Users stay as they are (protection 5)', async () => {
    await signIn(testDb.db, { ...kittyOnTwitch, email: 'someone@example.com' })
    const other = await userOf(kittyOnTwitch)
    const { cookie } = await signIn(testDb.db, kitty)
    const before = await userOf(kitty)

    const { location } = await linkAccount(testDb.db, cookie, kittyOnTwitch)

    expect(errorOf(location)).toBe('account_already_linked_to_different_user')
    expect(await userOf(kittyOnTwitch)).toEqual(other)
    expect(await userOf(kitty)).toEqual(before)
    expect(await accountCount()).toBe(2)
  })

  it('links to the User who started it, never to the one signed in when the service sends the browser back (protection 6)', async () => {
    const { cookie: kittys } = await signIn(testDb.db, kitty)
    const start = await startLink(testDb.db, kittys, 'twitch')
    const { cookie: bobs } = await signIn(testDb.db, bob)

    await oauthCallback(testDb.db, kittyOnTwitch, start, bobs)

    expect((await userOf(kittyOnTwitch))!.id).toBe((await userOf(kitty))!.id)
    expect(await testDb.db.select({ n: count() }).from(authAccounts).where(eq(authAccounts.userId, (await userOf(bob))!.id))).toEqual([{ n: 1 }])
  })

  it('refuses a link by ID token (protection 7)', async () => {
    const { cookie } = await signIn(testDb.db, kitty)

    const response = await request('/api/auth/link-social', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'origin': 'http://localhost', cookie },
      body: JSON.stringify({ provider: 'twitch', idToken: { token: 'token' } }),
    })

    expect(response.ok).toBe(false)
    expect(await accountCount()).toBe(1)
  })

  // A User has one Provider account per service (GLOSSARY), and „Trennen“ is by service: Profil offers „Verbinden“ only at the other service, and the server
  // holds to it for a crafted start, for two starts of one link that both come back, and for a sign-in with a second account of the User's email.
  describe('a second account at a service the User is already connected with', () => {
    const kittysOtherTwitch: ProviderProfile = { provider: 'twitch', id: '987654321', name: 'kitty_two', email: 'kitty.two@example.com' }

    it('is refused at the start, with no state stored', async () => {
      const { cookie } = await signIn(testDb.db, kitty)
      const states = async () => (await testDb.db.select({ n: count() }).from(authVerifications))[0]!.n
      const before = await states()

      const response = await startLinkRequest(testDb.db, cookie, 'discord')

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ code: 'provider_already_connected' })
      expect(await states()).toBe(before)
    })

    it('is refused at the callback when another link of that service came first, back on Profil', async () => {
      const { cookie } = await signIn(testDb.db, kitty)
      const first = await startLink(testDb.db, cookie, 'twitch')
      const second = await startLink(testDb.db, cookie, 'twitch')
      expect((await oauthCallback(testDb.db, kittyOnTwitch, first, cookie)).location).toBe('/profil')

      const { location } = await oauthCallback(testDb.db, kittysOtherTwitch, second, cookie)

      expect(location).toBe('/profil?provider=twitch&error=unable_to_link_account')
      expect(await userOf(kittysOtherTwitch)).toBeUndefined()
      expect(await accountCount()).toBe(2)
    })

    it('is refused at a sign-in that reports the User\'s email, and makes no account', async () => {
      await signIn(testDb.db, kitty)
      const kittysOtherDiscord: ProviderProfile = { provider: 'discord', id: '123456789012345678', name: 'Kitty2', email: kitty.email }

      const { location } = await signIn(testDb.db, kittysOtherDiscord)

      expect(errorOf(location)).toBe('unable_to_link_account')
      expect(await userOf(kittysOtherDiscord)).toBeUndefined()
      expect(await accountCount()).toBe(1)
    })
  })

  // The service asks which account to connect even when the browser is signed in there and has allowed Compies before (protection 11). The server adds it to
  // every link start, whatever the start sends, and to no sign-in.
  describe.each([
    ['discord', 'prompt', 'consent'],
    ['twitch', 'force_verify', 'true'],
  ] as const)('the authorization page of %s', (provider, name, value) => {
    const other = provider === 'discord' ? kittyOnTwitch : kitty

    it(`gets ${name}=${value} for a link`, async () => {
      const { cookie } = await signIn(testDb.db, other)

      const { url } = await startLink(testDb.db, cookie, provider)

      expect(new URL(url).searchParams.get(name)).toBe(value)
    })

    it(`gets it for a link that asks for another ${name}`, async () => {
      const { cookie } = await signIn(testDb.db, other)

      const { url } = await startLink(testDb.db, cookie, provider, { additionalParams: { [name]: 'none' } })

      expect(new URL(url).searchParams.get(name)).toBe(value)
    })

    it('does not get it for a sign-in', async () => {
      const response = await request('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'origin': 'http://localhost' },
        body: JSON.stringify({ provider, callbackURL: '/', disableRedirect: true }),
      })

      expect(new URL((await response.json() as { url: string }).url).searchParams.get(name)).not.toBe(value)
    })
  })
})
