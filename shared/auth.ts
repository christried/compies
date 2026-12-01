import type { Appearance } from './appearance'
import { IMAGE_PATH } from './image'
import { characterCount } from './text'

// Sign-in facts the app and the server share.

export const SIGN_IN_PROVIDERS = ['discord', 'twitch'] as const

export type SignInProvider = typeof SIGN_IN_PROVIDERS[number]

export function isSignInProvider(value: unknown): value is SignInProvider {
  return (SIGN_IN_PROVIDERS as readonly unknown[]).includes(value)
}

/**
 * The services among a User's Provider accounts (GLOSSARY), from their rows' provider ids: in the order of `SIGN_IN_PROVIDERS`, with no repeat, an
 * unknown id left out. The one rule for the Admin page's column (#682) and Profil's „Verbundene Konten“ (#677).
 */
export function providersOf(providerIds: Iterable<string>): SignInProvider[] {
  const held = new Set(providerIds)
  return SIGN_IN_PROVIDERS.filter(provider => held.has(provider))
}

/**
 * Whether „Trennen“ is open (#1082, spec #1078 story 16): one Provider account must stay, or the User could not sign in any more. Takes the services of the
 * User's Provider accounts, one per account. Profil shows „Trennen“ by it, and the server refuses the last account by it (`last_provider_account`).
 */
export function canDisconnect(providerIds: readonly string[]): boolean {
  return providerIds.length > 1
}

/** A Display name has 1–32 characters after trimming; an emoji counts as one. */
export const DISPLAY_NAME_MAX = 32

/** The Display name to store: trimmed, 1–32 characters (emoji count as one). Null when invalid. */
export function parseDisplayName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = raw.trim()
  const length = characterCount(name)
  return length >= 1 && length <= DISPLAY_NAME_MAX ? name : null
}

/**
 * The signed-in User as the app knows them: what `GET /api/me` and profile setup answer, and what `getUser`
 * reads (server/utils/user.ts). The email is never exposed (ADR 0008).
 */
export interface AuthUser {
  id: string
  name: string
  image: string | null
  /** An uploaded Profile picture is the one shown (#911). */
  hasOwnImage: boolean
  displayName: string | null
  canHost: boolean
  isAdmin: boolean
  /** The newest Release the User has seen in „Was ist neu“ (#184); null before any. */
  newsSeen: string | null
  /** The User's Appearance (#401); light for every User who never chose. */
  appearance: Appearance
  /** The Tour version the User last saw; 0 for never (#646). */
  tourSeen: number
  /** The Host tour version the User last saw; 0 for never (#462). */
  hostTourSeen: number
  /** The demo chapter's version the User last finished, left or dismissed the offer of; 0 for never (#1098). */
  demoSeen: number
  /** Whether the notice „Du darfst jetzt hosten“ waits: set by a grant of the Host permission, cleared by taking it and by closing the dialog (#461). */
  hostNoticeWaiting: boolean
}

/** The name a User is shown with: the Display name once they set one, else the provider name (one rule for Home, the menu, Event members, hosts and game creators). */
export function shownName({ name, displayName }: { name: string, displayName?: string | null }): string {
  return displayName ?? name
}

/**
 * The address of the picture a User is shown with (#678, GLOSSARY: Profile picture): the uploaded one, else the provider's, else null (the
 * client draws the initial). The one function that turns a User into their picture's address.
 */
export function profilePicture({ image, profileImageKey }: { image?: string | null, profileImageKey?: string | null }): string | null {
  return profileImageKey ? `${IMAGE_PATH}${profileImageKey}` : (image ?? null)
}

/**
 * The service a provider's picture (`users.image`) came from, told by its address: Discord serves every picture, its default ones too, from its CDN, so any
 * other address is Twitch's (decision 4 on spec #1078; nothing stores where it came from). Null for no picture. „Trennen“ clears the picture of the service
 * it disconnects (#1082).
 */
export function pictureProvider(image: string | null): SignInProvider | null {
  if (!image) return null
  return URL.canParse(image) && new URL(image).hostname === 'cdn.discordapp.com' ? 'discord' : 'twitch'
}

/**
 * What a read shows of a User (#915, ADR 0020): the shown name and the picture (`profilePicture`, #678), or for a Deleted User an empty name, no picture and
 * `deleted: true`, cut whatever the row still holds, the uploaded picture's key included. The `deleted` key is there only for a Deleted User, so a User who is
 * not deleted comes as before. The client shows the mark as „Gelöschtes Konto“ (`shownPerson`). `profileImageKey` is required, so a read that forgets to
 * select it fails the typecheck instead of showing the provider's picture.
 */
export function readPerson({ name, displayName, image, profileImageKey, deletedAt }: { name: string, displayName?: string | null, image?: string | null, profileImageKey: string | null, deletedAt: Date | null }): { name: string, image: string | null, deleted?: true } {
  if (deletedAt !== null) return { name: '', image: null, deleted: true }
  return { name: shownName({ name, displayName }), image: profilePicture({ image, profileImageKey }) }
}

/** What `GET /api/me` returns: the signed-in User, or null when signed out. */
export interface MeView {
  user: AuthUser | null
}

/** What `GET /api/me/accounts` returns (#677): which services the signed-in User is connected with, and nothing else of their Provider accounts. */
export interface ProviderAccountsView {
  providers: SignInProvider[]
}

/**
 * What `DELETE /api/me/accounts/:provider` returns (#1082): the services the User is still connected with, and the Profile picture shown now (the uploaded
 * one, else the provider's, or null for the initial), which changes when the picture came from the disconnected service.
 */
export interface RemainingProviderAccounts extends ProviderAccountsView {
  image: string | null
}

/** What `POST /api/me/news-seen` returns: the newest Release the User has seen now (#184). */
export interface SavedNewsSeen {
  newsSeen: string
}

/** What POST /api/me/appearance returns: the Appearance just saved (#401). */
export interface SavedAppearance {
  appearance: Appearance
}

/** What POST /api/me/motion returns: whether this device's Reduced motion is on after the save (#680). */
export interface SavedMotion {
  reduced: boolean
}

/** What PUT /api/me/image returns: the address of the picture shown now, the uploaded one (#678). Never null. */
export interface SavedProfileImage {
  image: string
}

/** What DELETE /api/me/image returns: the address of the picture shown now, the provider's, or null for the initial (#911). */
export interface RemovedProfileImage {
  image: string | null
}

/** What DELETE /api/me returns: the account is deleted (#681). The session cookie is expired with it. */
export interface AccountDeleted {
  deleted: true
}

/** What GET /api/me/hosted answers: the User's Events and games, the two sets a deletion removes (#918). */
export interface HostedCounts {
  events: number
  games: number
}

/** What POST /api/me/tour-seen and POST /api/me/tour-reset return: every Tour's version stored now (#646, #462, #1098). A client before the Host tour reads `tourSeen` alone. */
export interface SavedTourSeen {
  tourSeen: number
  hostTourSeen: number
  demoSeen: number
}

/** What POST /api/me/host-notice returns: the notice about the Host permission is closed (#461). */
export interface SavedHostNotice {
  hostNoticeWaiting: false
}

/** What `POST /api/profile/setup` returns, at setup and on a rename from the Profil page (#399): the User with the Display name just saved. */
export interface SavedProfile {
  user: AuthUser
}
