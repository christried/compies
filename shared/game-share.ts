import type { PoolGameFace } from './game'

// The Game share (#715, spec #1042, GLOSSARY: Game share): games a Host offers from their Game library through a link, until they end it.

/** The most games one Game share takes; far above any real library, it only bounds the request. */
export const GAME_SHARE_GAMES_MAX = 2000

/** The length of a Game share's token: base62, so 16 characters are about 95 bits, and the link carries nothing else to guess. */
export const GAME_SHARE_TOKEN_LENGTH = 16

/** A running Game share as its owner's list shows it (#715): the number of games it offers now (an Archived game is not offered) and its link. */
export interface GameShareSummary {
  id: string
  token: string
  /** The absolute link on the request's origin, to copy and pass on. */
  url: string
  /** The games it offers now: its games that are not Archived. */
  count: number
  createdAt: string
}

/** The page behind a Game share's link (#1044). */
export function gameSharePath(token: string): string {
  return `/bibliothek/teilen/${token}`
}

/** The query parameter of a game picture's address on a Game share's page (#1044): the share's token, which lets a Host who holds it see the picture. */
export const GAME_SHARE_IMAGE_PARAM = 'share'

/** Whose games a Game share offers (#1044): the owner's Display name and Profile picture, as an Invite link's preview shows its Host. */
export interface GameShareOwner {
  name: string
  image: string | null
}

/**
 * The read of a Game share's page (#1044, spec #1042 § Game share): for a User with the Host permission the owner and the offered games that are not
 * Archived, each as a Member may see it (no Game notes, no Tags), by name, and whether the share is the viewer's own (#1045: they see what the receiver
 * will, and take nothing). A User without the Host permission gets neither, not even the owner (#1046).
 */
export type GameShareView
  = | { owner: GameShareOwner, games: PoolGameFace[], own: boolean }
    | { owner: null, games: null }

/** The answer of an add from a Game share (#1044): how many copies the receiver's library got. */
export interface GameShareAdded {
  added: number
}

const GAME_SHARE_TOKEN_PATTERN = new RegExp(`^[A-Za-z0-9]{${GAME_SHARE_TOKEN_LENGTH}}$`)

/** Whether `text` has a Game share token's form (#1044), so a made-up one never reaches the database. */
export function isGameShareToken(text: unknown): text is string {
  return typeof text === 'string' && GAME_SHARE_TOKEN_PATTERN.test(text)
}
