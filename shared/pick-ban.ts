// The turns of Pick & Ban (GLOSSARY: Ban turn, Pick turn, Pick, Waiting pick, Open game; spec #1066 § Turns, #1068). Pure, so the server
// enforces the rules and the page shows the same facts: what a turn needs, which games are open and which wait, how many places are free, what a
// Party's choice needs, when a turn ends early, and what its reveal makes of the choices, the draw included. The server asks through
// `pickBanOf`, `turnStartReason` and `choiceReason` in server/utils/event-state.ts. The Worker does not import this file.

import type { Seats } from './board'
import { msOf, type Instant } from './instant'
import { pickHolds, type NextPairing, type Pairing } from './pairing-plan'
import { gamesLeft, gameTaken, type DrawFacts, type PoolWarning, type RoundFacts } from './rounds'
import { runningOf, type SessionTimes } from './session-state'
import { isPickBan, type EventSettings } from './settings'

/** The two kinds of turn: every Party bans one open game, or every Party picks one. */
export const PICK_BAN_KINDS = ['ban', 'pick'] as const
export type PickBanKind = (typeof PICK_BAN_KINDS)[number]

/**
 * How a turn ended: its choices were revealed, the Host cancelled it, its Session's end or the Finish discarded it, or a Walkover or a Correction changed its
 * Pairing (`dropped`, #694). A running turn has none.
 */
export const PICK_BAN_OUTCOMES = ['revealed', 'cancelled', 'discarded', 'dropped'] as const
export type PickBanOutcome = (typeof PICK_BAN_OUTCOMES)[number]

/**
 * What the reveal made of a choice: the game is banned; the game is picked and waits; the draw did not take the pick, so the game stays open
 * (`not_drawn`); or the game was no longer open at the reveal, so the choice counts as none (`void`). A choice has none until its turn is revealed.
 */
export const CHOICE_RESULTS = ['banned', 'picked', 'not_drawn', 'void'] as const
export type ChoiceResult = (typeof CHOICE_RESULTS)[number]

/** What the rules need of a turn. `parties` are the Parties that count in it: those with a Player when it started (decision 1 on #1066). */
export interface TurnFacts {
  id: string
  kind: PickBanKind
  startedAt: Instant
  endsAt: Instant
  parties: readonly number[]
  /** Under a Pairing plan (#693) the number of the Pairing the turn is for, from its start to its end; null in every other Event. */
  pairing: number | null
  outcome: PickBanOutcome | null
  /** The reveal's, the cancel's or the discard's instant; null while the turn runs. */
  settledAt: Instant | null
}

/**
 * What the rules need of a choice: its turn, its Party, the game, what the reveal made of it, and for a pick the instant its game left the Game
 * pool while it waited (null while that never happened).
 */
export interface ChoiceFacts {
  turnId: string
  team: number
  gameId: string
  result: ChoiceResult | null
  leftPoolAt: Instant | null
}

/** The Parties with a Player: the teams, or in free-for-all the Slots, somebody sits on, ascending. An empty one counts in no turn. */
export function seatedParties(seats: Seats): number[] {
  return Object.entries(seats).filter(([, players]) => players > 0).map(([team]) => Number(team)).sort((a, b) => a - b)
}

/** The Event's running turn: the one without an outcome. There is at most one. */
export function runningTurn<T extends Pick<TurnFacts, 'outcome'>>(turns: readonly T[]): T | undefined {
  return turns.find(turn => turn.outcome === null)
}

/** A picked game that waits to be played: the Parties that picked it, ascending, the instant of the reveal that made it wait, and its turn's Pairing, if any. */
export interface WaitingPick { gameId: string, by: number[], at: Instant, pairing?: number }

export interface WaitingInput {
  turns: readonly (Pick<TurnFacts, 'id' | 'settledAt'> & Partial<Pick<TurnFacts, 'pairing' | 'parties'>>)[]
  choices: readonly ChoiceFacts[]
  /** The Game pool's games (not Archived, not banned), as the rules count them. */
  pool: readonly string[]
  draws: readonly DrawFacts[]
  rounds: readonly RoundFacts[]
  /** Under a Pairing plan (#693) the Pairings now, and the Round that waits for a respin, if any. */
  plan?: { pairings: readonly Pairing[], respinRoundId: string | null }
}

