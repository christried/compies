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
