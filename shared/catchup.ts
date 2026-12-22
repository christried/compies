// The catch-up turn (spec #1060, #666, #665): what a Trailing Party (shared/finish.ts trailingTeams) may do before a Round is drawn. Loser's
// Advantage (GLOSSARY: Loser's Advantage, Ban) lets each Trailing Party ban a game; under Loser's Pick (GLOSSARY: Loser's Pick) the one Trailing
// Party picks the game, and the Host's spin is refused meanwhile. Both ask the same question first, when a turn can be open at all
// (turnRejection, the one home of the turn timing). Pure, so the server enforces the rules and the page shows the same facts. The Worker does not
// import this file.

import { isOpen, spinRejection, waitsForRespin, type SpinInput, type SpinRejection } from './rounds'
import { isLosersPick } from './settings'

/**
 * A Party's ban or pass (GLOSSARY: Ban): the Party's team number, the Round it was made for (`comingRound` at that moment) and the banned game,
 * null for a pass („Kein Ban“). No Player is stored with it: a ban names its Party only (spec #1060 story 37).
 */
export interface BanFacts {
  team: number
  forRound: number
  gameId: string | null
}

/**
 * The Round drawn next, as a number over every Round the Event has begun, put-back ones too: the Rounds begun plus one. It is what ties a ban,
 * a pass and a turn's feed entry to their Round, which does not exist yet when they are made (spec #1060: „the build's choice“). A pick turn after
 * a Veto is the exception: its Round exists and waits (pickTurn). It is not the
 * number a Round is shown with („Spiel 3“), which comes with the Result and skips put-back Rounds. A put-back Round began, so the Round after it
 * is a new one and brings a ban of its own; a spin repeated after a Veto goes into the Round that waits, so nothing new begins and no ban comes.
 */
export function comingRound(roundsBegun: number): number {
  return roundsBegun + 1
}

/**
 * The number the coming Round's game will be shown with („Spiel 3“): the Results so far plus one, since a turn is open only while every game drawn
 * so far has its Result (turnRejection). The pick turn's view and the feed's turn entries both show it.
 */
export function comingGameNumber(resultCount: number): number {
  return resultCount + 1
}

/**
 * The kinds of catch-up turn the Activity feed announces (`catchup_turns`, migration 0051): a Trailing Party's ban turn (#666), and for Loser's
 * Pick (#665) a Trailing Party's pick turn and the wheel's turn while several Parties trail together. The table's CHECK is built from this list.
 */
export const TURN_KINDS = ['ban', 'pick', 'wheel'] as const

/** What the question „can a new Round be drawn“ runs on: the spin's own facts, asked for the Host. */
export type RoundInput = Omit<SpinInput, 'isHost'>

/** The spin's own reasons, asked for the Host (so never `not_host`). */
type SpinStop = Exclude<SpinRejection, 'not_host'>

/** Why no catch-up turn can be open now: what stops the spin, or a drawn game that awaits its Result. */
export type TurnRejection = SpinStop | 'result_awaited'

/** Why no new Round can be drawn for a ban now: a turn's reasons, and a Round that waits for a respin. */
export type RoundRejection = TurnRejection | 'respin_waiting'

/** What stops the spin for the Host, or null: the first question of every turn. */
function spinStop(input: RoundInput): SpinStop | null {
  const rejection = spinRejection({ ...input, isHost: true })
  // Asked for the Host, so the rule never answers `not_host`.
  return rejection === 'not_host' ? null : rejection
}

/** Whether a drawn game awaits its Result: a Round that stands with its game set and no Result yet. */
function resultAwaited(input: RoundInput): boolean {
  return input.rounds.some(isOpen)
}

