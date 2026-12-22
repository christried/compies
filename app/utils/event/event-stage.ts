import { settleAt, spinCommitAt, stopReached, stopsAtCommit, windowEnded } from '~~/shared/draw-timeline'
import { tossCommitAt } from '~~/shared/coin'
import { datePollOpen, type EventView, SESSIONS_MAX } from '~~/shared/event'
import { msOf } from '~~/shared/instant'
import { isDecided } from '~~/shared/pairing-plan'
import { isPickBan } from '~~/shared/settings'
import { leagueUpNext } from '~/utils/pairings/pairing-view'
import { pickStage } from '~/utils/rounds/pick-stage'
import type { EndView } from '~~/shared/stage'

// The Stage module (#415): one row per piece of the Event page's stage (11-event-seite § EventPage). A row says which block the piece draws,
// where that block sits in each page kind, who sees it, whether the view has it, the moment it rises at, and the instants the page must read again at. A new piece is
// a row here and its component in EventStage.vue; nothing else decides which blocks the page lists or in which order (review 1.4 A4, #228).
// The order follows the game (#441): the pinned blocks first, then every block whose moment has been counted, newest first, then the rest by rank. It is a pure
// function of the stored instants the Event read carries and `now`, so a reload or a late join shows the order of someone who watched (stageBlocks).

/** The page's kind (#166): `setup`: no settings. `poll`: no Session is dated. `teams`: a Session is dated, none started. `running`: a Session runs. `between`: a Session ended, more are to come. `done`: every Session ended. `finished`: the Host finished the Event (#277). */
export type PageKind = 'setup' | 'poll' | 'teams' | 'running' | 'between' | 'done' | 'finished'

/**
 * The blocks of the stage (#166, #228). `head`: kicker and title. `reopen`: the notices of reopened Dates. `actions`: the finished stage's row of buttons (#313). `tie`: the banner „Gleichstand auf Platz 1“.
 * `sessionNeeded`: the Host's notice that the last game needs a new Session. `setup`: the Event is not set up. `poll`: the Date poll. `pool`: the Host's live pool warning (#234).
 * `wheel`: the Lucky Wheel (#229). `rounds`: the open Rounds. `standings`: the Standings (#274). `history`: the Spielverlauf of the finished stage (#277). `countdown`: the Countdown (#236). `coin`: the Coin flip (#235).
 * `board`: the Game board. `cards`: the Sessions and „So wird gespielt“. `stay`: the teams stay between two Sessions.
 * `pending`: the finished stage's card that says the Award ceremony is still to come (#445). `finishedWheel`: the finished Event's uncovered wheel, read-only (#1031).
 * `pickBan`: the turns of Pick & Ban (#1069), and between Sessions the notice that a turn the Session's end interrupted does not count. `waiting`: its waiting picks (#1070).
 * `offer`: the card that offers the Tour's demo (#1098). `pairings`: the Pairings of a Pairing plan, the bracket's tree (#693).
 */
export type Block = 'offer' | 'head' | 'reopen' | 'actions' | 'tie' | 'sessionNeeded' | 'setup' | 'poll' | 'pool' | 'wheel' | 'rounds' | 'standings' | 'history' | 'countdown' | 'coin' | 'board' | 'cards' | 'stay' | 'pending' | 'finishedWheel' | 'pickBan' | 'waiting' | 'pairings' | 'upNext'

// `end` is required: the page reads it for the Standings and the finish (#274, #288). `rounds` and `results` are optional: the Host dock has neither, and a missing list counts as none (#278, #441). `ceremonyShown` is optional too, and a view without it counts as shown (#445); `ceremonyHeld` is the viewer's own hold, set by the page only; so is `demoOffered`, whether the viewer is offered the demo (#1098, `demoOffered`).
export type StageInput = Pick<EventView, 'settings' | 'sessions' | 'missingDates' | 'setGame' | 'wheel' | 'countdown' | 'coin' | 'end'> & Partial<Pick<EventView, 'rounds' | 'results' | 'ceremonyShown' | 'finishedWheel' | 'vetoes' | 'pickBan' | 'pairingPlan'>> & { ceremonyHeld?: boolean, demoOffered?: boolean, event: Pick<EventView['event'], 'phase' | 'isHost'> }

