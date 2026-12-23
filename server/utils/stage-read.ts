import { eq, inArray } from 'drizzle-orm'
import { games } from '../db/schema'
import { placePointsOf } from '../domain/pairings'
import { WHEEL_UNKNOWN } from '../domain/wheel'
import { drawGameKnown, windowEnded } from '../../shared/draw-timeline'
import { bansToCome, bansToComeInLeague, comingGameNumber, comingRound } from '../../shared/catchup'
import { isOpen, poolWarning, roundsStarted, waitsForRespin, type PoolWarning } from '../../shared/rounds'
import { runningOf } from '../../shared/session-state'
import type { EventView } from '../../shared/event'
import type { BanView, BonusVetoView, FinishedWheelView, LeagueView, PairingPlanView, PickBanLastView, PickBanTieSpinView, PickBanTurnView, PickBanView, PickView, ResultView, RoundView, VetoView, WheelView } from '../../shared/stage'
import { leagueDaysOff, leagueTable } from '../../shared/league'
import { isDecided, pairingState, partiesLeft, type LeaguePoints, type Pairing } from '../../shared/pairing-plan'
import { drawCandidates, pickBanPoolWarning } from '../../shared/pick-ban'
import type { RoundGame } from '../../shared/game'
import { leadersOf, outcomeOf } from '../../shared/finish'
import { eventHasWheel, eventKnowsVetoes, isLosersPick, isPickBan } from '../../shared/settings'
import type { Db } from './db'
import type { EventRow } from './event-access'
import {
  banReason,
  banTurnOf,
  bonusCountsOf,
  bonusVetoReason,
  finishReason,
  gamesLeftOf,
  hasParts,
  lastGameReason,
  nextPairingOf,
  partyOf,
  pickBanOf,
  pickReason,
  pickTurnOf,
  roundBeingDrawnOf,
  roundRowsOf,
  setReason,
  spinReason,
  trailingOf,
  turnStartReason,
  uncoverReason,
  vetoReason,
  vetoesLeftCounting,
  walkoverReason,
  wheelAtFinishOf,
  wheelDrawnOf,
  wheelHiddenOf,
  wheelUncoveredOf,
  type ChoiceRow,
  type EventState,
  type PickBanFacts,
  type StatePart,
  type TurnRow,
} from './event-state'
import type { Viewer } from './event-read'
import { roundGameView } from './library'
import { readClip } from './clip'
import { countdownView, readCountdown } from './countdown'
import { coinView } from './coin'
import { ceremonyShownOf, ceremonyViewOf } from '../domain/ceremony'
import type { DrawRow } from './rounds'
import { knownVetoRows } from './vetoes'

// The stage sections of the Event read (#256, review 0.7 Q1): the round family, the Results, the Standings and the end (#274),
// the Lucky Wheel, the clip, the Countdown, the Coin flip, the Award ceremony and the Bonus Vetoes. Each section takes the same context and returns
// its own fields of EventView; the handler (server/api/e/[slug].get.ts) runs them together. A new stage piece is one entry in `stageSections`.
// The facts come from the Event state the handler read once (event-state.ts, #416): the sections read no fact of their own, and every reason
// the dock shows is the state's rule that the route enforces. The state holds the writer's truth (all draws and their games, every Veto cast);
// what a viewer may know of it is the step each section takes on top (drawGameKnown, knownVetoRows). What stays a read of its own is what no
// rule asks: the wheel's slices and cards, the clip's draw and the Countdown's row.

/** The parts the Event read always reads, at the same time as the poll's rows. */
export const READ_PARTS = ['sessions', 'members', 'teams', 'rounds', 'toss'] as const satisfies readonly StatePart[]
export type ReadState = EventState<(typeof READ_PARTS)[number]>

/**
 * What every stage section reads from: the request's Event, its state, the viewer and the request's clock. The state has the parts of
 * READ_PARTS and, for the viewers who need them, `stageParts`.
 */
export interface StageContext { db: Db, eventRow: EventRow, state: ReadState, viewer: Viewer, now: Date }
/** One piece of the stage in the Event read: returns its own fields of the view. */
export type StageSection = (ctx: StageContext) => Promise<Partial<EventView>>

/**
 * The stage's sections, run together by the Event read. A new piece is one entry here. A tuple, not a `StageSection[]`,
 * so `StageFields` below can be derived from what each section returns (review 0.8 Q7).
 */
export const stageSections = [roundsSection, bansSection, picksSection, pickBanSection, pairingsSection, resultsSection, clipSection, countdownSection, coinSection, ceremonySection, uncoverSection, finishedWheelSection] as const satisfies readonly StageSection[]

type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (value: infer I) => void ? I : never

/**
 * The fields the stage sections give the view together, derived from their return types: the handler's `{ ...fixed, ...stage }` is checked
 * against EventView, so a section that forgets one of its fields fails `pnpm typecheck`, not only the integration test (review 0.8 Q7).
 */
export type StageFields = UnionToIntersection<Awaited<ReturnType<(typeof stageSections)[number]>>>

