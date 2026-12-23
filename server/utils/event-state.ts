import { asc, desc, eq } from 'drizzle-orm'
import { bans, bonusVetoes, coinTosses, draws, eventMembers, eventTeams, games, pickbanChoices, pickbanTurns, roundPlaces, rounds, users, vetoes } from '../db/schema'
import { pairingsOf, standingOf } from '../domain/pairings'
import { numberedSessions } from '../domain/session'
import { countSeats, composeTeamNames, moveRejection, placeOf, seatedPlayers, swapRejection, teamChoiceOpen, type MoveCheck, type MoveRejection, type Place, type SwapCheck, type SwapRejection, type Zone } from '../../shared/board'
import { banRejection, banTurn, hostSpinRejection, pickRejection, pickTurn, type BanRejection, type BanTurn, type HostSpinRejection, type PickRejection, type PickTurn, type RoundInput } from '../../shared/catchup'
import { coinRejection } from '../../shared/coin'
import { windowEnded } from '../../shared/draw-timeline'
import { finishRejection, lastGameRejection, trailingTeams, type FinishRejection, type FinishRequest } from '../../shared/finish'
import { trailingInPairing } from '../../shared/league'
import { nextPairing, partiesOf, walkoverRejection, winnerFixed, type NextPairing, type Pairing, type WalkoverRejection } from '../../shared/pairing-plan'
import {
  bonusVetoCounts,
  bonusVetoRejection,
  gamesLeft,
  gamesTakenFromPool,
  isBeingDrawn,
  roundsStarted,
  setRejection,
  vetoRejection,
  vetoesLeftByParty,
  waitsForRespin,
  waitsForResult,
  type BonusVetoRejection,
  type SetRejection,
  type VetoRejection,
} from '../../shared/rounds'
import { beforeFinish } from '../../shared/phase'
import { choiceRejection, lastGameSpinRejection, openGames, freePlaces, runningTurn, seatedParties, takeOutRejection, tieGamePending, turnStartRejection, waitingPicks, type ChoiceRejection, type PickBanKind, type TakeOutRejection, type TurnStartRejection, type WaitingPick } from '../../shared/pick-ban'
import { hasStarted, nextSession, runningOf, startRejection, type StartRejection } from '../../shared/session-state'
import { eventKnowsVetoes, isFfa, isPickBan, partyVetoAllowances, playersPerTeam, settingsFromRow, type EventSettings, type FloorFacts } from '../../shared/settings'
import { uncoverRejection, wheelHidden, type UncoverRejection } from '../../shared/uncover'
import { resultRejection, type ResultPlace, type ResultRejection } from '../../shared/results'
import type { LastGameRefusal } from '../../shared/stage'
import type { CoinRow } from './coin'
import type { Db } from './db'
import type { EventRow } from './event-access'
import { unbannedPoolGames } from './library'
import type { DrawRow, RoundRow } from './rounds'
import { eventSessions, type SessionRow } from './session-rows'
import type { VetoRow } from './vetoes'

// The Event state (#416): the facts every rule of an Event runs on, read in parts, and each rule's reason for a User at
// `now`. The Event read and every write route under `changeEvent` take their facts from here, so the dock's reason and the route's refusal
// cannot drift apart (review 0.8 Q2, #288). The state is the writer's truth: all draws and their games, every Veto cast. What a viewer may
// know of it (a sealed Veto, a drawn game before its stop) is a separate step the Event read takes on top (knownVetoRows, drawGameKnown).
// The rules themselves are pure functions in `shared/`; the functions below only hand them the state's facts.
//
// A part is one statement, and a route asks only for the parts its rules need: the statements under the Event row lock are budgeted
// (test/integration/lock-statements.test.ts). A rule's parameter is typed with the parts it needs, so calling it on a state that lacks one
// is a compile error. The seats of a Member are `placeOf(row)`, never `zone` read on its own.

type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (value: infer I) => void ? I : never

export type StatePart = 'sessions' | 'members' | 'teams' | 'rounds' | 'vetoes' | 'bonus' | 'pool' | 'toss' | 'bans' | 'turns'

/** A Member of the Event with their profile, in the order they joined. */
export interface MemberRow { id: string, name: string, displayName: string | null, image: string | null, profileImageKey: string | null, deletedAt: Date | null, zone: Zone, team: number | null, teamWord: string | null, teamJoinedAt: Date | null }
export type GameRow = typeof games.$inferSelect
type PlaceRow = typeof roundPlaces.$inferSelect
/** A Party's ban or pass (#666): the Party, the Round it was made for and the banned game, null for a pass. */
export type BanRow = typeof bans.$inferSelect
/** A turn of Pick & Ban (#1068): a Ban turn or a Pick turn, running or ended. */
export type TurnRow = typeof pickbanTurns.$inferSelect
/** A Party's choice in a turn of Pick & Ban (#1068). `userId` is who chose, the writer's truth: no read sends it, and it is null once the turn is revealed. */
export type ChoiceRow = typeof pickbanChoices.$inferSelect
/** A Round with a Result (#274): its game and its Places by place, then team. */
export interface ResultEntry { round: RoundRow, game: GameRow | null, places: { team: number, place: number, score: string | null }[] }

interface PartFacts {
  sessions: { sessions: SessionRow[] }
  members: { members: MemberRow[] }
  /** The stored Team names (#164), read only in an Event finished before 0.12 (#438; the previous deployment may still write rows). A null name is the Team colour's name. */
  teams: { teams: { position: number, frozenName: string | null }[] }
  rounds: {
    /** Every Round in start order with its game (null while it is being drawn), the put-back ones too (#228). */
    rounds: { round: RoundRow, game: GameRow | null }[]
    /** Every draw of the Event's Rounds, read in the same statement as the Rounds: a draw is never seen without its Round (#274, Spec N6). */
    draws: DrawRow[]
    /** The Rounds with a Result and their Places, by Round number (#274, #288). */
    results: ResultEntry[]
    /** The Standings and the end, composed once here from the Results; null for an Event that is not set up. */
    standing: ReturnType<typeof standingOf> | null
    /** The Pairings with their Parties, Rounds and winners now (#693, ADR 0022), composed once here too; null for an Event without a Pairing plan. */
    pairings: Pairing[] | null
  }
  /** Every Veto cast in the Event, on settled and open draws alike, put-back Rounds included: spent stays spent. */
  vetoes: { vetoes: VetoRow[] }
  /** The team of every Bonus Veto the Host granted, one entry per Bonus Veto. */
  bonus: { bonusTeams: number[] }
  /**
   * The ids of the games in the Game pool, in the order of their names; a finished Event's is its pool at the Finish, so it keeps a game Archived after it (readPool).
   * A banned game is not in it (#666): a ban takes it out of the Game pool for good.
   */
  pool: { pool: string[] }
  /** The toss the Event read shows: the latest one made in the Running Session, null without one. */
  toss: { toss: CoinRow | null }
  /** Every ban and pass of the Event (#666), in the order they were made. */
  bans: { bans: BanRow[] }
  /** Every turn of Pick & Ban in the Event (#1068), in start order, and every choice made in them, by turn and Party. A cancelled or discarded turn has no choices left. */
  turns: { turns: TurnRow[], choices: ChoiceRow[] }
}