/** What the waiting rule reads of a read (stageUnsettled): the wheel's spin and the Vetoes' window (#1049: also without a wheel). */
export type StageReadInput = Pick<EventView, 'wheel'> & Partial<Pick<EventView, 'vetoes' | 'pickBan'>>

/** A block takes its new place this long after its moment (#441), so the news is on the page before the stage moves under the viewer. */
export const RISE_DELAY_MS = 500

/** The stage's column (#594): one place for the width, the side padding and the top padding that the block group and the „Ton aktivieren“ notice above it share, so the notice stays on the stage's edges (a fact of the device, no block: `EventStage.vue`). */
export const STAGE_COLUMN_CLASS = 'mx-auto w-full max-w-[1100px] px-3.5 pt-4 md:px-6 md:pt-6'

/**
 * The room the stage keeps under its last block (an element of its own, #541): what covers the bottom of the page must never cover the last block.
 * The Veto bar's on every width (F4); the catch-up action bar's on a phone only, where the hold of a Party that bans or picks sits in a bar above the
 * tab bar, and above the Host's crown when there is one (24-aufholjagd § EventPage, `CatchupActionBar`); else the crown's or the tab bar's.
 */
export function stageRoomClass({ vetoBar, actionBar, host }: { vetoBar: boolean, actionBar: boolean, host: boolean }): string {
  if (vetoBar) return 'h-[230px] md:h-[190px]'
  if (actionBar) return host ? 'h-[230px] md:h-10' : 'h-[160px] md:h-10'
  return host ? 'h-[92px] md:h-10' : 'h-7 md:h-10'
}

/**
 * The games still to start (#278): the Game count less the Results and the open Rounds, which each take one game. Never below 0:
 * open Rounds past the count (an old Event) leave none.
 */
export function gamesToStart(end: Pick<EndView, 'played' | 'gameCount'>, openRounds: number): number {
  return Math.max(0, end.gameCount - end.played - openRounds)
}

interface StagePiece {
  /** The block the piece draws; none for the Clip and the Award ceremony, which are overlays and only have instants. */
  block?: Block
  /** Where the block sits in each page kind, smaller = higher; for a block that has no counted moment. A kind that is missing does not have the block. */
  at?: Partial<Record<PageKind, number>>
  /** The block stays on top, in the order of its rank, whatever has a moment (#441). */
  pinned?: true
  /** The latest moment of the block (epoch ms, from instants the Event read carries), or null: the block rises to the top, newest first, at it plus RISE_DELAY_MS (#441). Never a Secret: the read has every instant for every Member. */
  moment?: (view: StageInput) => number | null
  /** Who sees the piece; omitted = everybody. */
  audience?: 'host' | 'members'
  /** Something waits for this block to arrive on top (#442: the Standings' result sequence); `stageArrivals` lists its arrival. */
  arrives?: true
  /** Whether the view has the piece (a block that shows data is listed only while its data is there, #256); omitted = always. */
  present?: (view: StageInput, ctx: { kind: PageKind, pollOpen: boolean, waiting: boolean }) => boolean
  /** The instants (server time, epoch ms) at which the page must read the Event again (ADR 0013); a piece with a deadline adds them here (#256). */
  instants?: (view: Partial<EventView>) => number[]
  /** Whether a read taken at `nowMs` still misses what an instant that has passed decides. */
  unsettled?: (view: StageReadInput, nowMs: number) => boolean
}

