import type { ClipView, CountdownView, PickBanDrawView, PickBanTieSpinView, SpinView, StandingView, VetoDrawView } from '~~/shared/stage'
import { ceremonyTimeline, type RunShape } from '~~/shared/ceremony'
import { COIN_DURATION_MS, COIN_LAND_AT, COIN_SPIN_AT, type CoinToss } from '~~/shared/coin'
import type { EmoteId } from '~~/shared/emote'
import type { EventView } from '~~/shared/event'
import { stopsAtCommit } from '~~/shared/draw-timeline'
import { msOf } from '~~/shared/instant'
import { tourFace, type TourFace, type TourStep } from '~~/shared/tour'
import { countTicks } from '../common/count-up'
import { pointsDelta, rankMoves } from '../standings/standings-news'
import { REVEAL_AFTER_MS, removalStart } from '../rounds/wheel'
import { pinCrossings } from '../rounds/wheel-pins'
import { drawSpins, miniWheelTiming, tieDrawSpin } from '../rounds/pick-ban-stage'
import { mascotMoments } from '../rounds/wheel-mascot'

// Which sound cue is due at which server time (#530, spec #504 § The cue plan): a pure function of the viewer's own Event read, so every
// device, a late joiner included, holds the same plan (ADR 0013). Nothing here plays or knows a clock: the cue player (#531) schedules what
// the plans return (`wheelCuePlan`, `wheelVoicePlan`, `vetoCuePlan`, `coinCuePlan`, `ceremonyCuePlan`; the Tour's step cue is `tourStepCue`),
// skips a cue that is too late and never works a time out itself. What the arrival of a read causes (the own Party's cast, the stamps, a set
// game's opening) is no time known ahead: `vetoArrivalCues` decides it (#532). So does what the Standings' sequence causes on this device:
// `standingsCues` (#741); `claimCues` lets each of those cues sound once.

import { CUE_IDS, type CueId } from './cue-ids'

// The ids live in a leaf Node imports (#828); this module is where the app takes them from.
export { CUE_IDS, type CueId } from './cue-ids'

/** `Vol` of `reference/docs/compibert-sound.md`, 0 to 100, relative to the loudest cue (the fanfare = 100); the player's gain is Vol / 100. */
export const CUE_VOLUME: Record<CueId, number> = {
  // wheel
  'wheel-windup': 45, 'wheel-tick': 30, 'wheel-stop': 70, 'wheel-morph': 50, 'wheel-slice-out': 35,
  'cb-hype': 40, 'cb-gulp': 40, 'cb-yay': 40,
  // veto
  'veto-open': 50, 'veto-clock': 25, 'veto-clip-close': 35, 'veto-seal': 55, 'veto-drumroll': 60, 'veto-reveal': 85,
  // coin
  'coin-toss': 50, 'coin-spin': 30, 'coin-land': 60, 'coin-result': 55,
  // standings
  'lb-swap': 35, 'lb-count': 20, 'lb-winner': 60,
  // board
  'drag-pick': 30, 'drag-snap': 40, 'drag-reject': 40,
  // ceremony
  'cer-drop': 55, 'cer-row': 40, 'cer-run': 40, 'cer-trip': 60, 'cer-bonk': 60,
  'cer-stamp': 75, 'cer-fanfare': 100, 'cer-crowd': 60,
  'cb-laugh': 40,
  // tour
  'cb-hi': 50,
  // emote
  'emo-clap': 45, 'emo-haha': 45, 'emo-grr': 45, 'emo-roar': 55,
}

/** The moments whose cue files an Event page requests together (#740): each has its flag in `GroupInput` and its rule in `reachableGroups`. */
export type CueGroup = 'wheel' | 'veto' | 'coin' | 'standings' | 'board' | 'ceremony' | 'tour' | 'emote' | 'countdown' | 'pickBan'