/** What every state holds, whatever parts it has read: the locked or loaded Event row, its settings (null when not set up) and the request's clock. */
export interface BaseState { eventRow: EventRow, settings: EventSettings | null, now: Date }
export type EventState<P extends StatePart = never> = BaseState & UnionToIntersection<PartFacts[P]>

/** The row shapes the statements return, by part. `rounds` is the joined statement: one row per Round, draw and Place. */
interface PartRows {
  sessions: SessionRow[]
  members: MemberRow[]
  teams: PartFacts['teams']['teams']
  rounds: { round: RoundRow, game: GameRow | null, draw: DrawRow | null, place: PlaceRow | null }[]
  vetoes: VetoRow[]
  bonus: number[]
  pool: string[]
  toss: CoinRow | null
  bans: BanRow[]
  turns: { turn: TurnRow, choice: ChoiceRow | null }[]
}
export type StateRows<P extends StatePart> = { [K in P]: PartRows[K] }

/** The key a part leaves in the state, to tell which parts a state has. */
const PART_KEY = { sessions: 'sessions', members: 'members', teams: 'teams', rounds: 'rounds', vetoes: 'vetoes', bonus: 'bonusTeams', pool: 'pool', toss: 'toss', bans: 'bans', turns: 'turns' } as const satisfies Record<StatePart, string>

/** Whether the state has read these parts (a type guard: the state keeps what it had and gains what they hold). */
export function hasParts<S extends BaseState, P extends StatePart>(state: S, parts: readonly P[]): state is S & EventState<P> {
  return parts.every(part => PART_KEY[part] in state)
}

/** What the Results make of the Event: its Pairings under a Pairing plan, and its Standings and end. Composed when the Rounds are folded, and again on a changed Event row (withEventRow). */
function outcomeFacts(eventRow: EventRow, settings: EventSettings | null, roundList: PartFacts['rounds']['rounds'], results: readonly ResultEntry[]): Pick<PartFacts['rounds'], 'pairings' | 'standing'> {
  const placesOf = new Map(results.map(entry => [entry.round.id, entry.places]))
  const pairings = pairingsOf(eventRow, settings, roundList.map(({ round }) => ({ id: round.id, pairing: round.pairing, putBackAt: round.putBackAt, places: placesOf.get(round.id) ?? null })))
  return { pairings, standing: settings === null ? null : standingOf(settings, pairings, results.map(entry => entry.places)) }
}

function foldRounds(eventRow: EventRow, settings: EventSettings | null, rows: PartRows['rounds']): PartFacts['rounds'] {
  const roundList = new Map<string, PartFacts['rounds']['rounds'][number]>()
  const drawList = new Map<string, DrawRow>()
  // The Places of each Round by team: the primary key is (round, team), so a team's Place is one row however often the join repeats it.
  const placeList = new Map<string, Map<number, ResultEntry['places'][number]>>()
  for (const row of rows) {
    if (!roundList.has(row.round.id)) roundList.set(row.round.id, { round: row.round, game: row.game })
    if (row.draw) drawList.set(row.draw.id, row.draw)
    if (row.place) {
      const places = placeList.get(row.round.id) ?? new Map()
      placeList.set(row.round.id, places)
      places.set(row.place.team, { team: row.place.team, place: row.place.place, score: row.place.score })
    }
  }
  // A Round with a Result has its Places in the same transaction (the Result is written under the lock), so resultAt is the one test.
  const results = [...roundList.values()]
    .filter(entry => entry.round.resultAt !== null)
    .sort((a, b) => (a.round.number ?? 0) - (b.round.number ?? 0))
    .map(entry => ({
      round: entry.round,
      game: entry.game,
      places: [...(placeList.get(entry.round.id)?.values() ?? [])].sort((a, b) => a.place - b.place || a.team - b.team),
    }))
  return {
    rounds: [...roundList.values()],
    draws: [...drawList.values()],
    results,
    ...outcomeFacts(eventRow, settings, [...roundList.values()], results),
  }
}

type AllFacts = UnionToIntersection<PartFacts[StatePart]>

/** The facts of the parts these rows carry. A part that is not in `rows` leaves no key. */
function factsOf(eventRow: EventRow, settings: EventSettings | null, rows: Partial<PartRows>): Partial<AllFacts> {
  const facts: Partial<AllFacts> = {}
  if (rows.sessions) facts.sessions = rows.sessions
  if (rows.members) facts.members = rows.members
  if (rows.teams) facts.teams = rows.teams
  if (rows.rounds) Object.assign(facts, foldRounds(eventRow, settings, rows.rounds))
  if (rows.vetoes) facts.vetoes = rows.vetoes
  if (rows.bonus) facts.bonusTeams = rows.bonus
  if (rows.pool) facts.pool = rows.pool
  if (rows.toss !== undefined) facts.toss = rows.toss
  if (rows.bans) facts.bans = rows.bans
  if (rows.turns) {
    // The joined statement repeats a turn once per choice: each turn once, in the statement's order.
    facts.turns = [...new Map(rows.turns.map(row => [row.turn.id, row.turn])).values()]
    facts.choices = rows.turns.flatMap(row => (row.choice ? [row.choice] : []))
  }
  return facts
}

/**
 * The state from rows already read, pure: what the reader assembles with, and what a test feeds with in-memory rows. `rows` has one entry per
 * part the state carries; the joined Rounds rows are folded here, each Round once, each draw once, each Place once.
 */
export function eventStateOf<P extends StatePart>(eventRow: EventRow, now: Date, rows: StateRows<P>): EventState<P> {
  const settings = settingsFromRow(eventRow)
  // The one cast of the module: the public signatures carry the parts, and `factsOf` builds exactly the keys of the rows it was given.
  return { eventRow, settings, now, ...factsOf(eventRow, settings, rows) } as unknown as EventState<P>
}

/**
 * Reads the parts, each one statement, at the same time. The Coin flip is read after the Sessions, since it belongs to the Running Session,
 * so asking for it without them throws (`known`: Sessions the caller has already read).
 */