/** Whether there are Standings to show: a Result, or under a Pairing plan a Walkover, which decides a Pairing without one (#693). */
const played = (view: StageInput) => (view.end?.played ?? 0) > 0 || (view.pairingPlan?.pairings.some(isDecided) ?? false)

/** The latest of the instants that are there (epoch ms), or null when none is. */
function latest(...instants: (number | null)[]): number | null {
  const known = instants.filter(at => at !== null)
  return known.length > 0 ? Math.max(...known) : null
}

/**
 * The pieces, in no order of their own: `at` is the order of what has no counted moment (the pinned blocks aside, see `stageBlocks`). What has to happen now goes on top: the poll while no Session is dated, the Game board from
 * the first Date on, the open Rounds above it while a Session runs (and between Sessions, where their Results are entered too, #273), the Standings
 * right after them once a Result exists (#274), the Sessions card between two Sessions. The Reopen notices sit right under the Head in every kind.
 */
const PIECES: StagePiece[] = [
  // Kicker and title.
  { block: 'head', at: { setup: 1, poll: 1, teams: 1, running: 1, between: 1, done: 1, finished: 1 }, pinned: true },
  // The demo's offer (#1098, spec #1095 § The offer, 27-rundgang-2 § DemoOfferCard): right under the Head, above the notices, while a Session has a Date, none
  // runs and the Event is not finished; for a Member who does not host (decision 2). Whether the viewer is offered it is the page's (`demoOffered`).
  { block: 'offer', at: { teams: 1.5, between: 1.5, done: 1.5 }, pinned: true, audience: 'members', present: view => view.demoOffered === true },
  // The notices of reopened Dates; the notices of removed Sessions stay in a finished Event too (story 56).
  { block: 'reopen', at: { setup: 2, poll: 2, teams: 2, running: 2, between: 2, done: 2, finished: 2 }, pinned: true },
  // The finished stage's row of buttons (#313: Bild teilen; #314: Siegerehrung ansehen) is the news of the page: right under the Head, with the Result it shows. Bild teilen needs the Standings.
  { block: 'actions', at: { finished: 3 }, pinned: true, present: (view, ctx) => played(view) && !ctx.waiting },
  // The finished stage waits for the Award ceremony (#445): the card stands in the place of the actions, the Standings and the history until the Host has started it, and for a viewer who
  // holds the first run until it is over. The Head, the notices and the cards stay. Nobody else asks why the page waits: the page asks `waitsForCeremony` (event-page.ts).
  { block: 'pending', at: { finished: 3 }, pinned: true, present: (_view, ctx) => ctx.waiting },
  // A Tie (#278) is the news of the stage, right under the reopen notices, wherever the Host's dock offers „Unentschieden“ (running, between, done) and not in a
  // finished Event, where nobody decides any more. For Members only: the Host decides and has the dock (#283). A Tie needs a started Session, so `teams` never has one.
  // While a Session of Pick & Ban runs its block says it, with the Glücksrad of „Letztes Spiel“ (#1070, decision 5 on #1066); a League has no such game (#694), so there the banner stays.
  { block: 'tie', at: { running: 3, between: 3, done: 3 }, pinned: true, audience: 'members', present: (view, ctx) => view.end?.tie != null && !(ctx.kind === 'running' && view.pickBan && view.pairingPlan?.kind !== 'league') },
  // The next Pairing of a League (#694) while no game is drawn or played: on top, so a phone shows it before the table that rises with every Result.
  { block: 'upNext', at: { running: 3.5, between: 3.5 }, pinned: true, present: view => leagueUpNext(view) !== null },
  // The dead end (#278): every Session ended and games are still to start, with a Session left to play them in (the Event takes up to SESSIONS_MAX). It sits where the Tie banner does and
  // only in `done`, so never with a Tie. The notice is the Host's (#415): its action is the Host's.
  {
    block: 'sessionNeeded',
    at: { done: 4 },
    pinned: true,
    audience: 'host',
    present: view => view.end != null && gamesToStart(view.end, view.rounds?.length ?? 0) > 0 && view.sessions.length < SESSIONS_MAX,
  },
  // The Event is not set up.
  { block: 'setup', at: { setup: 3 } },
  // The Date poll, while a Session waits for a Date. It is the quiet one below the board as soon as the page is about something else than the Date; `done` has none, as no Session polls any more.
  { block: 'poll', at: { setup: 4, poll: 3, teams: 5, running: 11, between: 9 }, present: (_view, ctx) => ctx.pollOpen },
  // The Lucky Wheel (#229) with its Veto window, on top of the open Rounds; under Host pick the Veto window alone, while a draw has one (#1049). The window reads `vetoes`
  // (#816), the wheel's own on a Lucky Wheel Event. Its stop and the end of its Veto window are the instants (the Draw timeline's), and a read taken a hair before one
  // can still miss what it decides: a spin whose stop has passed but has no drawn game for this viewer yet, or a Veto window whose end has passed but whose Vetoes are not revealed (review 0.7, F13).
  // Only "passed but missing" waits: a Host's spin, or one before its stop, is settled as it is.
  {
    block: 'wheel',
    at: { running: 4 },
    present: view => Boolean(view.wheel) || Boolean(view.vetoes?.draw),
    // The latest Draw's commit with a Veto window (#441): a spin's, or the stop of a set or a picked game (both stop at their commit, `stopsAtCommit`). Such a game without a window has no `vetoes.draw` and lifts nothing. The Veto casts feed no moment (sealed, #355).
    moment: ({ wheel, vetoes }) => latest(wheel?.spin ? spinCommitAt(wheel.spin) : null, vetoes?.draw && stopsAtCommit(vetoes.draw.kind) ? msOf(vetoes.draw.stopAt) : null),
    instants: view => [
      ...(view.wheel?.spin ? [msOf(view.wheel.spin.stopAt)] : []),
      ...(view.vetoes?.draw ? [settleAt(view.vetoes.draw).getTime()] : []),
    ],
    unsettled: (view, nowMs) => {
      const spin = view.wheel?.spin
      if (spin && stopReached(spin, nowMs) && spin.game === null) return true
      const draw = view.vetoes?.draw
      return draw != null && windowEnded(draw, nowMs) && view.vetoes!.revealed === null
    },
  },
  // The open Rounds, whenever there are some (the Host enters their Results between Sessions too, #273); the component hides itself when empty.
  { block: 'rounds', at: { running: 5, between: 4, done: 5 }, moment: ({ rounds }) => latest(...(rounds ?? []).map(round => msOf(round.setAt))) },
  // The Standings, from the first Result on (#274), right after the open Rounds.
  {
    block: 'standings',
    at: { running: 6, between: 5, done: 6, finished: 4 },
    arrives: true,
    present: (view, ctx) => played(view) && !ctx.waiting,
    moment: ({ results }) => latest(...(results ?? []).flatMap(result => [msOf(result.resultAt), result.correctedAt === null ? null : msOf(result.correctedAt)])),
  },
  // The Spielverlauf, the Rounds with their Results, on the finished stage only (#277). It needs the first Result, which a finished Event has.
  { block: 'history', at: { finished: 5 }, present: (view, ctx) => played(view) && !ctx.waiting },
  // The uncovered wheel of a finished Event (#1031, 21-spieleabend § HostDock and Stage): what was left after what was played, so right after the Spielverlauf. The read has it
  // once the Host uncovered the Hidden wheel, during the Session or after the Finish; it waits for the Award ceremony like the Standings and the Spielverlauf (#445).
  { block: 'finishedWheel', at: { finished: 6 }, present: (view, ctx) => Boolean(view.finishedWheel) && !ctx.waiting },
  // Pick & Ban (#1069, 25-pick-und-ban § EventPage): its block right under the open Rounds while a Session runs, whatever its face. It has no moment: the
  // stage keeps the hand-off's order in every state (decision 5 on #1066, `listed`). Between Sessions and after the last it is the notice that the turn the
  // Session's end discarded does not count, under the Head as long as that turn is the latest. The end of a running turn is an instant: nothing settles it
  // but the first read after it, and a read a hair early still carries the turn.
  {
    block: 'pickBan',
    at: { running: 5.5, between: 3.5, done: 3.5 },
    present: (view, ctx) => (ctx.kind === 'running' ? Boolean(view.pickBan) : view.pickBan?.last?.outcome === 'discarded' && view.pickBan.turn === null),
    instants: view => (view.pickBan?.turn ? [msOf(view.pickBan.turn.endsAt)] : view.pickBan?.tieSpin ? [msOf(view.pickBan.tieSpin.stopAt)] : []),
    unsettled: (view, nowMs) => view.pickBan?.turn != null && nowMs >= msOf(view.pickBan.turn.endsAt),
  },
  // The waiting picks of Pick & Ban (#1070, 25-pick-und-ban § WaitingPicks): right under its block while a Session runs, in every state of it.
  { block: 'waiting', at: { running: 5.7 }, present: view => Boolean(view.pickBan) },
  // The Pairings of a Pairing plan (#693, 31-turnierbaum-und-liga.md): the whole bracket, from the set-up Event with a Date on (its empty places before the draw). Under the Game board until the
  // first Session starts, then under the open Round it explains, and in the finished Event under the Standings, which wait for the Award ceremony as it does (the tree names the winner). It
  // rises by nothing of its own: what is new in it comes with a Draw or a Result, whose blocks rise.
  { block: 'pairings', at: { teams: 4.5, running: 5.8, between: 5.5, done: 6.5, finished: 4.5 }, present: (view, ctx) => Boolean(view.pairingPlan) && !ctx.waiting },
  // The Host's pool warning (#234) comes after the drawn Round: wheel and open Rounds first (story 15, review 0.7 F12). The data decides who has it: the read sends it to the Host.
  { block: 'pool', at: { running: 7 }, present: view => Boolean(view.setGame?.poolWarning) },
  // The Countdown (#236), under the Rounds.
  {
    block: 'countdown',
    at: { running: 8 },
    present: view => Boolean(view.countdown),
    // Its latest start or resume (#441): `lastStartedAt` survives a pause, which clears `startedAt`; the build before the switch-over wrote `startedAt` only, so the later of both.
    moment: ({ countdown }) => latest(countdown?.startedAt ? msOf(countdown.startedAt) : null, countdown?.lastStartedAt ? msOf(countdown.lastStartedAt) : null),
  },
  // The coin toss (#235), under the Countdown. The landing is an instant: the feed's entry and the toss's result come from then on.
  { block: 'coin', at: { running: 9 }, present: view => Boolean(view.coin), moment: ({ coin }) => (coin ? tossCommitAt(coin) : null), instants: view => (view.coin ? [Date.parse(view.coin.landsAt)] : []) },
  // The Game board, from the first Date on.
  { block: 'board', at: { setup: 5, poll: 4, teams: 4, running: 10, between: 8, done: 8 } },
  // The teams stay between two Sessions.
  { block: 'stay', at: { between: 7 } },
  // The Sessions and „So wird gespielt“, read-only already in a finished Event (#277).
  { block: 'cards', at: { setup: 6, poll: 5, teams: 6, running: 12, between: 6, done: 7, finished: 7 } },
  // The clip (#230): an overlay, no block. It closes at its end, and the read then drops it.
  { instants: view => (view.clip ? [Date.parse(view.clip.endsAt)] : []) },
  // The Award ceremony (#309): an overlay, no block. At its end the dock's „Siegerehrung starten“ is free again.
  { instants: view => (view.ceremony ? [Date.parse(view.ceremony.endsAt)] : []) },
]

