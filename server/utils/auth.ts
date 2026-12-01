import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { count, eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { parseAllowlist, permissionsFor } from '../domain/allowlist'
import * as schema from '../db/schema'
import { useDb, type Db } from './db'
import { CURRENT_RELEASE } from './release'
import { isSignInProvider, type SignInProvider } from '../../shared/auth'

export type Auth = ReturnType<typeof createAuth>

declare module 'h3' {
  interface H3EventContext {
    auth?: Auth
  }
}

/**
 * The admin role, recomputed from all of the User's Provider accounts, so signing in with one provider never drops it while another linked provider grants
 * it. The Host permission is stored (granted in the app); only the role switches it on, and losing the role leaves it (ADR 0002, amendment of 2026-11-20,
 * #939). The account hooks of a sign-in, a link and Better Auth's unlink call it, and so does „Trennen“ (#1082), whose own delete fires no hook.
 */
export async function syncPermissions(db: Db, userId: string) {
  const accounts = await db
    .select({ providerId: schema.authAccounts.providerId, accountId: schema.authAccounts.accountId })
    .from(schema.authAccounts)
    .where(eq(schema.authAccounts.userId, userId))
  const permissions = permissionsFor(accounts, parseAllowlist(process.env.ADMIN_PROVIDER_IDS))
  // A Platform admin never has the notice about the Host permission waiting (#461): their sign-in clears one a grant left before they got the role.
  await db.update(schema.users).set(permissions.isAdmin ? { ...permissions, hostNoticeWaiting: false } : permissions).where(eq(schema.users.id, userId))
}

/**
 * Whether a sign-in keeps the User's stored email instead of the one the service reports (protection 9, ADR 0009, amendment of 2026-12-01, #1081). It keeps
 * it while the User has two Provider accounts, which may report different emails since „Verbinden“ allows that, so the email stays the one they had before
 * linking; and whenever another User holds the reported email, which `users.email` (unique) would otherwise turn into a failed sign-in. A User with one
 * Provider account follows its service, so a placeholder (ADR 0008) gives way to an email the service reports later. `userId` is undefined when the sign-in
 * did not say whose it is: then only the second rule applies.
 */
async function keepsEmail(db: Db, userId: string | undefined, email: string) {
  if (userId) {
    const [accounts] = await db.select({ n: count() }).from(schema.authAccounts).where(eq(schema.authAccounts.userId, userId))
    if (accounts!.n > 1) return true
  }
  const [holder] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email))
  return !!holder && holder.id !== userId
}

/**
 * What every link start adds to the service's authorization page (#1081, protection 11 in `docs/research/better-auth-discord-twitch.md` § 6e), whatever the
 * start sends: the service asks which account to connect even when the browser is signed in there and has allowed Compies before, so a link never takes
 * somebody else's account unseen. A sign-in gets none of it.
 */
const LINK_AUTHORIZATION_PARAMS: Record<SignInProvider, Record<string, string>> = {
  discord: { prompt: 'consent' },
  twitch: { force_verify: 'true' },
}

/**
 * Whether the User has a Provider account at the service already: a User has one per service (GLOSSARY), and „Trennen“ goes by service. It reads through
 * Better Auth's adapter of the call, so inside the transaction a sign-in makes a new User in it reads on that transaction (a read beside it would wait on it).
 */
async function connectedWith(adapter: { findAccounts: (userId: string) => Promise<{ providerId: string }[]> }, userId: string, providerId: string) {
  return (await adapter.findAccounts(userId)).some(account => account.providerId === providerId)
}

/**
 * Better Auth on the given database. Built per request, because the database is (ADR 0005).
 * The admin list is read at each sign-in, so a change takes effect at the User's next sign-in.
 */
