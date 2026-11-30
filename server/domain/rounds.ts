import { asRecord } from '../../shared/record'
import { isUuid } from './uuid'

// What the Host sends to set the next game (#228, #232): `{ gameId, vetoAllowed? }`, the id of a game in the library and whether the
// Parties may veto it (absent = no). Whether the game exists, and whether the Selection mode has Vetoes, is for the handler.

/** What a Player sends to ban a game (#666): `{ gameId }`, the id of a game on the wheel. Whether it is on the wheel is for the rule. */
export function parseBan(body: unknown): { ok: true, gameId: string } | { ok: false, error: 'invalid_value' } {
  const { gameId } = asRecord(body)
  return isUuid(gameId) ? { ok: true, gameId: gameId.toLowerCase() } : { ok: false, error: 'invalid_value' }
}

export function parseSetGame(body: unknown): { ok: true, gameId: string, vetoAllowed: boolean } | { ok: false, error: 'invalid_value' } {
  const { gameId, vetoAllowed = false } = asRecord(body)
  if (!isUuid(gameId) || typeof vetoAllowed !== 'boolean') return { ok: false, error: 'invalid_value' }
  return { ok: true, gameId: gameId.toLowerCase(), vetoAllowed }
}