/** The groups a cue's file is requested for, at least one: a cue that two moments play (a voice cue) names both, and its file comes once. */
export const CUE_GROUPS: Record<CueId, readonly [CueGroup, ...CueGroup[]]> = {
  // wheel
  'wheel-windup': ['wheel'], 'wheel-tick': ['wheel', 'pickBan'], 'wheel-stop': ['wheel'], 'wheel-morph': ['wheel'], 'wheel-slice-out': ['wheel'],
  'cb-hype': ['wheel'], 'cb-gulp': ['wheel'], 'cb-yay': ['wheel', 'tour'],
  // veto
  // The Countdown's zero sounds like a Veto window's end (#958): the same three files, no new sample.
  'veto-open': ['veto'], 'veto-clock': ['veto', 'countdown', 'pickBan'], 'veto-clip-close': ['veto'], 'veto-seal': ['veto'], 'veto-drumroll': ['veto', 'countdown', 'pickBan'], 'veto-reveal': ['veto', 'countdown'],
  // coin
  'coin-toss': ['coin'], 'coin-spin': ['coin'], 'coin-land': ['coin'], 'coin-result': ['coin'],
  // standings
  'lb-swap': ['standings'], 'lb-count': ['standings'], 'lb-winner': ['standings'],
  // board
  'drag-pick': ['board'], 'drag-snap': ['board'], 'drag-reject': ['board'],
  // ceremony
  'cer-drop': ['ceremony'], 'cer-row': ['ceremony'], 'cer-run': ['ceremony'], 'cer-trip': ['ceremony'], 'cer-bonk': ['ceremony'],
  'cer-stamp': ['ceremony'], 'cer-fanfare': ['ceremony'], 'cer-crowd': ['ceremony'],
  'cb-laugh': ['ceremony'],
  // tour
  'cb-hi': ['tour'],
  // emote
  'emo-clap': ['emote'], 'emo-haha': ['emote'], 'emo-grr': ['emote'], 'emo-roar': ['emote'],
}

/**
 * What the group rule reads of the viewer's Event read: flags and one count, nothing of the draw or the toss (§ Secrecy), so it cannot carry a
 * game, a label, a side or an instant. Every field is required (#829): a group's flag a caller forgets is a compile error, not a silent "no files".
 */
export interface GroupInput {
  /** `view.wheel != null`. */
  wheel: boolean
  /** `view.vetoes != null` (#1049): the read carries the Vetoes, on the wheel and under Host pick alike. */
  vetoes: boolean
  /** The most Vetoes any Party has by the read's settings (each Party's own under a Handicap, #1050), 0 without settings or while they are hidden. */
  vetoAllowance: number
  /** `view.vetoes?.draw != null`. */
  vetoWindow: boolean
  /** `view.runningSessionId != null`: the Event has a running Session, so the Host can toss (#669). */
  sessionRunning: boolean
  /** `view.coin != null`: the read carries a toss; never its side (#669). */
  toss: boolean
  /** `view.standings != null && view.event.phase !== 'finished'`: the Event is set up and not finished (#741); no Result is needed, no game. */
  standings: boolean
  /** The same rule as `standings` today: the Event is set up and not finished. The Game board's own field, so the two groups can part later (#742). */
  board: boolean
  /** The same rule again for the Emotes' sounds (#770): the Event is set up and not finished, in its own field as `board` is of `standings`. */
  emote: boolean
  /** `view.event.phase === 'finished'` (#743): the Award ceremony's files, whether or not the Host has started it. */
  finished: boolean
  /** The Tour may start for this Member (`tourMayStart` without the layer and the calm second, #747): a rule of the Member's own state. */
  tour: boolean
  /** `view.countdown != null` (#958): the running Session has a Countdown, the same for every Member; its files are there before it is started. */
  countdown: boolean
  /** `view.pickBan != null` (#1069): a running Event of Pick & Ban, the same for every Member; a turn's clock and the draw's ticks reuse the Veto's and the wheel's files. */
  pickBan: boolean
}

/**
 * The groups whose files this read can need, ascending in the order of the `CueGroup` union. The wheel's are reached with a wheel. The Veto
 * window's with the Vetoes (a wheel or Host pick, #1049) when the Event allows Vetoes (the early signal: a set game's window opens at its commit and the files must be decoded by
 * then) or has a window (the late one). Everyone gets all of a group's files, whether their Party casts or not: no request may depend on a cast.
 */
export function reachableGroups(input: GroupInput): CueGroup[] {
  const groups: CueGroup[] = []
  if (input.wheel) groups.push('wheel')
  if (input.vetoes && (input.vetoAllowance > 0 || input.vetoWindow)) groups.push('veto')
  if (input.sessionRunning || input.toss) groups.push('coin')
  if (input.standings) groups.push('standings')
  if (input.board) groups.push('board')
  // The ceremony's files depend on „the Event is finished“ and nothing else: no request may tell a Member who won, that it is a Tie or which gag (#743).
  if (input.finished) groups.push('ceremony')
  if (input.tour) groups.push('tour')
  if (input.emote) groups.push('emote')
  if (input.countdown) groups.push('countdown')
  if (input.pickBan) groups.push('pickBan')
  return groups
}

/** The cue files of these groups, in the order of `CUE_IDS`, each once. */
export function cueFilesOf(groups: readonly CueGroup[]): CueId[] {
  return CUE_IDS.filter(id => CUE_GROUPS[id].some(group => groups.includes(group)))
}

/** Where the cue files are served from (`public/sounds/cues/`) and their extension: the one place that names either (#531). */
export const CUE_FILE_FOLDER = '/sounds/cues'
export const CUE_FILE_EXTENSION = 'wav'

