<script setup lang="ts">
import { BULB_RADIUS, FLAPPER_HINGE, FLAPPER_PLACEMENT, HUB_RADIUS, PIN_RADIUS, PIN_RING_RADIUS, WHEEL_COLOURS, WHEEL_RADIUS, bulbPoints, pinAngles, wheelPoint } from '~/utils/rounds/wheel-look'

// The disc of the Lucky Wheel, the Show-Rad (#519; 02-components § LuckyWheel; split off in the 0.25 review, #1031): the hard shadow, the backing disc, the red band
// with its 24 bulbs, the slices with a pin at every edge, the rim, the hub and, where it is given an angle, the flapper at the top. It draws what it is handed and keeps
// no clock: the live wheel (LuckyWheel) works out the angle, the slices, the bulbs and the flapper from the server's time; the finished Event's wheel (FinishedWheel)
// hands in a wheel at rest and no flapper. Each draws its own labels in the `label` slot, which is placed in the rotor after each slice that is wide enough for one,
// and `behind` is what stands behind the disc (Compibert, #526). Fixed colours: a stage piece, the same in Hell and Dunkel (utils/rounds/wheel-look.ts).
const props = withDefaults(defineProps<{
  /** Each slice's start and end in degrees, clockwise from the top. */
  spans: { start: number, end: number }[]
  /** Each slice's fill. */
  fills: string[]
  /** The rotor's turn in degrees. */
  angle: number
  /** The rotor's opacity, while a refill fades it (reduced motion). */
  rotorOpacity?: number
  /** The drawn slice, which wears the thick outline; -1 for none. */
  winner?: number
  /** The drawn slice's opacity while it leaves under reduced motion. */
  drawnOpacity?: number
  /** Which bulbs are lit, one entry per bulb. */
  bulbs: boolean[]
  /** The flapper's angle about its hinge; null for a wheel with no flapper (it never turns). */
  flapperAngle: number | null
  /** The disc's accessible name, as an image; without one the disc is hidden from assistive technology (its parent names it). */
  label?: string
}>(), { rotorOpacity: undefined, winner: -1, drawnOpacity: 1, label: undefined })

const COLOURS = WHEEL_COLOURS
const BULBS = bulbPoints()
/** The flapper's shape in its local box (the reference's `pFlap`): a blade and its round head, drawn twice, once as the hard shadow. */
const FLAP_BLADE = 'M15 10 22 54 29 10Z'

/** A point on the wheel `degrees` clockwise from the top. */
function point(degrees: number, radius: number): string {
  const { x, y } = wheelPoint(degrees, radius)
  return `${x.toFixed(2)},${y.toFixed(2)}`
}
function pathOf({ start, end }: { start: number, end: number }): string {
  if (end - start < 0.01) return ''
  if (end - start >= 359.99) return `M200,${200 - WHEEL_RADIUS}A${WHEEL_RADIUS},${WHEEL_RADIUS} 0 1 1 200,${200 + WHEEL_RADIUS}A${WHEEL_RADIUS},${WHEEL_RADIUS} 0 1 1 200,${200 - WHEEL_RADIUS}Z`
  return `M200,200L${point(start, WHEEL_RADIUS)}A${WHEEL_RADIUS},${WHEEL_RADIUS} 0 ${end - start > 180 ? 1 : 0} 1 ${point(end, WHEEL_RADIUS)}Z`
}
/** A pin at every slice edge, drawn in the rotor from the one place that works the positions out (utils/rounds/wheel-look.ts). */
const pins = computed(() => pinAngles(props.spans).map(degrees => wheelPoint(degrees, PIN_RING_RADIUS)))
</script>