/**
 * The parts the stage and the floors need on top of READ_PARTS for this viewer (#416): nothing for a Member who sees no Vetoes
 * (roundsSection reads and returns the open Rounds only), the Vetoes and the Game pool for the Host (the floors count the Vetoes, the games left
 * come from the pool), and the Bonus Vetoes with them in a Selection mode that knows Vetoes (#816: the Lucky Wheel and Host pick); the same for a
 * Member of such an Event with a Running Session. A Member of a finished Event whose wheel was uncovered reads the Game pool for its wheel
 * (finishedWheelSection, #1031). The bans come with them in an Event that plays with Loser's Advantage (#666): the ban turn every Member reads in a
 * running Session, and the Host's pool warning. The Host reads them in every Event: a banned game stays gone after the option is switched off
 * (decision 11), so the picker of the next game must not offer it (`setGame.banned`). Loser's Pick (#665) needs nothing more: it knows Vetoes, so
 * its Members read the Game pool, which its turn runs on. Pick & Ban (#1068) knows no Vetoes, so its Members would read nothing: every Member of a
 * running Event of the mode reads the Game pool and the turns (pickBanSection), and its Host the turns from the setup on (the set rule asks them).
 */
export function stageParts(state: ReadState, viewer: Viewer): StatePart[] {
  const { knows, onStage } = vetoStageOf(state)
  const turns: StatePart[] = pickBanShown(state) ? ['pool', 'turns'] : []
  if (!viewer.isHost && !onStage) return finishedWheelShown(state) ? ['pool'] : turns
  const parts: StatePart[] = knows ? ['vetoes', 'bonus', 'pool'] : ['vetoes', 'pool']
  const own: StatePart[] = state.settings?.loserAdvantage || viewer.isHost ? [...parts, 'bans'] : parts
  return isPickBan(state.settings) ? [...own, 'turns'] : own
}

/** Whether the Event read carries Pick & Ban (#1068): an Event of the mode that has started and not finished, in a Session and between two. */
function pickBanShown(state: Pick<ReadState, 'settings' | 'eventRow'>): boolean {
  return isPickBan(state.settings) && state.eventRow.phase === 'running'
}

/** Whether the Event's Selection mode knows Vetoes (#816), and whether they are on the stage: it knows them and a Session runs. */
function vetoStageOf(state: Pick<ReadState, 'settings' | 'sessions'>): { knows: boolean, onStage: boolean } {
  const knows = eventKnowsVetoes(state.settings)
  return { knows, onStage: knows && runningOf(state.sessions) !== undefined }
}

/** A state that lacks a part the viewer needs: the handler did not read `stageParts` (a bug, not a request's fault). */
function lacking(parts: string): never {
  throw new Error(`The Event state lacks ${parts} for this viewer: the Event read reads stageParts first (#416)`)
}

/**
 * The open Rounds (#228), in start order, and for the Host the answer to setting the next game. A set game is visible to
 * every Member from the moment it is set, with the Pool preview off and under a Hidden wheel alike, and its Game notes are
 * the Host's alone (decided 2026-11-01). Nothing else about the pools reaches a Member through here. A Round that is being drawn
 * is not listed: its game is not known yet; the read settles a draw that is due before this runs (settleBeforeRead, #229).
 * The Lucky Wheel (#229) comes with them, since it reads the same draws and the games left, and the Vetoes (`vetoes`, #816) in every Selection
 * mode that knows them: on a Lucky Wheel Event the wheel's own, under Host pick a view of their own. The Host's reasons are the state's rules
 * (setReason, spinReason), the ones the routes enforce.
 */
export async function roundsSection({ db, state, viewer, now }: StageContext): Promise<Pick<EventView, 'rounds' | 'setGame' | 'wheel' | 'vetoes' | 'roundBeingDrawn' | 'bonusVetoes'>> {
  const roundRows = roundRowsOf(state)
  const open: RoundView[] = state.rounds.flatMap(({ round, game }) => (isOpen(round) && game
    ? [{ id: round.id, startedAt: round.startedAt.toISOString(), setAt: round.setAt!.toISOString(), game: roundGameView(game), ...(viewer.isHost && game.notes ? { notes: game.notes } : {}) }]
    : []))
  const lucky = eventHasWheel(state.settings)
  const { knows, onStage } = vetoStageOf(state)
  if (!viewer.isHost && !onStage) return { rounds: open, setGame: null, wheel: null, vetoes: null, roundBeingDrawn: false, bonusVetoes: null }
  if (!hasParts(state, ['vetoes', 'pool'])) return lacking('the Vetoes and the Game pool')
  const withBonus = knows ? (hasParts(state, ['bonus']) ? state : lacking('the Bonus Vetoes')) : null
  const draws = state.draws
  const left = gamesLeftOf(state)
  // Another Party's cast on a draw whose window still runs does not exist for this viewer (knownVetoRows, shared with the pool warning): the
  // Vetoes left a viewer reads are counted from the casts they may know, never from vetoesLeftOf, which counts the sealed ones (CODING_STANDARDS § Secrecy).
  const vetoesLeft = withBonus ? vetoesLeftCounting(withBonus, knownVetoRows(withBonus.vetoes, draws, partyOf(state, viewer.id), now)) : null
  // `onStage` is a running Session here, as `withBonus` holds only where the Selection mode knows Vetoes.
  const wheel = withBonus && vetoesLeft && lucky && onStage ? await wheelView(db, withBonus, viewer, now, wheelHiddenOf(state), left, vetoesLeft) : null
  const vetoes = wheel ? wheel.vetoes : withBonus && vetoesLeft && onStage ? await stageVetoView(db, withBonus, viewer, now, vetoesLeft) : null
  return {
    rounds: open,
    roundBeingDrawn: viewer.isHost && roundBeingDrawnOf(state),
    setGame: viewer.isHost
      ? { rejection: setReason(state, true), spinRejection: spinReason(state, true), respin: roundRows.some(round => waitsForRespin(round, draws)), left, banned: bannedOf(state), poolWarning: poolWarningOf(state, viewer, vetoesLeft ?? [], left) }
      : null,
    wheel,
    vetoes,
    bonusVetoes: withBonus && viewer.isHost ? bonusVetoView(withBonus) : null,
  }
}