/** The URL of a cue's file. Only the cue player's composable fetches it. */
export function cueFileUrl(id: CueId): string {
  return `${CUE_FILE_FOLDER}/${id}.${CUE_FILE_EXTENSION}`
}

/**
 * One cue of a plan: which, and when (server time, epoch ms). Its volume is `CUE_VOLUME[id]`, not a field: the plan holds only what a time decides.
 * `rate` is the playback rate, 1 = the file's own pitch, absent = 1 (#743: the places of the Award ceremony rise by a semitone a step).
 */
export interface Cue { id: CueId, at: number, rate?: number }

/**
 * A plan cut at the instant a clock holds at (#624): the Tour's demo Event holds its clock while a step waits, so no cue past `until` is due (a held
 * Veto window never drums its end) until the clock moves on. No `until` is a clock that runs, and the plan stays whole.
 */
export function cuesUntil(plan: readonly Cue[], until: number | undefined): Cue[] {
  return until === undefined ? [...plan] : plan.filter(cue => cue.at <= until)
}

/** What the plan reads: the viewer's own Event read and the viewer's reduced-motion setting, nothing of the draw's game (§ Secrecy). */
export interface WheelCueInput {
  /**
   * `view.wheel.spin`, only the five fields that locate the spin: null before the first spin gives no cues. The five are what the Event read
   * sends every viewer from the spin's commit on; the draw's game (`game`, `labels`) stays out of the type, so it cannot be read by mistake.
   */
  spin: Pick<SpinView, 'spinStartAt' | 'stopAt' | 'slices' | 'resultIndex' | 'resultOffset'> | null
  /** Whether the wheel hides its games now, `wheelHidden` of the Event's Hidden wheel setting and its uncover (#957). It delays the removal for every viewer. */
  hiddenWheel: boolean
  /** `view.event.isHost`: the Host sees the real names under a Hidden wheel and has no morph (LuckyWheel `concealed = hidden && !isHost`). */
  isHost: boolean
  /** `reducedMotion()` of `app/utils/common/motion.ts`, passed in: this module reads no DOM. */
  reducedMotion: boolean
}

/**
 * Two ticks closer than this overlap and smear into a buzz: the tick sample is 30 ms long (`compibert-sound.md`), so 40 ms leaves ten
 * milliseconds of gap and 25 ticks a second at most. The operator kept it by ear in the listening session (#535); the one
 * constant, nothing else knows it. The flapper keeps kicking at every crossing: the cap thins the sound only.
 */
export const TICK_MIN_GAP_MS = 40

/**
 * Greedy thinning of ascending times: the first is kept, then each time that is at least `minGapMs` after the last KEPT one (a gap of exactly
 * the cap keeps). The crossings' gaps widen toward the stop, so the late ticks always survive and the last tick is the last crossing.
 */
export function thinTicks(at: readonly number[], minGapMs: number): number[] {
  const kept: number[] = []
  for (const time of at) {
    if (kept.length === 0 || time - kept[kept.length - 1]! >= minGapMs) kept.push(time)
  }
  return kept
}

/**
 * The cues of a spin, ascending by `at`: wind-up at the start, a tick at each pin crossing (capped), the stop, for a Member under a Hidden
 * wheel the morph at the reveal, and the slice leaving at the removal. Reduced motion leaves out the wind-up and the ticks, as the spin
 * itself is then a calm turn that ends at the same stop. It has no `now` and drops nothing for being past: the player skips a late cue.
 *
 * The crossings come from `pinCrossings`, the one place they are worked out. The morph's presence depends on `hiddenWheel` and `isHost`
 * only, and the slice leaves later on a Hidden wheel for every viewer (the reveal must come first), so the devices stay in step. Nothing here
 * depends on the drawn game, so no cue's presence or time before the stop does either.
 */
export function wheelCuePlan(input: WheelCueInput): Cue[] {
  const { spin, hiddenWheel, isHost, reducedMotion } = input
  if (spin === null) return []

  const start = msOf(spin.spinStartAt)
  const stop = msOf(spin.stopAt)
  const cues: Cue[] = []

  if (!reducedMotion) {
    cues.push({ id: 'wheel-windup', at: start })
    const crossings = pinCrossings({ spinStartAt: start, stopAt: stop, slices: spin.slices, resultIndex: spin.resultIndex, resultOffset: spin.resultOffset })
    for (const at of thinTicks(crossings.map(crossing => crossing.at), TICK_MIN_GAP_MS)) cues.push({ id: 'wheel-tick', at })
  }
  cues.push({ id: 'wheel-stop', at: stop })
  if (hiddenWheel && !isHost) cues.push({ id: 'wheel-morph', at: stop + REVEAL_AFTER_MS })
  cues.push({ id: 'wheel-slice-out', at: removalStart({ stopAt: stop }, hiddenWheel) })
  return cues
}

