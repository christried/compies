import { isDecided } from '~~/shared/pairing-plan'
import type { PairingPlanView, PairingView } from '~~/shared/stage'
import { byNews, pairingMark } from './pairing-view'

// The Matchdays of a League as the stage lists them (#694, GLOSSARY: Matchday; 31-turnierbaum-und-liga.md § The screens of the Liga). Pure.

/** A Matchday on the page: `now`, its Pairing runs or is the next one; `later`, it is still to come; `played`, all its Pairings are decided. */
export interface MatchdayView {
  matchday: number
  state: 'now' | 'later' | 'played'
  pairings: PairingView[]
  /** How many of its Pairings are decided. */
  decided: number
  /** The Party with the day off; null with an even number of Parties and before the draw. */
  off: number | null
}

/**
 * The Matchdays in the order the page needs them: those that are on, then the ones to come, then the played ones, the latest first, so the next Pairing is on top. With
 * nothing left to play they stand in the plan's own order.
 */
export function matchdaysByNews(plan: PairingPlanView): MatchdayView[] {
  const days = [...new Set(plan.pairings.map(pairing => pairing.matchday ?? 0))].map((matchday): MatchdayView => {
    const pairings = plan.pairings.filter(pairing => pairing.matchday === matchday)
    const decided = pairings.filter(isDecided).length
    const state = pairings.some(pairing => pairingMark(plan, pairing) !== null) ? 'now' : decided === pairings.length ? 'played' : 'later'
    return { matchday, state, pairings: byNews(plan, pairings), decided, off: plan.league?.daysOff[matchday - 1] ?? null }
  })
  const played = days.filter(day => day.state === 'played')
  if (played.length === days.length) return days
  return [...days.filter(day => day.state === 'now'), ...days.filter(day => day.state === 'later'), ...played.reverse()]
}
