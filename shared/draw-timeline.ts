// The Draw's timeline (#414; ADR 0013, amendment 2026-10-31): a Draw's instants and what each decides at `now`, in one place.
// A Draw goes commit -> spin start -> stop (the drawn game becomes known) -> end of the Veto window (the Vetoes are revealed, the
// Draw settles); the Clip runs from `clipStartAt` (a spin's 1.5 s after the stop, #959). Only a spin has the first two steps apart: a game the
// Host set and a game the Trailing Party picked (#665) stop at their commit (`stopsAtCommit`). The seam is "what does this Draw's instant decide at `now`"; it has two adapters:
// this file (pure, used by the server and the client) and the SQL twins in server/utils/draw-timeline.ts, which
// test/integration/draw-timeline.test.ts checks against it. Every comparison here keeps its edge, pinned by
// test/unit/draw-timeline.test.ts: a `<` where `<=` belongs leaks the drawn game under a Hidden wheel (CODING_STANDARDS.md § Secrecy).

import { msOf, type Instant } from './instant'
import type { DrawKind } from './rounds'
import { VETO_SECONDS_DEFAULT } from './settings'

/** The spin starts this long after the commit, so every client has the message and starts together (#229, spec #218 § Drawing). */
const SPIN_LEAD_MS = 1500
/** A spin lasts between SPIN_MIN_MS and SPIN_MAX_MS, both included (#520, spec #503 § The spin's length); there is no setting for it. `drawSpin` draws the length, the stop is the start plus it. */
export const SPIN_MIN_MS = 6000
export const SPIN_MAX_MS = 10_000
/**
 * A spin's Clip starts this long after the stop (#959, spec #961 § Draw timeline): every device shows the drawn game's name at stop + 0.5 s
 * (the Hidden reveal), and the Clip and the wheel's result card come a second after that. A set draw's and a pick's Clip starts at its stop.
 */
const CLIP_AFTER_SPIN_STOP_MS = 1500

/** The instants of a new Draw (Dates) and the Veto time its window was written with (#1123, null without a window), as the columns store them. */
export interface DrawInstants { spinStartAt: Date | null, stopAt: Date, vetoEndsAt: Date | null, vetoSeconds: number | null }

/** What a reader needs of a Draw's window: its two instants, as a row, a view or `DrawInstants` carry them. */
export interface DrawWindow { stopAt: Instant, vetoEndsAt: Instant | null }

/**
 * What a writer tells the timeline about a new Draw (#605). A spin carries its length in ms, required, so a writer cannot forget it
 * (#520): the range is the draw's rule (`drawSpin`), not the timeline's, so it is not clamped here, and it is not stored (the stop
 * carries it). A set has no length, and neither has a pick (#665). All carry the commit, the window and the clip (#505); the clip is required
 * too, and not stored: only the resulting end is.
 */
export type NewDraw = ({ kind: 'spin', spinLengthMs: number } | { kind: 'set' } | { kind: 'pick' }) & {
  commitAt: Instant
  windowOpens: boolean
  /** The drawn game's clip length in seconds, null for a game without a video; ignored without a window. Required, so a writer cannot forget it (#505). Not stored: only the resulting end is. */
  clipLength: number | null
  /** The Event's Veto time at the commit (#1123, GLOSSARY: Veto time); ignored without a window. Required, so a writer cannot forget it. Stored with the window, which keeps it. */
  vetoSeconds: number
}

/**
 * WRITER. A spin starts SPIN_LEAD_MS after the commit and stops its length later; a set draw and a pick stop at the commit
 * (`spinStartAt` null). With `windowOpens` the Veto window opens at the stop and ends the clip length plus the Veto time after
 * the Clip's start (`clipStartAt`: a spin's 1.5 s after the stop, #959; a game without a video: the Veto time after it, #1123), and the Draw
 * keeps that time (`vetoSeconds`) for a skip and the card; else `vetoEndsAt` and `vetoSeconds` are null. A draw stored before #959 keeps the end it was
 * written with: the readers work from the stored end.
 */
export function drawInstants(draw: NewDraw): DrawInstants {
  const commit = msOf(draw.commitAt)
  const spinStart = draw.kind === 'spin' ? commit + SPIN_LEAD_MS : null
  const stop = draw.kind === 'spin' ? commit + SPIN_LEAD_MS + draw.spinLengthMs : commit
  // The Veto window's length is decided here and only here (#505): the readers, `windowFraction` included, work from the stored end.
  const end = draw.windowOpens ? clipStartAt({ kind: draw.kind, stopAt: stop }) + (draw.clipLength ?? 0) * 1000 + draw.vetoSeconds * 1000 : null
  return { spinStartAt: spinStart === null ? null : new Date(spinStart), stopAt: new Date(stop), vetoEndsAt: end === null ? null : new Date(end), vetoSeconds: draw.windowOpens ? draw.vetoSeconds : null }
}