/** What the voice's plan reads: the spin's two instants, the Event's Hidden wheel setting and reduced motion: exactly what Compibert is told (`mascotMoments`). */
export interface WheelVoiceInput {
  /** `view.wheel.spin`, only the two instants the read sends every viewer from the spin's commit on (ISO strings); null before the first spin. No slice, no result, no label, no game, and no `isHost`. */
  spin: Pick<SpinView, 'spinStartAt' | 'stopAt'> | null
  /** `wheelHidden` of the setting and the uncover (#957). It delays his cheer for EVERY viewer, the Host included: do not use the Host's `concealed`. */
  hiddenWheel: boolean
  /** `reducedMotion()`, passed in; this module reads no DOM. */
  reducedMotion: boolean
}

/**
 * Compibert's voice at the wheel (#671, spec #718): `cb-hype` when the spin starts, `cb-gulp` at his brake and `cb-yay` at his cheer, ascending
 * by `at`. The instants are `mascotMoments`' own (the 3/5 of the spin and the reveal's half second are never worked out here), so a change of
 * his beats moves his voice with them. Reduced motion leaves only the cheer, at the same instant. No slice, result, label or game can reach it
 * (the type has none, § Secrecy), and no cue's presence or time depends on `isHost`: the Host's and a Member's voice are the same, only the
 * wheel's morph differs. It has no `now` and drops nothing for being past: the player skips a cue more than `CUE_LATE_MS` late.
 */
export function wheelVoicePlan(input: WheelVoiceInput): Cue[] {
  const { spin, hiddenWheel, reducedMotion } = input
  if (spin === null) return []

  const spinStartAt = msOf(spin.spinStartAt)
  const moments = mascotMoments({ spinStartAt, stopAt: msOf(spin.stopAt) }, hiddenWheel, reducedMotion)
  const yay: Cue = { id: 'cb-yay', at: moments.cheerAt }
  if (reducedMotion) return [yay]
  return [{ id: 'cb-hype', at: spinStartAt }, { id: 'cb-gulp', at: moments.brakeAt }, yay]
}

const TOUR_FACE_CUES: Readonly<Record<TourFace, CueId | null>> = { hello: 'cb-hi', cheers: 'cb-yay', points: null }
/**
 * The cue a Tour step sounds when it shows (#747), read off its face (`tourFace`): the greeting waves with its chirp, the end cheers, a pointing step
 * is silent. Every Tour's list (`TOURS`, #462) sounds by this alone: a new list adds nothing here.
 */
export function tourStepCue(step: TourStep): CueId | null {
  return TOUR_FACE_CUES[tourFace(step)]
}

/**
 * What the Veto window's plan reads (#532): the fields of the viewer's own Event read that locate the window, nothing of the Vetoes. `own`,
 * `left`, `revealed` and the draw's `game` are not in the type, so the plan cannot read another Party's Veto, or a cast, by mistake (§ Secrecy).
 */
export interface VetoCueInput {
  /**
   * `view.vetoes?.draw`: the Event's latest draw, only while it has a Veto window; null = no window = no veto cue. `vetoEndsAt` is
   * null for a Member before the stop (the read sends it with the read that follows), the Host has it always.
   */
  draw: Pick<VetoDrawView, 'drawId' | 'kind' | 'stopAt' | 'vetoEndsAt'> | null
  /** `view.clip`: the Clip that runs now (null once it ended, was skipped or none runs). */
  clip: Pick<ClipView, 'drawId' | 'endsAt'> | null
  /**
   * `reducedMotion()`, passed in like the wheel's. It leaves out the drumroll: the reveal's hit at the end is then the one hit (spec #504).
   * Whether that hit wants a short sample of its own is the listening session's question (#535).
   */
  reducedMotion: boolean
}

/** How long before the window's end each `veto-clock` tick is: once a second from 10 s to 6 s, twice a second from 5 s to 0.5 s. No tick at the end, that is the reveal. */
const CLOCK_TICKS_BEFORE_END_MS = [10_000, 9000, 8000, 7000, 6000, 5000, 4500, 4000, 3500, 3000, 2500, 2000, 1500, 1000, 500]
/** `veto-drumroll` is one sample of 1.2 s that ends at the reveal. */
const DRUMROLL_BEFORE_END_MS = 1200

/** The sound of an end at `end` (a Veto window's, a Countdown's zero): the clock's fifteen ticks, the drumroll (not under reduced motion) and the reveal. */
function endCues(end: number, reducedMotion: boolean): Cue[] {
  const cues: Cue[] = CLOCK_TICKS_BEFORE_END_MS.map(before => ({ id: 'veto-clock', at: end - before }))
  if (!reducedMotion) cues.push({ id: 'veto-drumroll', at: end - DRUMROLL_BEFORE_END_MS })
  cues.push({ id: 'veto-reveal', at: end })
  return cues
}

