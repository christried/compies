import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { count, eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { parseAllowlist, permissionsFor } from '../domain/allowlist'
import * as schema from '../db/schema'
import { useDb, type Db } from './db'
import { CURRENT_RELEASE } from './release'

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
  await db.update(schema.users).set(permissionsFor(accounts, parseAllowlist(process.env.ADMIN_PROVIDER_IDS))).where(eq(schema.users.id, userId))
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
 * Better Auth on the given database. Built per request, because the database is (ADR 0005).
 * The admin list is read at each sign-in, so a change takes effect at the User's next sign-in.
 */
export function createAuth(db: Db) {
  const env = process.env
  const sync = { after: async (account: { userId: string }) => syncPermissions(db, account.userId) }
  // Whose sign-in an endpoint call is: a sign-in updates the account's tokens before it updates the User, and only the account's hook is told the User.
  const signingIn = new WeakMap<object, string>()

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
    advanced: {
      database: { generateId: 'uuid' },
      // Better Auth's default, spelled out because it skips the check under NODE_ENV=test: the tests then see the refusal of a POST with the User's cookies
      // from a foreign page, which keeps a link from being started for them (#1081).
      disableOriginCheck: false,
    },
    databaseHooks: {
      account: {
        create: sync,
        update: {
          after: async (account, context) => {
            if (context) signingIn.set(context, account.userId)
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
            if (!await keepsEmail(db, context ? signingIn.get(context) : undefined, user.email)) return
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
