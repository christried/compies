import { bracketPairings, standingsAndEndOfBracket } from '../../shared/bracket'
import { standingsAndEnd, type EndFacts } from '../../shared/finish'
import type { Pairing, Walkover } from '../../shared/pairing-plan'
import { winnersOf, type ResultPlace, type Standing } from '../../shared/results'
import type { EventSettings } from '../../shared/settings'

// The Pairings and the Standings of an Event from its row and its Rounds (#693, ADR 0022): the one place that chooses between an ordinary Event's
// Standings (the Points table over every Result) and a Pairing plan's. The Event state and the Archive both compose them here.

/** The columns the Pairings are worked out from besides the settings. */
export interface PairingRow { seeding: number[] | null, walkovers: Walkover[] | null }

/** A Round as the Pairings need it: `places` are its Result's, null while it has none. */
export interface PairingRound { id: string, pairing: number | null, putBackAt: Date | null, places: readonly Pick<ResultPlace, 'team' | 'place'>[] | null }

/** The Event's Pairings with everything known now; null for an Event without a Pairing plan. */
export function pairingsOf(row: PairingRow, settings: Pick<EventSettings, 'pairingPlan' | 'teamCount'> | null, rounds: readonly PairingRound[]): Pairing[] | null {
  if (!settings?.pairingPlan) return null
  return bracketPairings({
    teamCount: settings.teamCount,
    thirdPlace: settings.pairingPlan.thirdPlace,
    seeding: row.seeding,
    walkovers: row.walkovers ?? [],
    rounds: rounds.map(({ id, pairing, putBackAt, places }) => ({ id, pairing, putBackAt, winner: places ? (winnersOf(places)[0] ?? null) : null })),
  })
}

/** The Standings and the end: a Pairing plan's from its Pairings, every other Event's from the Places of its Rounds with a Result (`groups`). */
export function standingOf(settings: EventSettings, pairings: readonly Pairing[] | null, groups: readonly (readonly Pick<ResultPlace, 'team' | 'place'>[])[]): { standings: Standing[], end: EndFacts } {
  return pairings ? standingsAndEndOfBracket(pairings, settings.teamCount) : standingsAndEnd(groups, settings)
}