async function readRows<P extends StatePart>(db: Db, eventRow: EventRow, parts: readonly P[], known: SessionRow[] | undefined): Promise<Partial<PartRows>> {
  const wanted = new Set<StatePart>(parts)
  if (wanted.has('toss') && !wanted.has('sessions') && known === undefined) throw new Error('The Coin flip is read after the Sessions: ask for `sessions` with `toss`')
  // A drizzle query runs each time it is awaited: Promise.resolve runs it once, now, and the Coin flip waits for those results.
  const run = <T>(query: PromiseLike<T>): Promise<T> => Promise.resolve(query)
  const reads: { [K in StatePart]?: Promise<PartRows[K]> } = {}
  if (wanted.has('sessions')) reads.sessions = run(eventSessions(db, eventRow.id))
  if (wanted.has('members')) reads.members = run(readMembers(db, eventRow.id))
  if (wanted.has('teams')) reads.teams = run(db.select({ position: eventTeams.position, frozenName: eventTeams.frozenName }).from(eventTeams).where(eq(eventTeams.eventId, eventRow.id)))
  if (wanted.has('rounds')) reads.rounds = run(readRounds(db, eventRow.id))
  if (wanted.has('vetoes')) reads.vetoes = run(readVetoes(db, eventRow.id))
  if (wanted.has('bonus')) reads.bonus = run(readBonusTeams(db, eventRow.id))
  if (wanted.has('pool')) reads.pool = run(readPool(db, eventRow))
  if (wanted.has('toss')) reads.toss = (reads.sessions ?? Promise.resolve(known!)).then(sessions => readToss(db, sessions))
  if (wanted.has('bans')) reads.bans = run(db.select().from(bans).where(eq(bans.eventId, eventRow.id)).orderBy(asc(bans.madeAt), asc(bans.forRound), asc(bans.team)))
  if (wanted.has('turns')) reads.turns = run(readTurns(db, eventRow.id))
  const found: Partial<PartRows> = {}
  await Promise.all([
    reads.sessions?.then((rows) => { found.sessions = rows }),
    reads.members?.then((rows) => { found.members = rows }),
    reads.teams?.then((rows) => { found.teams = rows }),
    reads.rounds?.then((rows) => { found.rounds = rows }),
    reads.vetoes?.then((rows) => { found.vetoes = rows }),
    reads.bonus?.then((rows) => { found.bonus = rows }),
    reads.pool?.then((rows) => { found.pool = rows }),
    reads.toss?.then((row) => { found.toss = row }),
    reads.bans?.then((rows) => { found.bans = rows }),
    reads.turns?.then((rows) => { found.turns = rows }),
  ])
  return found
}

/**
 * The state of an Event with these parts, read in the caller's transaction or on the pool. A write route calls it inside its `changeEvent`
 * callback, so the lock is held and due draws are settled; the Event read calls it without a lock, and the Rounds statement is its one snapshot.
 */
export async function readEventState<P extends StatePart>(db: Db, eventRow: EventRow, now: Date, parts: readonly P[]): Promise<EventState<P>> {
  const rows = await readRows(db, eventRow, parts, undefined)
  // `readRows` returned the parts asked for.
  return eventStateOf(eventRow, now, rows as StateRows<P>)
}

/** The state with more parts read: only those it does not have yet, so no part is read twice. A route reads the heavy parts lazily, after its early refusals. */
export async function withParts<S extends BaseState, P extends StatePart>(db: Db, state: S, parts: readonly P[]): Promise<S & EventState<P>> {
  const missing = parts.filter(part => !(PART_KEY[part] in state))
  const rows = await readRows(db, state.eventRow, missing, hasParts(state, ['sessions']) ? state.sessions : undefined)
  return { ...state, ...factsOf(state.eventRow, state.settings, rows) } as unknown as S & EventState<P>
}

/**
 * The state of a change that wrote its own Event row (#1070: „Letztes Spiel“ raises the Game count, then spins on the raised one): the settings are
 * read from the new row and the Standings counted again under them, so no rule sees the row from before; nothing is read again.
 */
export function withEventRow<S extends BaseState>(state: S, eventRow: EventRow): S {
  const settings = settingsFromRow(eventRow)
  const { rounds: roundList, results } = state as Partial<EventState<'rounds'>>
  return { ...state, eventRow, settings, ...(roundList && results && outcomeFacts(eventRow, settings, roundList, results)) }
}

/** One statement for the turns of Pick & Ban and their choices (#1068): a choice is never seen without its turn. A turn without a choice is one row. */
function readTurns(db: Db, eventId: string): Promise<PartRows['turns']> {
  return db
    .select({ turn: pickbanTurns, choice: pickbanChoices })
    .from(pickbanTurns)
    .leftJoin(pickbanChoices, eq(pickbanChoices.turnId, pickbanTurns.id))
    .where(eq(pickbanTurns.eventId, eventId))
    .orderBy(asc(pickbanTurns.startedAt), asc(pickbanTurns.id), asc(pickbanChoices.team))
}

/** The Members of the Event with their profile, in the order they joined. */
function readMembers(db: Db, eventId: string): Promise<MemberRow[]> {
  return db
    .select({ id: users.id, name: users.name, displayName: users.displayName, image: users.image, profileImageKey: users.profileImageKey, deletedAt: users.deletedAt, zone: eventMembers.zone, team: eventMembers.team, teamWord: eventMembers.teamWord, teamJoinedAt: eventMembers.teamJoinedAt })
    .from(eventMembers)
    .innerJoin(users, eq(eventMembers.userId, users.id))
    .where(eq(eventMembers.eventId, eventId))
    .orderBy(asc(eventMembers.joinedAt))
}

/**
 * One statement for the Rounds, their games, their draws and their Places (Spec N6, #274, Spec N2 #288): a spin or a Result that commits
 * between two statements would give a draw whose Round the response lacks, or a Round open with its Result. Folded in `eventStateOf`:
 * each Round once, in start order, every draw once, and every Place once.
 */
function readRounds(db: Db, eventId: string): Promise<PartRows['rounds']> {
  return db
    .select({ round: rounds, game: games, draw: draws, place: roundPlaces })
    .from(rounds)
    .leftJoin(games, eq(rounds.gameId, games.id))
    .leftJoin(draws, eq(draws.roundId, rounds.id))
    .leftJoin(roundPlaces, eq(roundPlaces.roundId, rounds.id))
    .where(eq(rounds.eventId, eventId))
    .orderBy(asc(rounds.startedAt), asc(rounds.id))
}

/** `drawVetoEndsAt` is the end of the draw's window, which the Draw timeline (windowEnded, vetoesSealed) asks whether it has passed. */
function readVetoes(db: Db, eventId: string): Promise<VetoRow[]> {
  return db
    .select({ drawId: vetoes.drawId, team: vetoes.team, userId: vetoes.userId, castAt: vetoes.castAt, drawVetoEndsAt: draws.vetoEndsAt })
    .from(vetoes)
    .innerJoin(draws, eq(vetoes.drawId, draws.id))
    .innerJoin(rounds, eq(draws.roundId, rounds.id))
    .where(eq(rounds.eventId, eventId))
}