/**
 * The reason no catch-up turn can be open now, or null (the turn timing, decided by the operator for 0.30: it replaces spec #1060's „a new Round
 * can be drawn“): the spin's own rule passes for the Host (a Session runs, the teams are even, the Game count is not reached, no Draw is open, the
 * Selection mode spins a wheel and a game is left), and no drawn game awaits its Result. A turn belongs to the Party that trails, and who trails
 * is only settled once the Result of the game before is in: while it is awaited the Host may spin, and nobody bans or picks. This is the one home
 * of that rule: the ban (banTurn), the pick (pickTurn), the feed's turn entries and the spin's refusal under Loser's Pick all ask here.
 */
export function turnRejection(input: RoundInput): TurnRejection | null {
  return spinStop(input) ?? (resultAwaited(input) ? 'result_awaited' : null)
}

/**
 * The reason no ban can be made for a new Round now, or null (spec #1060 § Loser's Advantage): a turn can be open (turnRejection), and no Round
 * waits for a respin. The spin's rule lets a waiting Round through, since the spin goes into it; a ban belongs to a Round that has not begun, so
 * a ban that lapsed with the first spin does not come back after a Veto (story 14). The waiting Round is named before the awaited Result.
 */
export function newRoundRejection(input: RoundInput): RoundRejection | null {
  const stop = spinStop(input)
  if (stop) return stop
  if (input.rounds.some(round => waitsForRespin(round, input.draws))) return 'respin_waiting'
  return resultAwaited(input) ? 'result_awaited' : null
}

/** What a Trailing Party has done with its ban for the coming Round: nothing yet, banned a game, or passed. */
export type BanState = 'open' | 'banned' | 'passed'

/** A Trailing Party in the ban turn: its state, and the game it banned (null while open and for a pass). */
export interface BanParty {
  team: number
  state: BanState
  gameId: string | null
}

/** The ban turn of an Event now (#666): the same for every viewer. */
export interface BanTurn {
  /** The Round the bans are for (`comingRound`). */
  forRound: number
  /** Why no ban is open for anyone now, or null while the turn is open: Loser's Advantage is off, or no new Round can be drawn. */
  closed: 'no_loser_advantage' | RoundRejection | null
  /** While the turn is open: every Trailing Party with what it did, ascending by team. Empty while it is closed and while nobody trails. */
  parties: BanParty[]
  /** The games banned for the coming Round, each once, by any Party (one that no longer trails too): a second Party may still ban one of them. */
  banned: string[]
}

export interface BanTurnInput {
  /** The Event's setting; false for an Event that is not set up. */
  loserAdvantage: boolean
  round: RoundInput
  /** The Trailing Parties now (trailingTeams). */
  trailing: readonly number[]
  /** Every ban and pass of the Event. */
  bans: readonly BanFacts[]
}

/**
 * The ban turn (spec #1060 § Loser's Advantage): a ban is open for a Trailing Party when the Event plays with Loser's Advantage, a new Round can
 * be drawn (newRoundRejection: the spin's rule passes, no Round waits for a respin and no drawn game awaits its Result) and that Party has neither
 * banned nor passed for that Round. Every Trailing Party's turn is open at the same time; there is no order between them. The Host's spin and a
 * game the Host sets close it for everyone (a Draw is open, or its game awaits the Result), and so does anything else that stops the spin. It
 * opens again with the Result, for whoever trails then.
 */
export function banTurn({ loserAdvantage, round, trailing, bans }: BanTurnInput): BanTurn {
  const forRound = comingRound(round.rounds.length)
  const closed = loserAdvantage ? newRoundRejection(round) : 'no_loser_advantage'
  const made = bans.filter(ban => ban.forRound === forRound)
  const banned = [...new Set(made.flatMap(ban => (ban.gameId === null ? [] : [ban.gameId])))]
  if (closed !== null) return { forRound, closed, parties: [], banned }
  const parties = [...trailing].sort((a, b) => a - b).map((team): BanParty => {
    const own = made.find(ban => ban.team === team)
    if (!own) return { team, state: 'open', gameId: null }
    return { team, state: own.gameId === null ? 'passed' : 'banned', gameId: own.gameId }
  })
  return { forRound, closed, parties, banned }
}