/** A block the view lists for a kind: its rank there, whether it is pinned and its moment (null: none; a finished Event has none, so it never reorders). */
interface Listed { block: Block, rank: number, pinned: boolean, moment: number | null }

/**
 * What the page has counted (#442): per block, the latest moment it showed the block risen at. A block whose newer moment is not counted yet keeps the place its last counted
 * moment gave it, so a read never lowers a block the page already shows risen (a reload's first read, a second Result). Epoch ms.
 */
export type StageCounted = Partial<Record<Block, number>>

/** The pieces whose block sits in the kind, that the viewer sees and the view has, with what the order reads of each. */
function listed(view: StageInput, kind: PageKind): Listed[] {
  // `waiting` is the finished kind's only (#445): a view without `ceremonyShown` counts as shown (other fixtures build one without it), and `ceremonyHeld` is the viewer's own hold (useCeremonyHold).
  const ctx = { kind, pollOpen: datePollOpen(view.event.phase, view.missingDates), waiting: kind === 'finished' && (view.ceremonyShown === false || view.ceremonyHeld === true) }
  return PIECES.flatMap(({ block, at, audience, present, pinned, moment }) => {
    const rank = at?.[kind]
    if (!block || rank === undefined) return []
    if (audience === 'host' && !view.event.isHost) return []
    if (audience === 'members' && view.event.isHost) return []
    if (present && !present(view, ctx)) return []
    // A finished Event never reorders (#441), and neither does Pick & Ban: its stage keeps the hand-off's order in every state (decision 5 on #1066).
    return [{ block, rank, pinned: pinned === true, moment: kind === 'finished' || isPickBan(view.settings) ? null : (moment?.(view) ?? null) }]
  })
}