async function readBonusTeams(db: Db, eventId: string): Promise<number[]> {
  const found = await db.select({ team: bonusVetoes.team }).from(bonusVetoes).where(eq(bonusVetoes.eventId, eventId))
  return found.map(row => row.team)
}

/**
 * The ids of the games in the Game pool, in the order of their names (the order the pools show them in). Only games of the Event's Host's library
 * count (#722, ADR 0018): a foreign pool row is on no wheel, in no count and in no draw. An Archived game is the same (#725, spec #717 § B):
 * on no wheel, in no count and in no draw, whatever reads the games left (the spin, the pool warning, the picker). The pool rows are not touched, so a
 * restore needs no write. A Round or a Draw that already holds the game keeps it: they do not read the pool. A finished Event draws nothing any more,
 * and its pool is the pool as the Event ended (#1028, #1031, spec #1029 § The uncover after the Finish): a game the Host archives after the Finish
 * stays in it and on that wheel (wheelAtFinishOf), one archived before the Finish stays out, as it was off the wheel then. Decided by the game's
 * `archived_at` against the Event's `finished_at`; an Event finished before that column (null) keeps every Archived game.
 * A game a Party banned (#666, GLOSSARY: Ban) is out of the pool for good, in the same statement: on no wheel, in no count and in no draw, also
 * when Loser's Advantage is switched off later, and no Round put back brings it in again.
 */
async function readPool(db: Db, eventRow: Pick<EventRow, 'id' | 'hostId' | 'phase' | 'finishedAt'>): Promise<string[]> {
  const found = await unbannedPoolGames(db, eventRow.id, eventRow.hostId, beforeFinish(eventRow.phase) ? 'no' : (eventRow.finishedAt ?? 'any'))
  return found.map(row => row.id)
}

/**
 * The toss the Event read shows and the coin rule asks (#235): the latest toss made in the Running Session (`session_id`, #259; no time
 * comparison), else none. Nothing is shown without a Running Session, so the Session end clears it, and a toss without a Session (one the
 * 0.7 code wrote during the switch-over) belongs to none.
 */
async function readToss(db: Db, sessions: readonly SessionRow[]): Promise<CoinRow | null> {
  const running = runningOf(sessions)
  if (!running) return null
  const [row] = await db.select().from(coinTosses).where(eq(coinTosses.sessionId, running.id)).orderBy(desc(coinTosses.startedAt)).limit(1)
  return row ?? null
}

// The seats.

/** The place a Member stands in, or null for a User who is no Member of the Event. */
export function seatOf(state: EventState<'members'>, userId: string): Place | null {
  const row = state.members.find(member => member.id === userId)
  return row ? placeOf(row) : null
}

/** The Party a User plays in: the team of a Member on a team seat; null on the Stands and for a User who is no Member. */
export function partyOf(state: EventState<'members'>, userId: string): number | null {
  const place = seatOf(state, userId)
  return place?.zone === 'team' ? place.team : null
}

function seatsOf(state: EventState<'members'>) {
  return countSeats(state.members.map(placeOf))
}

/** The Rounds of the state without their games: what the Round rules take. */
export function roundRowsOf(state: EventState<'rounds'>): RoundRow[] {
  return state.rounds.map(({ round }) => round)
}

/** The Round that waits for a respin (shared/rounds.ts waitsForRespin), if any: the next Draw goes into it. Parts: rounds. */
export function respinRoundOf(state: EventState<'rounds'>): RoundRow | undefined {
  return roundRowsOf(state).find(round => waitsForRespin(round, state.draws))
}

/**
 * Under a Pairing plan the Pairing the next Draw is for, or why there is none now (shared/pairing-plan.ts nextPairing, #693); undefined in every other
 * Event. In Pick & Ban a running turn and a Waiting pick keep the Pairing they are for; `gameId` asks for the Draw of that game, which may be another pick
 * than the first. Parts: rounds, and under Pick & Ban pool and turns.
 */
export function nextPairingOf(state: EventState<'rounds'> & Partial<EventState<'pool' | 'turns'>>, gameId?: string): NextPairing | undefined {
  if (state.pairings === null) return undefined
  return nextPairing(state.pairings, respinRoundOf(state)?.id, hasParts(state, ['pool', 'turns']) ? heldPairingOf(state, gameId) : undefined)
}

/** The Pairing a running turn, else the Waiting pick of `gameId`, else the first Waiting pick is for (#693). Parts: rounds, pool, turns. */
function heldPairingOf(state: EventState<'rounds' | 'pool' | 'turns'>, gameId?: string): number | null | undefined {
  const waiting = waitingOf(state)
  return runningTurn(state.turns)?.pairing ?? (waiting.find(pick => pick.gameId === gameId) ?? waiting[0])?.pairing
}

/** The Waiting picks of Pick & Ban now (shared/pick-ban.ts waitingPicks). Parts: rounds, pool, turns. */
function waitingOf(state: EventState<'rounds' | 'pool' | 'turns'>): WaitingPick[] {
  const { turns, choices, pool, draws, pairings } = state
  const plan = pairings ? { pairings, respinRoundId: respinRoundOf(state)?.id ?? null } : undefined
  return waitingPicks({ turns, choices, pool, draws, rounds: roundRowsOf(state), plan })
}

/** The Pairing a Round plays, with its two Parties; undefined in an Event without a Pairing plan and for a Round that was put back. Parts: rounds. */
function pairingOfRound(state: EventState<'rounds'>, roundId: string): (Pairing & { parties: number[] }) | undefined {
  const pairing = state.pairings?.find(entry => entry.roundId === roundId)
  return pairing && { ...pairing, parties: partiesOf(pairing) ?? [] }
}

// The rules and their reasons. Each runs a rule of `shared/` on the state's facts, in the rule's own order.

/** Whether Team choice is open for the Event and whether its first Session has started (#164: any Session with `started_at`, also one that has ended). The move and the Event read both ask here. */
export function teamChoiceOf(state: EventState<'sessions'>) {
  const { settings, sessions } = state
  const started = hasStarted(sessions)
  return { settings, started, open: teamChoiceOpen({ settings, hasDatedSession: sessions.some(row => row.startsAt !== null), started }) }
}

/**
 * The start rule for the Event (#164): the Session that would start next (the earliest dated one that has not started), with the number it
 * is shown with, and why it cannot start now, null when it can. Under a Pairing plan (#693) the first start, which draws the plan, asks every Party; a
 * later one asks what setting the next game asks (setReason): the two of the next Pairing, and nobody while the Pairings left wait for a Result or none is
 * left. A Party that is short or gone holds up its next Pairing and nothing before it (#694). So an Event with a plan reads its Rounds for it
 * (startPartsOf). Parts: sessions, members, and under a Pairing plan rounds, with pool and turns under Pick & Ban.
 */
