import { and, asc, count, eq } from 'drizzle-orm'
import { getRequestURL, type H3Event } from 'h3'
import { gameSharePath, type GameShareSummary } from '../../shared/game-share'
import { gameShareGames, gameShares, games } from '../db/schema'
import type { Db } from './db'
import { notArchived } from './library'

// Shared parts of the Game share routes (#715, spec #1042, GLOSSARY: Game share).

/** A Game share's link, absolute on the origin of the request, as the Invite link is (`inviteUrl`). */
export function gameShareUrl(event: H3Event, token: string): string {
  return `${getRequestURL(event).origin}${gameSharePath(token)}`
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
  return rows.map(row => ({ id: row.id, token: row.token, url: gameShareUrl(event, row.token), count: row.count, createdAt: row.createdAt.toISOString() }))
}