/**
 * The cues of a Veto window, ascending by `at`: the opening of a spin's window at the stop (a set game's and a picked game's is an arrival cue,
 * their window opens as the read arrives: `stopsAtCommit`), then from the end, when it is known, the clock's fifteen ticks, the drumroll and the reveal, and the Clip's close at
 * the Clip's own end. A moved end (the Host skipped the Clip) is just the plan of the read that follows: new instants, no Clip. A cue that
 * would be before the stop is left out (a window is 15 s at least, the shortest Veto time, and the ticks start 10 s before the end, so none is). It never holds `veto-seal`: the own Party's cast and the
 * stamps are arrival cues, so no plan, at any time, has a trace of any Party's Vetoes.
 */
export function vetoCuePlan(input: VetoCueInput): Cue[] {
  const { draw, clip, reducedMotion } = input
  if (draw === null) return []

  const stop = msOf(draw.stopAt)
  const cues: Cue[] = []
  if (!stopsAtCommit(draw.kind)) cues.push({ id: 'veto-open', at: stop })
  if (draw.vetoEndsAt !== null) {
    const end = msOf(draw.vetoEndsAt)
    cues.push(...endCues(end, reducedMotion))
  }
  if (clip !== null && clip.drawId === draw.drawId) cues.push({ id: 'veto-clip-close', at: msOf(clip.endsAt) })
  // The sort is stable: on one instant the order above stays.
  return cues.filter(cue => cue.at >= stop).sort((a, b) => a.at - b.at)
}

/** What the Countdown's plan reads (#958): the time left as stored and the start instant of the viewer's read, nothing else. */
export interface CountdownCueInput {
  /** `view.countdown`: null without one; `startedAt` is null while it is ready, paused or at zero. */
  countdown: Pick<CountdownView, 'startedAt' | 'remainingMs'> | null
  /** `reducedMotion()`: it leaves out the drumroll, as in the Veto window's plan. */
  reducedMotion: boolean
}

/**
 * The cues of a running Countdown, ascending by `at` (#958, spec #961 § Countdown sounds): its zero sounds like a Veto window's end, from the
 * same offsets. The zero is the start plus the time it was started with (`countdownEndsAt`). A ready or paused Countdown plans nothing, so a pause
 * cancels what is pending and a resume plans again; a cue before the start or the resume is left out, and one before now the player drops.
 */
export function countdownCuePlan({ countdown, reducedMotion }: CountdownCueInput): Cue[] {
  if (countdown === null || countdown.startedAt === null) return []
  const start = msOf(countdown.startedAt)
  return endCues(start + countdown.remainingMs, reducedMotion).filter(cue => cue.at >= start).sort((a, b) => a.at - b.at)
}

/** What the Coin flip's plan reads: the toss's two instants and reduced motion. `side` and `id` are not in the type (§ Secrecy, ADR 0013 amendment). */
export interface CoinCueInput { toss: CoinToss | null, reducedMotion: boolean }

/**
 * The cues of a toss (#669, spec #718), ascending by `at`: `coin-toss` at the start, `coin-spin` where the coin turns in the air, `coin-land`
 * where it reaches the ground and `coin-result` at the landing. The beats are the picture's (`COIN_SPIN_AT`, `COIN_LAND_AT` of the flight's
 * keyframes), measured from `startedAt` as `CoinFlip.vue` seeks; the result is `landsAt`, as the picture's `coinLanded`. Reduced motion leaves
 * out the throw and the turn and keeps the other two at the same instants. The toss has no side, so no cue can depend on it: `coin-result` is
 * one file for Kopf and Schwanz. It has no `now` and drops nothing for being past: the player skips a late cue.
 */
export function coinCuePlan({ toss, reducedMotion }: CoinCueInput): Cue[] {
  if (toss === null) return []

  const start = msOf(toss.startedAt)
  const cues: Cue[] = []
  if (!reducedMotion) {
    cues.push({ id: 'coin-toss', at: start })
    cues.push({ id: 'coin-spin', at: start + COIN_DURATION_MS * COIN_SPIN_AT })
  }
  cues.push({ id: 'coin-land', at: start + COIN_DURATION_MS * COIN_LAND_AT })
  cues.push({ id: 'coin-result', at: msOf(toss.landsAt) })
  return cues
}

/** What the arrival cues read of one Event read (the viewer's own): the page keeps the previous one. `draw: null` = no window. */
export interface VetoArrivalState {
  draw: Pick<VetoDrawView, 'drawId' | 'kind' | 'stopAt' | 'vetoEndsAt'> | null
  /** `vetoes.own?.cast ?? false`: the viewer's own Party's cast, nobody else's (a Party's casts are sealed from every other until the end). */
  ownCast: boolean
  /** `vetoes.revealed?.length ?? null`: null before the window's end. */
  revealedCount: number | null
}

