import { characterCount, cutToCharacters } from '~~/shared/text'

// The Lucky Wheel's look, the Show-Rad (#519, spec #503; reference `GameWheel.dc.html`, skin `show`): the colours, the geometry of the
// rim and the places of the bulbs and pins, all in the wheel's 400 × 400 viewBox with its centre at (200, 200). Pure functions, no
// clock: WheelDisc.vue and LuckyWheel.vue draw from them, and the motion tickets (#521 bulbs, #522 flapper) and 0.13.3's pin ticks read the same ones.

/**
 * The wheel is a stage piece: fixed colours, the Hell values, the same in Hell and Dunkel like the coin of the Coin flip and the
 * Award ceremony's trophy. No theme token, no `currentColor` anywhere inside the disc.
 */
export const WHEEL_COLOURS = {
  ink: '#151515',
  cream: '#fffdf8',
  paper: '#fff9ef',
  red: '#ff4f4f',
  flapper: '#ffd23f',
  bulbLit: '#fff4c2',
  bulbUnlit: '#7a5a12',
} as const

/** The slices' fills, in order (reference GameWheel). */
export const WHEEL_FILLS = ['#ffd23f', '#2ec4b6', '#ff70c3', '#3a86ff'] as const

/**
 * The fill of the slice at `index` of `total` (#263): the fills in turn, and the last slice takes the paper colour when it would otherwise share the first
 * one's fill; a single slice has no neighbour, so it keeps the first fill. The Lucky Wheel and the finished wheel's list (#1031) ask this.
 */
export function sliceFill(index: number, total: number): string {
  return fillAt(index, total, WHEEL_COLOURS.paper)
}

/**
 * The fill of a slice of Pick & Ban's mini Glücksrad (#1069, 25-pick-und-ban § GameWheel `size: mini`): the fills in turn, and the last slice of 5, 9 … takes
 * the third fill instead of the paper, so neighbours differ on a wheel that has no labels: the chips beside it carry the names in the slices' fills.
 */
export function miniSliceFill(index: number, total: number): string {
  return fillAt(index, total, WHEEL_FILLS[2])
}

/** The fills in turn; the last slice takes `clash` when it would share the first one's fill. */
function fillAt(index: number, total: number, clash: string): string {
  return total > 1 && index === total - 1 && total % WHEEL_FILLS.length === 1 ? clash : WHEEL_FILLS[index % WHEEL_FILLS.length]!
}

/** The disc's radius and the hub's, in the viewBox. */
export const WHEEL_RADIUS = 180
export const HUB_RADIUS = 22

/** How many characters a label shows before it is cut with „…“. */
const LABEL_MAX = 22
/** The run a label has from its end (WHEEL_RADIUS - 12) to the hub's rim plus 4 units (#263), and the width of a glyph at weight 800 in em (Gabarito: the widest of the names we measured is .597). */
const LABEL_RUN = WHEEL_RADIUS - 12 - HUB_RADIUS - 4
const GLYPH_EM = 0.6

/** A slice's label as drawn: the name, cut at `LABEL_MAX` with „…“. */
export const wheelLabelText = (text: string) => (characterCount(text) > LABEL_MAX ? `${cutToCharacters(text, LABEL_MAX - 1)}…` : text)

/**
 * The size of a drawn label (`wheelLabelText`) on a wheel of `slices`: the slices' size, or less so the text fits the run from the rim to the hub; the
 * hub would cover a long name (#263). The Lucky Wheel and the finished wheel (#1031) draw their labels at it.
 */
export function wheelLabelSize(text: string, slices: number): number {
  const fontSize = Math.max(10, Math.min(19, 230 / Math.max(slices, 1) + 6))
  return Math.max(9, Math.min(fontSize, Math.floor(LABEL_RUN / (characterCount(text) * GLYPH_EM))))
}

export const BULB_COUNT = 24
/** The ring the bulbs sit on, on the red band, and a bulb's radius. */
const BULB_RING_RADIUS = 190
export const BULB_RADIUS = 6
/** The ring the pins sit on, just inside the slices' edge, and a pin's radius. */
export const PIN_RING_RADIUS = 170
export const PIN_RADIUS = 5.5
/**
 * The flapper's artwork is a 44 × 58 box from the reference (px at its 440 px wheel); this places it in the 400 unit viewBox so it
 * scales with the wheel: local x 22 on the centre line, the box's top 24 reference px above the wheel, scaled by 400 / 440. The
 * hinge (22, 10) then sits at about (200, -12.7) and the tip at about (200, 27.3).
 */
export const FLAPPER_PLACEMENT = 'translate(180 -21.82) scale(0.9091)'
/** The flapper's hinge in its local box: the point its arm turns about. */
export const FLAPPER_HINGE = { x: 22, y: 10 } as const

/** A point on the wheel `degrees` clockwise from the top, `radius` from its centre: the one place of this formula. */
export function wheelPoint(degrees: number, radius: number): { x: number, y: number } {
  const radians = (degrees * Math.PI) / 180
  return { x: 200 + radius * Math.sin(radians), y: 200 - radius * Math.cos(radians) }
}

/** Where the 24 bulbs stand: the first at the top, then clockwise. */
export function bulbPoints(): { x: number, y: number }[] {
  return Array.from({ length: BULB_COUNT }, (_, index) => wheelPoint((index * 360) / BULB_COUNT, BULB_RING_RADIUS))
}

/**
 * The degrees from the top, in the wheel's own frame (before the rotor turns), of every pin: the start of each slice that is wider
 * than 5 % of the even share, the reference's `w > .05` rule, so the drawn slice's pin goes once its slice has closed. This is the
 * one place the pins' positions are worked out: the flapper's kicks (#522) and 0.13.3's pin ticks call it with
 * `sliceSpans(slices, -1, 0)` to find the crossings of a spin.
 */
export function pinAngles(spans: { start: number, end: number }[]): number[] {
  const share = 360 / spans.length
  return spans.filter(span => span.end - span.start > share * 0.05).map(span => span.start)
}
