// The Pairing plan (GLOSSARY: Pairing plan, Pairing, Walkover; ADR 0022, #693; the rules in docs/design_handoff_compies/31-turnierbaum-und-liga.md): what
// every plan shares, whichever way it lays its Pairings out. Which Pairing the next Round plays, which Parties are still in, what a Result of a Pairing
// is, and why a Walkover or a changed winner is refused. The layout and the Standings are the plan's own: shared/bracket.ts and shared/league.ts (#694).
// Pure, so the server enforces the rules and the page shows the same facts. The Worker does not import this file.

import type { Phase } from './phase'
import type { ResultPlace } from './results'

/** A Tournament bracket as the settings hold it. */
export interface BracketPlan {
  kind: 'bracket'
  /** The match for third place. */
  thirdPlace: boolean
}

/** What a game of a League brings its Party: won, level („unentschieden“) or lost. */
export interface LeaguePoints { win: number, level: number, lost: number }

/** A League as the settings hold it (#694). */
export interface LeaguePlan { kind: 'league', points: LeaguePoints }

/** An Event's Pairing plan as its settings hold it (`EventSettings.pairingPlan`); an Event without one has every Party in every Round. */
export type PairingPlan = BracketPlan | LeaguePlan
export type PairingPlanKind = PairingPlan['kind']

/** The Pairing plans a Host can choose in the setup. */
export const PAIRING_PLANS = ['bracket', 'league'] as const satisfies readonly PairingPlanKind[]

/** What a Pairing of a Tournament bracket is played for (GLOSSARY: Knockout stage). */
export type KnockoutStage = 'quarter' | 'semi' | 'third' | 'final'

/** Where a side's Party comes from: the winner or the loser of an earlier Pairing. */
export interface PairingSource { pairing: number, as: 'winner' | 'loser' }

/** One of the two sides of a Pairing: its Party's team position and Seed, null while they are not known; `from` is null for a Party that starts here. */
export interface PairingSide {
  team: number | null
  seed: number | null
  from: PairingSource | null
}

/** A Pairing with what has happened in it so far. */
export interface Pairing {
  /** Its number in the plan's order, from 1 (`rounds.pairing`). */
  number: number
  /** What it is played for in a bracket; null in a League. */
  stage: KnockoutStage | null
  /** The Matchday it belongs to in a League, from 1; absent in a bracket. */
  matchday?: number
  sides: readonly [PairingSide, PairingSide]
  /** The Round that stands for it (one that was put back does not), null without one. */
  roundId: string | null
  /** The Party that won it, by its Round's Result or by a Walkover; null while it is undecided and when it ended level. */
  winner: number | null
  /** Whether its Result has both Parties on Place 1 („unentschieden“); absent in a bracket, which knows no such Result. */
  level?: boolean
  /** Whether the Host decided it without a game. */
  walkover: boolean
}

/** A Walkover as the Event stores it: the Pairing's number and the Party that goes on. */
export interface Walkover { pairing: number, winner: number }

/** The two Parties of a Pairing, or null while one of them is not known. */
export function partiesOf({ sides: [one, two] }: Pick<Pairing, 'sides'>): [number, number] | null {
  return one.team === null || two.team === null ? null : [one.team, two.team]
}

/** A Round as the Pairings need it: the Pairing it plays and, once it has its Result, the Party on Place 1, or that both are on it. */
export interface PlannedRound { id: string, pairing: number | null, putBackAt: unknown, winner: number | null, level?: boolean }

/** How a Pairing stands: by the Round that was not put back, else by its Walkover, else undecided. */
export function pairingOutcome(number: number, rounds: readonly PlannedRound[], walkovers: readonly Walkover[]): Pick<Pairing, 'roundId' | 'winner' | 'level' | 'walkover'> {
  const round = rounds.find(entry => entry.pairing === number && entry.putBackAt === null)
  const walkover = round ? undefined : walkovers.find(entry => entry.pairing === number)
  return { roundId: round?.id ?? null, winner: round?.winner ?? walkover?.winner ?? null, level: round?.level ?? false, walkover: walkover !== undefined }
}

/** Whether the Pairing has ended: it has its winner, or both were level. */
export function isDecided({ winner, level }: Pick<Pairing, 'winner' | 'level'>): boolean {
  return winner !== null || level === true
}

/** `waiting`: a Party is not known yet. `ready`: it can be played. `running`: its Round stands without a Result. `decided`: it has ended (isDecided). */
export type PairingState = 'waiting' | 'ready' | 'running' | 'decided'

export function pairingState(pairing: Pairing): PairingState {
  if (isDecided(pairing)) return 'decided'
  if (pairing.roundId !== null) return 'running'
  return partiesOf(pairing) === null ? 'waiting' : 'ready'
}

/** The Pairing the next Round plays, with its two Parties; or why there is none now: the Pairings left wait for a Result, or none is left. */
export type NextPairing = { number: number, parties: [number, number] } | 'pairing_waits' | 'game_count_reached'