/**
 * What the arrival rules read of one Event read: the window, the viewer's own Party's cast (`own` is the viewer's only) and how many Vetoes were
 * revealed. The one copy: the cue player and the header's reaction both take their baseline from it (#1008).
 */
export function arrivalOf(view: EventView): VetoArrivalState {
  const vetoes = view.vetoes
  const draw = vetoes?.draw
  return {
    draw: draw ? { drawId: draw.drawId, kind: draw.kind, stopAt: draw.stopAt, vetoEndsAt: draw.vetoEndsAt } : null,
    ownCast: vetoes?.own?.cast ?? false,
    revealedCount: vetoes?.revealed?.length ?? null,
  }
}

/** A cue to play `delayMs` from now. */
export interface ArrivalCue { id: CueId, delayMs: number }

/** The stamps of the reveal, one per Veto, are this far apart. */
export const STAMP_GAP_MS = 80
/** An arrival cue whose moment is further past than this is skipped, not played late (a page that slept through it). */
export const ARRIVAL_LATE_MS = 2000

/**
 * How many Vetoes arrived revealed with this read (0: none), the one rule of the reveal (#673): the same draw, the reveal not in the previous read,
 * in the new one, the window's end known and no more than `ARRIVAL_LATE_MS` past. The stamps (`vetoArrivalCues`) and the header's reaction
 * (`vetoReaction`) both read it, so they cannot disagree. Reads `revealedCount` and the draw's fields only.
 */
export function revealedOnArrival(previous: VetoArrivalState | null, next: VetoArrivalState, now: number): number {
  if (previous === null || next.draw === null) return 0
  if (previous.draw?.drawId !== next.draw.drawId || previous.revealedCount !== null || next.revealedCount === null) return 0
  if (next.draw.vetoEndsAt === null || now - msOf(next.draw.vetoEndsAt) > ARRIVAL_LATE_MS) return 0
  return next.revealedCount
}

/**
 * The cues that the arrival of a read causes (#532, spec #504): the own Party's cast (`veto-seal`), the stamps of the reveal (one `veto-seal`
 * per Veto) and the opening of a set or a picked game (#665), which are no server time known ahead. A pure function of the page's previous read and its new one, so
 * a page's first read is the baseline (a reload, a late join and a page opened after the moment play nothing), a refetch of the same read
 * plays nothing again and a new draw starts a new baseline. `now` is the server's now in ms. Only `ownCast` of the viewer's own Party is read,
 * never another Party's data.
 */
export function vetoArrivalCues(previous: VetoArrivalState | null, next: VetoArrivalState, now: number): ArrivalCue[] {
  if (previous === null || next.draw === null) return []
  const cues: ArrivalCue[] = []
  const sameDraw = previous.draw?.drawId === next.draw.drawId

  if (stopsAtCommit(next.draw.kind) && !sameDraw && now - msOf(next.draw.stopAt) <= ARRIVAL_LATE_MS) cues.push({ id: 'veto-open', delayMs: 0 })
  if (sameDraw && !previous.ownCast && next.ownCast) cues.push({ id: 'veto-seal', delayMs: 0 })
  const stamps = revealedOnArrival(previous, next, now)
  for (let index = 0; index < stamps; index++) cues.push({ id: 'veto-seal', delayMs: index * STAMP_GAP_MS })
  return cues
}

/** The cue of each Emote (#770); a fifth Emote fails typecheck until it has one. */
export const EMOTE_CUE: Record<EmoteId, CueId> = { clap: 'emo-clap', tears: 'emo-haha', angry: 'emo-grr', roar: 'emo-roar' }
/** An Emote of another Member plays at this share of its cue's volume; the own one at the full volume (#770). */
export const OTHERS_EMOTE_VOLUME = 0.6

/** Whether an `emote.sent` is the viewer's own: the Member, not the socket, so a second device of the same Member counts too. The one rule of it (#1008). */
export function isOwnEmote(message: { userId: string }, viewerId: string | undefined): boolean {
  return message.userId === viewerId
}

/** Whether an Emote is too old to react to (a page that slept through it): more than `ARRIVAL_LATE_MS`, in the server's ms. The one rule of it (#1008). */
export function emoteIsLate(serverTime: number, now: number): boolean {
  return now - serverTime > ARRIVAL_LATE_MS
}

