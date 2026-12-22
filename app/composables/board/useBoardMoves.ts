import { apiFailure, type ReasonScreen } from '~/utils/common/api-error'
import type { Place } from '~~/shared/board'

// A move on the Game board as the person who makes it sees it (#160): the avatar is in its new place at once and
// stays there until the server has answered and the Event is refetched. A refusal sends it back (the board glides
// it home with the spring, `bounced` says whose way it is) and a toast says why; of two Players racing for the last
// place the slower one learns by name who was faster. Moves of one Event queue up on the server, so each is sent at
// once and the answers are handled in the order they come. The request goes through useEventMutation (`send`), which
// refetches before it returns, so the drawn place is dropped only after the server's place has arrived.
// The Host's swap on a taken free-for-all Seat (#1120) is one move of two people: both are drawn at once, and both go home when it is refused.

/** Who stands where and what the places are called, for the lost-race toast, and the screen a refusal is worded for. */
export interface BoardPeople {
  nameOf: (userId: string) => string
  /** A team's place by its name, a free-for-all Seat by its label („Slot Rot“, `placeNameAt`). */
  teamName: (position: number) => string
  /** The screen of the Event's Format (`formatScreen`): free-for-all words its refusals for Seats (#1056). */
  screen?: () => ReasonScreen | undefined
}

/** The Player on the Seat somebody is put onto (#1120), and where that somebody stood: what the Host saw, which the server checks. */
export interface SeatSwap { from: Place, other: string }

export function useBoardMoves(slug: Readonly<Ref<string>>, refresh: () => Promise<unknown>, people: BoardPeople) {
  const { t } = useI18n()
  const { send } = useEventMutation(slug, refresh)

  /** Moves on their way to the server, by Member: drawn at once, dropped when the server has answered. */
  const pending = ref<Record<string, Place>>({})
  /** The Members whose move was refused and who are on their way home (not reactive: the board reads and clears it when it animates). */
  const bounced = new Set<string>()

  function dropPending(userIds: readonly string[]) {
    pending.value = Object.fromEntries(Object.entries(pending.value).filter(([key]) => !userIds.includes(key)))
  }

  async function move(userId: string, to: Place, swap: SeatSwap | null = null): Promise<boolean> {
    const moving = swap ? [userId, swap.other] : [userId]
    pending.value = { ...pending.value, [userId]: to, ...(swap && { [swap.other]: swap.from }) }
    const taken = await send('POST', 'move', {
      body: { userId, to, ...(swap && { from: swap.from, swapWith: swap.other }) },
      screen: people.screen?.(),
      refused: () => {
        for (const id of moving) bounced.add(id)
        dropPending(moving)
      },
      refusalText: failure => lostRaceText(failure, to),
    })
    // `send` has refetched by now, so the server's place replaces the drawn one without a flicker back to the old one.
    dropPending(moving)
    return taken
  }

  /** The toast for the lost race, which names the winner; every other refusal keeps its shared copy. */
  function lostRaceText(failure: unknown, to: Place): string | undefined {
    const { code, data } = apiFailure(failure)
    const winnerId = data?.winnerId
    if (code === 'team_full' && to.zone === 'team' && typeof winnerId === 'string') {
      const key = people.screen?.() === 'ffa' ? 'board.reason.lostSeat' : 'board.reason.lostRace'
      return t(key, { name: people.nameOf(winnerId), team: people.teamName(to.team) })
    }
    return undefined
  }

  return { pending, bounced, move }
}