/**
 * The ban turn of Loser's Advantage (#666, spec #1060 § Loser's Advantage): in a running Session of an Event that plays with it, for every Member, the
 * Stands and the Host included; null otherwise. The turn is the state's (banTurnOf) and `own.rejection` the rule the routes enforce (banReason). A
 * banned game is named for everyone: the option excludes a Hidden wheel, so the wheel's slices are every Member's anyway (wheelView), and a wheel
 * that hides its games gets no turn at all. Its picture is not sent here: the pool's games carry it for a viewer who may see them (poolsSection).
 */
export async function bansSection({ db, state, viewer }: StageContext): Promise<Pick<EventView, 'bans'>> {
  if (!state.settings?.loserAdvantage || runningOf(state.sessions) === undefined || wheelHiddenOf(state)) return { bans: null }
  if (!hasParts(state, ['pool', 'bans'])) return lacking('the Game pool and the bans')
  const turn = banTurnOf(state)
  const ids = turn.parties.flatMap(party => (party.gameId === null ? [] : [party.gameId]))
  const found = ids.length === 0 ? [] : await db.select({ id: games.id, name: games.name }).from(games).where(inArray(games.id, ids))
  const nameOf = new Map(found.map(game => [game.id, game.name]))
  const viewerTeam = partyOf(state, viewer.id)
  const bans: BanView = {
    forRound: turn.forRound,
    closed: turn.closed,
    parties: turn.parties.map(({ team, state: did, gameId }) => ({ team, state: did, game: gameId === null ? null : { id: gameId, name: nameOf.get(gameId) ?? '' } })),
    own: viewerTeam === null ? null : { team: viewerTeam, rejection: banReason(state, viewer.id) },
  }
  return { bans }
}

/**
 * The pick turn of Loser's Pick (#665, spec #1060 § Loser's Pick): in a running Session of an Event of the mode, for every Member, the Stands and
 * the Host included; null otherwise. The turn is the state's (pickTurnOf) and `own.rejection` the rule the route enforces (pickReason). It names
 * no game: the games that can be picked are the wheel's slices, which every Member of this mode reads (wheelView; the mode has no Hidden wheel),
 * and their cards the pool's (poolsSection; the Pool preview is fixed to on).
 */
export async function picksSection({ state, viewer }: StageContext): Promise<Pick<EventView, 'picks'>> {
  if (!isLosersPick(state.settings) || runningOf(state.sessions) === undefined) return { picks: null }
  if (!hasParts(state, ['pool'])) return lacking('the Game pool')
  const turn = pickTurnOf(state)
  const waiting = state.rounds.find(({ round }) => waitsForRespin(round, state.draws))
  const viewerTeam = partyOf(state, viewer.id)
  const picks: PickView = {
    forRound: turn.forRound,
    number: comingGameNumber(state.results.length),
    closed: turn.closed,
    trailing: turn.trailing,
    picker: turn.picker,
    // The Party's own picks for this Round that a Veto took: a vetoed set or spin of the Round is no pick of theirs.
    vetoed: waiting ? state.draws.filter(draw => draw.roundId === waiting.round.id && draw.kind === 'pick').length : 0,
    own: viewerTeam === null ? null : { team: viewerTeam, rejection: pickReason(state, viewer.id) },
  }
  return { picks }
}

/**
 * Pick & Ban on the stage (#1068, spec #1066 § Turns and § Secrecy): for every Member of a running Event of the mode, the Stands and the Host
 * included; null otherwise. The facts are the state's (pickBanOf), the ones the routes enforce, and the Host's `start` the rule of the start route
 * (turnStartReason). What a viewer may know of the running turn is cut here: the state holds every choice and who made it, the view only the
 * viewer's own Party's (`ownTurnOf`), so another Party, the Stands and a Host outside the Parties read the same turn whoever has chosen. Nothing
 * else in the view depends on a choice of a running turn: the open games, the places and the reasons count revealed turns only. The names are
 * selected for the banned games and the latest reveal's alone, which may have left the pool's lists; a game's picture is the pool's.
 */
