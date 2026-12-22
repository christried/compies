// The stage views (#256): what the Event read shows of the open Rounds, the Lucky Wheel, the clip, the Countdown,
// the Coin flip and the Bonus Vetoes, and what the stage's actions answer. shared/event.ts reads them into EventView.
import type { RoundGame } from './game'
import type { NotesDoc } from './notes-doc'
import type { BonusVetoRejection, DrawKind, PoolWarning, SetRejection, VetoRejection } from './rounds'
import type { EndFacts, FinishRejection, LastGameRejection } from './finish'
import type { Standing } from './results'
import type { CeremonyGag } from './ceremony'
import type { BanRejection, BanState, BanTurn, HostSpinRejection, PickRejection, PickTurn } from './catchup'
import type { ChoiceResult, PickBanKind, PickBanOutcome, TurnStartRejection } from './pick-ban'
import type { LeagueRow } from './league'
import type { LeaguePoints, Pairing, PairingPlanKind, PairingState } from './pairing-plan'

/**
 * An open Round on the stage (#228, GLOSSARY: Round): its game is set, it was not put back and it has no Result yet. It has no number:
 * an open Round has no Result, and the number comes with the Result (#273). `notes` are the game's Game notes, only for the Host and only when it has some.
 */
export interface RoundView {
  id: string
  startedAt: string
  setAt: string
  game: RoundGame
  notes?: NotesDoc
}

/**
 * What the Host sees of setting the next game (#228): why it cannot be set now, or null, and the games of the Game pool that
 * are still left (shared/rounds.ts gamesLeft), which the picker lists first.
 */
export interface SetGameView {
  rejection: SetRejection | null
  /**
   * Why the wheel cannot be spun now, or null (#229): the dock's „Rad drehen“. A Selection mode without a wheel says `no_wheel`; under Loser's Pick
   * `party_picks` says that the one Trailing Party picks this game (#665), while the Host's set (`rejection`) stays open.
   */
  spinRejection: HostSpinRejection | null
  /** Whether a Round waits for a respin (#231): every draw of it was vetoed. The dock then says „Neu drehen“, and the next spin or set goes into that Round. */
  respin: boolean
  left: string[]
  /** The games a ban took out of this Event for good (#1063, decision 26, Loser's Advantage; in Pick & Ban the games a Ban turn's reveal banned, #1068): the picker of the next game leaves them out, as `setNextGame` refuses them. Empty without a ban. */
  banned: string[]
  /** The live pool warning (#234): for the Host of a running Event only; null when the games left cover the worst case, and in every other Phase. */
  poolWarning: PoolWarning | null
}

/**
 * A spin of the Lucky Wheel as a Member reads it (#229, spec #218 § Hidden wheel on the wire): the instants (ISO), the slice count,
 * the result slice and where the pointer rests in it, and the slices' labels. `labels` are the real names for the Host and on
 * a visible wheel; for a Member under a Hidden wheel the placeholders shuffled for this spin, the result slice's label turning
 * into the real name from `stopAt` on. `game` is the drawn game: for a Member only from `stopAt` on, for the Host always. `current`
 * says the spin is still the Event's latest draw, its Round stands and it was not vetoed: the wheel's result card shows only then
 * (review 0.7, F6). A draw settles as vetoed at the end of its window, so this tells nothing before it.
 */
export interface SpinView {
  roundId: string
  drawId: string
  spinStartAt: string
  stopAt: string
  slices: number
  resultIndex: number
  resultOffset: number
  labels: string[] | null
  game: RoundGame | null
  current: boolean
}

/** A Veto of a Party (#231); the Event read shows it from the end of the window on. It names the Party only, never the Player who cast it (#355). */
export interface VetoCastView { team: number }

