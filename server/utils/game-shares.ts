import { and, asc, count, eq, sql } from 'drizzle-orm'
import type { H3Event } from 'h3'
import type { PoolGameFace } from '../../shared/game'
import { GAME_SHARE_IMAGE_PARAM, isGameShareToken, type GameShareSummary } from '../../shared/game-share'
import { gameShareGames, gameShares, games, users } from '../db/schema'
import type { Db } from './db'
import { notArchived, ownedBy, poolGameFace } from './library'
import { gameShareUrl } from './links'

// Shared parts of the Game share routes (#715, #1044, spec #1042, GLOSSARY: Game share).

/** A Game share as its owner's list shows it (#715), from its row and the number of games it offers now: the list's read and the answer that makes one. */
export function gameShareSummary(event: H3Event, share: { id: string, token: string, createdAt: Date }, count: number): GameShareSummary {
  return { id: share.id, token: share.token, url: gameShareUrl(event, share.token), count, createdAt: share.createdAt.toISOString() }
}

/**
 * The running Game shares of `ownerId`, oldest first, each with the number of games it offers now: its games that are not Archived (story 22). An Archived
 * game stays in the share and counts again once restored. Nobody else's shares are read.
 */
export async function readGameShares(db: Db, event: H3Event, ownerId: string): Promise<GameShareSummary[]> {
  const rows = await db
    .select({ id: gameShares.id, token: gameShares.token, createdAt: gameShares.createdAt, count: count(games.id) })
    .from(gameShares)
    .leftJoin(gameShareGames, eq(gameShareGames.shareId, gameShares.id))
    .leftJoin(games, and(eq(games.id, gameShareGames.gameId), notArchived))
    .where(eq(gameShares.ownerId, ownerId))
    .groupBy(gameShares.id)
    .orderBy(asc(gameShares.createdAt), asc(gameShares.id))
  return rows.map(row => gameShareSummary(event, row, row.count))
}

/** A share's owner has the Host permission now (story 24): while they lack it, their shares answer as ended ones, and work again when it returns. */
const ownerCanHost = eq(users.canHost, true)

/**
 * The Game share of `token` while it runs (#1044): it exists and its owner has the Host permission now. With the owner's name and pictures, for the page's
 * read. Null for an ended, unknown or malformed token alike, which never reaches the database. `lock` takes the share row `FOR SHARE`, so an add sees an
 * „end“ that commits first and an „end“ that starts later waits for the add.
 */
export async function runningGameShare(db: Db, token: string, { lock = false } = {}) {
  if (!isGameShareToken(token)) return null
  const query = db
    .select({
      id: gameShares.id,
      ownerId: gameShares.ownerId,
      owner: { name: users.name, displayName: users.displayName, image: users.image, profileImageKey: users.profileImageKey },
    })
    .from(gameShares)
    .innerJoin(users, eq(users.id, gameShares.ownerId))
    .where(and(eq(gameShares.token, token), ownerCanHost))
  const [row] = lock ? await query.for('share', { of: gameShares }) : await query
  return row ?? null
}

/** Whether the viewer is the share's owner (#1045): their page offers nothing to take, and the add refuses them. */
export function isOwnGameShare(share: { ownerId: string }, viewerId: string): boolean {
  return share.ownerId === viewerId
}

/** The games a Game share offers now (#1044): its games that are the owner's and not Archived, by name. Whole rows: the caller decides what of them goes out. */
export async function offeredGames(db: Db, share: { id: string, ownerId: string }): Promise<(typeof games.$inferSelect)[]> {
  const rows = await db
    .select({ game: games })
    .from(gameShareGames)
    .innerJoin(games, eq(games.id, gameShareGames.gameId))
    .where(and(eq(gameShareGames.shareId, share.id), ownedBy(share.ownerId), notArchived))
    .orderBy(asc(sql`lower(${games.name})`), asc(games.id))
  return rows.map(row => row.game)
}

/**
 * An offered game as the share's page shows it (#1044): what a Member may see of it (`poolGameFace`: no Game notes, no Tags), its picture's address
 * carrying the share's token, which lets the image route serve it to a Host who holds the token (`canSeeImage`).
 */
export function sharedGameFace(row: typeof games.$inferSelect, token: string): PoolGameFace {
  const face = poolGameFace(row)
  return face.imageUrl ? { ...face, imageUrl: `${face.imageUrl}?${GAME_SHARE_IMAGE_PARAM}=${token}` } : face
}

/**
 * The owners of the running Game share of `token` whose offered games name the image `key` (#1044), each with whether they have the Host permission now:
 * the facts `canSeeImage` asks for a picture on a share's page. Empty for a token that is no share's, an ended share and a key none of its games that are
 * not Archived names.
 */
export async function shareOwnersOfImage(db: Db, token: string, key: string): Promise<{ canHost: boolean }[]> {
  if (!isGameShareToken(token)) return []
  return await db
    .select({ canHost: users.canHost })
    .from(gameShares)
    .innerJoin(users, eq(users.id, gameShares.ownerId))
    .innerJoin(gameShareGames, eq(gameShareGames.shareId, gameShares.id))
    .innerJoin(games, eq(games.id, gameShareGames.gameId))
    .where(and(eq(gameShares.token, token), eq(games.imageKey, key), ownedBy(gameShares.ownerId), notArchived))
}