export function startOf(state: EventState<'sessions' | 'members'> & Partial<EventState<'rounds' | 'pool' | 'turns'>>): { next: (SessionRow & { number: number | null }) | null, rejection: StartRejection | null } {
  if (state.settings?.pairingPlan && !hasParts(state, ['rounds'])) throw new Error('The Event state lacks the Rounds: an Event with a Pairing plan reads them for the start rule (#693)')
  const pairing = hasParts(state, ['rounds']) && hasStarted(state.sessions) ? nextPairingOf(state) : undefined
  const parties = typeof pairing === 'string' ? [] : pairing?.parties
  return {
    next: nextSession(numberedSessions([...state.sessions])),
    rejection: startRejection({ settings: state.settings, sessions: state.sessions, seats: seatsOf(state), parties }),
  }
}

/** The parts the start rule runs on for this Event: the Rounds too under a Pairing plan (#693), and what names the Pairing a pick of Pick & Ban holds. */
export function startPartsOf(eventRow: Pick<EventRow, 'pairingPlan' | 'selectionMode'>): ('sessions' | 'members' | 'rounds' | 'pool' | 'turns')[] {
  if (!eventRow.pairingPlan) return ['sessions', 'members']
  return isPickBan(eventRow) ? ['sessions', 'members', 'rounds', 'pool', 'turns'] : ['sessions', 'members', 'rounds']
}

/** Why a User cannot move `userId` to `to` now (shared/board.ts moveRejection), or `member_not_found` for a User the Event does not have. Parts: sessions, members. */
export function moveReason(state: EventState<'sessions' | 'members'>, move: MoveRequest): MoveRejection | 'member_not_found' | null {
  const check = moveCheckOf(state, move)
  return check ? moveRejection(check) : 'member_not_found'
}

/** Why the Host cannot swap `userId` with the Player on the Seat `to` now (shared/board.ts swapRejection, #1120), or `member_not_found`. Parts: sessions, members. */
export function swapReason(state: EventState<'sessions' | 'members'>, move: MoveRequest & { to: SeatPlace }, seen: SwapCheck['seen']): SwapRejection | 'member_not_found' | null {
  const check = moveCheckOf(state, move)
  if (!check) return 'member_not_found'
  const occupant = seatedPlayers(state.members, move.to.team).find(({ position }) => position === move.to.team)?.member.id ?? null
  return swapRejection({ ...check, ffa: isFfa(state.settings), seen, occupant })
}

type SeatPlace = Extract<Place, { zone: 'team' }>
interface MoveRequest { actorId: string, userId: string, to: Place }

/** The facts of a move for the board's rules; null for a User who is no Member of the Event. */
function moveCheckOf(state: EventState<'sessions' | 'members'>, { actorId, userId, to }: MoveRequest): MoveCheck | null {
  const from = seatOf(state, userId)
  if (!from) return null
  const { settings, started, open } = teamChoiceOf(state)
  return { actorId, actorIsHost: state.eventRow.hostId === actorId, userId, from, to, settings, teamChoiceOpen: open, started, seats: seatsOf(state) }
}

/**
 * Why the Host cannot set the next game now, or null (shared/rounds.ts setRejection). While a turn of Pick & Ban runs, no game is set (#1068): the
 * state of such an Event has its turns here, and one that lacks them is a caller's mistake, not a turn that does not run. Parts: sessions, members,
 * rounds, and under Pick & Ban turns.
 */
export function setReason(state: EventState<'sessions' | 'members' | 'rounds'> & Partial<EventState<'pool' | 'turns'>>, isHost: boolean): SetRejection | null {
  if (isPickBan(state.settings) && state.turns === undefined) throw new Error('The Event state lacks the turns: a Pick & Ban Event reads them for the set rule (#1068)')
  return setRejection({ isHost, settings: state.settings, sessions: state.sessions, seats: seatsOf(state), rounds: roundRowsOf(state), draws: state.draws, turnRunning: runningTurn(state.turns ?? []) !== undefined, next: nextPairingOf(state) })
}

/** The parts the set rule runs on for this Event: the turns too under Pick & Ban, where a running turn refuses a set (#1068). */
export function setPartsOf(eventRow: Pick<EventRow, 'selectionMode'>): ('sessions' | 'members' | 'rounds' | 'pool' | 'turns')[] {
  return isPickBan(eventRow) ? ['sessions', 'members', 'rounds', 'pool', 'turns'] : ['sessions', 'members', 'rounds', 'pool']
}

/** The facts of Pick & Ban now (shared/pick-ban.ts): the running turn, the waiting picks, the open games, the free places and what they are counted from. */
export interface PickBanFacts {
  running: TurnRow | undefined
  /** The Parties that have chosen in the running turn: the writer's truth, which no read sends (CODING_STANDARDS § Secrecy). */
  chosen: number[]
  waiting: WaitingPick[]
  open: string[]
  places: number
  /** The Rounds started (a put-back one does not count). */
  started: number
  /** The Parties with a Player now, ascending. */
  seated: number[]
  /** The Parties a turn started now would count: those seated, under a Pairing plan only the next Pairing's (#693). */
  counted: number[]
  /** Whether the game that decides a Tie is still to be played (`tieGamePending`). */
  tieGame: boolean
}

/**
 * The facts every rule of Pick & Ban asks (#1068, spec #1066 § Turns), from one place: the page's read and the routes cannot count the open games or
 * the places differently. The pool has no banned game (`readPool`), so the open games need no rule for a ban. A pick whose game left the pool is
 * marked on its row (`endWaitingPicks` in pick-ban.ts) and waits no more. Parts: members, rounds, pool, turns.
 */
export function pickBanOf(state: EventState<'members' | 'rounds' | 'pool' | 'turns'>): PickBanFacts {
  const rounds = roundRowsOf(state)
  const waiting = waitingOf(state)
  const running = runningTurn(state.turns)
  const started = roundsStarted(rounds)
  const seated = seatedParties(seatsOf(state))
  const next = nextPairingOf(state)
  return {
    running,
    chosen: running ? state.choices.filter(choice => choice.turnId === running.id).map(choice => choice.team) : [],
    waiting,
    open: openGames({ pool: state.pool, draws: state.draws, rounds, waiting }),
    // Under a Pairing plan the turn is for the next Pairing's one game, and a pick that waits has that place (#693).
    places: next === undefined
      ? freePlaces({ gameCount: state.settings?.gameCount ?? 0, roundsStarted: started, waiting: waiting.length })
      : typeof next === 'string' || waiting.length > 0 ? 0 : 1,
    started,
    seated,
    counted: next === undefined ? seated : typeof next === 'string' ? [] : seated.filter(team => next.parties.includes(team)),
    tieGame: tieGamePending(state.eventRow.lastGameAt, rounds),
  }
}

