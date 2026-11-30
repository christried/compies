import type { InjectionKey } from 'vue'
import { partyFace, type Parties, type PartyFace } from '~/utils/board/party-face'
import type { BoardTeam } from '~~/shared/event'
import { isFfa } from '~~/shared/settings'

// The Event page's Parties, handed down (#1057, spec #1053 § A Party's face): the page knows the Format, the Members and who looks, and every
// component that names a Party asks `useParties` for its face instead of building a name of its own. The pair is `provide` and `inject`, as
// `provideImmediateCue` and its reader are, so the components keep their `teams` prop and their place in the tree.

export const partiesKey: InjectionKey<() => Parties> = Symbol('parties')

/** The Event page's one call: makes what the Party face reads (`partiesOf` of the Event read) available to everything below it. */
export function provideParties(parties: () => Parties): void {
  provide(partiesKey, parties)
}

/**
 * How the component's Parties are shown. Under the Event page it is the page's Format; where nothing was provided (a component on its own, a
 * test of the Teams Format) the Parties are the teams of `teams`, by their Team names, as before free-for-all existed.
 */
export function useParties(teams: () => readonly BoardTeam[]) {
  const { t } = useI18n()
  const provided = inject(partiesKey, null)
  const parties = computed((): Parties => provided?.() ?? { format: 'teams', teams: teams(), members: [], viewerId: null })
  const faceOf = (position: number): PartyFace => partyFace(position, parties.value, t)
  return {
    /** What the Party face reads, for a pure model that names Parties itself (the Award ceremony's `ceremonyModel`). */
    parties,
    /** Every Player is their own Party: the texts take their free-for-all form. */
    ffa: computed(() => isFfa(parties.value)),
    faceOf,
    nameOf: (position: number): string => faceOf(position).name,
  }
}
