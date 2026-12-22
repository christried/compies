import { bracketPairings, standingsAndEndOfBracket } from '../../shared/bracket'
import { standingsAndEnd, type EndFacts } from '../../shared/finish'
import { leaguePairings, leaguePlacePoints, standingsAndEndOfLeague } from '../../shared/league'
import type { Pairing, Walkover } from '../../shared/pairing-plan'
import { pointsForPlace, winnersOf, type ResultPlace, type Standing } from '../../shared/results'
import type { EventSettings } from '../../shared/settings'

// The Pairings and the Standings of an Event from its row and its Rounds (#693, #694, ADR 0022): the one place that chooses between an ordinary Event's
// Standings (the Points table over every Result), a bracket's and a League's. The Event state and the Archive both compose them here.

/** The columns the Pairings are worked out from besides the settings. */
export interface PairingRow { seeding: number[] | null, walkovers: Walkover[] | null }

/** A Round as the Pairings need it: `places` are its Result's, null while it has none. */
export interface PairingRound { id: string, pairing: number | null, putBackAt: Date | null, places: readonly Pick<ResultPlace, 'team' | 'place'>[] | null }

/** The Event's Pairings with everything known now; null for an Event without a Pairing plan. */
export function pairingsOf(row: PairingRow, settings: Pick<EventSettings, 'pairingPlan' | 'teamCount'> | null, rounds: readonly PairingRound[]): Pairing[] | null {
  if (!settings?.pairingPlan) return null
  const facts = {
    teamCount: settings.teamCount,
    seeding: row.seeding,
    walkovers: row.walkovers ?? [],
    rounds: rounds.map(({ id, pairing, putBackAt, places }) => {
      const first = places ? winnersOf(places) : []
      // Only a League's Result can have both Parties on Place 1.
      return { id, pairing, putBackAt, winner: first.length === 1 ? first[0]! : null, level: first.length > 1 }
    }),
  }
  return settings.pairingPlan.kind === 'league' ? leaguePairings(facts) : bracketPairings({ ...facts, thirdPlace: settings.pairingPlan.thirdPlace })
}

/** The Standings and the end: a Pairing plan's from its Pairings, every other Event's from the Places of its Rounds with a Result (`groups`). */
export function standingOf(settings: EventSettings, pairings: readonly Pairing[] | null, groups: readonly (readonly Pick<ResultPlace, 'team' | 'place'>[])[]): { standings: Standing[], end: EndFacts } {
  if (!pairings) return standingsAndEnd(groups, settings)
  const { pairingPlan, teamCount } = settings
  return pairingPlan?.kind === 'league' ? standingsAndEndOfLeague(pairings, teamCount, pairingPlan.points) : standingsAndEndOfBracket(pairings, teamCount)
}

/** The points a Place earned in a Result of the Event, whose Places are `places`: by the Points table, in a League by its plan's points (#694). */
export function placePointsOf({ pairingPlan, pointsTable }: Pick<EventSettings, 'pairingPlan' | 'pointsTable'>, place: number, places: readonly Pick<ResultPlace, 'place'>[]): number {
  return pairingPlan?.kind === 'league' ? leaguePlacePoints(place, places, pairingPlan.points) : pointsForPlace(place, pointsTable)
}
