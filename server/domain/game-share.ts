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