/**
 * The waiting picks (GLOSSARY: Waiting pick), oldest reveal first: every game a reveal took as a pick, while it is in the Game pool and not taken
 * (`gameTaken`). Nothing stores that a pick waits: playing it or setting it directly takes it by its Round, and putting that Round back makes it
 * wait again. An Archived game does not wait while it is Archived. A pick whose game left the Event's Game pool („Herausnehmen“, or the Host's
 * edit of the pool) is gone for good (`leftPoolAt`, decision 10 on #1066): put back into the pool, the game is an open game and takes no place.
 * Under a Pairing plan (#693) a pick is its turn's Pairing's: it waits while that Pairing has the turn's Parties and no game (`pickHolds`), else its game is open.
 */
export function waitingPicks({ turns, choices, pool, draws, rounds, plan }: WaitingInput): WaitingPick[] {
  const holds = ({ pairing, parties = [] }: WaitingInput['turns'][number]) => !plan || pairing == null || pickHolds(plan.pairings, plan.respinRoundId, pairing, parties)
  const revealed = new Map(turns.flatMap(turn => (turn.settledAt === null || !holds(turn) ? [] : [[turn.id, { at: turn.settledAt, pairing: turn.pairing }] as const])))
  const inPool = new Set(pool)
  const waiting = new Map<string, WaitingPick>()
  for (const choice of choices) {
    const turn = revealed.get(choice.turnId)
    if (choice.result !== 'picked' || choice.leftPoolAt !== null || turn === undefined || !inPool.has(choice.gameId) || gameTaken(choice.gameId, draws, rounds)) continue
    const { at, pairing } = turn
    const known = waiting.get(choice.gameId)
    if (!known) waiting.set(choice.gameId, { gameId: choice.gameId, by: [choice.team], at, ...(pairing != null && { pairing }) })
    else {
      if (!known.by.includes(choice.team)) known.by.push(choice.team)
      if (msOf(at) > msOf(known.at)) known.at = at
    }
  }
  return [...waiting.values()]
    .map(pick => ({ ...pick, by: [...pick.by].sort((a, b) => a - b) }))
    .sort((a, b) => msOf(a.at) - msOf(b.at) || Math.min(...a.by) - Math.min(...b.by) || (a.gameId < b.gameId ? -1 : 1))
}

/**
 * The open games (GLOSSARY: Open game), in the pool's order: the Game pool's games that are neither banned (the pool has none), waiting nor
 * played (`gamesLeft`). Only these can be banned or picked.
 */
export function openGames({ pool, draws, rounds, waiting }: Pick<WaitingInput, 'pool' | 'draws' | 'rounds'> & { waiting: readonly Pick<WaitingPick, 'gameId'>[] }): string[] {
  const waits = new Set(waiting.map(pick => pick.gameId))
  return gamesLeft(pool, draws, rounds).filter(id => !waits.has(id))
}

/** The Free places (GLOSSARY): the Game count less the Rounds started (a put-back one does not count) and the waiting picks, never below 0. */
export function freePlaces({ gameCount, roundsStarted, waiting }: { gameCount: number, roundsStarted: number, waiting: number }): number {
  return Math.max(0, gameCount - roundsStarted - waiting)
}

/**
 * Whether the game that decides a Tie is still to be played (decision 4 on #1066): from the Host's „Letztes Spiel“ (`lastGameAt`) until a Round
 * set at or after it stands with its Result. A Round put back meanwhile does not end it, and neither does a Result of an earlier Round, which can
 * come in the same instant as „Letztes Spiel“ (#1070). Meanwhile no turn starts and no waiting pick is offered.
 */
export function tieGamePending(lastGameAt: Instant | null, rounds: readonly Pick<RoundFacts, 'setAt' | 'putBackAt' | 'resultAt'>[]): boolean {
  if (lastGameAt === null) return false
  return !rounds.some(round => round.putBackAt === null && round.resultAt !== null && round.setAt !== null && msOf(round.setAt) >= msOf(lastGameAt))
}

/** Why the Host cannot start a turn now, in the order they are checked. */
export type TurnStartRejection = 'not_host' | 'no_running_session' | 'not_set_up' | 'no_pick_ban' | 'turn_running' | 'tie_game_pending' | 'pairing_waits' | 'pick_waits' | 'no_party_playing' | 'places_full' | 'too_few_open_games' | 'no_open_game'