/**
 * The viewer's own Party in the Veto window (#231): its team, whether the Party has cast (the Party's Players learn it at once, nobody
 * else before the end of the window, and nobody ever learns which Player cast it, #355), and why the Party cannot cast on the window's
 * draw (VetoView.draw) now, or null when it may. On a pick (#665) the picking Party reads `own_pick`: it casts no Veto on its own pick.
 * Only a Player of a Party gets it: the Stands and a Host outside the teams get `own: null`.
 */
export interface OwnVetoView { team: number, cast: boolean, rejection: VetoRejection | null }

/**
 * The Vetoes of the Lucky Wheel (#231, spec #218 § Vetoes, sealed until the end of the window). `left` is every Party's Vetoes left
 * (index 0 = team 1) as THIS viewer may know them: a Veto cast on a draw whose window still runs counts only for the Players of the
 * casting Party, for everybody else from the end of the window on, so no number gives a sealed Veto away. `draw` is the Event's latest
 * draw of any kind (#232: a spin or a game the Host set), and only when it has a Veto window; null when the latest draw has none, so
 * the window's panel goes away. `own` and `revealed` follow that draw: `revealed` holds every Party's Veto on it from the end of its
 * window on (null before, and without a window).
 */
export interface VetoView {
  left: number[]
  own: OwnVetoView | null
  revealed: VetoCastView[] | null
  draw: VetoDrawView | null
}

/**
 * The draw a Veto window belongs to (#232). `stopAt` is where the window opens (the wheel's stop for a `spin`, the set instant for a
 * `set` and the pick's instant for a `pick`, Loser's Pick, #665: everybody sees such a game at once, and nothing spins for it; `stopsAtCommit` in
 * shared/draw-timeline.ts tells the kinds apart) and `vetoEndsAt` where it ends (ISO): the drawn game's clip length plus the Veto time after the
 * Clip's start (#505, #1123), or the window's Veto time after the Host's skip of the clip when that is sooner (#506); first sent with the read that follows the stop,
 * as the game is (null for a Member before it; the Host's always).
 * `game` is the drawn or set game's card: the Host's always, everybody else's from `stopAt` on; a set draw reveals only that game
 * (Hidden wheel, story 54).
 * `team` is the Party that picked a `pick` (Loser's Pick, #1064: its block on the stage says who picked, never the Player, story 37); null for a spin and a set.
 */
export interface VetoDrawView {
  drawId: string
  kind: DrawKind
  team: number | null
  stopAt: string
  vetoEndsAt: string | null
  game: RoundGame | null
}

/**
 * The Lucky Wheel of a running Session (#229). `count` is how many slices it has now (the games left). `slices` are those games
 * in slice order, for the Host and on a visible wheel (also with the Pool preview off); null for a Member under a Hidden wheel,
 * who learns the count from the wheel only. `spin` is the Event's latest spin, null before the first.
 */
export interface WheelView {
  count: number
  slices: { id: string, name: string }[] | null
  spin: SpinView | null
  vetoes: VetoView
}

/**
 * The wheel of a finished Event whose Hidden wheel the Host uncovered, during the Session or after the Finish (#1031, spec #1029 § The uncover after
 * the Finish): the games still on it with their real names, in slice order (`wheelAtFinishOf`), and how many games of the Game pool a Draw took off
 * it. The same for every Member; it never spins.
 */
export interface FinishedWheelView {
  slices: { id: string, name: string }[]
  drawn: number
}

/**
 * The clip of the latest draw (#230, GLOSSARY: Clip, spec #218 § Clip), carried from the draw's stop until its end (#959: a spin's starts at
 * `startAt`, 1.5 s after the stop, and the client shows nothing before it), its end the game's clip length after its start,
 * for every Member alike. The instants are ISO; the client plays `clipPosition` of them against the server clock. `game.youtubeId`
 * may be null: then the client shows the game's card for the clip's length. It is keyed by the draw, not by the Round: a Veto
 * window (0.7-06) plays the clip of a draw that is not set yet.
 */
export interface ClipView { drawId: string, startAt: string, endsAt: string, game: RoundGame }