/** Why a viewer cannot ban or pass now, in the order they are checked. */
export type BanRejection = 'not_a_player' | NonNullable<BanTurn['closed']> | 'not_trailing' | 'ban_already_made'

/**
 * The reason the viewer cannot ban or pass now, or null (#666): they play in no Party (the Stands, a Host outside the teams), the turn is closed,
 * their Party does not trail, or their Party has banned or passed for the coming Round already (the first Player to confirm decides for the Party).
 */
export function banRejection(turn: BanTurn, viewerTeam: number | null): BanRejection | null {
  if (viewerTeam === null) return 'not_a_player'
  if (turn.closed !== null) return turn.closed
  const own = turn.parties.find(party => party.team === viewerTeam)
  if (!own) return 'not_trailing'
  return own.state === 'open' ? null : 'ban_already_made'
}

/** Why a game cannot be banned, after the viewer's own turn was found open. */
export type BanGameRejection = 'game_not_on_wheel' | 'ban_empties_wheel'

/**
 * The reason this game cannot be banned in the turn, or null (#666). A game on the wheel (`left`, the games left in the Game pool) can be banned
 * unless it is the last one: a ban never empties the wheel. A game another Party has banned for the same Round is off the wheel already and is
 * still accepted: two Trailing Parties ban at the same time, both bans count, and the game leaves the pool once. Anything else is not on the wheel.
 */
export function banGameRejection(turn: BanTurn, gameId: string, left: readonly string[]): BanGameRejection | null {
  if (turn.banned.includes(gameId)) return null
  if (!left.includes(gameId)) return 'game_not_on_wheel'
  return left.length <= 1 ? 'ban_empties_wheel' : null
}

/**
 * The bans that can still come, for the live pool warning (#666, spec #1060 story 20): one per Party that trails now for every Round not begun
 * yet, less the bans and passes those Parties already made for the coming Round. None without Loser's Advantage and while nobody trails. A
 * Round that waits for a respin has begun: its repeated spin brings no ban.
 */
export function bansToCome({ loserAdvantage, trailing, bans, forRound, gameCount, roundsStarted }: {
  loserAdvantage: boolean
  trailing: readonly number[]
  bans: readonly BanFacts[]
  forRound: number
  gameCount: number
  roundsStarted: number
}): number {
  if (!loserAdvantage) return 0
  const made = bans.filter(ban => ban.forRound === forRound && trailing.includes(ban.team)).length
  return Math.max(0, trailing.length * Math.max(0, gameCount - roundsStarted) - made)
}

/**
 * The bans that can still come in a League (#694), where one Party of a Pairing trails at most: one for every Pairing not begun yet (`toBegin`), but none for the
 * next one while its two Parties are level, or once its Trailing Party (`trailing`) has banned or passed. `trailing` is null when the next Pairing has begun
 * already: it waits for a respin, which brings no ban.
 */
export function bansToComeInLeague({ toBegin, trailing, bans, forRound }: { toBegin: number, trailing: readonly number[] | null, bans: readonly BanFacts[], forRound: number }): number {
  const settled = trailing !== null && trailing.every(team => bans.some(ban => ban.forRound === forRound && ban.team === team))
  return Math.max(0, toBegin - (settled ? 1 : 0))
}

// Loser's Pick (#665).

/** The pick turn of an Event now (#665): the same for every viewer. */
export interface PickTurn {
  /**
   * The Round the game is for, counted as `comingRound` counts: the Round that waits for a respin when a Draw of it was vetoed (it began, and
   * takes the next Draw), else the Round drawn next. A turn's feed entry is written once per Round with it, so a pick repeated after a Veto
   * announces nothing new.
   */
  forRound: number
  /** Why no game can be picked or spun for by this rule now, or null while the turn is open: another Selection mode, or no turn can be open (turnRejection). */
  closed: 'no_losers_pick' | TurnRejection | null
  /** While the turn is open: the Trailing Parties, ascending by team. Empty while it is closed, before the first Result and while every Party is level. */
  trailing: number[]
  /** While the turn is open and exactly one Party trails: that Party, which picks. Null otherwise: the Lucky Wheel decides, or the turn is closed. */
  picker: number | null
}

