// The Event's Rounds (GLOSSARY: Round, Game pool, Game count; spec #218 § Rounds, #228). Pure, so the server enforces the
// rules and the client shows the same facts: which games are left in the Game pool, which Rounds are open, how many have
// started (the Game count's floor) and why the Host cannot set the next game now. The Worker does not import this file.
// The spin (#229) and the Veto window (#231) are more arms of a Round's draws.

import type { Seats } from './board'
import { windowOpen } from './draw-timeline'
import type { Instant } from './instant'
import type { NextPairing } from './pairing-plan'
import { runningOf, teamsRejection, type SessionTimes, type TeamsRejection } from './session-state'
import type { Phase } from './phase'
import { hasWheel, knowsVetoes, type EventSettings } from './settings'

/** Where a draw's game came from: the Game pool, or the library beyond it. A library game never joins a pool (spec #218 § Rounds). */
export const DRAW_SOURCES = ['pool', 'library'] as const
export type DrawSource = (typeof DRAW_SOURCES)[number]

/**
 * How a game was determined: the wheel spun it, the Host set it, or the Trailing Party picked it (`pick`, Loser's Pick, #665; the value is in
 * the enum since migration 0051). A pick is timed like a set (shared/draw-timeline.ts `stopsAtCommit`).
 */
export const DRAW_KINDS = ['spin', 'set', 'pick'] as const
export type DrawKind = (typeof DRAW_KINDS)[number]

/** How a draw ended: its game was vetoed, or it was set. A draw has none until it settles. */
export const DRAW_OUTCOMES = ['vetoed', 'set'] as const
export type DrawOutcome = (typeof DRAW_OUTCOMES)[number]

/** The sides of the coin (`coin_tossed` has the same two). */
export const COIN_SIDES = ['heads', 'tails'] as const

/** What the rules need of a Round: its id and the two instants that decide its state. */
export interface RoundFacts {
  id: string
  /** When its game was set; null while it is being drawn. */
  setAt: Instant | null
  /** When the Host put it back; null while it stands. A put-back Round is gone. */
  putBackAt: Instant | null
  /** When its Result was entered (#273); null until then. A Round with a Result is still set, and still counts as started. */
  resultAt: Instant | null
}

/** What the rules need of a draw: its Round, its game, where the game came from and how it ended (null while open). */
export interface DrawFacts {
  roundId: string
  gameId: string
  source: DrawSource
  outcome: DrawOutcome | null
}

/** `drawn`: a game is being drawn. `set`: its game is set, „wird gespielt“, with or without a Result (a Round with a Result is still `set`). A put-back Round has no state: it is gone. */
export type RoundState = 'drawn' | 'set'

export function roundState(round: Pick<RoundFacts, 'setAt'>): RoundState {
  return round.setAt === null ? 'drawn' : 'set'
}

/** Whether the Round stands: the Host has not put it back. */
function stands<R extends Pick<RoundFacts, 'putBackAt'>>(round: R): boolean {
  return round.putBackAt === null
}

/**
 * Whether a game is being drawn in the Round: it stands, has no game, and one of its draws is open (not settled yet: the wheel
 * spins, or its Veto window runs). Setting or spinning is refused meanwhile (`round_being_drawn`).
 */
export function isBeingDrawn(round: Pick<RoundFacts, 'id' | 'setAt' | 'putBackAt'>, draws: readonly Pick<DrawFacts, 'roundId' | 'outcome'>[]): boolean {
  return stands(round) && round.setAt === null && draws.some(draw => draw.roundId === round.id && draw.outcome === null)
}

/**
 * Whether the Round waits for a respin (#231, spec #218 § Vetoes): it stands, has no game, and all its draws are settled
 * `vetoed`. The next spin or set goes into this Round instead of starting one, and it counts once toward the Game count.
 */
export function waitsForRespin(round: Pick<RoundFacts, 'id' | 'setAt' | 'putBackAt'>, draws: readonly Pick<DrawFacts, 'roundId' | 'outcome'>[]): boolean {
  if (!stands(round) || round.setAt !== null) return false
  const own = draws.filter(draw => draw.roundId === round.id)
  return own.length > 0 && own.every(draw => draw.outcome === 'vetoed')
}

/** Whether the Round is open (waits for its result): its game is set, it was not put back and no Result has been entered yet (#273). */
export function isOpen(round: Pick<RoundFacts, 'setAt' | 'putBackAt' | 'resultAt'>): boolean {
  return stands(round) && roundState(round) === 'set' && round.resultAt === null
}

/**
 * Whether the Round waits for its Result (#953): it stands and has none yet, whether its game is being drawn (a Veto window included), waits
 * for a respin or is set. An early Finish waits for it (finishRejection's `round_waiting`).
 */