const byRank = (a: Listed, b: Listed) => a.rank - b.rank

/** Whether a moment is counted at `now`: `moment + RISE_DELAY_MS <= now`; null counts every moment. */
const isCounted = (moment: number, now: number | null) => now === null || moment + RISE_DELAY_MS <= now

/**
 * The one place that arranges the blocks of a kind (#441): (1) the pinned blocks, by rank; (2) every block with a key, newest first, equal keys by rank; (3) the rest by rank
 * (a stable sort, so equal ranks keep the table's order). A piece's key is its moment when that is counted (`moment + RISE_DELAY_MS <= now`), else the moment the page last counted
 * for the block (`counted`, #442), else none. `now` null counts every moment: the server render, the first client render, a hidden tab and a reload show the order that is settled.
 * A pure function of the view, `now` and `counted`.
 */
function arranged(pieces: Listed[], now: number | null, counted?: StageCounted): Block[] {
  const keyOf = (piece: Listed) => (piece.moment === null ? null : isCounted(piece.moment, now) ? piece.moment : (counted?.[piece.block] ?? null))
  const keys = new Map(pieces.map(piece => [piece, keyOf(piece)] as const))
  const pinned = pieces.filter(piece => piece.pinned).sort(byRank)
  const lifted = pieces.filter(piece => !piece.pinned && keys.get(piece) !== null).sort((a, b) => keys.get(b)! - keys.get(a)! || byRank(a, b))
  const rest = pieces.filter(piece => !piece.pinned && keys.get(piece) === null).sort(byRank)
  return [...pinned, ...lifted, ...rest].map(piece => piece.block)
}