/** Why the Host cannot start a turn of this kind now, or null (shared/pick-ban.ts turnStartRejection): the rule the route enforces and the Event read shows. Parts: sessions, members, rounds, pool, turns. */
export function turnStartReason(state: EventState<'sessions' | 'members' | 'rounds' | 'pool' | 'turns'>, isHost: boolean, kind: PickBanKind, facts: PickBanFacts = pickBanOf(state)): TurnStartRejection | null {
  return turnStartRejection({ kind, isHost, settings: state.settings, sessions: state.sessions, seats: seatsOf(state), running: facts.running !== undefined, tieGame: facts.tieGame, open: facts.open.length, places: facts.places, next: nextPairingOf(state) })
}

/** Why the Host cannot take `gameId` out of the Event now, or null (shared/pick-ban.ts takeOutRejection, #1070). Parts: members, rounds, pool, turns. */
export function takeOutReason(state: EventState<'members' | 'rounds' | 'pool' | 'turns'>, isHost: boolean, gameId: string, facts: PickBanFacts = pickBanOf(state)): TakeOutRejection | null {
  return takeOutRejection({ isHost, settings: state.settings, running: facts.running !== undefined, waiting: facts.waiting, gameId })
}

/** Why `userId` cannot choose `gameId` in the turn `turnId` now, or null (shared/pick-ban.ts choiceRejection). Parts: members, rounds, pool, turns. */
export function choiceReason(state: EventState<'members' | 'rounds' | 'pool' | 'turns'>, userId: string, turnId: string, gameId: string, facts: PickBanFacts = pickBanOf(state)): ChoiceRejection | null {
  return choiceRejection({ running: facts.running, turnId, team: partyOf(state, userId), chosen: facts.chosen, gameId, open: facts.open, now: state.now })
}

/** The games left on the wheel: the pool minus every game taken in this Event. Parts: rounds, pool. */
export function gamesLeftOf(state: EventState<'rounds' | 'pool'>): string[] {
  return gamesLeft(state.pool, state.draws, roundRowsOf(state))
}

/** The facts the spin's rule and every catch-up turn run on (shared/catchup.ts RoundInput). Parts: sessions, members, rounds, pool. */
function roundInputOf(state: EventState<'sessions' | 'members' | 'rounds' | 'pool'>): RoundInput {
  return { settings: state.settings, sessions: state.sessions, seats: seatsOf(state), rounds: roundRowsOf(state), draws: state.draws, left: gamesLeftOf(state), next: nextPairingOf(state) }
}

/**
 * Why the Host cannot spin the wheel now, or null (shared/catchup.ts hostSpinRejection): the reasons of setting a game, then the wheel and the
 * games left, and under Loser's Pick the one Trailing Party whose turn it is to pick (#665). Under Pick & Ban the spin of the game that decides a Tie
 * (#1070, shared/pick-ban.ts lastGameSpinRejection), whose state reads the turns too (setPartsOf). Parts: sessions, members, rounds, pool, and under Pick & Ban turns.
 */
export function spinReason(state: EventState<'sessions' | 'members' | 'rounds' | 'pool'> & Partial<EventState<'turns'>>, isHost: boolean): HostSpinRejection | null {
  // Pick & Ban spins only for the game that decides a Tie (#1070, decision 4 on #1066), with the set's reasons, its running turn included (setReason).
  if (isPickBan(state.settings)) return lastGameSpinRejection({ set: setReason(state, isHost), tieGame: tieGamePending(state.eventRow.lastGameAt, roundRowsOf(state)), left: gamesLeftOf(state).length })
  return hostSpinRejection({ ...roundInputOf(state), isHost, trailing: trailingOf(state) })
}

/**
 * The Trailing Parties now (shared/finish.ts trailingTeams, GLOSSARY: Trailing Party): the team positions on the last rank of the Standings, none
 * before the first Result, while every Party shares one rank, and for an Event that is not set up. The one place the server asks who trails;
 * a caller asks while a Session runs. Nobody trails in a bracket (#693): who is still in has won everything. In a League it is the one of the next Pairing's
 * two Parties that stands lower (#694, shared/league.ts trailingInPairing), and nobody while they share a rank. Parts: rounds.
 */
export function trailingOf(state: EventState<'rounds'>): number[] {
  if (state.standing === null) return []
  if (state.pairings === null) return trailingTeams(state.standing.standings, state.results.length > 0)
  const next = nextPairingOf(state)
  return state.settings?.pairingPlan?.kind === 'league' && typeof next === 'object' ? trailingInPairing(state.standing.standings, next.parties) : []
}

/**
 * The ban turn of Loser's Advantage now (shared/catchup.ts banTurn, #666): which Round a ban is for, why none is open, and each Trailing Party with
 * what it did. The spin's own facts decide whether a new Round can be drawn, so the turn closes with whatever stops the spin, and it stays closed
 * while a drawn game awaits its Result. Parts: sessions, members, rounds, pool, bans.
 */
export function banTurnOf(state: EventState<'sessions' | 'members' | 'rounds' | 'pool' | 'bans'>): BanTurn {
  return banTurn({ loserAdvantage: state.settings?.loserAdvantage ?? false, round: roundInputOf(state), trailing: trailingOf(state), bans: state.bans })
}

/** Why `userId` cannot ban or pass now, or null (shared/catchup.ts banRejection): the rule the routes enforce and the Event read shows. Parts: sessions, members, rounds, pool, bans. */
export function banReason(state: EventState<'sessions' | 'members' | 'rounds' | 'pool' | 'bans'>, userId: string): BanRejection | null {
  return banRejection(banTurnOf(state), partyOf(state, userId))
}

/**
 * The pick turn of Loser's Pick now (shared/catchup.ts pickTurn, #665): which Round the game is for, why no turn is open, who trails and which
 * Party picks, or that the wheel decides. Parts: sessions, members, rounds, pool.
 */
export function pickTurnOf(state: EventState<'sessions' | 'members' | 'rounds' | 'pool'>): PickTurn {
  return pickTurn({ round: roundInputOf(state), trailing: trailingOf(state) })
}

/** Why `userId` cannot pick the next game now, or null (shared/catchup.ts pickRejection): the rule the route enforces and the Event read shows. Parts: sessions, members, rounds, pool. */
export function pickReason(state: EventState<'sessions' | 'members' | 'rounds' | 'pool'>, userId: string): PickRejection | null {
  return pickRejection(pickTurnOf(state), partyOf(state, userId))
}