export function createAuth(db: Db) {
  const env = process.env
  const sync = { after: async (account: { userId: string }) => syncPermissions(db, account.userId) }
  // The User of a sign-in, by its endpoint call: a sign-in updates the account's tokens before it updates the User, and only the account's hook is told the
  // User, so the account's `update.after` records it here and the User's `update.before` reads it (ADR 0009, amendment of 2026-12-01).
  const signInUserIds = new WeakMap<object, string>()

  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    // The adapter looks tables up by model name (ADR 0004).
    database: drizzleAdapter(db, {
      provider: 'pg',
      transaction: true,
      schema: {
        users: schema.users,
        auth_sessions: schema.authSessions,
        auth_accounts: schema.authAccounts,
        auth_verifications: schema.authVerifications,
      },
    }),
    user: { modelName: 'users' },
    // Permission checks read the database, so a cached session must never stand in for it.
    session: { modelName: 'auth_sessions', cookieCache: { enabled: false } },
    account: {
      modelName: 'auth_accounts',
      // Signing in with a second provider joins the existing User when both providers report the
      // same email as verified (ADR 0009). allowDifferentEmails is read only by the link flow of a
      // signed-in User („Verbinden“, #1081), which the stored state and the signed state cookie bind
      // to the User and the browser that started it; it never changes the sign-in. Never add
      // trustedProviders: it would let an unverified email take over someone else's User.
      accountLinking: { enabled: true, allowDifferentEmails: true },
    },
    verification: { modelName: 'auth_verifications' },
    hooks: {
      // A link start („Verbinden“, #1081): refused for a service the User is already connected with, and its authorization page gets protection 11.
      before: createAuthMiddleware(async (ctx) => {
        const provider: unknown = ctx.body?.provider
        if (ctx.path !== '/link-social' || !isSignInProvider(provider)) return
        // A signed-out start goes on to the route, which refuses it.
        const session = await getSessionFromCtx(ctx)
        if (session && await connectedWith(ctx.context.internalAdapter, session.user.id, provider)) {
          throw new APIError('CONFLICT', { code: 'provider_already_connected', message: 'The User is already connected with this service' })
        }
        // Merged over the body, so these keys win over the same keys of the start's own.
        return { context: { body: { ...ctx.body, additionalParams: LINK_AUTHORIZATION_PARAMS[provider] } } }
      }),
    },
    advanced: {
      database: { generateId: 'uuid' },
      // Better Auth's default, spelled out because it skips the check under NODE_ENV=test: the tests then see the refusal of a POST with the User's cookies
      // from a foreign page, which keeps a link from being started for them (#1081).
      disableOriginCheck: false,
    },
    databaseHooks: {
      account: {
        create: {
          // A second account at a service the User is already connected with is never created (#1081): not by a link whose start came before the first
          // link of that service came back, and not by a sign-in that joins the User by email (ADR 0009). Better Auth answers `unable_to_link_account`.
          // Every such call is an endpoint's, so it has a context.
          before: async (account, context) => {
            if (context && await connectedWith(context.context.internalAdapter, account.userId, account.providerId)) return false
          },
          ...sync,
        },
        update: {
          after: async (account, context) => {
            if (context) signInUserIds.set(context, account.userId)
            await sync.after(account)
          },
        },
        delete: sync,
      },
      // A new User gets no „Was ist neu“ for Releases from before they came (#184). Better Auth never writes
      // this column itself (ADR 0004), so it is set once the User exists; Users from before keep null.
      user: {
        create: {
          after: async (user) => {
            await db.update(schema.users).set({ newsSeen: CURRENT_RELEASE }).where(eq(schema.users.id, user.id))
          },
        },
        // A sign-in writes the service's email onto the User (`overrideUserInfoOnSignIn`); `keepsEmail` says when it must not. Dropping a key takes
        // `undefined`, since Better Auth merges the result over the update.
        update: {
          before: async (user, context) => {
            if (typeof user.email !== 'string') return
            if (!await keepsEmail(db, context ? signInUserIds.get(context) : undefined, user.email)) return
            return { data: { ...user, email: undefined, emailVerified: undefined } }
          },
        },
      },
    },
    // `name` and `image` mirror the provider at every sign-in. A missing email gets a placeholder,
    // since Better Auth requires one; it is never shown or used (ADR 0008).
    socialProviders: {
      discord: {
        clientId: env.DISCORD_CLIENT_ID ?? '',
        clientSecret: env.DISCORD_CLIENT_SECRET ?? '',
        overrideUserInfoOnSignIn: true,
        mapProfileToUser: profile => ({ email: profile.email || `${profile.id}@discord.placeholder.invalid` }),
      },
      twitch: {
        clientId: env.TWITCH_CLIENT_ID ?? '',
        clientSecret: env.TWITCH_CLIENT_SECRET ?? '',
        overrideUserInfoOnSignIn: true,
        mapProfileToUser: profile => ({ email: profile.email || `${profile.sub}@twitch.placeholder.invalid` }),
      },
    },
  })
}

/** Better Auth for this request, on the request's database. */
export function useAuth(event: H3Event): Auth {
  event.context.auth ??= createAuth(useDb(event))
  return event.context.auth
}
