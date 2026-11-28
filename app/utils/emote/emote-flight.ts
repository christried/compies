// The geometry of an Emote's flight across the Event page (#1027; 21-spieleabend § EmoteSky, § 04-motion addition › Emote flight). Pure: the window's size, the player's box
// and the random number come in, so each device picks its own path and nothing about it is sent.

/** The sender's Profile picture beside an Emote, in px: 28 from md up, 22 below (the flight and the corner alike). */
export type EmotePictureSize = 22 | 28

/**
 * What a flight looks like from md up and below: the Emote's and the Profile picture's size, the lane's width, the page's side, how many fly at once and for how long, and the
 * Emote's size in the corner of Reduced motion.
 */
export interface FlightLook { size: number, picture: EmotePictureSize, lane: number, side: number, cap: number, ms: number, corner: number }

const WIDE: FlightLook = { size: 64, picture: 28, lane: 96, side: 24, cap: 12, ms: 3600, corner: 56 }
const NARROW: FlightLook = { size: 48, picture: 22, lane: 72, side: 12, cap: 8, ms: 2800, corner: 48 }

/** How many Emotes the corner of Reduced motion shows: a fourth takes the oldest away. */
export const CORNER_MAX = 3

export const flightLook = (wide: boolean): FlightLook => (wide ? WIDE : NARROW)

/** How far the Profile picture sticks out of the Emote's box, as a share of its own size. */
export const PICTURE_OVERHANG = 0.22
/** How far the sway carries a flight to each side, and how far it turns it. */
export const SWAY_PX = 10
export const SWAY_DEG = 6
/** How far a lane's centre may be moved to either side, so two flights of one lane do not share a line. */
export const LANE_JITTER_PX = 12
/** The gap a flight keeps under the YouTube player, and the one it starts under the window with. */
const GAP_PX = 8
/** How far above the window a flight ends, on top of its own size. */
const EXIT_PX = 40

/** How many lanes the window has: 14 at 1440, 5 at 390, never fewer than one. */
export function laneCount(viewWidth: number, wide: boolean): number {
  const { lane, side } = flightLook(wide)
  return Math.max(1, Math.floor((viewWidth - 2 * side) / lane))
}

/** The x of a lane's centre. */
export function laneCentre(lane: number, wide: boolean): number {
  const look = flightLook(wide)
  return look.side + look.lane * (lane + 0.5)
}

/** A random lane among those the last `floor(lanes / 2)` flights did not use (`recent`, oldest first). `random` is `Math.random`'s shape. */
export function pickLane(lanes: number, recent: readonly number[], random: () => number): number {
  const block = Math.floor(lanes / 2)
  const blocked = new Set(block > 0 ? recent.slice(-block) : [])
  const free = Array.from({ length: lanes }, (_, lane) => lane).filter(lane => !blocked.has(lane))
  return free[Math.min(free.length - 1, Math.floor(random() * free.length))] ?? 0
}

/** A box in window coordinates (`getBoundingClientRect`). */
export interface PlayerBox { left: number, top: number, right: number, bottom: number }

/**
 * Where a flight at `x` ends early, or null where it flies the whole way: a flight never enters the YouTube player's box (#509: YouTube forbids covering the player), so one
 * that would cross it stops 8 px under it. A flight is as wide as half the Emote, the picture that sticks out and the sway to each side.
 */
export function stopUnder(x: number, wide: boolean, player: PlayerBox | null): number | null {
  if (!player) return null
  const { size, picture } = flightLook(wide)
  const reach = size / 2 + picture * PICTURE_OVERHANG + SWAY_PX
  return x + reach > player.left && x - reach < player.right ? player.bottom + GAP_PX : null
}

/**
 * The y above which a flight has passed the YouTube player's box, or null with no player: the Emote's top edge where its lower edge, the picture that sticks out included,
 * is above the box's top. A Clip that opens mid-flight leaves a flight that is already there alone (04-motion › Emote flight).
 */
export function passedAbove(wide: boolean, player: PlayerBox | null): number | null {
  if (!player) return null
  const { size, picture } = flightLook(wide)
  return player.top - size - picture * PICTURE_OVERHANG
}

/**
 * When a stop that comes later (a Clip opens mid-flight) cuts a flight `elapsed` ms after its take-off: in ms from now, 0 for at once (it is in the player's box already), or
 * null where it keeps its path (the stop is not in its way, or it has passed above the box, `passed`).
 */
export function cutDelay(path: { from: number, to: number, duration: number }, elapsed: number, stopAt: number, passed: number | null): number | null {
  if (stopAt <= path.to || path.duration === 0) return null
  const y = path.from - (path.from - path.to) * Math.min(1, elapsed / path.duration)
  if (passed !== null && y <= passed) return null
  const reachedAt = path.duration * (path.from - stopAt) / (path.from - path.to)
  return Math.max(0, reachedAt - elapsed)
}

/**
 * A flight's path, as the `translateY` of the Emote's top edge: from 8 px under the window to its size and 40 px above it, or to `stopAt`. A shortened flight has the same
 * speed, so its duration is its path's share of the full one; where the stop is under the window there is nothing to fly and the duration is 0.
 */
export function flightPath({ viewHeight, wide, stopAt }: { viewHeight: number, wide: boolean, stopAt: number | null }): { from: number, to: number, duration: number } {
  const { size, ms } = flightLook(wide)
  const from = viewHeight + GAP_PX
  const end = -(size + EXIT_PX)
  const to = stopAt ?? end
  return { from, to, duration: Math.max(0, Math.round(ms * (from - to) / (from - end))) }
}

/**
 * How far above the window's bottom the Emote corner of Reduced motion sits: 12 px above the highest bar that is fixed at the bottom (`tops`, each bar's top edge in window
 * coordinates), 24 px with none.
 */
export function cornerBottom(tops: readonly number[], viewHeight: number): number {
  return tops.length === 0 ? 24 : viewHeight - Math.min(...tops) + 12
}
