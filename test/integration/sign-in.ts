import { and, eq } from 'drizzle-orm'
import { vi } from 'vitest'
import { parseAllowlist } from '../../server/domain/allowlist'
import { authAccounts, users } from '../../server/db/schema'
import { createAuth } from '../../server/utils/auth'
import type { Db } from '../../server/utils/db'
import { createTestApp } from './app'

/** What Discord or Twitch reports about the User signing in. */
export interface ProviderProfile {
  provider: 'discord' | 'twitch'
  id: string
  name: string
  email?: string | null
  /** Whether the provider vouches for the email; defaults to true when there is one. */
  emailVerified?: boolean
  image?: string
}

/** The env Better Auth needs, without real provider apps. Call from `beforeEach`; Vitest restores it. */
export function stubAuthEnv(allowlist: { hosts?: string, admins?: string } = {}) {
  vi.stubEnv('BETTER_AUTH_URL', 'http://localhost')
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret-that-is-at-least-32-characters-long')
  for (const name of ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET']) {
    vi.stubEnv(name, 'test')
  }
  setAllowlist(allowlist)
}

/**
 * The Host accounts of the test, `provider:id` as in the admin list (a list of Hosts is not read by the app any more, #939): the helpers
 * here set `users.canHost` in the database for them right after they sign in, as the Admin page's switch does (#682). Reset by every call.
 */
let hostAccounts = new Set<string>()

/** `admins` is the app's `ADMIN_PROVIDER_IDS`; `hosts` are the accounts that hold the Host permission once they have signed in. */
export function setAllowlist({ hosts = '', admins = '' }: { hosts?: string, admins?: string }) {
  hostAccounts = parseAllowlist(hosts)
  vi.stubEnv('ADMIN_PROVIDER_IDS', admins)
}

async function grantHosts(db: Db, profile: ProviderProfile) {
  if (!hostAccounts.has(`${profile.provider}:${profile.id}`)) return
  const [account] = await db.select({ userId: authAccounts.userId }).from(authAccounts)
    .where(and(eq(authAccounts.providerId, profile.provider), eq(authAccounts.accountId, profile.id)))
  if (account) await db.update(users).set({ canHost: true }).where(eq(users.id, account.userId))
}

