// The shapes in the margins of every page (#1138, #1112, note 29-memphis-formen): which ones, where and how they drift. Each is a thing of the app
// itself: the Glücksrad's rim with its bulbs, the Zickzack of Team Orange, Compibert's party hat and the five of a die.

export type MemphisKind = 'ring' | 'zigzag' | 'hat' | 'dots'

/** The box of each drawing in `MemphisShapes.vue`, its hard shadow included, in px at scale 1. */
export const MEMPHIS_SIZES: Record<MemphisKind, { w: number, h: number }> = {
  ring: { w: 103, h: 103 },
  zigzag: { w: 114, h: 71 },
  hat: { w: 104, h: 86 },
  dots: { w: 82, h: 82 },
}

/** A shape's middle: `y` from the layer's top; sideways either `x` px from its side's edge, or `at`, its share of the page's margin. */
export type MemphisPlace = { y: string, scale: number } & ({ x: number } | {
  at: number
  /** How far the shape may reach past the margin, under the page's column; without it, it ends before the column. */
  reach?: number
})

export interface MemphisShape {
  kind: MemphisKind
  /** The colour token, the same in Hell and Dunkel (`--cp-<name>`). */
  colour: 'mint' | 'pop' | 'primary'
  /** The side it hangs on; it drifts up and towards that side's edge, away from the column. */
  side: 'left' | 'right'
  /** From md up, with `roomy` from lg up; null: not there. */
  wide: MemphisPlace | null
  roomy?: boolean
  /** Below md; null: not there. */
  narrow: MemphisPlace | null
  /** One leg of the drift there and back. */
  legSeconds: number
  /** Negative: the shapes start spread over their drift, not together. */
  delaySeconds: number
}

/** The share of its width by which the drift's turn swings a shape's corner towards the column (`cp-shape-drift-*` in compies-theme.css). */
const SWING = 0.04

/**
 * The shape's middle, as a CSS length from its side's edge. `--margin` is the space beside the page's column (`shapes.css`): in a wide one the
 * shape stands whole, in a narrow one it moves out over the page's edge until it ends 2 px before the column, so no text ever runs over it.
 */
export function shapeCentre(kind: MemphisKind, place: MemphisPlace): string {
  if ('x' in place) return `${place.x}px`
  const inset = (place.reach ?? -2) - MEMPHIS_SIZES[kind].w * place.scale * (0.5 + SWING)
  return `min(${place.at} * var(--margin), var(--margin) + ${inset.toFixed(1)}px)`
}

/** Every page on the standard dot grid. The ring and the dots still read when a narrow margin cuts them, so they are the phone's. */
export const CALM_SHAPES: readonly MemphisShape[] = [
  { kind: 'ring', colour: 'primary', side: 'right', wide: { y: '21%', scale: 0.9, at: 0.42 }, narrow: { y: '30%', scale: 0.55, at: 0.5 }, legSeconds: 44, delaySeconds: -9 },
  { kind: 'zigzag', colour: 'pop', side: 'left', wide: { y: '36%', scale: 0.85, at: 0.4 }, narrow: null, legSeconds: 52, delaySeconds: -30 },
  { kind: 'dots', colour: 'pop', side: 'right', wide: { y: '72%', scale: 0.85, at: 0.55 }, narrow: null, legSeconds: 48, delaySeconds: -41 },
  { kind: 'hat', colour: 'mint', side: 'left', wide: { y: '80%', scale: 0.9, at: 0.5 }, narrow: null, legSeconds: 60, delaySeconds: -20 },
  { kind: 'dots', colour: 'mint', side: 'left', wide: null, narrow: { y: '70%', scale: 0.5, at: 0.5 }, legSeconds: 52, delaySeconds: -17 },
]

/** The Event page's stage: more of them, larger and quicker, the first ones on the ground the Head leaves free (`EventPageHead`). */
export const STAGE_SHAPES: readonly MemphisShape[] = [
  { kind: 'ring', colour: 'primary', side: 'right', wide: { y: '70px', scale: 1, x: 76 }, narrow: { y: '52px', scale: 0.62, x: 22 }, legSeconds: 18, delaySeconds: -4 },
  { kind: 'zigzag', colour: 'mint', side: 'right', wide: { y: '48px', scale: 0.9, x: 212 }, roomy: true, narrow: null, legSeconds: 22, delaySeconds: -13 },
  { kind: 'dots', colour: 'pop', side: 'left', wide: { y: '37%', scale: 1, at: 0.5 }, narrow: { y: '38%', scale: 0.5, at: 0.5 }, legSeconds: 26, delaySeconds: -21 },
  { kind: 'hat', colour: 'pop', side: 'right', wide: { y: '49%', scale: 1.1, at: 0.5, reach: 44 }, narrow: { y: '60%', scale: 0.7, at: 0.5, reach: 24 }, legSeconds: 30, delaySeconds: -30 },
  { kind: 'ring', colour: 'mint', side: 'left', wide: { y: '78%', scale: 1.1, at: 0.45 }, narrow: null, legSeconds: 34, delaySeconds: -40 },
  { kind: 'dots', colour: 'primary', side: 'right', wide: { y: '84%', scale: 1.1, at: 0.6, reach: 30 }, narrow: null, legSeconds: 28, delaySeconds: -11 },
]