/**
 * The cue an `emote.sent` causes on this device (#770, spec #719 § C), mirroring `vetoArrivalCues`: none when the room marked the Emote as
 * carrying no sound (`sound` governs the own Emote too, the fourth in a second is silent for everyone) or when it is late (`emoteIsLate`); else its cue at the full volume for the viewer's own Emote and at `OTHERS_EMOTE_VOLUME` for another's.
 * Whether the board is in view is no input: the reaction is heard with the draw covered or the tab hidden. Ton is the player's gate, not this rule's.
 * `now` and `serverTime` are the server's, in ms.
 */
export function emoteCue(input: { emote: EmoteId, sound: boolean, own: boolean, serverTime: number, now: number }): { id: CueId, volume: number } | null {
  if (!input.sound || emoteIsLate(input.serverTime, input.now)) return null
  return { id: EMOTE_CUE[input.emote], volume: input.own ? 1 : OTHERS_EMOTE_VOLUME }
}

/**
 * What the Standings' cues read (#741): ranks, points and team positions of the Standings the page saw and the ones it shows now, the winners'
 * team positions and the two settings of the picture. No game, label, name, score or Result field, so a cue cannot depend on what the viewer
 * may not know yet (§ Secrecy): the Result that makes the news is already in the picture.
 */
export interface StandingsCueInput {
  /** `news.before`: the Standings the page saw before the Result. */
  before: readonly StandingView[]
  /** The Standings shown now. */
  after: readonly StandingView[]
  /** `news.winners`: team positions on Place 1. */
  winners: readonly number[]
  /** The stamp is drawn here (the stage block). */
  celebrate: boolean
  /** `reducedMotion()`, passed in: this module reads no DOM. */
  reducedMotion: boolean
  /** How long the counter counts (`countDurationMs()` of motion.ts). */
  countMs: number
  /** How long after the sequence's start the stamp lands (`STAMP_DELAY_MS` of motion.ts). */
  stampDelayMs: number
}

/**
 * The cues of one Standings sequence (#741), `delayMs` from its start, ascending and stable: `lb-swap` when some Party's rank changed (the glide, or
 * under reduced motion the highlight, start there), `lb-count` once per displayed change of the Party that changed most (absolute: a Correction
 * can lower points; a tie goes to the first in the order of `after`), and `lb-winner` where the stamp is drawn. Reduced motion has no count, so no
 * ticks, and the stamp is a fade with no delay, so the winner goes with it at once. The beats are the picture's own (`countTicks`, the counter's
 * duration, the stamp's delay): nothing here is a number of its own, and `countTicks` uses the counter's
 * constants and curve.
 */
export function standingsCues(input: StandingsCueInput): ArrivalCue[] {
  const { before, after, winners, celebrate, reducedMotion, countMs, stampDelayMs } = input
  const cues: ArrivalCue[] = []
  if (rankMoves(before, after).length > 0) cues.push({ id: 'lb-swap', delayMs: 0 })
  if (!reducedMotion) {
    let most: { team: number, change: number } | null = null
    for (const [team, change] of pointsDelta(before, after)) {
      if (change !== 0 && (most === null || Math.abs(change) > Math.abs(most.change))) most = { team, change }
    }
    if (most !== null) {
      const to = after.find(standing => standing.team === most.team)!.points
      for (const delayMs of countTicks(to - most.change, to, countMs)) cues.push({ id: 'lb-count', delayMs })
    }
  }
  if (celebrate && winners.length > 0) cues.push({ id: 'lb-winner', delayMs: reducedMotion ? 0 : stampDelayMs })
  // The sort is stable: on one instant the order above stays.
  return cues.sort((a, b) => a.delayMs - b.delayMs)
}

/**
 * The cues whose id this news has not asked for yet, and the ids marked as asked (#741): the stage block and the side panel's tab are both
 * mounted on a wide screen and each plays the sequence, but one Result sounds once per page. One id is claimed for all of its ticks.
 */
export function claimCues(asked: Set<CueId>, cues: readonly ArrivalCue[]): ArrivalCue[] {
  const own = cues.filter(cue => !asked.has(cue.id))
  for (const cue of own) asked.add(cue.id)
  return own
}

/**
 * What the Award ceremony's plan reads (#743, spec #718): the run's start, its shape on THIS screen and the viewer's reduced-motion setting.
 * Nothing the viewer may not know: the Party count, the Winner count and the gag are in every Member's read once the Host has started the
 * ceremony (§ Secrecy), and until then no plan exists.
 */
export interface CeremonyCueInput {
  /** The run's start instant, epoch ms: the Event read's `ceremony.startsAt`, or a replay's click. */
  startsAt: number
  /** The run's shape on THIS screen: the same `RunShape` the layer's run takes (partyCount, winners, gag, grid). */
  shape: RunShape
  /** `reducedMotion()`, passed in: this module reads no DOM. */
  reducedMotion: boolean
}

