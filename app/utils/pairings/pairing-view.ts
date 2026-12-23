import { isDecided, type KnockoutStage, type Pairing, type PairingSide, type PairingSource } from '~~/shared/pairing-plan'
import type { EventView } from '~~/shared/event'
import type { PairingPlanView, PairingView } from '~~/shared/stage'

// How the page shows the Pairings of a plan (#693, GLOSSARY: Pairing plan, Pairing, Bye, Walkover), whichever plan it is: the bracket's tree and the
// League's Matchdays (#694) draw the same cards. Which Pairing is next and who is in it are the read's facts (shared/pairing-plan.ts); nothing here decides them. Pure.

/** The Pairing a Round stands for, or null: the Event has no plan, or the Round is none of its Pairings'. */
export function pairingOfRound(plan: PairingPlanView | null | undefined, roundId: string): PairingView | null {
  return plan?.pairings.find(pairing => pairing.roundId === roundId) ?? null
}

/** What marks a Pairing's card: `running`, its game is played or drawn; `next`, the next Draw is for it, also after a Veto took its game. */
export function pairingMark(plan: PairingPlanView, pairing: PairingView): 'running' | 'next' | null {
  if (plan.next === pairing.number) return 'next'
  return pairing.state === 'running' ? 'running' : null
}

/**
 * The Pairing the stage is about while a game is found: the one whose game is being drawn (its Round is not among the open ones yet), else the next one.
 * Null while the Pairings left wait for a Result, and without a plan.
 */
export function pairingOnStage(plan: PairingPlanView | null | undefined, open: readonly { id: string }[]): PairingView | null {
  if (!plan) return null
  const drawn = plan.pairings.find(pairing => pairingMark(plan, pairing) === 'running' && !open.some(round => round.id === pairing.roundId))
  return drawn ?? plan.pairings.find(pairing => pairing.number === plan.next) ?? null
}

/**
 * The Pairing a League's stage names on top of everything (#694): the next one, while no game is being drawn or played. The Standings rise above the wheel and the
 * Matchdays with every Result, so without it the next Pairing would stand below a table of eight. The wheel and Pick & Ban do not name it a second time.
 */
export function leagueUpNext({ pairingPlan, rounds }: { pairingPlan?: PairingPlanView | null, rounds?: readonly { id: string }[] }): PairingView | null {
  if (pairingPlan?.kind !== 'league' || (rounds?.length ?? 0) > 0) return null
  const pairing = pairingOnStage(pairingPlan, [])
  return pairing?.number === pairingPlan.next ? pairing : null
}

/**
 * The Pairing of the draw whose Veto window the stage shows, which stays until the next draw: the one whose game is being drawn or fell to a Veto (its Round is
 * undecided and not among the open ones), else the one whose open Round, or whose Result, has the drawn game. A game comes up once in an Event.
 */
export function pairingOfDraw({ pairingPlan, vetoes, rounds, results }: Pick<EventView, 'pairingPlan' | 'vetoes' | 'rounds' | 'results'>): PairingView | null {
  if (!pairingPlan || !vetoes?.draw) return null
  const found = pairingPlan.pairings.find(pairing => pairing.roundId !== null && !isDecided(pairing) && !rounds.some(round => round.id === pairing.roundId))
  if (found) return found
  const game = vetoes.draw.game?.id
  const round = rounds.findLast(entry => entry.game.id === game)?.id ?? results.findLast(entry => entry.game.id === game)?.roundId
  return round === undefined ? null : pairingOfRound(pairingPlan, round)
}

/** What a Pairing is called: its stage, in a League its Matchday (#694), and its place among the Pairings of that stage or day (from 1), null when it is the only one. */
export function titleParts(pairing: TitledPairing, pairings: readonly TitledPairing[]): { stage: KnockoutStage | null, matchday: number | null, index: number | null } {
  const same = pairings.filter(entry => entry.stage === pairing.stage && entry.matchday === pairing.matchday)
  return { stage: pairing.stage, matchday: pairing.matchday ?? null, index: same.length === 1 ? null : same.findIndex(entry => entry.number === pairing.number) + 1 }
}
export type TitledPairing = Pick<Pairing, 'number' | 'stage' | 'matchday'>

/** What a side of a Pairing shows: its Party (with the Bye it starts with), who it waits for, or an empty place before the draw. */
export type SideLabel
  = | { kind: 'party', team: number, bye: boolean }
    | { kind: 'from', as: PairingSource['as'], pairing: PairingView }
    | { kind: 'open', bye: boolean }

export function sideLabel(pairing: PairingView, side: PairingSide, pairings: readonly PairingView[]): SideLabel {
  // A Party that starts later than the plan's first stage had a Bye before it.
  const bye = side.from === null && pairing.stage !== pairings[0]!.stage
  if (side.team !== null) return { kind: 'party', team: side.team, bye }
  return side.from === null ? { kind: 'open', bye } : { kind: 'from', as: side.from.as, pairing: pairings.find(entry => entry.number === side.from!.pairing)! }
}

const MARK_ORDER = { running: 0, next: 1 } as const

/** Pairings by news: the running one leads, then the next one, the others that are open and the decided ones. */
export function byNews(plan: PairingPlanView, pairings: readonly PairingView[]): PairingView[] {
  const rank = (pairing: PairingView) => {
    const mark = pairingMark(plan, pairing)
    return mark ? MARK_ORDER[mark] : isDecided(pairing) ? 3 : 2
  }
  return [...pairings].sort((a, b) => rank(a) - rank(b) || a.number - b.number)
}
