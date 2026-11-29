import type { games } from '../db/schema'
import { GAME_SHARE_GAMES_MAX } from '../../shared/game-share'
import { asRecord } from '../../shared/record'
import { isUuid } from './uuid'

// The request that makes a Game share (#715): `{ gameIds }`, the games picked. Whether they are the Host's own and not Archived is for the handler.

/** The `gameIds` of the request: 1 to GAME_SHARE_GAMES_MAX uuids, none twice (in any case), lowercased. */
export function parseGameShareInput(raw: unknown): { ok: true, gameIds: string[] } | { ok: false, error: 'invalid_share_games' } {
  const ids = asRecord(raw).gameIds
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > GAME_SHARE_GAMES_MAX) return { ok: false, error: 'invalid_share_games' }
  if (!ids.every((id): id is string => isUuid(id))) return { ok: false, error: 'invalid_share_games' }
  const gameIds = ids.map(id => id.toLowerCase())
  if (new Set(gameIds).size !== gameIds.length) return { ok: false, error: 'invalid_share_games' }
  return { ok: true, gameIds }
}

/**
 * The new game a receiver gets from a Game share (#1044, spec #1042 stories 30 to 33): the name, the image key (the file is shared, ADR 0018), the Clip with
 * its start and length, the players, the Suitabilities, the Price as stored with the day it was checked, and the Store link, made from the game as it is
 * now. No Game notes, no archive mark, no id or times of the original: the copy keeps no reference to it. Its Tags are the route's (the automatic one only).
 */
export function copyOfGame(game: typeof games.$inferSelect, receiverId: string): typeof games.$inferInsert {
  return {
    name: game.name,
    imageKey: game.imageKey,
    youtubeId: game.youtubeId,
    clipStart: game.clipStart,
    clipLength: game.clipLength,
    playersMin: game.playersMin,
    playersMax: game.playersMax,
    suitabilities: [...game.suitabilities],
    priceCents: game.priceCents,
    priceSource: game.priceSource,
    priceCheckedAt: game.priceCheckedAt,
    storeUrl: game.storeUrl,
    createdBy: receiverId,
  }
}