export async function pickBanSection({ db, state, viewer }: StageContext): Promise<Pick<EventView, 'pickBan'>> {
  if (!pickBanShown(state)) return { pickBan: null }
  if (!hasParts(state, ['pool', 'turns'])) return lacking('the Game pool and the turns')
  const facts = pickBanOf(state)
  const banned = turnBansOf(state)
  const last = [...state.turns].filter(turn => turn.outcome !== null).sort((a, b) => b.settledAt!.getTime() - a.settledAt!.getTime() || (a.id < b.id ? 1 : -1))[0]
  const lastChoices = last ? state.choices.filter(choice => choice.turnId === last.id) : []
  const ids = [...new Set([...banned, ...lastChoices.map(choice => choice.gameId)])]
  const found = ids.length === 0 ? [] : await db.select({ id: games.id, name: games.name }).from(games).where(inArray(games.id, ids))
  const nameOf = new Map(found.map(game => [game.id, game.name]))
  const game = (id: string) => ({ id, name: nameOf.get(id) ?? '' })
  const pickBan: PickBanView = {
    open: facts.open,
    banned: banned.map(game),
    waiting: facts.waiting.map(pick => ({ gameId: pick.gameId, by: pick.by, at: new Date(pick.at).toISOString() })),
    places: facts.places,
    started: facts.started,
    parties: facts.counted,
    tieGame: facts.tieGame,
    turn: facts.running ? turnViewOf(state, viewer, facts, facts.running) : null,
    last: last ? lastViewOf(last, lastChoices, game) : null,
    start: viewer.isHost ? { ban: turnStartReason(state, true, 'ban', facts), pick: turnStartReason(state, true, 'pick', facts) } : null,
    tieSpin: facts.tieGame ? tieSpinOf(state) : null,
  }
  return { pickBan }
}

/**
 * The Pairing plan (#693, ADR 0022): for every Member of an Event with one, before the start and after the Finish too; null otherwise. The Pairings are the
 * state's, with everything known now, and hold nothing a Member may not know: who plays whom, the Round and the winner of a Result everybody reads.
 * The Host's two lists are the rule of the Walkover routes (walkoverReason).
 */
export async function pairingsSection({ state, viewer }: { state: EventState<'rounds'>, viewer: Viewer }): Promise<Pick<EventView, 'pairingPlan'>> {
  const { settings, pairings } = state
  if (!settings?.pairingPlan || pairings === null) return { pairingPlan: null }
  // A finished Event plays no Pairing any more, also when one was left (the early Finish).
  const next = state.eventRow.phase === 'finished' ? null : nextPairingOf(state)
  const may = (pairing: Pairing, winner: number | null) => walkoverReason(state, true, pairing.number, winner) === null
  const pairingPlan: PairingPlanView = {
    kind: settings.pairingPlan.kind,
    drawn: state.eventRow.seeding !== null,
    pairings: pairings.map(pairing => ({ ...pairing, state: pairingState(pairing) })),
    next: next !== null && typeof next === 'object' ? next.number : null,
    host: viewer.isHost
      ? {
          give: pairings.filter(pairing => !isDecided(pairing) && may(pairing, pairing.sides[0].team)).map(pairing => pairing.number),
          takeBack: pairings.filter(pairing => pairing.walkover && may(pairing, null)).map(pairing => pairing.number),
        }
      : null,
    ...(settings.pairingPlan.kind === 'league' && { league: leagueViewOf(settings.teamCount, settings.pairingPlan.points, pairings, state.eventRow.seeding) }),
  }
  return { pairingPlan }
}

/** The League's own part of the plan (#694): its table is the Standings with the games behind them. */
function leagueViewOf(teamCount: number, points: LeaguePoints, pairings: readonly Pairing[], seeding: readonly number[] | null): LeagueView {
  return { points, daysOff: leagueDaysOff(teamCount).map(seed => (seed === null ? null : seeding?.[seed - 1] ?? null)), table: leagueTable(pairings, teamCount, points) }
}

/**
 * The spin of „Letztes Spiel“ (#1070): the Event's latest spin, while its Round stands and when it came at or after the Host's latest „Letztes Spiel“.
 * Pick & Ban spins for nothing else (lastGameSpinRejection), so that is the spin of the game that decides the Tie (the caller asks `tieGame`).
 */
function tieSpinOf(state: ReadState): PickBanTieSpinView | null {
  const standing = new Set(state.rounds.filter(({ round }) => round.putBackAt === null).map(({ round }) => round.id))
  const spin = latestFirstOf(state.draws).find(draw => draw.kind === 'spin')
  const since = state.eventRow.lastGameAt?.getTime() ?? Number.POSITIVE_INFINITY
  if (!spin || !standing.has(spin.roundId) || spin.committedAt.getTime() < since || spin.spinStartAt === null || spin.sliceGameIds === null || spin.resultIndex === null) return null
  return { drawId: spin.id, startAt: spin.spinStartAt.toISOString(), stopAt: spin.stopAt.toISOString(), slices: spin.sliceGameIds, resultIndex: spin.resultIndex }
}