/** Each place that slides in sounds a semitone higher than the one before it, so the pitch rises toward rank 1. The listening session may change the step (#718). */
export const ROW_STEP_SEMITONES = 1

/**
 * The cues of the Award ceremony, one Winner or a Tie, ascending by `at` (#743, #745): the banner's drop at the start, a row for each place below (the last
 * Place first, at the file's own pitch, each next a semitone higher), the run, then the trip or the bonk by the server's gag, never both, and
 * then the stamp, the fanfare and the crowd, all three at `stampAtMs` (#744), and last the laugh at `getUpAtMs` (#746). Under reduced motion the plan is the fanfare alone, at `startsAt`,
 * the instant the end frame shows. Every instant is `startsAt` plus a field of `ceremonyTimeline`, the function the tweens are built from, so
 * sound and picture cannot drift. A Tie's instants come from the same function for its Winner count and its grid (a chain for 2 and 3 Winners,
 * a grid from 4 and, on a phone, for 3), so each device's cues follow its own picture; the trophy's hops and the cards' stamps have no cue.
 * It has no `now` and drops nothing for being past: the player skips a late cue, which is what a late joiner needs.
 */
export function ceremonyCuePlan(input: CeremonyCueInput): Cue[] {
  const { startsAt, shape, reducedMotion } = input
  // Reduced motion: the end frame is the whole show, and its sound is the fanfare alone, at the instant the end frame shows (#744, spec #718).
  if (reducedMotion) return [{ id: 'cer-fanfare', at: startsAt }]

  const timeline = ceremonyTimeline(shape)
  const cues: Cue[] = [{ id: 'cer-drop', at: startsAt }]
  timeline.rowAtMs.forEach((ms, index) => cues.push({ id: 'cer-row', at: startsAt + ms, rate: 2 ** (index * ROW_STEP_SEMITONES / 12) }))
  cues.push({ id: 'cer-run', at: startsAt + timeline.runAtMs })
  cues.push(shape.gag === 'trip' ? { id: 'cer-trip', at: startsAt + timeline.runEndAtMs } : { id: 'cer-bonk', at: startsAt + timeline.bonkAtMs })
  // The stamp, and with it the fanfare and the crowd: the peak of the ceremony, at the instant the stamp's tween starts (#744). In a Tie it is the plate's „UNENTSCHIEDEN“ (#745).
  cues.push({ id: 'cer-stamp', at: startsAt + timeline.stampAtMs }, { id: 'cer-fanfare', at: startsAt + timeline.stampAtMs }, { id: 'cer-crowd', at: startsAt + timeline.stampAtMs })
  // The laugh: he gets up after the trophy lands and laughs, at the instant the rig turns to `laugh` (#746, spec #718).
  cues.push({ id: 'cb-laugh', at: startsAt + timeline.getUpAtMs })
  return cues
}

/**
 * What Pick & Ban's plan reads (#1069): the running turn's two instants and the latest reveal's draw with its instant, both the same for every Member, and
 * the spin of „Letztes Spiel“ (#1070). No choice.
 */
export interface PickBanCueInput {
  turn: { startedAt: string, endsAt: string } | null
  draw: { at: string, draw: PickBanDrawView } | null
  tieSpin?: PickBanTieSpinView | null
  reducedMotion: boolean
}

/**
 * The cues of Pick & Ban (#1069, 25-pick-und-ban § 04-motion addition, decision 8 on #1066), ascending by `at`: a running turn's end sounds like a Veto
 * window's, the clock's ticks and the drumroll (not under reduced motion), with no hit at the end (`pb-ban` and `pb-pick` do not exist, so the reveal
 * is silent); each spin of a place draw ticks where its slices' edges cross the pointer (`pinCrossings` of the spin as `drawSpins` lays it out),
 * capped, and not under reduced motion, whose spin is a calm turn; so does the spin of „Letztes Spiel“ (#1070), a draw of one place. A cue before the
 * turn's start is left out.
 */
export function pickBanCuePlan({ turn, draw, tieSpin = null, reducedMotion }: PickBanCueInput): Cue[] {
  const cues: Cue[] = []
  if (turn) {
    const start = msOf(turn.startedAt)
    cues.push(...endCues(msOf(turn.endsAt), reducedMotion).filter(cue => cue.id !== 'veto-reveal' && cue.at >= start))
  }
  if (!reducedMotion) {
    for (const spin of [...(draw ? drawSpins(draw.draw, draw.at) : []), ...(tieSpin ? [tieDrawSpin(tieSpin)] : [])]) {
      for (const at of thinTicks(pinCrossings(miniWheelTiming(spin)).map(crossing => crossing.at), TICK_MIN_GAP_MS)) cues.push({ id: 'wheel-tick', at })
    }
  }
  return cues.sort((a, b) => a.at - b.at)
}