/**
 * Each Party's Vetoes left (index 0 = team 1) counting these casts: the Party's allowance (its own number under a Handicap, #817) and its Bonus Vetoes, less the casts given.
 * The Event read passes the casts a viewer may know (knownVetoRows), so no number gives a sealed Veto away; a writer asks `vetoesLeftOf`.
 * An Event that is not set up has no Parties. In a Selection mode without Vetoes (Pick & Ban, #664) every Party has none: a Bonus Veto granted before
 * the mode changed to it counts nothing, so no Veto window opens. Parts: bonus.
 */
export function vetoesLeftCounting(state: EventState<'bonus'>, casts: readonly Pick<VetoRow, 'team'>[]): number[] {
  const { settings } = state
  const bonusTeams = eventKnowsVetoes(settings) ? state.bonusTeams : []
  return vetoesLeftByParty({ allowances: settings ? partyVetoAllowances(settings) : [], bonusTeams, castTeams: casts.map(cast => cast.team) })
}

/** Each Party's Vetoes left from ALL casts, sealed ones too: the writer's truth. It is for writers; a read section never calls it (CODING_STANDARDS § Secrecy). Parts: vetoes, bonus. */
export function vetoesLeftOf(state: EventState<'vetoes' | 'bonus'>): number[] {
  return vetoesLeftCounting(state, state.vetoes)
}

/**
 * Each Party's Vetoes left as far as they count for the next Draw: under a Pairing plan (#693) only the next Pairing's two Parties can veto it, so the others
 * have none here. Whether a Veto window opens is asked of these. Parts: rounds, vetoes, bonus.
 */
export function vetoesForNextDraw(state: EventState<'rounds' | 'vetoes' | 'bonus'>): number[] {
  const next = nextPairingOf(state)
  const left = vetoesLeftOf(state)
  return next === undefined ? left : left.map((vetoes, index) => (typeof next !== 'string' && next.parties.includes(index + 1) ? vetoes : 0))
}

/** Why a Result cannot be entered on the Round or corrected now, null when it can (`resultRejection`); `places` null = none sent. Parts: rounds. */
export function resultReason(state: EventState<'rounds'>, isHost: boolean, roundId: string | undefined, places: readonly ResultPlace[] | null): ResultRejection | null {
  const round = roundRowsOf(state).find(row => row.id === roundId) ?? null
  const pairing = round ? pairingOfRound(state, round.id) : undefined
  return resultRejection({
    isHost,
    settings: state.settings,
    phase: state.eventRow.phase,
    round,
    places,
    // Until the Round has its Result there is no winner to keep (#693).
    ...(pairing && { pairing: { parties: pairing.parties, keeps: winnerFixed(state.pairings!, pairing.number, respinRoundOf(state)?.id) ? pairing.winner : null, mayBeLevel: state.settings?.pairingPlan?.kind === 'league' } }),
  })
}

/** Why the Host cannot give the Pairing a Walkover for `winner`, or take it back (`null`), now; null when they can (`walkoverRejection`, #693). Parts: rounds. */
export function walkoverReason(state: EventState<'rounds'>, isHost: boolean, number: number, winner: number | null): WalkoverRejection | null {
  return walkoverRejection({ isHost, phase: state.eventRow.phase, pairings: state.pairings ?? [], number, winner, respinRoundId: respinRoundOf(state)?.id ?? null })
}

/**
 * Why `userId` cannot cast a Veto on `draw` now, or null (shared/rounds.ts vetoRejection); `draw` null is a draw the Event does not have.
 * It depends on the User's own Party only (its cast on this draw, its Vetoes left, and whether the draw is its own pick, #665), which the seal
 * never changes: the Event read asks it too. Under a Pairing plan only the two Parties of the draw's Pairing cast (#693). Parts: sessions, members, rounds, vetoes, bonus.
 */
export function vetoReason(state: EventState<'sessions' | 'members' | 'rounds' | 'vetoes' | 'bonus'>, userId: string, draw: Pick<DrawRow, 'id' | 'roundId' | 'stopAt' | 'vetoEndsAt' | 'outcome' | 'team'> | null): VetoRejection | null {
  const viewerTeam = partyOf(state, userId)
  return vetoRejection({
    viewerTeam,
    draw: draw && { stopAt: draw.stopAt, vetoEndsAt: draw.vetoEndsAt, outcome: draw.outcome, team: draw.team },
    now: state.now,
    running: runningOf(state.sessions) !== undefined,
    parties: draw ? pairingOfRound(state, draw.roundId)?.parties : undefined,
    castTeams: draw ? state.vetoes.filter(row => row.drawId === draw.id).map(row => row.team) : [],
    left: vetoesLeftOf(state)[(viewerTeam ?? 1) - 1] ?? 0,
  })
}

/** How many Bonus Vetoes each Party has (index 0 = team 1). Parts: bonus. */
export function bonusCountsOf(state: EventState<'bonus'>): number[] {
  return bonusVetoCounts(state.bonusTeams, state.settings?.teamCount ?? 0)
}

/** Why the Host cannot grant a Bonus Veto now, or null (shared/rounds.ts bonusVetoRejection); `team` null asks the Event-level reasons only. Parts: bonus. */
export function bonusVetoReason(state: EventState<'bonus'>, isHost: boolean, team: number | null): BonusVetoRejection | null {
  return bonusVetoRejection({ isHost, settings: state.settings, phase: state.eventRow.phase, team, granted: bonusCountsOf(state) })
}

/**
 * Why the Host cannot finish the Event with this outcome and these winners now, or null (shared/finish.ts finishRejection). An Event that is not
 * set up has no Standings and cannot be running, so it is `wrong_phase` after the Host's own check (#288). An early Finish waits for every
 * Round that stands without a Result (#953). Parts: rounds.
 */
export function finishReason(state: EventState<'rounds'>, isHost: boolean, request: FinishRequest): FinishRejection | null {
  const { standing } = state
  if (standing === null) return isHost ? 'wrong_phase' : 'not_host'
  const waiting = state.rounds.some(entry => waitsForResult(entry.round))
  return finishRejection({ isHost, phase: state.eventRow.phase, end: standing.end, waiting, standings: standing.standings, ...request })
}

/**
 * Why the Host cannot add the last game now, or null (shared/finish.ts lastGameRejection); `wrong_phase` for an Event that is not set up, as `finishReason`.
 * The route and the read ask it alike. Under Pick & Ban the action also spins when a game is left (#1070, decision 4 on #1066), so a running turn refuses
 * it and so does the spin's own rule on the raised Game count (`no_running_session` between Sessions); without a game left the raise stands alone.
 * Parts: rounds; under Pick & Ban sessions, members, pool and turns too.
 */