export interface PickTurnInput {
  round: RoundInput
  /** The Trailing Parties now (trailingTeams). */
  trailing: readonly number[]
}

/**
 * Whose turn it is under Loser's Pick (spec #1060 § Loser's Pick): when a turn can be open (turnRejection: the spin's own rule passes and no
 * drawn game awaits its Result), the one Trailing Party picks; with none (before the first Result, all level) or several the Lucky Wheel decides,
 * spun by the Host as under the Lucky Wheel. Unlike a ban, a Round that waits for a respin does not close it: a vetoed pick leaves the Game pool
 * and the turn is decided again by this rule, which gives it to the same Party while the Standings stand. A Draw that is open closes it, so the
 * first Player to confirm picks for the Party and a teammate's second pick is refused. The Tie's last game is a Round like any other.
 */
export function pickTurn({ round, trailing }: PickTurnInput): PickTurn {
  const waiting = round.rounds.some(entry => waitsForRespin(entry, round.draws))
  const forRound = waiting ? round.rounds.length : comingRound(round.rounds.length)
  const closed = isLosersPick(round.settings) ? turnRejection(round) : 'no_losers_pick'
  if (closed !== null) return { forRound, closed, trailing: [], picker: null }
  const parties = [...trailing].sort((a, b) => a - b)
  return { forRound, closed, trailing: parties, picker: parties.length === 1 ? parties[0]! : null }
}

/** Why a viewer cannot pick the next game now, in the order they are checked. */
export type PickRejection = 'not_a_player' | NonNullable<PickTurn['closed']> | 'wheel_decides' | 'not_picking'

/**
 * The reason the viewer cannot pick the next game now, or null (#665): they play in no Party (the Stands, a Host outside the teams), the turn is
 * closed, the Lucky Wheel decides this game (nobody trails, or several do), or another Party picks.
 */
export function pickRejection(turn: PickTurn, viewerTeam: number | null): PickRejection | null {
  if (viewerTeam === null) return 'not_a_player'
  if (turn.closed !== null) return turn.closed
  if (turn.picker === null) return 'wheel_decides'
  return turn.picker === viewerTeam ? null : 'not_picking'
}

/** Why a game cannot be picked, after the viewer's own turn was found open. */
export type PickGameRejection = 'game_not_in_pool'

/** The reason this game cannot be picked, or null (#665): only a game left in the Game pool (`left`: not played, vetoed or drawn, and in the pool) can. */
export function pickGameRejection(gameId: string, left: readonly string[]): PickGameRejection | null {
  return left.includes(gameId) ? null : 'game_not_in_pool'
}

/** Why the Host cannot spin now: the spin's own reasons, and under Loser's Pick a Party whose turn it is to pick. */
export type HostSpinRejection = SpinRejection | 'party_picks'

/**
 * The reason the Host cannot spin the wheel now, or null: the spin's own rule (shared/rounds.ts spinRejection), and then, under Loser's Pick,
 * the pick turn (#665): while exactly one Party trails and its turn is open, that Party picks and the spin is refused. While a drawn game awaits
 * its Result no turn is open, so the Host may spin, as under the Lucky Wheel. The Host's direct set is never refused by this. This is the rule
 * the spin's route enforces and the dock shows.
 */
export function hostSpinRejection({ trailing, ...input }: SpinInput & { trailing: readonly number[] }): HostSpinRejection | null {
  const rejection = spinRejection(input)
  if (rejection) return rejection
  return pickTurn({ round: input, trailing }).picker === null ? null : 'party_picks'
}
