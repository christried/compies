import { partiesKey } from '~/composables/board/useParties'
import type { Parties } from '~/utils/board/party-face'
import { DISPLAY_NAME_MAX } from '~~/shared/auth'
import { memberView } from './event-page'

// What a component test of a free-for-all Event needs (#1057, spec #1053): the Parties the Event page hands down, built from Members with a
// picture (CODING_STANDARDS § Tests), and the check that a render calls no Player a team. 0.29-6 (#1058) uses it for the finished Event's parts.

/** The longest Display name there is: 32 characters. */
export const LONG_NAME = 'Maximiliane Sonnenschein-Kuckuck'
if ([...LONG_NAME].length !== DISPLAY_NAME_MAX) throw new Error('LONG_NAME must be as long as DISPLAY_NAME_MAX')

/** Eight Display names, the third the longest allowed. */
export const EIGHT = ['Kiki', 'Bo', LONG_NAME, 'Dana', 'Emre', 'Fin', 'Gül', 'Hoa']

/** The User id of the Player on Seat `position` in `ffaParties`. */
export const playerId = (position: number) => `u-seat-${position}`

/**
 * A free-for-all Event's Parties: one Player per name, on Seats 1, 2, … in order; a `null` name leaves that Seat free. `viewer` is the position of
 * the viewer's own Seat, 0 for a viewer on the Stands.
 */
export function ffaParties(names: readonly (string | null)[], viewer = 0): Parties {
  return {
    format: 'ffa',
    teams: names.map((_, index) => ({ position: index + 1, name: null })),
    members: names.flatMap((name, index) => (name === null ? [] : [memberView({ id: playerId(index + 1), name, zone: 'team', team: index + 1 })])),
    viewerId: viewer > 0 ? playerId(viewer) : 'u-stands',
  }
}

/** The mount option that hands the Parties down, as the Event page does (`provideParties`). */
export const withParties = (parties: Parties) => withPartiesOf(() => parties)

/** The same for Parties that change while the component is mounted (#1120). */
export const withPartiesOf = (parties: () => Parties) => ({ provide: { [partiesKey as symbol]: parties } })

/** Words that call somebody a team or speak to one: „Team“ in any compound, „euer“, „eure“ and their forms. */
const TEAM_WORDING = /\S*Team\S*|\b[Ee]ue?re?[mnrs]?\b/g

/** Every piece of team wording in a text; empty for a free-for-all render as it should be. */
export function teamWording(text: string): string[] {
  return text.match(TEAM_WORDING) ?? []
}