/**
 * The Event's Countdown (#236, spec #218 § Countdown): its stored facts, the duration and either the remaining time (paused, ready)
 * or the start instant (running, ISO). The page computes the time left from them and the server clock (remainingMsAt). `lastStartedAt` is the latest start or
 * resume (ISO, null before the first): a pause clears `startedAt` and leaves it, so the stage block that rose at it stays up (#441).
 */
export interface CountdownView {
  durationMs: number
  remainingMs: number
  startedAt: string | null
  lastStartedAt: string | null
  /** The Countdown title (#1026, spec #1029 § Countdown title): set with the Countdown, trimmed, at most 40 characters; null for none. */
  title: string | null
}

/**
 * The Coin flip (#235, spec #218 § Coin flip): the Event's latest toss while a Session runs, for every Member, null otherwise. The
 * stored facts (ISO instants); the side shows in the UI only from `landsAt`.
 */
export interface CoinView { id: string, side: 'heads' | 'tails', startedAt: string, landsAt: string }
/** What `POST /api/e/:slug/coin` returns: the toss and its instants (ISO), #235. */
export interface CoinTossed { tossId: string, side: 'heads' | 'tails', startedAt: string, landsAt: string }
/**
 * The Award ceremony of a finished Event (#309, spec #308): the latest start, the end of its run and its gag (ISO instants), the same for every
 * viewer. Null before the first start, for an Event that is not finished and for one without settings. The end is derived (shared/ceremony.ts), never stored.
 */
export interface CeremonyView { startsAt: string, endsAt: string, gag: CeremonyGag }
/** What `POST /api/e/:slug/ceremony` returns: the start that was made (#309). */
export type CeremonyStarted = CeremonyView
/** The Bonus Vetoes of the Event (#233): one count per Party, index 0 = team 1, and the Event-level reason the Host cannot grant one now (null when it can). */
export interface BonusVetoView { granted: number[], rejection: BonusVetoRejection | null }
/** What `POST /api/e/:slug/bonus-vetoes` returns: the Party and its Bonus Vetoes after the grant (#233). */
export interface BonusVetoGranted { team: number, granted: number }

/**
 * The ban turn of Loser's Advantage as a Member reads it (#666, spec #1060 § Loser's Advantage; GLOSSARY: Ban): the same for every Member but `own`.
 * `forRound` is the Round the bans are for (`comingRound` in shared/catchup.ts): it changes with every Round that begins, so the page can tell one
 * turn from the next. `closed` is why no ban is open for anyone now (the wheel spins or a Veto window runs, a Round waits for a respin, a drawn
 * game awaits its Result, the Game count is reached, …), null while the turn is open; a screen must not depend on which code it is. `parties` are the Trailing Parties while it is open, ascending by team, each with what it
 * did: `open` (it may still ban), `banned` with the game, or `passed`; every Trailing Party's turn is open at the same time. Empty while the turn
 * is closed, before the first Result and while every Party is level. A banned game comes with its id and name only: its picture is the pool's
 * (`EventView.pool`), for a viewer who may see the pool. No Player is named: a ban is its Party's (story 37).
 * `own` is the viewer's own Party and why they cannot ban or pass now (null when they may); null on the Stands and for a Host outside the teams.
 */
export interface BanView {
  forRound: number
  closed: BanTurn['closed']
  parties: { team: number, state: BanState, game: { id: string, name: string } | null }[]
  own: { team: number, rejection: BanRejection | null } | null
}
/** What `POST /api/e/:slug/bans` and `POST /api/e/:slug/bans/pass` return (#666): the Party, the Round the ban is for and the banned game, null for a pass. */
export interface BanMade { team: number, forRound: number, gameId: string | null }