/** The running turn for one viewer: its kind and instants, the Parties still taking part, and the viewer's own Party's part alone (the seal). */
function turnViewOf(state: ReadState & EventState<'turns'>, viewer: Viewer, facts: PickBanFacts, turn: TurnRow): PickBanTurnView {
  const team = partyOf(state, viewer.id)
  // The viewer's own Party only: `state.choices` holds every Party's choice while the turn runs.
  const choice = team === null ? undefined : state.choices.find(row => row.turnId === turn.id && row.team === team)
  const own = team === null
    ? null
    : !turn.parties.includes(team)
        ? { team, state: 'not_counted' as const, gameId: null }
        : !choice
            ? { team, state: 'open' as const, gameId: null }
            // The game goes to the person who chose it; a teammate learns that the Party has chosen. A Player who chose and then changed Party reads their new Party's part.
            : choice.userId === viewer.id ? { team, state: 'chosen' as const, gameId: choice.gameId } : { team, state: 'party_chose' as const, gameId: null }
  return { id: turn.id, kind: turn.kind, startedAt: turn.startedAt.toISOString(), endsAt: turn.endsAt.toISOString(), parties: turn.parties.filter(party => facts.seated.includes(party)), own }
}

/** The latest ended turn: a reveal with every counted Party's line and its draw; a cancelled or discarded one with nothing. */
function lastViewOf(turn: TurnRow, choices: readonly ChoiceRow[], game: (id: string) => { id: string, name: string }): PickBanLastView {
  const base = { id: turn.id, kind: turn.kind, outcome: turn.outcome!, at: turn.settledAt!.toISOString() }
  if (turn.outcome !== 'revealed') return { ...base, choices: [], draw: null }
  const counted = choices.filter(choice => choice.result !== null && choice.result !== 'void')
  return {
    ...base,
    choices: [...turn.parties].sort((a, b) => a - b).map((team) => {
      const choice = counted.find(row => row.team === team)
      return choice ? { team, game: game(choice.gameId), result: choice.result as Exclude<ChoiceRow['result'], 'void' | null> } : { team, game: null, result: null }
    }),
    draw: turn.drawn === null ? null : { places: turn.places ?? 0, games: drawCandidates(counted), order: turn.drawn },
  }
}

/** The games the Ban turns of Pick & Ban took out of the Event, each once, in the order of their bans (the turns' order, then the Party's). */
function turnBansOf(state: EventState<'turns'>): string[] {
  const order = new Map(state.turns.map((turn, index) => [turn.id, index]))
  const banned = state.choices.filter(choice => choice.result === 'banned').sort((a, b) => (order.get(a.turnId) ?? 0) - (order.get(b.turnId) ?? 0) || a.team - b.team)
  return [...new Set(banned.map(choice => choice.gameId))]
}

/**
 * The games banned in the Event (#1063, decisions 11 and 26), with Loser's Advantage on or switched off since: the Host reads the bans in every Event
 * (stageParts). In Pick & Ban they are the games a Ban turn's reveal banned (#1068), which the Host of such an Event reads with its turns.
 */
function bannedOf(state: ReadState): string[] {
  const byLoser = hasParts(state, ['bans']) ? state.bans.flatMap(ban => (ban.gameId === null ? [] : [ban.gameId])) : []
  return hasParts(state, ['turns']) ? [...new Set([...byLoser, ...turnBansOf(state)])] : byLoser
}

/** The Event's draws, latest commit first (ties by id): the first is the Event's latest draw, the one a Veto window belongs to (#232). */
function latestFirstOf(draws: readonly DrawRow[]): DrawRow[] {
  return [...draws].sort((a, b) => b.committedAt.getTime() - a.committedAt.getTime() || (a.id < b.id ? 1 : -1))
}

/** The Veto window's draw (#232): the Event's latest draw of any kind, while it has a window. */
function windowDrawOf(latestFirst: readonly DrawRow[]): DrawRow | undefined {
  return latestFirst[0]?.vetoEndsAt ? latestFirst[0] : undefined
}

/**
 * The Vetoes of a running Session without a wheel (#816, Host pick): the same view the wheel carries (vetoView), its window's game read on its own,
 * only once the viewer may know it (drawGameKnown: a set game from its set instant on).
 */
async function stageVetoView(db: Db, state: ReadState & EventState<'vetoes' | 'bonus'>, viewer: Viewer, now: Date, vetoesLeft: number[]): Promise<VetoView> {
  const windowDraw = windowDrawOf(latestFirstOf(state.draws))
  const known = windowDraw !== undefined && drawGameKnown({ isHost: viewer.isHost, draw: windowDraw, now })
  const [game] = windowDraw && known ? await db.select().from(games).where(eq(games.id, windowDraw.gameId)) : []
  return vetoView(state, viewer, now, windowDraw, known, game ? roundGameView(game) : null, vetoesLeft)
}

/**
 * The Results, the Standings and the end of the Event (#274, spec #272). Every Member reads the same Standings and end, the Host and a
 * Player alike. A Result names a game, so each one goes through #258's one rule: its game is listed only when `drawGameKnown` says the
 * viewer may know it (the Host always, a Player from the draw's stop on; a Round's game is the one of its set draw). The Standings and
 * the count take every Round with a Result, also one the gate leaves out: points are not secret. `end` says whether the Host may finish (#277)
 * and add the last game (#278): the Host's rejections only (finishReason, lastGameReason, the rules the routes enforce); a Member gets `finish: null` and `lastGame: null`.
 */
