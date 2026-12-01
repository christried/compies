import { eq } from 'drizzle-orm'
import { defineEventHandler } from 'h3'
import { authAccounts } from '../../db/schema'
import { providersOf, type ProviderAccountsView } from '../../../shared/auth'
import { useDb } from '../../utils/db'
import { requireUser } from '../../utils/user'

// Profil's „Verbundene Konten“ (#677, spec #1078 stories 1 and 2): which services the signed-in User is connected with. Only the provider id of each Provider account
// is selected, so no email, name or id at a service, and no token, can reach the answer. The caller's own, so nothing is published (ADR 0013).
export default defineEventHandler(async (event): Promise<ProviderAccountsView> => {
  const { id } = await requireUser(event)
  const rows = await useDb(event).select({ providerId: authAccounts.providerId }).from(authAccounts).where(eq(authAccounts.userId, id))
  return { providers: providersOf(rows.map(row => row.providerId)) }
})