/** The blocks of the stage for a page kind, top to bottom, at `now` (epoch ms, server time; null: every moment counted) and with what the page `counted` already: the pieces whose block sits in the kind, that the viewer sees and the view has. */
export function stageBlocks(view: StageInput, kind: PageKind, now: number | null, counted?: StageCounted): Block[] {
  return arranged(listed(view, kind), now, counted)
}

/**
 * What the page has counted after a read at `now` (#442), from what it had (`before`): each listed block whose moment is counted now gets that moment (the truth, also when it is lower than
 * before: a put-back, #441); a block whose moment is not counted yet keeps its `before`; blocks the kind does not list and pieces without a moment are dropped. Returns `before` itself when
 * nothing changed, so a watcher sees no churn.
 */
export function stageCounted(view: StageInput, kind: PageKind, now: number | null, before: StageCounted = {}): StageCounted {
  const next: StageCounted = {}
  for (const { block, moment } of listed(view, kind)) {
    if (moment === null) continue
    const at = isCounted(moment, now) ? moment : before[block]
    if (at !== undefined) next[block] = at
  }
  const same = Object.keys(next).length === Object.keys(before).length && Object.entries(next).every(([block, at]) => before[block as Block] === at)
  return same ? before : next
}

/** The moments (epoch ms) of the blocks the kind lists that have one; none for a finished Event, which never reorders (#441). */
export function stageMoments(view: StageInput, kind: PageKind): Partial<Record<Block, number>> {
  return Object.fromEntries(listed(view, kind).flatMap(({ block, moment }) => (moment === null ? [] : [[block, moment]])))
}

