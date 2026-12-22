import type { InjectionKey } from 'vue'
import { pairingOfRound, titleParts } from '~/utils/pairings/pairing-view'
import { partiesOf } from '~~/shared/pairing-plan'
import type { PairingPlanView, PairingView } from '~~/shared/stage'

// The Event page's Pairing plan, handed down like its Parties (`useParties`): the blocks that say who plays now (the open Rounds, the wheel, the Veto window,
// Pick & Ban), the Standings and the Spielverlauf ask here instead of each taking the plan as a prop. Where nothing was provided there is no plan.

export const pairingPlanKey: InjectionKey<() => PairingPlanView | null> = Symbol('pairingPlan')

/** The Event page's one call: makes the read's plan available to everything below it. */
export function providePairingPlan(plan: () => PairingPlanView | null): void {
  provide(pairingPlanKey, plan)
}

/** A Pairing's name: „Finale“, or with its number among the Pairings of its stage „Halbfinale 2“. */
export function usePairingTitle() {
  const { t } = useI18n()
  return (pairing: Pick<PairingView, 'number' | 'stage'>, pairings: readonly PairingView[]): string => {
    const { stage, index } = titleParts(pairing, pairings)
    const name = t(`bracket.stage.${stage}`)
    return index === null ? name : t('pairing.nth', { stage: name, n: index })
  }
}

export function usePairingPlan() {
  const provided = inject(pairingPlanKey, null)
  const titleOf = usePairingTitle()
  const plan = computed(() => provided?.() ?? null)
  return {
    plan,
    /** The Standings count games won instead of points (a bracket). */
    countsWins: computed(() => plan.value?.kind === 'bracket'),
    pairingOf: (roundId: string): PairingView | null => pairingOfRound(plan.value, roundId),
    titleOf: (pairing: PairingView): string => titleOf(pairing, plan.value?.pairings ?? []),
    /** The two Parties a draw or a turn is about; null without a plan: then it is about every Party. */
    partiesOf: (pairing: PairingView | null): [number, number] | null => (pairing ? partiesOf(pairing) : null),
  }
}
