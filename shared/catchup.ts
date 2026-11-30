// The catch-up turn (spec #1060, #666): what a Trailing Party (shared/finish.ts trailingTeams) may do before a Round is drawn. Loser's Advantage
// (GLOSSARY: Loser's Advantage, Ban) lives here; Loser's Pick (#665) joins with the same two questions: can a new Round be drawn, and which
// Round is it. Pure, so the server enforces the rules and the page shows the same facts. The Worker does not import this file.

import { spinRejection, waitsForRespin, type SpinInput, type SpinRejection } from './rounds'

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
 * a pass and a turn's feed entry to their Round, which does not exist yet when they are made (spec #1060: „the build's choice“). It is not the
 * number a Round is shown with („Spiel 3“), which comes with the Result and skips put-back Rounds. A put-back Round began, so the Round after it
 * is a new one and brings a ban of its own; a spin repeated after a Veto goes into the Round that waits, so nothing new begins and no ban comes.
 */
export function comingRound(roundsBegun: number): number {
  return roundsBegun + 1
}

/**
 * The kinds of catch-up turn the Activity feed announces (`catchup_turns`, migration 0051): a Trailing Party's ban turn (#666), and for Loser's
 * Pick (#665) a Trailing Party's pick turn and the wheel's turn while several Parties trail together. The table's CHECK is built from this list.
 */
export const TURN_KINDS = ['ban', 'pick', 'wheel'] as const

/** What the question „can a new Round be drawn“ runs on: the spin's own facts, asked for the Host. */
export type RoundInput = Omit<SpinInput, 'isHost'>

/** Why no new Round can be drawn now: the spin's reasons (never `not_host`: the rule is asked for the Host), and a Round that waits for a respin. */
export type RoundRejection = Exclude<SpinRejection, 'not_host'> | 'respin_waiting'

/**
 * The reason no new Round can be drawn now, or null when one can (spec #1060 § Loser's Advantage): the spin's own rule passes for the Host (a
 * Session runs, the teams are even, the Game count is not reached, no Draw is open, the Selection mode spins a wheel and a game is left), and no
 * Round waits for a respin. The spin's rule lets a waiting Round through, since the spin goes into it; a catch-up turn belongs to a Round that has
 * not begun, so a ban that lapsed with the first spin does not come back after a Veto (story 14).
 */
export function newRoundRejection(input: RoundInput): RoundRejection | null {
  const rejection = spinRejection({ ...input, isHost: true })
  // Asked for the Host, so the rule never answers `not_host`.
  if (rejection !== null && rejection !== 'not_host') return rejection
  return input.rounds.some(round => waitsForRespin(round, input.draws)) ? 'respin_waiting' : null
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
 * be drawn (newRoundRejection) and that Party has neither banned nor passed for that Round. Every Trailing Party's turn is open at the same time;
 * there is no order between them. The Host's spin and a game the Host sets with a Veto close it for everyone (a Draw is open), and so does
 * anything else that stops the spin.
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