/**
 * The pick turn of Loser's Pick as a Member reads it (#665, spec #1060 § Loser's Pick; GLOSSARY: Loser's Pick): the same for every Member but `own`.
 * Non-null for every Member, the Stands and the Host included, while a Session runs in an Event of the mode; null otherwise.
 * `closed` is why no turn is open now (a Draw is open, a drawn game awaits its Result, the Game count is reached, …), null while it is open; a
 * screen must not depend on which code it is. While it is open, `trailing` are the Trailing Parties, ascending by team, and `picker` the one of
 * them that picks: null when the Lucky Wheel decides, which is before the first Result and while every Party is level (`trailing` empty) and while
 * several trail together (`trailing` holds them). While it is closed both are empty.
 * `forRound` is the Round the game is for (pickTurn in shared/catchup.ts): it stays the same when a pick was vetoed and the Party picks again, and
 * `vetoed` counts the Draws of that Round that were vetoed so far (0 for a Round that has not begun). `number` is the number that game will be
 * shown with („Spiel 3“); it is exact while the turn is open.
 * The games that can be picked are the wheel's slices (`EventView.wheel.slices`: the games left in the Game pool, which every Member reads in this
 * mode), their cards the pool's (`EventView.pool`). No Player is named: a pick is its Party's (story 37).
 * `own` is the viewer's own Party and why they cannot pick now (null when they may); null on the Stands and for a Host outside the teams.
 */
export interface PickView {
  forRound: number
  number: number
  closed: PickTurn['closed']
  trailing: number[]
  picker: number | null
  vetoed: number
  own: { team: number, rejection: PickRejection | null } | null
}
/** What `POST /api/e/:slug/picks` returns (#665): the Round the pick went into, its Draw and the Party that picked. */
export interface GamePicked { roundId: string, drawId: string, team: number }

/** A game Pick & Ban names beside the pool's lists: a banned or a revealed game may have left the Game pool since, so it comes with its name. Its picture is the pool's. */
export interface PickBanGame { id: string, name: string }

/**
 * What the viewer's own Party did in the running turn (#1068, spec #1066 § Secrecy): `open`, it may still choose; `chosen`, this viewer chose for
 * it, and `gameId` is their choice; `party_chose`, a teammate chose, and the viewer learns neither who nor which game; `not_counted`, the Party
 * got its first Player while the turn ran and waits for the next one.
 */
export type OwnTurnState = 'open' | 'chosen' | 'party_chose' | 'not_counted'

/**
 * The running turn of Pick & Ban as one viewer may see it (#1068). `startedAt` and `endsAt` are ISO instants; the page counts down against the
 * server clock and reads again at `endsAt`, when the turn is revealed. `parties` are the Parties that count in it and still have a Player,
 * ascending: the others (an empty Team or Slot, a Party seated since) show as not taking part. Nothing in it says which Party has chosen:
 * `own` is the viewer's own Party alone, null on the Stands and for a Host outside the Parties, who read what the Stands read.
 */
export interface PickBanTurnView {
  id: string
  kind: PickBanKind
  startedAt: string
  endsAt: string
  parties: number[]
  own: { team: number, state: OwnTurnState, gameId: string | null } | null
}

/**
 * A Party's line in a reveal (#1068): the game it chose and what became of it: `banned`; `picked`, it waits now; `not_drawn`, the draw did not
 * take the pick and the game stays open. `game` and `result` are null for a Party that did not choose in time, or whose game had left the open
 * games by the reveal, which counts as no choice. Nobody is named as the chooser: who chose is deleted at the reveal.
 */
export interface PickBanChoiceView { team: number, game: PickBanGame | null, result: Exclude<ChoiceResult, 'void'> | null }

/**
 * The draw of a Pick turn's reveal with more different picks than places (#1068): `places` were free, `games` are the wheel's slices in order
 * (the different picks, by the lowest Party that picked each) and `order` the games the server drew, one per place; the games not in it stay
 * open. Every device plays it from the reveal's instant (`PickBanLastView.at`), so all see the same draw at the same time.
 */
export interface PickBanDrawView { places: number, games: string[], order: string[] }