export function lastGameReason(state: EventState<'rounds'> & Partial<EventState<'sessions' | 'members' | 'pool' | 'turns'>>, isHost: boolean): LastGameRefusal | null {
  const { standing, settings } = state
  if (standing === null || settings === null) return isHost ? 'wrong_phase' : 'not_host'
  const rejection = lastGameRejection({ isHost, phase: state.eventRow.phase, end: standing.end, gameCount: settings.gameCount, planned: settings.pairingPlan !== null })
  if (rejection || !isPickBan(settings)) return rejection
  if (state.sessions === undefined || state.members === undefined || state.pool === undefined || state.turns === undefined) {
    throw new Error('The Event state lacks the parts of the spin: Pick & Ban\'s last game spins (#1070)')
  }
  const full = { ...state, sessions: state.sessions, members: state.members, pool: state.pool, turns: state.turns }
  if (runningTurn(full.turns)) return 'turn_running'
  if (gamesLeftOf(full).length === 0) return null
  return spinReason(withEventRow(full, { ...state.eventRow, gameCount: settings.gameCount + 1, lastGameAt: state.now }), isHost)
}

/**
 * Why the Host cannot uncover the Hidden wheel now, or null (shared/uncover.ts uncoverRejection, #957, #1028): in a running Event a Running Session,
 * a Hidden wheel not yet uncovered, and every Round up to the Game count with its Result; in a finished Event a Hidden wheel not yet uncovered with a
 * game left on it at the Finish (wheelAtFinishOf). An Event that is not set up has no wheel to uncover. Parts: sessions, rounds, pool.
 */
export function uncoverReason(state: EventState<'sessions' | 'rounds' | 'pool'>, isHost: boolean): UncoverRejection | null {
  const { eventRow, settings, standing } = state
  return uncoverRejection({
    isHost,
    phase: eventRow.phase,
    running: runningOf(state.sessions) !== undefined,
    hiddenWheel: settings?.hiddenWheel ?? false,
    uncovered: wheelUncoveredOf(eventRow),
    complete: standing?.end.complete ?? false,
    onWheelAtFinish: wheelAtFinishOf(state).length,
  })
}

/**
 * The games on a finished Event's wheel (#1028, spec #1029 § The uncover after the Finish): the games of its Game pool that no Draw took off the
 * wheel, in the pool's order. A game Archived after the Finish stays (readPool keeps it in a finished Event's pool, one Archived before leaves it), vetoed games left the wheel with
 * their Draw, and nothing is stored at the Finish. Empty before the Finish: a running Event's wheel is gamesLeftOf. Parts: rounds, pool.
 */
export function wheelAtFinishOf(state: EventState<'rounds' | 'pool'>): string[] {
  return state.eventRow.phase === 'finished' ? gamesLeftOf(state) : []
}

/** How many games the Draws took off a finished Event's wheel (#1031): from the draws (gamesTakenFromPool), whatever the library did with them later. Parts: rounds. */
export function wheelDrawnOf(state: EventState<'rounds'>): number {
  return gamesTakenFromPool(state.draws, roundRowsOf(state)).length
}

/**
 * Whether the Event's wheel hides its games now (#957): the Hidden wheel setting until the Host uncovers it. The wheel read and the spin ask this.
 */
export function wheelHiddenOf(state: Pick<EventState, 'eventRow' | 'settings'>): boolean {
  return wheelHidden(state.settings?.hiddenWheel ?? false, wheelUncoveredOf(state.eventRow))
}

/** Whether the Host has uncovered the Event's Hidden wheel (#957): its stored instant. The uncover rule, the wheel read and the Event read ask this. */
export function wheelUncoveredOf(eventRow: Pick<EventRow, 'wheelUncoveredAt'>): boolean {
  return eventRow.wheelUncoveredAt !== null
}

/** Why the Host cannot toss the coin now, or null (shared/coin.ts coinRejection). Parts: sessions, toss. */
export function coinReason(state: EventState<'sessions' | 'toss'>, isHost: boolean): ReturnType<typeof coinRejection> {
  return coinRejection({ isHost, sessions: state.sessions, latest: state.toss, now: state.now })
}

/**
 * What the floors of the Event's settings are read from (#147, #163, #197, #228, #231): the Players seated in each team, the Rounds started and the
 * Vetoes each Party has cast. The floors themselves are `floorsAt` (shared/settings.ts), measured at the team count the caller has parsed. The
 * Team size floor is the fullest team that remains (no Team size may push a Player out of their team), the Game count floor is the Rounds started, the
 * Veto allowance floor is the most Vetoes one Party has cast and a Handicap's floor for a team the Vetoes that Party has cast (#817), both counted from
 * the casts on draws whose window has ended (windowEnded at `now`): a floor that moved for a cast in a window still running would give a sealed Veto
 * away to the Host (#231). Parts: members, rounds, vetoes.
 */
export function floorsOf(state: EventState<'members' | 'rounds' | 'vetoes'>): FloorFacts {
  const seats = seatsOf(state)
  const highest = Math.max(0, ...Object.keys(seats).map(Number))
  const castPerTeam = new Map<number, number>()
  for (const { team, drawVetoEndsAt } of state.vetoes) if (windowEnded({ vetoEndsAt: drawVetoEndsAt }, state.now)) castPerTeam.set(team, (castPerTeam.get(team) ?? 0) + 1)
  return {
    playersPerTeam: playersPerTeam(seats, highest),
    roundsStarted: roundsStarted(roundRowsOf(state)),
    vetoesCast: Array.from({ length: Math.max(0, ...castPerTeam.keys()) }, (_, index) => castPerTeam.get(index + 1) ?? 0),
  }
}

/** Whether a game is being drawn in the Event: a Round's draw is open, the wheel spins or its Veto window runs (isBeingDrawn). Parts: rounds. */
export function roundBeingDrawnOf(state: EventState<'rounds'>): boolean {
  return roundRowsOf(state).some(round => isBeingDrawn(round, state.draws))
}

/**
 * The Team names (#161, #438) of the teams the settings call for: composed from the words of the team's Players in the order they joined it, null for
 * no words (the colour's name). The composition is `composeTeamNames` in shared/board.ts, which the Archive calls too (#883). A stored name (event_teams, read only in an Event finished before 0.12; the
 * previous deployment may still write rows) counts only in a finished Event and only for a team that has a row: null there is the colour's name
 * even when words exist. Parts: members, teams.
 */
export function teamNamesOf(state: EventState<'members' | 'teams'>): { position: number, name: string | null }[] {
  return composeTeamNames({ members: state.members, teamCount: state.settings?.teamCount ?? 0, stored: beforeFinish(state.eventRow.phase) ? null : state.teams })
}