/**
 * Whether a Draw of this kind stops at its commit (#665): a game the Host set and a game the Trailing Party picked, known to everyone the moment
 * they are made. Only a spin has a way to its stop. The one place that tells the kinds apart for their timing: the Clip's start, the stage's
 * moment and the sound cues ask here, so a new kind is timed everywhere at once and none is mistaken for a spin.
 */
export function stopsAtCommit(kind: DrawKind): boolean {
  return kind !== 'spin'
}

/** READER. The commit of a spin, in epoch ms: the inverse of `drawInstants` (the spin starts SPIN_LEAD_MS after it). The stage lifts the wheel's block at it (#441). */
export function spinCommitAt(spin: { spinStartAt: Instant }): number {
  return msOf(spin.spinStartAt) - SPIN_LEAD_MS
}

/**
 * READER. The one rule for who may know the game of a draw (#258, ADR 0013 amendment: reads are gated by time). The Host always;
 * every other Member from the draw's stop instant on, inclusive: at `stopAt` itself the game is known. A Hidden wheel needs
 * nothing more: this is the only thing of the pool it ever shows. The SQL side is `stoppedDraws`.
 */
export function drawGameKnown({ isHost, draw, now }: { isHost: boolean, draw: { stopAt: Instant }, now: Instant }): boolean {
  return isHost || stopReached(draw, now)
}

/**
 * READER. The draw's stop has been reached: `stopAt <= now`, inclusive. The same edge `drawGameKnown` has for a non-Host, for the
 * client's own checks (the wheel has stopped, the read must carry the game): a copy of this comparison next to a component is the
 * `<` that leaks (CODING_STANDARDS.md § Secrecy).
 */
export function stopReached(draw: { stopAt: Instant }, now: Instant): boolean {
  return msOf(draw.stopAt) <= msOf(now)
}

/** READER. The window is open for casts: from the stop (inclusive) to its end (exclusive). A draw without a window never is. */
export function windowOpen(draw: DrawWindow, now: Instant): boolean {
  if (draw.vetoEndsAt === null) return false
  const at = msOf(now)
  return msOf(draw.stopAt) <= at && at < msOf(draw.vetoEndsAt)
}

/** READER. The window has ended: from its end on, inclusive. Before the stop it is neither open nor ended. A draw without a window never has. */
export function windowEnded(draw: { vetoEndsAt: Instant | null }, now: Instant): boolean {
  return draw.vetoEndsAt !== null && msOf(draw.vetoEndsAt) <= msOf(now)
}

/**
 * READER. The Vetoes of the draw are still sealed: until the end of the window, end exclusive (at the end they are known). There is
 * no stop check, since before the stop no cast exists. ADR 0013, amendment 2026-10-31: "a Party sees other Parties' Vetoes only
 * from the end of the window on". A draw without a window has nothing sealed.
 */
export function vetoesSealed(draw: { vetoEndsAt: Instant | null }, now: Instant): boolean {
  return draw.vetoEndsAt !== null && msOf(now) < msOf(draw.vetoEndsAt)
}

/**
 * The Veto time a Draw counts (#1123): the one it was written with, or VETO_SECONDS_DEFAULT for a Draw that has none: one stored before 0.31 or by the
 * previous deployment (it had the fixed 30 s), and one without a window, whose card a game without a video shows for at most 30 s (decision 9 of #1066).
 * The SQL twin `movedVetoEnd` reads the column with the same default.
 */
export function windowVetoSeconds(draw: { vetoSeconds: number | null }): number {
  return draw.vetoSeconds ?? VETO_SECONDS_DEFAULT
}

/**
 * The latest end a Veto window may have after the Host skipped the Clip at `skippedAt`: the window's own Veto time later (#506, #1123), not the
 * Event's of now, so a change of the setting moves no window that runs. `vetoEndAfterSkip` uses it; its SQL twin `movedVetoEnd` computes the same.
 */
export function vetoEndCap(skippedAt: Instant, vetoSeconds: number): Date {
  return new Date(msOf(skippedAt) + vetoSeconds * 1000)
}

