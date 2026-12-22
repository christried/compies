import type { EventView } from '~~/shared/event'
import { msOf } from '~~/shared/instant'
import { REMOVE_AFTER_MS } from '../rounds/wheel'
import type { StageReadInput } from './event-stage'

// When the shapes behind the stage drift slowly (#675, #1138, note 29-memphis-formen § Moments). Like the sound cues (`sound-cues.ts`) it is a pure
// function of the viewer's own Event read: no clock in here, so a late joiner or a reload lands in the same rate (ADR 0013). It reads instants only,
// never a game, a label, a side or a cast (§ Secrecy has no surface here).

/** One stretch of server time (epoch ms) in which the shapes drift at half speed; the start is in, the end is out. */
export interface SlowWindow { from: number, to: number }

/** The Veto reveal runs 1.2 s from the end of the window (note 29 § Moments). */
const VETO_REVEAL_MS = 1200

/** What the shapes read of the Event read: the wheel's spin and the Vetoes' window as the waiting rule reads them, the coin and the ceremony. */
export type StageShapesInput = StageReadInput & Pick<EventView, 'coin' | 'ceremony'>

/** Lucky Wheel spin, Veto reveal, coin flip and Award ceremony, from the read the page already has; what is null gives no window. */
export function slowWindows(view: StageShapesInput): SlowWindow[] {
  const windows: SlowWindow[] = []
  const { wheel, vetoes, coin, ceremony } = view
  // After the stop the Veto window opens; the spin's moment ends with its last bulb, the wheel's own 2.2 s later (note 29 § Moments).
  if (wheel?.spin) windows.push({ from: msOf(wheel.spin.spinStartAt), to: msOf(wheel.spin.stopAt) + REMOVE_AFTER_MS })
  // The reveal of any Veto window, a spin's or a set game's (#1049: under Host pick too).
  const vetoEndsAt = vetoes?.draw?.vetoEndsAt
  if (vetoEndsAt) windows.push({ from: msOf(vetoEndsAt), to: msOf(vetoEndsAt) + VETO_REVEAL_MS })
  if (coin) windows.push({ from: msOf(coin.startedAt), to: msOf(coin.landsAt) })
  if (ceremony) windows.push({ from: msOf(ceremony.startsAt), to: msOf(ceremony.endsAt) })
  return windows
}

/** The playback rate of the shapes' animations at `now`: half speed inside any window, normal speed everywhere else. */
export function driftRate(windows: SlowWindow[], now: number): 0.5 | 1 {
  return windows.some(w => w.from <= now && now < w.to) ? 0.5 : 1
}

/** The next instant after `now` at which the rate may change, or null when none is left. */
export function nextDriftEdge(windows: SlowWindow[], now: number): number | null {
  let next: number | null = null
  for (const w of windows) {
    for (const edge of [w.from, w.to]) {
      if (edge > now && (next === null || edge < next)) next = edge
    }
  }
  return next
}