/** The instants (epoch ms) at which a moment is counted: one per moment plus RISE_DELAY_MS. The page's order clock sleeps until the next one (useStageOrder, #441). */
export function stageRises(view: StageInput, kind: PageKind): number[] {
  return Object.values(stageMoments(view, kind)).map(moment => moment + RISE_DELAY_MS)
}

/**
 * The instant (epoch ms) a block has arrived on top (#442), or null when the kind does not list it or it has no moment (a finished Event has none). Its rise is `moment + RISE_DELAY_MS`;
 * when the rise moves it (it is in `risen` of the order just before and at the rise) the block glides for `settleMs` (the glide's duration plus one frame, from the caller: this module
 * reads no CSS), else it is on top at the rise. `counted` is what the page has counted, as in `stageBlocks`.
 */
export function stageArrival(view: StageInput, kind: PageKind, block: Block, settleMs: number, counted?: StageCounted): number | null {
  const pieces = listed(view, kind)
  const moment = pieces.find(piece => piece.block === block)?.moment
  if (moment === undefined || moment === null) return null
  const rise = moment + RISE_DELAY_MS
  return risen(arranged(pieces, rise - 1, counted), arranged(pieces, rise, counted)).includes(block) ? rise + settleMs : rise
}

/**
 * The arrivals (`stageArrival`) of every listed block something waits for (`arrives`), by block: the order clock keeps them and sleeps until them too (useStageOrder). A function of `counted` as it was
 * *before* the block's moment was counted: once it is, the block has no place to move from, so the clock asks when the moment first shows up and remembers the answer.
 */
export function stageArrivals(view: StageInput, kind: PageKind, settleMs: number, counted?: StageCounted): Partial<Record<Block, number>> {
  const arrivals: Partial<Record<Block, number>> = {}
  for (const { block, arrives } of PIECES) {
    const at = arrives && block ? stageArrival(view, kind, block, settleMs, counted) : null
    if (block && at !== null) arrivals[block] = at
  }
  return arrivals
}

/**
 * The blocks that moved up between two lists: each moved above a block that both lists hold and that it stood below before. A block that only shifts down because another
 * rose, or up because another left, is not one, and a block in one list only is not. Reduced motion fades these in instead of gliding (04-motion § UI enters, #441).
 */
export function risen(before: Block[], after: Block[]): Block[] {
  return after.filter((block) => {
    if (!before.includes(block)) return false
    return after.some(other => other !== block && before.includes(other) && before.indexOf(other) < before.indexOf(block) && after.indexOf(other) > after.indexOf(block))
  })
}

/** The blocks that stay on top whatever has a moment (the pieces' `pinned`): they are never "the block that took the top" (#586). */
const PINNED = new Set(PIECES.filter(piece => piece.pinned && piece.block).map(piece => piece.block))