export async function resultsSection({ state, viewer, now }: { state: EventState<'rounds'> & Partial<EventState<'sessions' | 'members' | 'pool' | 'turns'>>, viewer: Viewer, now: Date }): Promise<Pick<EventView, 'results' | 'standings' | 'end'>> {
  const { settings, standing } = state
  if (settings === null || standing === null) return { results: [], standings: null, end: null }
  const results: ResultView[] = []
  for (const { round, game, places } of state.results) {
    const draw = state.draws.find(row => row.roundId === round.id && row.gameId === round.gameId)
    if (!game || !draw || !drawGameKnown({ isHost: viewer.isHost, draw, now })) continue
    // The last Correction's instant goes on the wire (#276): a second Correction of a Round changes nothing else a Member can see.
    const correctedAt = round.correctedAt?.toISOString() ?? null
    results.push({
      roundId: round.id,
      number: round.number!,
      game: roundGameView(game),
      places: places.map(({ team, place, score }) => ({ team, place, points: placePointsOf(settings, place, places), score })),
      corrected: correctedAt !== null,
      correctedAt,
      resultAt: round.resultAt!.toISOString(),
    })
  }
  const { standings, end } = standing
  // The Host's part (#277): why the finish is refused now, for the outcome and the winners the Standings call for. Nobody else gets one, so null never means „you may“.
  const finish = viewer.isHost ? { rejection: finishReason(state, true, { outcome: outcomeOf(end), winners: leadersOf(standings) }) } : null
  // The Host's part (#278): why the last game cannot be added now. The rule the route checks too, so the dock and the route agree.
  const lastGame = viewer.isHost ? { rejection: lastGameReason(state, true) } : null
  return { results, standings, end: { ...end, finish, lastGame } }
}

/**
 * The Vetoes for one viewer (#231, spec #218 § Vetoes: sealed until the end of the window), on the wheel and under Host pick (#816). A Veto cast on a
 * draw whose window still runs is the casting Party's own business: it counts toward `left` and shows as cast only for that
 * Party's Players. From `vetoEndsAt` on (the draw is settled by then, settleBeforeRead) every Party's Vetoes count and the
 * Vetoes of the window's draw are listed by Party. Which Player cast one never leaves the server (#355). The Stands, and a Host outside the teams, get no own part.
 * The window's draw (#232) is the Event's latest draw of any kind, a spin or a game the Host set, and only while it has a window
 * (wheelView picks it): a later draw without one takes the panel away. `game` is its card, already cut to what the viewer may know.
 * `left` is counted from the casts the viewer may know. `own.rejection` is the state's vetoReason: it depends on the viewer's own Party only (its cast
 * on the draw, its Vetoes left), which the seal never changes. `windowGameKnown` is `drawGameKnown` for the window's draw: the end of
 * the window (the clip length of the drawn game plus the Veto time, #1123) is sent only to a viewer who may know the game (#505).
 */
function vetoView(state: ReadState & EventState<'vetoes' | 'bonus'>, viewer: Viewer, now: Date, windowDraw: DrawRow | undefined, windowGameKnown: boolean, game: RoundGame | null, left: number[]): VetoView {
  const viewerTeam = partyOf(state, viewer.id)
  const castOnDraw = state.vetoes.filter(row => row.drawId === windowDraw?.id)
  const own = viewerTeam === null
    ? null
    : {
        team: viewerTeam,
        // The viewer's own Party only (the seal): castOnDraw holds other Parties' sealed casts while the window runs.
        cast: castOnDraw.some(row => row.team === viewerTeam),
        rejection: vetoReason(state, viewer.id, windowDraw ?? null),
      }
  const revealed = windowDraw && windowEnded(windowDraw, now) ? castOnDraw.map(({ team }) => ({ team })).sort((a, b) => a.team - b.team) : null
  // The window's end is the drawn game's clip length plus the Veto time (#505, #1123), a fact of the game: it goes out with the game, from the stop on (`drawGameKnown`, via `windowGameKnown`).
  const draw = windowDraw ? { drawId: windowDraw.id, kind: windowDraw.kind, team: windowDraw.team, stopAt: windowDraw.stopAt.toISOString(), vetoEndsAt: windowGameKnown ? windowDraw.vetoEndsAt!.toISOString() : null, game } : null
  return { left, own, revealed, draw }
}

/**
 * The Host's pool warning (#234, spec #218 § Pool warning): the games left against the games the Host may still need. The Vetoes count
 * as the Host may know them (`vetoesLeft`, counted from knownVetoRows): a Veto cast on a draw whose window still runs counts only when the Host plays in that
 * Party, so the warning does not flip when someone casts a sealed Veto. They count under Host pick too (#816). Only the Host reads it,
 * and only while the Event runs (the setup hint covers the rest). Under Loser's Advantage it adds the bans that can still come for the Parties
 * that trail now (#666, `bansToCome`): a ban is public, so nothing here is sealed. Under Pick & Ban (#1070, spec #1066 story 33) it is the open games
 * against the free places (pickBanPoolWarning): the facts every route of the mode counts by (pickBanOf).
 */
