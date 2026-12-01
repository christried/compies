import { eq } from 'drizzle-orm'
import { authAccounts, users } from '../db/schema'
import { profilePicture, providersOf, type DisconnectedProviderAccount, type SignInProvider } from '../../shared/auth'
import { syncPermissions } from './auth'
import type { Db } from './db'
import { apiError, apiNotFound } from './errors'
import { liveUser } from './live-user'
import { signInRequired } from './user'

/**
 * The service a provider's picture came from, told by its address: Discord serves every picture, its default ones too, from its CDN, so any other address
 * is Twitch's (decision 4 on spec #1078; nothing stores where `users.image` came from). Null for no picture.
 */
function pictureProvider(image: string | null): SignInProvider | null {
  if (!image) return null
  return URL.canParse(image) && new URL(image).hostname === 'cdn.discordapp.com' ? 'discord' : 'twitch'
}

/**
 * „Trennen“ (#1082, spec #1078): removes the User's Provider account at `provider` (one row: a User who got two at one service before 0.33 keeps the other), under the lock of the users row, so two disconnects at once cannot remove
 * both accounts. Refused when it is the last (`last_provider_account`), 404 when the User is not connected with that service, 401 for a Deleted User. The
 * sessions stay. The Platform admin role is recomputed by the sign-in's rule (`syncPermissions`; the delete fires no hook of Better Auth), and a provider's
 * picture that came from the disconnected service is cleared, so the uploaded one, else the initial, shows until the next sign-in brings the other service's.
 * Nothing is published (ADR 0013).
 */
export function disconnectProvider(db: Db, userId: string, provider: SignInProvider): Promise<DisconnectedProviderAccount> {
  return db.transaction(async (tx) => {
    const [user] = await tx.select({ image: users.image, profileImageKey: users.profileImageKey }).from(users).where(liveUser(userId)).for('update')
    if (!user) throw signInRequired()
    const accounts = await tx.select({ id: authAccounts.id, providerId: authAccounts.providerId }).from(authAccounts).where(eq(authAccounts.userId, userId))
    const account = accounts.find(row => row.providerId === provider)
    if (!account) throw apiNotFound()
    const remaining = accounts.filter(row => row !== account).map(row => row.providerId)
    if (remaining.length === 0) throw apiError('last_provider_account')

    await tx.delete(authAccounts).where(eq(authAccounts.id, account.id))
    await syncPermissions(tx, userId)
    const image = pictureProvider(user.image) === provider ? null : user.image
    if (image !== user.image) await tx.update(users).set({ image }).where(eq(users.id, userId))
    return { providers: providersOf(remaining), image: profilePicture({ image, profileImageKey: user.profileImageKey }) }
  })
}
