import { eq } from 'drizzle-orm'
import * as schema from '../db/schema'
import { parseAllowlist, permissionsFor } from '../domain/allowlist'
import type { Db } from './db'

// The Platform admin role as stored (ADR 0002): from the env list into `users`, at a sign-in for one User and at a deployment for all. Every check reads the
// stored role. The deployment's step runs this file in plain Node (scripts/apply-admin-role.mjs), so it imports nothing of Nitro or Better Auth.

const adminList = () => parseAllowlist(process.env.ADMIN_PROVIDER_IDS)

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
  const permissions = permissionsFor(accounts, adminList())
  // A Platform admin never has the notice about the Host permission waiting (#461): their sign-in clears one a grant left before they got the role.
  await db.update(schema.users).set(permissions.isAdmin ? { ...permissions, hostNoticeWaiting: false } : permissions).where(eq(schema.users.id, userId))
}

/**
 * The admin list applied to every User, with the rule of a sign-in (ADR 0002, amendment of 2026-12-22, #1172): each deployment runs it, so whoever left the
 * list loses the role without signing in again. Only the Users who hold the role or have a listed Provider account are written; it changes nothing for the
 * others. All or nothing, and a second run has the same result. Answers how many hold the role now and how many lost it.
 */
export async function syncAllPermissions(db: Db): Promise<{ holders: number, taken: number }> {
  return db.transaction(async (tx) => {
    const held = await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.isAdmin, true))
    const accounts = await tx
      .select({ userId: schema.authAccounts.userId, providerId: schema.authAccounts.providerId, accountId: schema.authAccounts.accountId })
      .from(schema.authAccounts)
    const admins = adminList()
    const holding = new Set(held.map(user => user.id))
    const listed = new Set(accounts.filter(account => permissionsFor([account], admins).isAdmin).map(account => account.userId))
    for (const userId of new Set([...holding, ...listed])) await syncPermissions(tx, userId)
    return { holders: listed.size, taken: [...holding].filter(userId => !listed.has(userId)).length }
  })
}
