import type { Parties } from '~/utils/board/party-face'
import { seatsNow, type SeenSeat } from '~~/shared/board'
import { isFfa } from '~~/shared/settings'

/**
 * Whom the Host saw on each position of a free-for-all Event (#1120), for a form that stays open and names Parties by position: a swap from another tab
 * puts another Player on a position, so the save sends these along and the server refuses with `seat_changed` when they sit elsewhere by now. Kept as they
 * were at `look()`, not as they are: the names in an open form follow the board at once, and what the Host entered beside them does not.
 */
export function useSeenSeats(parties: () => Parties) {
  const now = () => (isFfa(parties()) ? seatsNow(parties().members, parties().teams.length) : undefined)
  let seen = now()
  return {
    /** The Seats as the Host saw them; undefined in Teams, where a Party is its team. */
    seen: (): SeenSeat[] | undefined => seen,
    /** Takes the board of now as seen, at the opening and after a save that was refused; whether it differs from the one before. */
    look(): boolean {
      const before = seen
      seen = now()
      return JSON.stringify(before) !== JSON.stringify(seen)
    },
  }
}
