import type { EventView } from '~~/shared/event'
import { freePlaces } from '~~/shared/pick-ban'

// How many games an Event under Pick & Ban plays, and how many of their places are free, for every block that says so (#1069). Pure.

type PlacesView = Pick<EventView, 'pairingPlan' | 'end' | 'settings' | 'pickBan'>

/** The Game count. Under a Pairing plan (#693) the Rounds there are to play: a Walkover takes one away. */
export function gamesToPlay({ pairingPlan, end, settings }: PlacesView): number {
  return (pairingPlan ? end?.gameCount : settings?.gameCount) ?? 0
}

/**
 * The places without a game. Under a Pairing plan the read's `places` are those of the next turn, which is for one Pairing: one or none; the Pairings after it have
 * theirs too.
 */
export function placesFree(view: PlacesView): number {
  const { started, waiting, places } = view.pickBan!
  return view.pairingPlan ? freePlaces({ gameCount: gamesToPlay(view), roundsStarted: started, waiting: waiting.length }) : places
}