function poolWarningOf(state: ReadState, viewer: Viewer, vetoesLeft: readonly number[], left: readonly string[]): PoolWarning | null {
  const { settings, draws } = state
  if (!viewer.isHost || state.eventRow.phase !== 'running' || settings === null) return null
  if (isPickBan(settings)) {
    if (!hasParts(state, ['pool', 'turns'])) return lacking('the Game pool and the turns')
    const facts = pickBanOf(state)
    return pickBanPoolWarning({ open: facts.open.length, places: facts.places })
  }
  const roundRows = roundRowsOf(state)
  const started = roundsStarted(roundRows)
  const stillIn = state.pairings && partiesLeft(state.pairings)
  return poolWarning({
    left: left.length,
    // Under a Pairing plan (#693) a Walkover takes its Round off, and a Party that is out casts no Veto any more.
    gameCount: state.standing?.end.gameCount ?? settings.gameCount,
    roundsStarted: started,
    roundsWaiting: roundRows.filter(round => waitsForRespin(round, draws)).length,
    vetoesLeft: stillIn ? vetoesLeft.filter((_, index) => stillIn.includes(index + 1)) : vetoesLeft,
    bansToCome: bansComingOf(state, started),
  })
}

/** The bans that can still come in the Event (shared/catchup.ts bansToCome): none without Loser's Advantage, whose Events alone read the bans (stageParts). */
function bansComingOf(state: ReadState, started: number): number {
  const { settings } = state
  if (!settings?.loserAdvantage) return 0
  if (!hasParts(state, ['bans'])) return lacking('the bans')
  if (state.pairings) {
    const ready = state.pairings.filter(pairing => pairingState(pairing) === 'ready')
    const next = nextPairingOf(state)
    const begins = typeof next === 'object' && ready.some(pairing => pairing.number === next.number)
    return bansToComeInLeague({ toBegin: ready.length, trailing: begins ? trailingOf(state) : null, bans: state.bans, forRound: comingRound(state.rounds.length) })
  }
  return bansToCome({ loserAdvantage: true, trailing: trailingOf(state), bans: state.bans, forRound: comingRound(state.rounds.length), gameCount: settings.gameCount, roundsStarted: started })
}

/**
 * The Lucky Wheel of a running Session, for one viewer (#229, spec #218 § Hidden wheel on the wire). The Host and every Member
 * of a visible wheel get the names of the slices; a Member under a Hidden wheel gets the count and, for a spin, the placeholders
 * of that spin, and the drawn game's name and card only from the stop instant on, the Host's always. Nothing about any other
 * game reaches that Member: the games are selected only when the viewer may read them.
 */
async function wheelView(db: Db, state: ReadState & EventState<'vetoes' | 'bonus'>, viewer: Viewer, now: Date, hidden: boolean, left: readonly string[], vetoesLeft: number[]): Promise<WheelView> {
  const { draws } = state
  const latestFirst = latestFirstOf(draws)
  const spin = latestFirst.find(draw => draw.kind === 'spin')
  const windowDraw = windowDrawOf(latestFirst)
  const spinKnown = spin !== undefined && drawGameKnown({ isHost: viewer.isHost, draw: spin, now })
  const sees = viewer.isHost || !hidden
  const ids = new Set<string>()
  if (sees) for (const id of [...left, ...(spin?.sliceGameIds ?? [])]) ids.add(id)
  if (spin && spinKnown) ids.add(spin.gameId)
  // A game the Host set is known from its stop (the set instant) on, the one thing of the pool a Member under a Hidden wheel learns from it.
  const windowGameKnown = windowDraw !== undefined && drawGameKnown({ isHost: viewer.isHost, draw: windowDraw, now })
  if (windowDraw && windowGameKnown) ids.add(windowDraw.gameId)
  const found = ids.size === 0 ? [] : await db.select().from(games).where(inArray(games.id, [...ids]))
  const byId = new Map(found.map(game => [game.id, game]))
  const nameOf = (id: string) => byId.get(id)?.name ?? ''
  const drawn = spin ? byId.get(spin.gameId) : undefined
  const windowGame = windowDraw && windowGameKnown ? byId.get(windowDraw.gameId) : undefined
  return {
    count: left.length,
    slices: sees ? left.map(id => ({ id, name: nameOf(id) })) : null,
    spin: spin
      ? {
          roundId: spin.roundId,
          drawId: spin.id,
          spinStartAt: spin.spinStartAt!.toISOString(),
          stopAt: spin.stopAt.toISOString(),
          slices: spin.sliceGameIds!.length,
          resultIndex: spin.resultIndex!,
          resultOffset: spin.resultOffset!,
          // The stored placeholders keep their order; the result slice's turns real at the stop. A spin from a visible wheel that was hidden since has none.
          labels: sees
            ? spin.sliceGameIds!.map(nameOf)
            : (spin.sliceLabels ?? spin.sliceGameIds!.map(() => WHEEL_UNKNOWN)).map((label, index) => (spinKnown && index === spin.resultIndex ? nameOf(spin.gameId) : label)),
          // The names of a visible wheel are public, the drawn card is not: a Member gets it from the stop on.
          game: drawn && spinKnown ? roundGameView(drawn) : null,
          // The result card follows the latest draw: a later set, a veto or a put back takes it away (F6).
          current: latestFirst[0]?.id === spin.id && spin.outcome !== 'vetoed' && state.rounds.some(({ round }) => round.id === spin.roundId && round.putBackAt === null),
        }
      : null,
    vetoes: vetoView(state, viewer, now, windowDraw, windowGameKnown, windowGame ? roundGameView(windowGame) : null, vetoesLeft),
  }
}