<template>
  <!-- The disc is the Show-Rad (#519): a stage piece in fixed colours, hooked for the Dunkel-Check. -->
  <div
    data-testid="wheel-disc"
    class="relative isolate aspect-square w-full"
  >
    <slot name="behind" />
    <svg
      viewBox="0 0 400 400"
      :role="label === undefined ? undefined : 'img'"
      :aria-label="label"
      :aria-hidden="label === undefined ? 'true' : undefined"
      class="relative z-1 size-full overflow-visible"
    >
      <g aria-hidden="true">
        <!-- The wheel's hard shadow, the backing disc (what an empty wheel and the last slice's surface fill show) and the red band with its outline. -->
        <circle
          cx="207"
          cy="208"
          r="204"
          :fill="COLOURS.ink"
        />
        <circle
          cx="200"
          cy="200"
          :r="WHEEL_RADIUS"
          :fill="COLOURS.paper"
        />
        <circle
          cx="200"
          cy="200"
          r="190"
          fill="none"
          :stroke="COLOURS.red"
          stroke-width="22"
        />
        <circle
          cx="200"
          cy="200"
          r="201"
          fill="none"
          :stroke="COLOURS.ink"
          stroke-width="3.5"
        />
      </g>
      <g
        data-testid="wheel-rotor"
        :style="{ transform: `rotate(${angle}deg)`, transformOrigin: '200px 200px', opacity: rotorOpacity }"
      >
        <template
          v-for="(span, index) in spans"
          :key="index"
        >
          <path
            v-if="pathOf(span) !== ''"
            data-testid="wheel-slice"
            :d="pathOf(span)"
            :fill="fills[index]"
            :stroke="COLOURS.ink"
            :stroke-width="winner === index ? 7 : 3"
            stroke-linejoin="round"
            :opacity="winner === index ? drawnOpacity : 1"
          />
          <slot
            v-if="pathOf(span) !== '' && span.end - span.start > 4"
            name="label"
            :span="span"
            :index="index"
          />
        </template>
        <!-- The pins sit on the slice edges, last in the rotor so they turn with it and lie over the outlines. -->
        <g
          data-testid="wheel-pins"
          aria-hidden="true"
        >
          <circle
            v-for="(pin, index) in pins"
            :key="index"
            data-testid="wheel-pin"
            :cx="pin.x.toFixed(2)"
            :cy="pin.y.toFixed(2)"
            :r="PIN_RADIUS"
            :fill="COLOURS.cream"
            :stroke="COLOURS.ink"
            stroke-width="2.5"
          />
        </g>
      </g>
      <g aria-hidden="true">
        <!-- What stands still over the rotor: the rim ring and the hub with its hard shadow. -->
        <circle
          cx="200"
          cy="200"
          :r="WHEEL_RADIUS"
          fill="none"
          :stroke="COLOURS.ink"
          stroke-width="5"
        />
        <circle
          cx="204"
          cy="204"
          :r="HUB_RADIUS"
          :fill="COLOURS.ink"
        />
        <circle
          cx="200"
          cy="200"
          :r="HUB_RADIUS"
          :fill="COLOURS.red"
          :stroke="COLOURS.ink"
          stroke-width="4"
        />
      </g>
      <!-- The 24 bulbs on the band (#521 lights them by server time). They stand still. -->
      <g
        data-testid="wheel-bulbs"
        aria-hidden="true"
      >
        <circle
          v-for="(bulb, index) in BULBS"
          :key="index"
          data-testid="wheel-bulb"
          :data-lit="bulbs[index] ? 'true' : 'false'"
          :cx="bulb.x.toFixed(2)"
          :cy="bulb.y.toFixed(2)"
          :r="BULB_RADIUS"
          :fill="bulbs[index] ? COLOURS.bulbLit : COLOURS.bulbUnlit"
          :stroke="COLOURS.ink"
          stroke-width="2"
        />
      </g>
      <!-- The flapper at the top, in place of the pointer: it stays where it is while the wheel turns, and its arm kicks at the pins (#522). -->
      <g
        v-if="flapperAngle !== null"
        data-testid="wheel-flapper"
        aria-hidden="true"
        :transform="FLAPPER_PLACEMENT"
      >
        <g
          data-testid="wheel-flapper-arm"
          :transform="`rotate(${flapperAngle} ${FLAPPER_HINGE.x} ${FLAPPER_HINGE.y})`"
        >
          <!-- Its hard shadow, the same shape offset by (3, 3), drawn as shapes: a CSS filter on an inner SVG element draws badly in Safari. -->
          <g transform="translate(3 3)">
            <path
              :d="FLAP_BLADE"
              :fill="COLOURS.ink"
              :stroke="COLOURS.ink"
              stroke-width="3.5"
              stroke-linejoin="round"
            />
            <circle
              :cx="FLAPPER_HINGE.x"
              :cy="FLAPPER_HINGE.y"
              r="10"
              :fill="COLOURS.ink"
              :stroke="COLOURS.ink"
              stroke-width="3.5"
              stroke-linejoin="round"
            />
          </g>
          <path
            :d="FLAP_BLADE"
            :fill="COLOURS.flapper"
            :stroke="COLOURS.ink"
            stroke-width="3.5"
            stroke-linejoin="round"
          />
          <circle
            :cx="FLAPPER_HINGE.x"
            :cy="FLAPPER_HINGE.y"
            r="10"
            :fill="COLOURS.flapper"
            :stroke="COLOURS.ink"
            stroke-width="3.5"
            stroke-linejoin="round"
          />
          <circle
            :cx="FLAPPER_HINGE.x"
            :cy="FLAPPER_HINGE.y"
            r="3.5"
            :fill="COLOURS.ink"
          />
        </g>
      </g>
    </svg>
  </div>
</template>
