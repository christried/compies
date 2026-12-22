import { IO_EASE, REDISTRIBUTE_MS, bezier, finalAngle, sliceSpans, spinTurns, wheelAngle, type WheelTiming } from './wheel'
import type { EventView } from '~~/shared/event'
import { msOf, type Instant } from '~~/shared/instant'
import type { PickBanKind } from '~~/shared/pick-ban'
import type { PickBanDrawView, PickBanTieSpinView, PickBanView } from '~~/shared/stage'

// Pick & Ban on the stage (#1069, 25-pick-und-ban § PickBanBoard, § 04-motion addition): which face the block shows, and the draw of the places on the
// mini Glücksrad. Pure functions of the Event read and the server time, so every device shows the same face and the same draw at the same time, a late
// joiner included (ADR 0013). The server stores the draw's order and the reveal's instant; how the draw plays is the client's (decision 3 on #1066):
// the constants below. Nothing here reads a clock.

/** The reveal holds this long after its last tile, or after the last place of a draw, then folds into calm (decision 6 of the hand-off, `REVEAL_HOLD_MS`). */
export const REVEAL_HOLD_MS = 10_000
/** The first spin of a draw starts this long after the reveal: the tiles have flipped and the result rows are in. */
export const DRAW_LEAD_MS = 1_500
/** One spin of the mini wheel: `dur-epic`. */
export const DRAW_SPIN_MS = 2_400
/** From one stop to the next spin: the drawn slice leaves (0.3 s), the others close the gap (0.6 s), then `dur-slower`. */
export const DRAW_PAUSE_MS = 1_500
/** Where in its slice the pointer stops: the middle, so a stop never sits on an edge. */
const DRAW_OFFSET = 0.5

/** One spin of a draw: the place it fills (from 1), its instants (epoch ms), the games still in the wheel, in the wheel's order, and the game drawn. */
export interface DrawSpin { place: number, startAt: number, stopAt: number, slices: string[], game: string }

/** The spins of a draw, one per place, from the reveal's instant: each over the games the earlier spins left in the wheel, landing on the server's game. */
export function drawSpins(draw: PickBanDrawView, at: Instant): DrawSpin[] {
  const left = [...draw.games]
  return draw.order.map((game, index) => {
    const startAt = msOf(at) + DRAW_LEAD_MS + index * (DRAW_SPIN_MS + DRAW_PAUSE_MS)
    const spin = { place: index + 1, startAt, stopAt: startAt + DRAW_SPIN_MS, slices: [...left], game }
    left.splice(left.indexOf(game), 1)
    return spin
  })
}

/** What the mini wheel needs to turn for a spin (`wheelAngle`, the Lucky Wheel's motion). */
export function miniWheelTiming(spin: DrawSpin): WheelTiming {
  return { spinStartAt: spin.startAt, stopAt: spin.stopAt, slices: spin.slices.length, resultIndex: spin.slices.indexOf(spin.game), resultOffset: DRAW_OFFSET }
}

/** The drawn slice starts to leave this long after its stop; under reduced motion it fades for as long and the others close the gap at once. */
const LEAVE_AFTER_MS = 300
/** The turns a reduced-motion spin makes in its calm 1.2 s (`wheelAngle`). */
const REDUCED_TURNS = 1

/** What the mini wheel draws at a server time: the spin it is on, its games, their spans, its angle and the drawn slice once it stopped (-1 before). */
export interface DrawFrame { index: number, slices: string[], spans: { start: number, end: number }[], angle: number, winner: number }

/**
 * The mini wheel at `nowMs` (25-pick-und-ban § 04-motion addition, „Draw, per place“): it stands until the first spin, each spin turns on from where the
 * last one rested and lands on the server's game, the drawn slice wears its outline and then leaves while the others close the gap, and the next spin
 * starts over the games left. A pure function of the server time: every device draws the same frame, a late joiner included. Reduced motion: each spin
 * is the calm 1.2 s ending at the same stop, and the drawn slice leaves at once.
 */
export function drawFrame(spins: readonly DrawSpin[], nowMs: number, reduced: boolean): DrawFrame {
  let from = 0
  let index = 0
  let target = 0
  for (const [at, spin] of spins.entries()) {
    const timing = miniWheelTiming(spin)
    // The spin rests where its result lands, turning on from where the last one stood: the same orientation as `finalAngle`, so the pointer lands right.
    target = from - (((from % 360) + 360) % 360) + finalAngle(timing, reduced ? REDUCED_TURNS : spinTurns(timing))
    index = at
    if (at === spins.length - 1 || nowMs < spins[at + 1]!.startAt) break
    from = target
  }
  const spin = spins[index]
  if (!spin) return { index: 0, slices: [], spans: [], angle: 0, winner: -1 }
  const timing = miniWheelTiming(spin)
  const progress = wheelAngle(timing, nowMs, reduced) / finalAngle(timing, reduced ? REDUCED_TURNS : spinTurns(timing))
  const angle = from + (target - from) * progress
  if (nowMs < spin.stopAt) return { index, slices: spin.slices, spans: sliceSpans(spin.slices.length, -1, 0), angle, winner: -1 }
  const leaving = nowMs - spin.stopAt - LEAVE_AFTER_MS
  const ease = index === spins.length - 1 ? 0 : reduced ? (leaving >= 0 ? 1 : 0) : bezier(IO_EASE, Math.min(Math.max(leaving / REDISTRIBUTE_MS, 0), 1))
  return { index, slices: spin.slices, spans: sliceSpans(spin.slices.length, timing.resultIndex, ease), angle: target, winner: timing.resultIndex }
}