export function waitsForResult(round: Pick<RoundFacts, 'putBackAt' | 'resultAt'>): boolean {
  return stands(round) && round.resultAt === null
}

/** How many Rounds have started: every Round the Host has not put back, being drawn or set. The Game count never drops below it. */
export function roundsStarted(rounds: readonly Pick<RoundFacts, 'putBackAt'>[]): number {
  return rounds.filter(stands).length
}

/**
 * Whether a game has been drawn or set in this Event (review 0.7, F14): it has a draw in a Round that was not put back, whether
 * that draw is open, played, vetoed or waits for a respin. Only one thing frees a game: the Host putting back the Round it was
 * set in. A vetoed game never comes back, also when its Round was put back after a later set. Setting a taken game is refused
 * (`game_already_drawn`), and a taken game is not left on the wheel.
 */
export function gameTaken(gameId: string, draws: readonly DrawFacts[], rounds: readonly RoundFacts[]): boolean {
  const putBack = new Set(rounds.filter(round => !stands(round)).map(round => round.id))
  return draws.some(draw => draw.gameId === gameId && !(putBack.has(draw.roundId) && draw.outcome === 'set'))
}

/**
 * The games left in the Game pool (spec #218 § Drawing): the pool minus every game taken in this Event (gameTaken), in the
 * pool's order. A library game was never in the pool, so putting its Round back leaves the pool as it was.
 */
export function gamesLeft(pool: readonly string[], draws: readonly DrawFacts[], rounds: readonly RoundFacts[]): string[] {
  return pool.filter(id => !gameTaken(id, draws, rounds))
}

/**
 * The games the Draws took off the wheel (#1031): every game of the Game pool taken in this Event (gameTaken), played and vetoed alike, each once, in the
 * order of their first draw. Read from the draws alone, so a game the library has archived since still counts; a library game was never on the wheel.
 */
export function gamesTakenFromPool(draws: readonly DrawFacts[], rounds: readonly RoundFacts[]): string[] {
  const taken = draws.filter(draw => draw.source === 'pool' && gameTaken(draw.gameId, draws, rounds)).map(draw => draw.gameId)
  return [...new Set(taken)]
}

/** Why the Host cannot set the next game now, in the order they are checked. */
export type SetRejection = 'not_host' | 'not_set_up' | 'no_running_session' | TeamsRejection | 'turn_running' | 'pairing_waits' | 'game_count_reached' | 'round_being_drawn'

export interface SetInput {
  isHost: boolean
  /** The settings that matter here; null for an Event that is not set up. */
  settings: Pick<EventSettings, 'teamCount' | 'gameCount'> | null
  sessions: readonly SessionTimes[]
  seats: Seats
  rounds: readonly RoundFacts[]
  /** The Event's draws (only their Round and outcome matter): a Round is being drawn or waits for a respin by them. */
  draws: readonly Pick<DrawFacts, 'roundId' | 'outcome'>[]
  /** Whether a turn of Pick & Ban runs (#1068, shared/pick-ban.ts `runningTurn`): the Host sets no game meanwhile. Absent in every other Selection mode. */
  turnRunning?: boolean
  /** Under a Pairing plan (#693, shared/pairing-plan.ts `nextPairing`): the Pairing the game is for, or why there is none now. Absent in every other Event. */
  next?: NextPairing
}

/**
 * The reason the next game cannot be set now, or null when it can (#228): the Host asks, a Session is running, the
 * teams are equally big (the rule that starts a Session, teamsRejection), no turn of Pick & Ban runs (#1068), the Event has not started as many Rounds as its
 * Game count (a Round waiting for a respin takes the draw, #231), and no Round is being drawn. Spinning (0.7-04) follows the same rule and adds an empty pool.
 * Under a Pairing plan (#693) the teams are the next Pairing's two, and what has to be left is a Pairing that can be played, in place of the Game count.
 */
export function setRejection({ isHost, settings, sessions, seats, rounds, draws, turnRunning = false, next }: SetInput): SetRejection | null {
  if (!isHost) return 'not_host'
  if (!runningOf(sessions)) return 'no_running_session'
  if (settings === null) return 'not_set_up'
  const teams = typeof next === 'string' ? null : teamsRejection(settings.teamCount, seats, next?.parties)
  if (teams) return teams
  if (turnRunning) return 'turn_running'
  if (typeof next === 'string') return next
  // A Round that waits for a respin takes the next draw itself, so the Game count does not stand in its way (#231).
  if (next === undefined && roundsStarted(rounds) >= settings.gameCount && !rounds.some(round => waitsForRespin(round, draws))) return 'game_count_reached'
  return rounds.some(round => isBeingDrawn(round, draws)) ? 'round_being_drawn' : null
}