/** The clip that runs now (#230, spec #218 § Clip): every Member gets the same one while a Session runs, from the draw's stop on. */
export async function clipSection({ db, eventRow, state, now }: StageContext): Promise<Pick<EventView, 'clip'>> {
  return { clip: await readClip(db, eventRow.id, state.sessions, now) }
}

/**
 * The Countdown (#236, spec #218 § Countdown): every Member gets it while a Session runs, and nothing otherwise, even when a row
 * was left behind (the Session end deletes it, but the read does not rely on that).
 */
export async function countdownSection({ db, eventRow, state }: StageContext): Promise<Pick<EventView, 'countdown'>> {
  if (!runningOf(state.sessions)) return { countdown: null }
  const row = await readCountdown(db, eventRow.id)
  return { countdown: row ? countdownView(row) : null }
}

/**
 * The Coin flip (#235, spec #218 § Coin flip): the Event's latest toss while a Session runs, for every Member; null otherwise. Its
 * side is in the read for everybody, since the page shows it only from the landing on (the room carries it too).
 */
export async function coinSection({ state }: StageContext): Promise<Pick<EventView, 'coin'>> {
  return { coin: state.toss ? coinView(state.toss) : null }
}

/**
 * The uncover of the Hidden wheel (#957, spec #961 § Uncover): whether the Host has uncovered it, the same for every Member, and the Host's part,
 * why it cannot be uncovered now (uncoverReason, the rule the route enforces, in a finished Event too: #1028); null for every other Member. The
 * Host's state holds the Game pool (stageParts). What the uncover shows is the wheel's own read (roundsSection, through `wheelHiddenOf`).
 */
export async function uncoverSection({ eventRow, state, viewer }: StageContext): Promise<Pick<EventView, 'wheelUncovered' | 'uncover'>> {
  if (!viewer.isHost) return { wheelUncovered: wheelUncoveredOf(eventRow), uncover: null }
  if (!hasParts(state, ['pool'])) return lacking('the Game pool')
  return { wheelUncovered: wheelUncoveredOf(eventRow), uncover: { rejection: uncoverReason(state, true) } }
}

/** Whether a finished Event shows its wheel (#1031): a Lucky Wheel Event whose Hidden wheel the Host uncovered, during the Session or after the Finish. */
function finishedWheelShown(state: ReadState): boolean {
  return state.eventRow.phase === 'finished' && eventHasWheel(state.settings) && state.settings!.hiddenWheel && wheelUncoveredOf(state.eventRow)
}

/**
 * The uncovered wheel of a finished Event (#1031, spec #1029 § The uncover after the Finish): the games on it as the Event ended (`wheelAtFinishOf`, the one
 * place for it), by their real names, and how many games of the Game pool a Draw took off it (`wheelDrawnOf`, from the draws). The same for every Member: from the uncover on every Member
 * may know these games. Null without an uncover, for a visible wheel, Host pick and an Event that runs. The finished page holds it back while the viewer
 * waits for the Award ceremony, as it holds the Standings (event-stage.ts, #445): nothing in it is a Secret by then.
 */
export async function finishedWheelSection({ db, state }: StageContext): Promise<Pick<EventView, 'finishedWheel'>> {
  if (!finishedWheelShown(state)) return { finishedWheel: null }
  if (!hasParts(state, ['pool'])) return lacking('the Game pool')
  const left = wheelAtFinishOf(state)
  const found = left.length === 0 ? [] : await db.select({ id: games.id, name: games.name }).from(games).where(inArray(games.id, left))
  const nameOf = new Map(found.map(game => [game.id, game.name]))
  const finishedWheel: FinishedWheelView = { slices: left.map(id => ({ id, name: nameOf.get(id) ?? '' })), drawn: wheelDrawnOf(state) }
  return { finishedWheel }
}

/** The Award ceremony (#309, spec #308): the latest start of a finished Event, identical for every viewer (nothing in it is secret); null before the first start. */
export async function ceremonySection({ eventRow, state }: StageContext): Promise<Pick<EventView, 'ceremony' | 'ceremonyShown'>> {
  // The end of a run depends on how many Parties are on rank 1 (#315): the Standings of the Results, which a finished Event never changes.
  const winners = state.standing === null ? 0 : leadersOf(state.standing.standings).length
  return { ceremony: ceremonyViewOf(eventRow, winners), ceremonyShown: ceremonyShownOf(eventRow) }
}

/**
 * The Bonus Vetoes (#233, spec #218 § Bonus Vetoes): the Host gets how many each Party has, and the Event-level reason it cannot grant
 * one now, while the Event's Selection mode knows Vetoes (#816: Host pick too; the caller asks only then). Null for every other viewer, and for an Event without settings.
 */
function bonusVetoView(state: EventState<'bonus'>): BonusVetoView | null {
  if (!eventKnowsVetoes(state.settings)) return null
  return { granted: bonusCountsOf(state), rejection: bonusVetoReason(state, true, null) }
}