/**
 * The Event's latest turn that has ended (#1068): what the stage shows until the next turn starts. `at` is the instant it ended (ISO).
 * `revealed`: `choices` holds every Party that counted in it, ascending, and `draw` the draw of a Pick turn, null without one. `cancelled` (the
 * Host), `discarded` (its Session's end or the Finish) and `dropped` (its Pairing changed, #694): nothing of it counts, `choices` is empty, and the stage says so.
 */
export interface PickBanLastView {
  id: string
  kind: PickBanKind
  outcome: PickBanOutcome
  at: string
  choices: PickBanChoiceView[]
  draw: PickBanDrawView | null
}

/**
 * Pick & Ban on the stage (#1068, spec #1066 § Turns): the same for every Member but `turn.own` and `start`. `open` are the open games in the
 * pool's order (ids: their cards are `EventView.pool`, which every Member of the mode reads); `banned` the games a Ban turn took out for good, in
 * the order of their bans; `waiting` the waiting picks, oldest reveal first, each with the Parties that picked it and its reveal's instant (ISO).
 * `places` are the free places, `started` the Rounds started, `parties` the Parties a turn started now counts: those with a Player, and under a
 * Pairing plan (#693) only the next Pairing's two. `tieGame`: the game that decides a Tie is still to be played, so no turn starts and no waiting
 * pick is offered. `turn` is the running turn, `last` the latest ended one. None of these moves when a Party chooses: a choice counts at the reveal alone.
 * `start` is the Host's part: why a Ban turn and why a Pick turn cannot start now, null when it can; null for every other Member.
 * `tieSpin` (#1070): while the game that decides a Tie is still to be played, the Glücksrad's spin that drew it, as long as its Round stands; null
 * before the spin, after a put-back and otherwise.
 */
export interface PickBanView {
  open: string[]
  banned: PickBanGame[]
  waiting: { gameId: string, by: number[], at: string }[]
  places: number
  started: number
  parties: number[]
  tieGame: boolean
  turn: PickBanTurnView | null
  last: PickBanLastView | null
  start: { ban: TurnStartRejection | null, pick: TurnStartRejection | null } | null
  tieSpin: PickBanTieSpinView | null
}

/**
 * The spin of „Letztes Spiel“ in Pick & Ban (#1070, decision 4 on #1066), which every device plays on the mini Glücksrad: its instants (ISO), the
 * games in the wheel in slice order (ids: the open and the waiting games at the spin, whose cards are `EventView.pool`) and the slice it stops on. The
 * same for every Member, as a visible Lucky Wheel's spin is (`SpinView`); the drawn game's card is the open Round's from the stop on.
 */
export interface PickBanTieSpinView { drawId: string, startAt: string, stopAt: string, slices: string[], resultIndex: number }

/** What `POST /api/e/:slug/turns` returns (#1068): the turn the Host started, with its instants (ISO). */
export interface TurnStarted { turnId: string, kind: PickBanKind, startedAt: string, endsAt: string }
/** What `POST /api/e/:slug/turns/:id/choice` returns (#1068), to the chooser alone: their Party, the game, and whether the choice ended the turn. */
export interface TurnChoice { turnId: string, team: number, gameId: string, revealed: boolean }
/** What `DELETE /api/e/:slug/turns/:id` returns (#1068): the turn the Host cancelled. */
export interface TurnCancelled { turnId: string }
/** What `DELETE /api/e/:slug/waiting-picks/:gameId` returns (#1070, „Herausnehmen“): the game the Host took out of the Event. */
export interface PickTakenOut { gameId: string }

/** A Pairing as every Member reads it (#693): the Pairing with its state worked out. Its Round and Result are linked by `roundId` (`rounds`, `results`, `wheel`). */
export interface PairingView extends Pairing { state: PairingState }