/** A reduced-motion client spins this long, ending at the same stop instant. */
export const SPIN_REDUCED_MS = 1200

/** Why the Host cannot spin now: the reasons of setting a game, plus a Selection mode without a wheel and an empty pool. */
export type SpinRejection = SetRejection | 'no_wheel' | 'pool_empty'

export interface SpinInput extends Omit<SetInput, 'settings'> {
  /** The settings that matter here; null for an Event that is not set up. */
  settings: Pick<EventSettings, 'teamCount' | 'gameCount' | 'selectionMode'> | null
  /** The games left in the Game pool (gamesLeft). */
  left: readonly string[]
}

/** The reason the wheel cannot be spun now, or null (#229): setRejection's reasons in their order, then no wheel, then no game left. */
export function spinRejection({ left, ...input }: SpinInput): SpinRejection | null {
  const rejection = setRejection(input)
  if (rejection) return rejection
  if (!hasWheel(input.settings!.selectionMode)) return 'no_wheel'
  return left.length === 0 ? 'pool_empty' : null
}

/** What a Party's Vetoes left are counted from (#231): each Party's Veto allowance, the Bonus Vetoes granted and the Vetoes cast, as the team numbers they belong to. */
export interface VetoLedger {
  /** Each Party's Veto allowance, index 0 = team 1, one entry per team (#817: `partyVetoAllowances`, the common number or the Handicap's own); empty for an Event that is not set up. */
  allowances: readonly number[]
  /** One entry per Bonus Veto: the team it was granted to. */
  bonusTeams: readonly number[]
  /** One entry per Veto cast in the Event, settled or not, in a put-back Round too: the team that cast it. Spent stays spent. */
  castTeams: readonly number[]
}

/** Each Party's Vetoes left (index 0 = team 1): the Party's allowance + its Bonus Vetoes - its Vetoes cast, never below 0. */
export function vetoesLeftByParty({ allowances, bonusTeams, castTeams }: VetoLedger): number[] {
  const count = (teams: readonly number[], team: number) => teams.filter(entry => entry === team).length
  return allowances.map((allowance, index) => Math.max(0, allowance + count(bonusTeams, index + 1) - count(castTeams, index + 1)))
}

/**
 * Whether a draw opens a Veto window: some Party has at least one Veto left. Decided at the draw's commit. For a pick (#665) `picker` is the
 * picking Party's team, which casts no Veto on its own pick: only the other Parties' Vetoes count, and with none the pick is set at once.
 */
export function opensWindow(left: readonly number[], picker: number | null = null): boolean {
  return left.some((vetoes, index) => vetoes >= 1 && index + 1 !== picker)
}

/** How a draw with a Veto window ends: any Veto rejects the game, none lets it stand. */
export function drawOutcome(vetoCount: number): DrawOutcome {
  return vetoCount > 0 ? 'vetoed' : 'set'
}

/** Why a Veto cannot be cast now, in the order they are checked. */
export type VetoRejection = 'not_a_player' | 'no_running_session' | 'no_veto_window' | 'veto_window_closed' | 'not_in_pairing' | 'own_pick' | 'veto_already_cast' | 'no_vetoes_left'

export interface VetoInput {
  /** The viewer's Party; null for the Stands and a viewer without a Member. */
  viewerTeam: number | null
  /** The draw the Veto is for; null when the Event has none by that id. `team` is the Party that picked its game (a `pick`, #665); null or absent for a spin and a set. */
  draw: { stopAt: Instant, vetoEndsAt: Instant | null, outcome: DrawOutcome | null, team?: number | null } | null
  now: Instant
  /** Whether a Session is running: a Veto window does not outlive its Session (review 0.7, F15). */
  running: boolean
  /** Under a Pairing plan (#693): the two Parties of the Pairing the draw is for, the only ones that cast. Absent in every other Event. */
  parties?: readonly number[]
  /** The teams that cast a Veto on this draw. */
  castTeams: readonly number[]
  /** The viewer's Party's Vetoes left (vetoesLeftByParty). */
  left: number
}

/**
 * The reason the viewer cannot cast a Veto on the draw now, or null (#231): they are no Player, no Session runs, the draw has no window (or is
 * unknown), the window is closed (not windowOpen: from its end on, before the stop, or the draw settled), their Party only watches this Pairing (#693), it picked the game itself
 * (#665, spec #1060 story 31), their Party cast on this draw already, or their Party has no Veto left.
 */