/**
 * @public WRITER, no production caller (the route uses the SQL twin `movedVetoEnd`; the parity test checks them against each other;
 * knip: same wording as `isDue`). The window's end after a skip at `skippedAt` (#506): `vetoEndCap` with the window's own Veto time (#1123) when that
 * is earlier than the stored end, else null for "no change" (a draw without a window, a skip in the window's last Veto time, a skip after the end). It never moves the
 * end later. Precondition: a skip is at or after the Draw's stop (the Clip read carries the Clip from it, #959), so the result is >= the stop, which
 * `draws_instants_check` needs; the function does not clamp. The twin returns the whole new value (the old one when nothing moves).
 */
export function vetoEndAfterSkip(draw: { vetoEndsAt: Instant | null, vetoSeconds: number | null }, skippedAt: Instant): Date | null {
  if (draw.vetoEndsAt === null) return null
  const cap = vetoEndCap(skippedAt, windowVetoSeconds(draw))
  return msOf(draw.vetoEndsAt) > cap.getTime() ? cap : null
}

/** READER. The instant the draw settles at: the end of its window, or the stop for a draw without one. */
export function settleAt(draw: DrawWindow): Date {
  return new Date(msOf(draw.vetoEndsAt ?? draw.stopAt))
}

/** @public JS twin of `dueDraws`, checked against it by the parity test (knip: no production caller; same wording as server/utils/clock.ts). */
export function isDue(draw: DrawWindow & { outcome: string | null }, now: Instant): boolean {
  return draw.outcome === null && settleAt(draw).getTime() <= msOf(now)
}

/**
 * READER. How much of the window is left, from the Draw's own two instants: 1 at the stop, 0 at the end, clamped to 0..1 (before the
 * stop, and before the page has mounted and its clock is 0: 1). 0 for no window and for a zero-length one. A skip of the Clip shortens
 * the stored end (#506), so the fraction steps down once, at the refetch that carries the new end.
 */
export function windowFraction(draw: DrawWindow, now: Instant): number {
  if (draw.vetoEndsAt === null) return 0
  const end = msOf(draw.vetoEndsAt)
  const length = end - msOf(draw.stopAt)
  if (length <= 0) return 0
  return Math.min(1, Math.max(0, (end - msOf(now)) / length))
}

/** A game's clip length in seconds, null without a video: no Clip to play, so its Veto window is the Veto time alone (#505, #546, #1123). Decided here only: both writers of a Draw and `clipWindow` call it. */
export function clipLengthOf(game: { youtubeId: string | null, clipLength: number }): number | null {
  return game.youtubeId === null ? null : game.clipLength
}

/**
 * CLIP. The instant the draw's Clip starts, in epoch ms (#959): a spin's CLIP_AFTER_SPIN_STOP_MS after its stop, a set draw's and a pick's at its stop.
 * Known ahead from the read that carries the spin, so the wheel's result card and the Clip overlay open at it on every device at once.
 */
export function clipStartAt(draw: { kind: DrawKind, stopAt: Instant }): number {
  return msOf(draw.stopAt) + (stopsAtCommit(draw.kind) ? 0 : CLIP_AFTER_SPIN_STOP_MS)
}

/**
 * CLIP (GLOSSARY: Clip; spec #218 § Clip, #230). The clip's two instants, in epoch ms: it starts at `clipStartAt` and ends the game's clip length (seconds) later.
 * A game without a video has its card there instead: a card has no player, so it shows for its stored length but at most the Draw's Veto time (#546,
 * #1123): it never outlasts the window, which is that time alone. A Draw without a window has no Veto time, and its card shows for at most 30 s (`windowVetoSeconds`).
 */
export function clipWindow(draw: { kind: DrawKind, stopAt: Instant, vetoSeconds: number | null }, game: { youtubeId: string | null, clipLength: number }): { startAt: number, endsAt: number } {
  const startAt = clipStartAt(draw)
  const seconds = clipLengthOf(game) ?? Math.min(game.clipLength, windowVetoSeconds(draw))
  return { startAt, endsAt: startAt + seconds * 1000 }
}

/** CLIP. The clip has started: from its start on, inclusive. The wheel's result card shows from it (#959), and stays after the clip's end. */
export function clipStarted(clip: { startAt: Instant }, now: Instant): boolean {
  return msOf(clip.startAt) <= msOf(now)
}

/** CLIP. The clip runs from its start (inclusive) to its end (exclusive). */
export function clipRunning(clip: { startAt: Instant, endsAt: Instant }, now: Instant): boolean {
  const at = msOf(now)
  return msOf(clip.startAt) <= at && at < msOf(clip.endsAt)
}

/** CLIP. The clip has ended: from its end on, inclusive (the overlay closes at `endsAt` itself). Before its start it is neither running nor ended. */
export function clipEnded(clip: { endsAt: Instant }, now: Instant): boolean {
  return msOf(clip.endsAt) <= msOf(now)
}