export interface TurnStartInput {
  kind: PickBanKind
  isHost: boolean
  /** The settings that matter here; null for an Event that is not set up. */
  settings: Pick<EventSettings, 'selectionMode'> | null
  sessions: readonly SessionTimes[]
  seats: Seats
  /** Whether a turn runs. */
  running: boolean
  /** Whether the game that decides a Tie is still to be played (`tieGamePending`). */
  tieGame: boolean
  /** How many games are open (`openGames`). */
  open: number
  /** How many places are free (`freePlaces`). */
  places: number
  /** Under a Pairing plan (#693): the Pairing the turn is for, whose two Parties alone count, or why there is none now. Absent in every other Event. */
  next?: NextPairing
}

/**
 * The reason a turn of this kind cannot start now, or null when it can (spec #1066 § Turns): the Host asks, a Session runs, the Event plays
 * Pick & Ban, no other turn runs, no Tie's game is pending, a Party has a Player and a place is free. A ban turn then needs one more open game
 * than there are Parties with a Player, so that a game is left when every Party bans another one; a pick turn needs one open game. Under a Pairing plan
 * (#693) the turn is for the next Pairing: without one it is `pairing_waits` or, at the plan's end, `places_full`; a pick that waits for it is `pick_waits`.
 */
export function turnStartRejection({ kind, isHost, settings, sessions, seats, running, tieGame, open, places, next }: TurnStartInput): TurnStartRejection | null {
  if (!isHost) return 'not_host'
  if (!runningOf(sessions)) return 'no_running_session'
  if (settings === null) return 'not_set_up'
  if (!isPickBan(settings)) return 'no_pick_ban'
  if (running) return 'turn_running'
  if (tieGame) return 'tie_game_pending'
  if (typeof next === 'string') return next === 'pairing_waits' ? next : 'places_full'
  const parties = seatedParties(seats).filter(team => next === undefined || next.parties.includes(team)).length
  if (parties === 0) return 'no_party_playing'
  if (places === 0) return next === undefined ? 'places_full' : 'pick_waits'
  if (kind === 'ban') return open > parties ? null : 'too_few_open_games'
  return open === 0 ? 'no_open_game' : null
}

/** Why a choice is not taken, in the order they are checked. */
export type ChoiceRejection = 'not_a_player' | 'turn_over' | 'party_not_counted' | 'choice_already_made' | 'game_not_open'

export interface ChoiceInput {
  /** The Event's running turn, if any. */
  running: Pick<TurnFacts, 'id' | 'endsAt' | 'parties'> | undefined
  /** The turn the choice names: a late request never counts in a later turn. */
  turnId: string
  /** The chooser's Party; null for the Stands and a Host outside the Parties. */
  team: number | null
  /** The Parties that have chosen in the running turn. */
  chosen: readonly number[]
  gameId: string
  /** The open games (`openGames`). */
  open: readonly string[]
  now: Instant
}

/**
 * The reason a choice is not taken, or null (spec #1066 § Turns): the chooser plays in a Party, the turn they name runs and has not reached its
 * end, their Party counts in it (it had a Player when the turn started), it has not chosen yet (the first choice is final), and the game is open.
 */
export function choiceRejection({ running, turnId, team, chosen, gameId, open, now }: ChoiceInput): ChoiceRejection | null {
  if (team === null) return 'not_a_player'
  if (!running || running.id !== turnId || msOf(now) >= msOf(running.endsAt)) return 'turn_over'
  if (!running.parties.includes(team)) return 'party_not_counted'
  if (chosen.includes(team)) return 'choice_already_made'
  return open.includes(gameId) ? null : 'game_not_open'
}

/**
 * Whether a turn ends before its time: every Party that counts in it and still has a Player has chosen. A Party that lost its last Player is
 * not waited for; one that got its first Player while the turn ran does not count (decision 1 on #1066).
 */
export function turnComplete(turn: Pick<TurnFacts, 'parties'>, chosen: readonly number[], seated: readonly number[]): boolean {
  return turn.parties.filter(team => seated.includes(team)).every(team => chosen.includes(team))
}

/** The games a draw is made from, each once: the different picks, by the lowest Party that picked each. Every device lists the wheel's slices in this order. */
export function drawCandidates(picks: readonly { team: number, gameId: string }[]): string[] {
  return [...new Set([...picks].sort((a, b) => a.team - b.team).map(pick => pick.gameId))]
}

export interface RevealInput {
  kind: PickBanKind
  choices: readonly Pick<ChoiceFacts, 'team' | 'gameId'>[]
  /** The open games at the reveal. */
  open: readonly string[]
  /** The places that are free at the reveal (`freePlaces`): they are counted now, not when the turn started. */
  places: number
}