export function vetoRejection({ viewerTeam, draw, now, running, parties, castTeams, left }: VetoInput): VetoRejection | null {
  if (viewerTeam === null) return 'not_a_player'
  if (!running) return 'no_running_session'
  if (draw === null || draw.vetoEndsAt === null) return 'no_veto_window'
  if (draw.outcome !== null || !windowOpen(draw, now)) return 'veto_window_closed'
  if (parties && !parties.includes(viewerTeam)) return 'not_in_pairing'
  if (draw.team === viewerTeam) return 'own_pick'
  if (castTeams.includes(viewerTeam)) return 'veto_already_cast'
  return left < 1 ? 'no_vetoes_left' : null
}

/** The most Bonus Vetoes a Party gets over the whole Event (GLOSSARY: Bonus Veto; spec #218 § Bonus Vetoes, #233). */
export const BONUS_VETO_MAX = 9

/** Why the Host cannot grant a Bonus Veto now (#233), in the order they are checked. */
export type BonusVetoRejection = 'not_host' | 'not_set_up' | 'no_vetoes' | 'wrong_phase' | 'invalid_value' | 'bonus_veto_limit'

export interface BonusVetoInput {
  isHost: boolean
  /** The settings that matter here; null for an Event that is not set up. */
  settings: Pick<EventSettings, 'teamCount' | 'selectionMode'> | null
  phase: Phase
  /** The Party the Bonus Veto is for; null asks the Event-level reasons only (the Event read's answer). */
  team: number | null
  /** The Bonus Vetoes each Party has, index 0 = team 1 (bonusVetoCounts). */
  granted: readonly number[]
}

/**
 * The reason the Host cannot grant a Bonus Veto now, or null (#233, spec #218 § Bonus Vetoes): the Host asks, the Event is set up
 * in a Selection mode that knows Vetoes (#816: the Lucky Wheel and Host pick alike), it has not finished, and, for a Party, the team exists
 * and has fewer than BONUS_VETO_MAX.
 * It is no Running Session rule: a Bonus Veto counts at once, in any Phase before the Event finishes.
 */
export function bonusVetoRejection({ isHost, settings, phase, team, granted }: BonusVetoInput): BonusVetoRejection | null {
  if (!isHost) return 'not_host'
  if (settings === null) return 'not_set_up'
  if (!knowsVetoes(settings.selectionMode)) return 'no_vetoes'
  if (phase === 'finished') return 'wrong_phase'
  if (team === null) return null
  if (!Number.isInteger(team) || team < 1 || team > settings.teamCount) return 'invalid_value'
  return (granted[team - 1] ?? 0) >= BONUS_VETO_MAX ? 'bonus_veto_limit' : null
}

/** How many Bonus Vetoes each Party has (index 0 = team 1), from the team of every Bonus Veto granted in the Event. */
export function bonusVetoCounts(bonusTeams: readonly number[], teamCount: number): number[] {
  return Array.from({ length: teamCount }, (_, index) => bonusTeams.filter(team => team === index + 1).length)
}

/**
 * The live pool warning (#234, spec #218 § Pool warning): the games the Host may still need against the games left in the pool. In Pick & Ban
 * (`pickBan`, #1070, shared/pick-ban.ts `pickBanPoolWarning`) the free places against the open games.
 */
export interface PoolWarning { needed: number, have: number, pickBan?: true }

interface PoolWarningInput {
  /** The number of games left in the Game pool (gamesLeft, counted). */
  left: number
  gameCount: number
  roundsStarted: number
  /** The Rounds that wait for a respin (waitsForRespin). */
  roundsWaiting: number
  /** Every Party's Vetoes left, Bonus Vetoes included, under the Lucky Wheel and Host pick alike (#816). */
  vetoesLeft: readonly number[]
  /** The bans that can still come under Loser's Advantage (#666, `bansToCome` in shared/catchup.ts); none without the option. */
  bansToCome?: number
}

/**
 * The warning when the games left may not cover the worst case (#234): every Round not started yet needs a game, and so does every
 * Veto still left, and every ban that can still come takes one more off the wheel (#666). A Round that waits for a respin needs one more game than the spec's „Rounds started“ counts, so it counts as not
 * started. Null when the pool covers it, exactly enough included. It never blocks anything.
 */
export function poolWarning({ left, gameCount, roundsStarted: started, roundsWaiting, vetoesLeft, bansToCome = 0 }: PoolWarningInput): PoolWarning | null {
  const needed = (gameCount - (started - roundsWaiting)) + vetoesLeft.reduce((sum, vetoes) => sum + vetoes, 0) + bansToCome
  return left < needed ? { needed, have: left } : null
}
