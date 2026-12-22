import type { SeenSeat } from '../../shared/board'
import { asRecord, isRecord } from '../../shared/record'
import { TEAM_COUNT_MAX } from '../../shared/settings'

// Whom the Host saw on the positions a request names (#1120): `{ seen: [{ team, userId }] }`, `userId` null for a free Seat. The parser checks the
// shape only; whether the board is still that one is seatsChanged's (shared/board.ts).

/** The Seats of the body, null when it says nothing about them (a page from before 0.38), or `invalid` when it says it wrongly. */
export function parseSeenSeats(body: unknown): SeenSeat[] | null | 'invalid' {
  const { seen } = asRecord(body)
  if (seen === undefined) return null
  if (!Array.isArray(seen) || seen.length > TEAM_COUNT_MAX) return 'invalid'
  const parsed: SeenSeat[] = []
  for (const entry of seen) {
    if (!isRecord(entry)) return 'invalid'
    const { team, userId } = entry
    if (typeof team !== 'number' || !Number.isInteger(team) || (userId !== null && typeof userId !== 'string')) return 'invalid'
    parsed.push({ team, userId })
  }
  return parsed
}