/** Twitch identifies the User through an ID token; Better Auth only decodes it. */
function unsignedJwt(claims: Record<string, unknown>) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'none', typ: 'JWT' })}.${part(claims)}.`
}

/** Answers Better Auth's calls to the provider's token and profile endpoints. */
function stubProvider(profile: ProviderProfile) {
  const tokens = { access_token: 'access', refresh_token: 'refresh', token_type: 'Bearer', expires_in: 3600 }
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = decodeURIComponent(input instanceof Request ? input.url : input.toString())
    if (url === 'https://discord.com/api/oauth2/token') return Response.json(tokens)
    if (url === 'https://discord.com/api/users/@me') {
      return Response.json({
        id: profile.id, username: profile.name, global_name: profile.name, discriminator: '0',
        avatar: null, email: profile.email ?? null, verified: profile.emailVerified ?? !!profile.email,
      })
    }
    if (url === 'https://id.twitch.tv/oauth2/token') {
      return Response.json({
        ...tokens,
        id_token: unsignedJwt({
          sub: profile.id, preferred_username: profile.name, picture: profile.image,
          email: profile.email ?? null, email_verified: profile.emailVerified ?? !!profile.email,
        }),
      })
    }
    throw new Error(`Unexpected fetch in test: ${url}`)
  }))
}

function cookiesFrom(response: { headers: Headers }) {
  return response.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ')
}

/** Merges cookie headers like a browser jar: a later cookie replaces an earlier one of the same name. */
export function joinCookies(...headers: (string | undefined)[]) {
  const jar = new Map<string, string>()
  for (const pair of headers.flatMap(header => header ? header.split('; ') : [])) {
    jar.set(pair.slice(0, pair.indexOf('=')), pair)
  }
  return [...jar.values()].join('; ')
}

/** Where the provider sends the browser, and the cookies that came with it. */
export interface OAuthStart { url: string, cookie: string }

/**
 * The provider sends the browser back to Better Auth's callback with the state of `start`'s url and `cookie` (merged with `start`'s cookies, as a
 * browser's jar would): with a code, or with the provider's `error` (`access_denied` when the User cancels there). Returns the cookies the callback
 * sets and where it redirects. A test of a lost state cookie passes a `start` with an empty `cookie`.
 */
export async function oauthCallback(db: Db, profile: ProviderProfile, start: OAuthStart, cookie?: string, answer: { error?: string } = {}) {
  stubProvider(profile)
  try {
    const query = new URLSearchParams(answer.error ? { error: answer.error } : { code: 'code' })
    query.set('state', new URL(start.url).searchParams.get('state')!)
    const callback = await createTestApp(db)(`/api/auth/callback/${profile.provider}?${query}`, {
      headers: { cookie: joinCookies(cookie, start.cookie) },
      redirect: 'manual',
    })
    await grantHosts(db, profile)
    return { cookie: cookiesFrom(callback), location: callback.headers.get('location') }
  }
  finally {
    vi.unstubAllGlobals()
  }
}

/**
 * The full OAuth round trip, with the provider stubbed: `start` sends the browser off to the
 * provider, which comes back to Better Auth's callback with a code. Returns the cookies the
 * callback sets and where it redirects.
 */
async function oauthRoundTrip(db: Db, profile: ProviderProfile, start: () => Promise<OAuthStart>, cookie?: string) {
  return oauthCallback(db, profile, await start(), cookie)
}

/** Signs in as the provider account. Returns the login session cookie header and the redirect. */
export function signIn(db: Db, profile: ProviderProfile, callbackURL = '/') {
  return oauthRoundTrip(db, profile, async () => {
    const response = await createTestApp(db)('/api/auth/sign-in/social', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'origin': 'http://localhost' },
      body: JSON.stringify({ provider: profile.provider, callbackURL }),
    })
    return { url: ((await response.json()) as { url: string }).url, cookie: cookiesFrom(response) }
  })
}

/**
 * Where „Verbinden“ on Profil comes back to (#1080): `callbackURL` after a link, `errorCallbackURL` after a refusal or a cancel. `additionalParams` is what a
 * crafted start could add for the service's authorization page; Profil sends none (#1081).
 */
interface LinkTargets { callbackURL?: string, errorCallbackURL?: string, additionalParams?: Record<string, string> }

/**
 * Starts a link of `provider` over HTTP for the signed-in User of `cookie`, with the body Profil's „Verbinden“ sends (#1080). `origin` is the
 * page's; Better Auth refuses a foreign one. Throws when Better Auth refuses the start; `startLinkRequest` gives the raw response.
 */
export async function startLink(db: Db, cookie: string, provider: ProviderProfile['provider'], targets: LinkTargets = {}): Promise<OAuthStart> {
  const response = await startLinkRequest(db, cookie, provider, targets)
  if (!response.ok) throw new Error(`link-social answered ${response.status}`)
  return { url: ((await response.json()) as { url: string }).url, cookie: cookiesFrom(response) }
}

/** `POST /api/auth/link-social` as Profil sends it, answered as is. `origin` defaults to the app's own. */
export function startLinkRequest(db: Db, cookie: string, provider: ProviderProfile['provider'], targets: LinkTargets = {}, origin = 'http://localhost') {
  const { callbackURL = '/profil', errorCallbackURL = `/profil?provider=${provider}`, additionalParams } = targets
  return createTestApp(db)('/api/auth/link-social', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, cookie },
    body: JSON.stringify({ provider, callbackURL, errorCallbackURL, additionalParams, disableRedirect: true }),
  })
}

/** Links a second provider account to the signed-in User over HTTP, as „Verbinden“ on Profil does. Returns where the callback redirects. */
export function linkAccount(db: Db, cookie: string, profile: ProviderProfile, targets: LinkTargets = {}) {
  return oauthRoundTrip(db, profile, () => startLink(db, cookie, profile.provider, targets), cookie)
}

// Better Auth's own unlink route stays closed (it wants a session younger than a day); this calls its server API, and the account hook fires all the same.

export async function unlinkAccount(db: Db, cookie: string, profile: ProviderProfile) {
  const [account] = await db.select({ id: authAccounts.id }).from(authAccounts)
    .where(and(eq(authAccounts.providerId, profile.provider), eq(authAccounts.accountId, profile.id)))
  return createAuth(db).api.unlinkAccount({ headers: new Headers({ cookie }), body: { accountId: account!.id } })
}
