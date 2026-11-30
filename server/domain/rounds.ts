import { PICK_BAN_KINDS, type PickBanKind } from '../../shared/pick-ban'
import { asRecord } from '../../shared/record'
import { isUuid } from './uuid'

// What the Host sends to set the next game (#228, #232): `{ gameId, vetoAllowed? }`, the id of a game in the library and whether the
// Parties may veto it (absent = no). Whether the game exists, and whether the Selection mode has Vetoes, is for the handler.

/**
 * What a Player sends to ban a game (#666) or to pick the next one (#665): `{ gameId }`. Whether the game is on the wheel, or left in the Game
 * pool, is for the rule.
 */
export function parseGameChoice(body: unknown): { ok: true, gameId: string } | { ok: false, error: 'invalid_value' } {
  const { gameId } = asRecord(body)
  return isUuid(gameId) ? { ok: true, gameId: gameId.toLowerCase() } : { ok: false, error: 'invalid_value' }
}

/** What the Host sends to start a turn of Pick & Ban (#1068): `{ kind }`, a Ban turn or a Pick turn. Whether it can start is for the rule. */
export function parseTurnStart(body: unknown): { ok: true, kind: PickBanKind } | { ok: false, error: 'invalid_value' } {
  const { kind } = asRecord(body)
  const known = PICK_BAN_KINDS.find(value => value === kind)
  return known ? { ok: true, kind: known } : { ok: false, error: 'invalid_value' }
}

export function parseSetGame(body: unknown): { ok: true, gameId: string, vetoAllowed: boolean } | { ok: false, error: 'invalid_value' } {
  const { gameId, vetoAllowed = false } = asRecord(body)
  if (!isUuid(gameId) || typeof vetoAllowed !== 'boolean') return { ok: false, error: 'invalid_value' }
  return { ok: true, gameId: gameId.toLowerCase(), vetoAllowed }
}