/** The blocks that are one card of the stage's look and can carry the stage's accent (`stageFocus`). The board, the poll and the open Rounds are groups of cards. */
const FOCUS_CARDS: ReadonlySet<Block> = new Set<Block>(['wheel', 'pickBan', 'countdown', 'coin', 'standings', 'history', 'pending', 'finishedWheel', 'cards', 'pairings'])

/** What `stageFocus` reads of the turns in which a Party bans or picks. */
export type StageTurns = Partial<Pick<EventView, 'bans' | 'picks' | 'vetoes' | 'pickBan'>>

/** The block with the running turn: a ban or pick of the catch-up rules stands in the wheel's block (StageWheel), a turn of Pick & Ban in its own. Null: none runs. */
function turnBlock({ bans, picks, vetoes, pickBan }: StageTurns): Block | null {
  if (pickBan?.turn) return 'pickBan'
  return bans?.parties.some(party => party.state === 'open') || pickStage(picks, vetoes) === 'pick' ? 'wheel' : null
}

/**
 * The one card in focus (#1139, 28-gedrucktes-dunkel.md): what is going on right now. That is the block with the running turn, wherever it stands (a new Result
 * lifts the Standings above it), else the block that has the top of the stage under the Head and the notices, when it is a card. EventStage gives it the shadow
 * `now`, in Dunkel the only orange one; every other card lies on an ink shadow. Null: what is on top is a group, and nothing is accented.
 */
export function stageFocus(blocks: readonly Block[], turns: StageTurns): Block | null {
  const turn = turnBlock(turns)
  if (turn && blocks.includes(turn)) return turn
  const first = blocks.find(block => block === 'pending' || !PINNED.has(block))
  return first && FOCUS_CARDS.has(first) ? first : null
}

/** What the stage showed at one render: its kind, its blocks and what the page had counted (#586). */
export interface StageShown { kind: PageKind, blocks: Block[], counted: StageCounted }

/**
 * Whether the page scrolls to the top between two renders (#586): a block took the first place of the stage, the first one under the pinned blocks, because something just happened. Either its
 * moment was counted just now or is newer than the one the page had counted (a spin when the wheel is on top already moves nothing, yet a viewer scrolled down must come back), or the block
 * took the place without a newer moment: it arrived there or moved up past another (a put back lowers the block above the wheel). No age limit on a moment: a read that comes late still scrolls.
 * A reload and a late join have no earlier render, and the first read after one counts nothing new (#442). A pinned block that appears, a block that leaves the top or only shifts down, a change of the
 * page's kind (a Session starts or ends) and a finished Event (no moments, and the end of the Award ceremony's wait lists new blocks) do not scroll.
 */
export function scrollsToTop(before: StageShown, after: StageShown): boolean {
  if (after.kind === 'finished' || before.kind !== after.kind) return false
  const top = after.blocks.find(block => !PINNED.has(block))
  if (top === undefined) return false
  const was = before.counted[top]
  const now = after.counted[top]
  if (now !== undefined && (was === undefined || now > was)) return true
  const before1 = before.blocks.find(block => !PINNED.has(block))
  return top !== before1 && before.blocks.length > 0 && (!before.blocks.includes(top) || risen(before.blocks, after.blocks).includes(top))
}

/**
 * The instants (server time, epoch ms) at which the page must read the Event again: every piece that has a deadline adds its own (#256).
 * No timer runs on the server: the first read after an instant settles it, but a read that reached the server a hair before the instant, or a
 * slow replica, answers the unsettled page (stageUnsettled). The page then reads again (useInstantRefresh).
 */
export function stageInstants(view: Partial<EventView>): number[] {
  return PIECES.flatMap(piece => piece.instants?.(view) ?? [])
}

/** Whether a read taken at `nowMs` (server time, epoch ms) still misses what an instant that has passed decides: one piece waiting is enough. */
export function stageUnsettled(view: StageReadInput, nowMs: number): boolean {
  return PIECES.some(piece => piece.unsettled?.(view, nowMs))
}