/** How far a draw is at `nowMs`: the places drawn, and whether the last one is. */
export function drawStep(spins: readonly DrawSpin[], nowMs: number): { placed: number, done: boolean } {
  const placed = spins.filter(spin => nowMs >= spin.stopAt).length
  return { placed, done: placed === spins.length }
}

/** The instant (epoch ms) the latest reveal's draw has drawn its last place; null without a draw. */
export function drawEnd(pickBan: Pick<PickBanView, 'last'>): number | null {
  const last = pickBan.last
  if (last?.outcome !== 'revealed' || last.draw === null) return null
  return drawSpins(last.draw, last.at).at(-1)?.stopAt ?? null
}

/** Whether the places are being drawn at `nowMs`: the page then locks the waiting picks' actions and the dock (decision 3 on #1066). The server does not. */
export function drawRunning(pickBan: Pick<PickBanView, 'last' | 'turn'>, nowMs: number): boolean {
  const end = drawEnd(pickBan)
  return pickBan.turn === null && end !== null && nowMs < end
}

/** The instant (epoch ms) the latest reveal folds into calm; null without a reveal. */
export function revealHoldEnd(pickBan: Pick<PickBanView, 'last'>): number | null {
  if (pickBan.last?.outcome !== 'revealed') return null
  return (drawEnd(pickBan) ?? msOf(pickBan.last.at)) + REVEAL_HOLD_MS
}

/** The spin of „Letztes Spiel“ (#1070) as the one spin of a draw: the mini wheel and `drawFrame` play it as they play a place. */
export function tieDrawSpin(spin: PickBanTieSpinView): DrawSpin {
  return { place: 1, startAt: msOf(spin.startAt), stopAt: msOf(spin.stopAt), slices: [...spin.slices], game: spin.slices[spin.resultIndex] ?? '' }
}

/**
 * Whether the waiting picks' actions are locked at `nowMs` (decision 3 on #1066, 25-pick-und-ban § WaitingPicks `locked`): while a turn runs (the server
 * refuses them then too) and while the places are drawn (the page waits for the draw; the server does not).
 */
export function waitingLocked(pickBan: Pick<PickBanView, 'last' | 'turn'>, nowMs: number): boolean {
  return pickBan.turn !== null || drawRunning(pickBan, nowMs)
}

/** How long a waiting pick is „Neu“ after the reveal that made it wait (25-pick-und-ban § WaitingPicks). */
export const NEW_PICK_MS = 10_000

/** When a waiting pick is „Neu“ (epoch ms, from inclusive, to exclusive): for NEW_PICK_MS after its reveal, or after the place of the draw that took it. */
export function pickNewWindow(pick: { gameId: string, at: string }, pickBan: Pick<PickBanView, 'last'>): { from: number, to: number } {
  const last = pickBan.last
  const drawn = last?.outcome === 'revealed' && last.draw && last.at === pick.at ? drawSpins(last.draw, last.at).find(spin => spin.game === pick.gameId) : undefined
  const from = drawn ? drawn.stopAt : msOf(pick.at)
  return { from, to: from + NEW_PICK_MS }
}

/** Whether a waiting pick is „Neu“ at `nowMs` (`pickNewWindow`). */
export function pickIsNew(pick: { gameId: string, at: string }, pickBan: Pick<PickBanView, 'last'>, nowMs: number): boolean {
  const { from, to } = pickNewWindow(pick, pickBan)
  return nowMs >= from && nowMs < to
}

/**
 * The block's face: `turn` while one runs, `lastGame` while the Standings hold a Tie after the last game or the game that decides it is still to be
 * played (#1070, 25-pick-und-ban § face `lastGame`), `reveal` while the latest reveal holds, else `calm`.
 */
export type PickBanFace = 'calm' | 'turn' | 'reveal' | 'lastGame'

/** Whether the Standings hold a Tie on place 1 that a last game can decide: a League has none (#694), its Tie ends the Event. */
export function needsLastGame({ end, pairingPlan }: Pick<EventView, 'end' | 'pairingPlan'>): boolean {
  return end?.tie != null && pairingPlan?.kind !== 'league'
}

/**
 * The face at `nowMs`. A reveal holds until `revealHoldEnd`; any Host action ends it at once: a new turn (the turn's face), or a game started after the
 * reveal (a Round set since). `tie`: the Standings hold a Tie on place 1 after the last game (needsLastGame).
 */
export function pickBanFace(pickBan: Pick<PickBanView, 'turn' | 'last' | 'tieGame'>, rounds: readonly { setAt: string }[], nowMs: number, tie = false): PickBanFace {
  if (pickBan.turn !== null) return 'turn'
  if (tie || pickBan.tieGame) return 'lastGame'
  const end = revealHoldEnd(pickBan)
  if (end === null || nowMs >= end) return 'calm'
  const at = msOf(pickBan.last!.at)
  return rounds.some(round => msOf(round.setAt) > at) ? 'calm' : 'reveal'
}

/** The whole seconds a running turn has left at `nowMs`, never below 0: the block's timer, the dock's label and „Läuft aktuell“ count it alike. */
export function turnSecondsLeft(turn: { endsAt: Instant }, nowMs: number): number {
  return Math.ceil(Math.max(0, msOf(turn.endsAt) - nowMs) / 1000)
}

/** The key of a turn's word: „Bann-Zug“ or „Pick-Zug“. */
export function turnWordKey(kind: PickBanKind): 'pickBan.turnBan' | 'pickBan.turnPick' {
  return kind === 'ban' ? 'pickBan.turnBan' : 'pickBan.turnPick'
}