/** What a reveal decides: each choice's result, ascending by Party; for a pick turn the places it counted; and the games a draw took, in the order drawn (null without a draw). */
export interface Reveal {
  results: { team: number, result: ChoiceResult }[]
  places: number | null
  drawn: string[] | null
}

/**
 * The reveal of a turn (spec #1066 § Turns). A chosen game that is no longer open counts as no choice. A ban turn bans every other chosen game,
 * one that several Parties chose once. A pick turn takes every picked game while the places cover the different games; with more, it draws them
 * one by one, each game still in the wheel with the same chance (`randomInt(n)` answers a whole number from 0 below n), until the places are
 * filled, and the others stay open. Without a place nothing is taken.
 */
export function revealChoices({ kind, choices, open, places }: RevealInput, randomInt: (n: number) => number): Reveal {
  const sorted = [...choices].sort((a, b) => a.team - b.team)
  const counted = sorted.filter(choice => open.includes(choice.gameId))
  const resultOf = (taken: (gameId: string) => ChoiceResult) => sorted.map(choice => ({ team: choice.team, result: counted.includes(choice) ? taken(choice.gameId) : 'void' as const }))
  if (kind === 'ban') return { results: resultOf(() => 'banned'), places: null, drawn: null }
  const wheel = drawCandidates(counted)
  if (wheel.length <= places) return { results: resultOf(() => 'picked'), places, drawn: null }
  const drawn: string[] = []
  while (drawn.length < places) drawn.push(...wheel.splice(randomInt(wheel.length), 1))
  return { results: resultOf(gameId => (drawn.includes(gameId) ? 'picked' : 'not_drawn')), places, drawn }
}

/** Why the Host cannot take a waiting pick out of the Event now („Herausnehmen“, #1070), in the order they are checked. */
export type TakeOutRejection = 'not_host' | 'not_set_up' | 'no_pick_ban' | 'turn_running' | 'not_waiting'

export interface TakeOutInput {
  isHost: boolean
  /** The settings that matter here; null for an Event that is not set up. */
  settings: Pick<EventSettings, 'selectionMode'> | null
  /** Whether a turn runs. */
  running: boolean
  /** The waiting picks (`waitingPicks`). */
  waiting: readonly Pick<WaitingPick, 'gameId'>[]
  gameId: string
}

/**
 * The reason the Host cannot take this game out of the Event now, or null (spec #1066 § Playing, #1070): the Host asks, the Event plays Pick & Ban,
 * no turn runs, and the game is a waiting pick. Taking it out removes it from the Event's Game pool, which ends the pick for good (decision 10).
 */
export function takeOutRejection({ isHost, settings, running, waiting, gameId }: TakeOutInput): TakeOutRejection | null {
  if (!isHost) return 'not_host'
  if (settings === null) return 'not_set_up'
  if (!isPickBan(settings)) return 'no_pick_ban'
  if (running) return 'turn_running'
  return waiting.some(pick => pick.gameId === gameId) ? null : 'not_waiting'
}

/**
 * The reason the Host cannot spin the Glücksrad now in Pick & Ban (spec #1066 § Playing, decision 4, #1070): the mode has no wheel but for the game
 * that decides a Tie. While that game is still to be played (`tieGame`), the set's reasons (`set`, its rule: a running turn, the Game count, a Round
 * being drawn) refuse it, and a wheel without a game left is `pool_empty`; otherwise it is `no_wheel`. The wheel holds the open and the waiting
 * games, which are the games left in the Game pool (`gamesLeft`: the pool holds no banned game).
 */
export function lastGameSpinRejection<T extends string>({ set, tieGame, left }: { set: T | null, tieGame: boolean, left: number }): T | 'no_wheel' | 'pool_empty' | null {
  if (set !== null) return set
  if (!tieGame) return 'no_wheel'
  return left === 0 ? 'pool_empty' : null
}

/**
 * The live pool warning of Pick & Ban (spec #1066 story 33, #1070): the open games no longer cover the free places. Waiting picks have their place,
 * and a turn takes nothing but open games, so they are the ones that count; the mode knows no Vetoes. Null while they cover them, exactly enough included.
 */
export function pickBanPoolWarning({ open, places }: { open: number, places: number }): PoolWarning | null {
  return open < places ? { needed: places, have: open, pickBan: true } : null
}