/** Whether a game can still be found for the Pairing: it can be played, or its Round waits for a respin (`respinRoundId`). */
function wantsGame(pairing: Pairing, respinRoundId: string | null): boolean {
  return pairingState(pairing) === 'ready' || (respinRoundId !== null && pairing.roundId === respinRoundId)
}

/**
 * The Pairing the next Draw goes to: the one whose Round waits for a respin (`respinRoundId`), else the one a turn of Pick & Ban or its Waiting pick is
 * for (`held`), else the first in the plan's order that can be played. The Host does not choose it (ADR 0022).
 */
export function nextPairing(pairings: readonly Pairing[], respinRoundId: string | null = null, held: number | null = null): NextPairing {
  const next = pairings.find(pairing => respinRoundId !== null && pairing.roundId === respinRoundId)
    ?? pairings.find(pairing => pairing.number === held && wantsGame(pairing, respinRoundId))
    ?? pairings.find(pairing => pairingState(pairing) === 'ready')
  if (next) return { number: next.number, parties: partiesOf(next)! }
  return pairings.some(pairing => pairingState(pairing) === 'waiting') ? 'pairing_waits' : 'game_count_reached'
}

/** The Parties that still have a Pairing to play, ascending: the ones a later Session start asks for (the first one asks all). */
export function partiesLeft(pairings: readonly Pairing[]): number[] {
  const teams = pairings.filter(pairing => !isDecided(pairing)).flatMap(({ sides }) => sides.flatMap(({ team }) => (team === null ? [] : [team])))
  return [...new Set(teams)].sort((a, b) => a - b)
}

/** Whether a pick made for the Pairing `number` by these Parties still waits for it: a game can be found for it, and they all play in it. */
export function pickHolds(pairings: readonly Pairing[], respinRoundId: string | null, number: number, by: readonly number[]): boolean {
  const pairing = pairings.find(entry => entry.number === number)
  return pairing !== undefined && wantsGame(pairing, respinRoundId) && by.every(team => partiesOf(pairing)?.includes(team))
}

/** The Pairings the winner or the loser of this one goes on to. */
export function leadsTo(pairings: readonly Pairing[], number: number): number[] {
  return pairings.filter(({ sides }) => sides.some(({ from }) => from?.pairing === number)).map(pairing => pairing.number)
}

/**
 * Whether a Pairing this one leads to has begun: its Round stands, or a Walkover has decided it. From then on this one's winner stays
 * (`pairing_begun`), since another Party would have to be taken out of a game. A Round that waits for a respin (`respinRoundId`) holds no game, so it
 * does not count: it goes with the change, as a running turn does (`releasePairings` on the server).
 */
export function winnerFixed(pairings: readonly Pairing[], number: number, respinRoundId: string | null = null): boolean {
  const later = leadsTo(pairings, number)
  return pairings.some(({ number: other, roundId, walkover }) => later.includes(other) && (walkover || (roundId !== null && roundId !== respinRoundId)))
}

/**
 * Whether the Places are a Result of the Pairing: its two Parties and nobody else, one on Place 1 and one on Place 2, or in a League (`mayBeLevel`) both on
 * Place 1. A bracket knows no Shared place.
 */
export function pairingResultValid(places: readonly Pick<ResultPlace, 'team' | 'place'>[], parties: readonly number[], mayBeLevel = false): boolean {
  if (places.length !== 2 || !parties.every(team => places.some(entry => entry.team === team))) return false
  return [1, 2].every(place => places.some(entry => entry.place === place)) || (mayBeLevel && places.every(entry => entry.place === 1))
}

/** Why a Walkover is refused now, in the order they are checked. */
export type WalkoverRejection = 'not_host' | 'wrong_phase' | 'pairing_not_found' | 'pairing_waits' | 'invalid_value' | 'pairing_begun'

export interface WalkoverInput {
  isHost: boolean
  phase: Phase
  /** The Event's Pairings; empty without a Pairing plan. */
  pairings: readonly Pairing[]
  number: number
  /** The Party that goes on; null takes the Walkover back. */
  winner: number | null
  /** The Round that waits for a respin, if any: it holds no game, so the Walkover takes it along. */
  respinRoundId?: string | null
}

/**
 * The reason the Host cannot give a Walkover, give it to the other Party or take it back now, or null: the Host asks, the Event runs (a Session need
 * not), the Pairing's two Parties are known, the winner is one of them, it has no Round with a game (that one is put back or gets its Result) and no
 * Pairing it leads to has begun.
 */
export function walkoverRejection({ isHost, phase, pairings, number, winner, respinRoundId = null }: WalkoverInput): WalkoverRejection | null {
  if (!isHost) return 'not_host'
  if (phase !== 'running') return 'wrong_phase'
  const pairing = pairings.find(entry => entry.number === number)
  if (!pairing) return 'pairing_not_found'
  const parties = partiesOf(pairing)
  if (parties === null) return 'pairing_waits'
  if (winner !== null && !parties.includes(winner)) return 'invalid_value'
  if (pairing.roundId !== null && pairing.roundId !== respinRoundId) return 'pairing_begun'
  return winnerFixed(pairings, number, respinRoundId) ? 'pairing_begun' : null
}