/**
 * The Pairing plan of an Event (#693, ADR 0022), the same for every Member but for `host`. `drawn`: the seeding is drawn (the first Session has started);
 * before it every Party is null. `next`: the number of the Pairing the next Draw is for, null while there is none. `host`: the Pairings the Host may give
 * a Walkover now, and those whose Walkover they may take back or give to the other Party.
 */
export interface PairingPlanView {
  kind: PairingPlanKind
  drawn: boolean
  pairings: PairingView[]
  next: number | null
  host: { give: number[], takeBack: number[] } | null
  /** What only a League has (#694); absent in a bracket. */
  league?: LeagueView
}

/**
 * The League's own part of the plan (#694): the points of its games, per Matchday the Party with the day off (null before the draw, and on every one with an
 * even number of Parties), and the table: the Standings' rows in their order, with the games won, level and lost, Walkovers among them.
 */
export interface LeagueView { points: LeaguePoints, daysOff: (number | null)[], table: LeagueRow[] }

/** What `PUT` and `DELETE /api/e/:slug/pairings/:number/walkover` return (#693): the Pairing and the Party that goes on, null after it was taken back. */
export interface WalkoverSet { pairing: number, winner: number | null }

/** What `POST /api/e/:slug/rounds` returns: the Round that was opened (#228). */
export interface RoundSet { roundId: string }
/** What `POST /api/e/:slug/rounds/spin` returns: the Round being drawn and its draw (#229). */
export interface RoundSpun { roundId: string, drawId: string }
/** What `POST /api/e/:slug/draws/:drawId/veto` returns: the draw and the Party whose Veto was cast (#231). */
export interface VetoCast { drawId: string, team: number }
/** What `POST /api/e/:slug/clip/skip` returns: the draw whose clip was skipped (#230). */
export interface ClipSkipped { drawId: string }
/** What `DELETE /api/e/:slug/rounds/:id` returns: the Round that was put back (#228). */
export interface RoundPutBack { roundId: string }
/** What `PUT /api/e/:slug/rounds/:id/result` returns: the Round and its number (#273); a Correction answers the same (#275). */
export interface ResultEntered { roundId: string, number: number }

/** One Party's line in a Round's Result, as every Member reads it (#274): its Place, the points that Place earned by the Event's Points table, its Score (null = none). */
export interface ResultLineView { team: number, place: number, points: number, score: string | null }

/**
 * A Round with a Result (#274, GLOSSARY: Result): its number, the face of its game (the same card an open Round shows), every Party's line
 * in Place order (Parties on a Shared place by team), whether it was corrected (#275), when the Result was entered (ISO), and when it was last
 * corrected (ISO, UTC, null if never; #276, the Standings' „what is new“ rule compares it with the page's last read). `corrected` is `correctedAt !== null`.
 */
export interface ResultView { roundId: string, number: number, game: RoundGame, places: ResultLineView[], corrected: boolean, correctedAt: string | null, resultAt: string }

/** A Party's row in the Standings (#274): its team position, its rank (1 + the Parties with more points, so equal points share a rank) and its points. */
export type StandingView = Standing

/** Why the Host cannot add the last game now: the rule of the Tie, and under Pick & Ban a running turn and the spin that comes with it (#1070). */
export type LastGameRefusal = LastGameRejection | HostSpinRejection

/**
 * How far the Event is (#274, #277): the Rounds with a Result out of the Game count. `complete`: they reach the Game count, so the Host may
 * finish (nothing finishes by itself). `tie`: the team positions on rank 1 when `complete` and more than one holds it (GLOSSARY: Tie), else null.
 * `decided` (#953): no other Party can catch the sole Leading Party. Same for every Member. `finish`: the Host's part, why the Event cannot be
 * finished now (null when it can; before the Game count that is the early Finish, #953); null for every other Member.
 * `lastGame` (#278): the Host's part too, why the last game cannot be added now (null when it can); null for every other Member.
 */
export interface EndView extends EndFacts {
  finish: { rejection: FinishRejection | null } | null
  lastGame: { rejection: LastGameRefusal | null } | null
}
