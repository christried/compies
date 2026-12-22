<script setup lang="ts">
import { WHEEL_COLOURS, WHEEL_RADIUS, miniSliceFill, wheelPoint } from '~/utils/rounds/wheel-look'
import { WheelIcon } from '~/utils/common/memphis-icons'

// The mini Glücksrad of Pick & Ban (#1069, 25-pick-und-ban § GameWheel / WheelStage `size: mini`, frames C4, C5, F4): 190 px from md and 160 on a
// phone, a 3 px rim, the slices in the four fills without labels (the chips beside it name the games in their slices' fills), the pointer on top and
// Compibert's head in the hub. No bulbs, no flapper, no full Compibert. It draws what it is handed and keeps no clock: the place draw hands in the
// frame of `drawFrame` (app/utils/rounds/pick-ban-stage.ts), and „Letztes Spiel“ (#1070) a frame of its one spin. A stage piece in fixed colours,
// like the Show-Rad. The box around it carries the caption pill („Platz 2 von 3“).
defineProps<{
  /** The games in the wheel, in its order. */
  slices: readonly { id: string, name: string }[]
  /** Each slice's start and end in degrees, clockwise from the top (`sliceSpans`). */
  spans: readonly { start: number, end: number }[]
  /** The rotor's turn in degrees. */
  angle: number
  /** The drawn slice, which wears the thick outline; -1 for none. */
  winner: number
  /** The pill in the box's corner. */
  caption: string
}>()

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
</script>

<template>
  <div
    data-mini-wheel
    class="relative grid min-h-[220px] place-items-center overflow-hidden rounded-[14px] border-2 border-edge bg-surface-2 md:min-h-[260px]"
  >
    <div
      aria-hidden="true"
      class="relative size-[160px] md:size-[190px]"
    >
      <svg
        viewBox="0 0 400 400"
        class="size-full overflow-visible"
      >
        <circle
          cx="207"
          cy="208"
          :r="WHEEL_RADIUS + 6"
          :fill="WHEEL_COLOURS.ink"
        />
        <circle
          cx="200"
          cy="200"
          :r="WHEEL_RADIUS"
          :fill="WHEEL_COLOURS.paper"
        />
        <g
          data-testid="wheel-rotor"
          :style="{ transform: `rotate(${angle}deg)`, transformOrigin: '200px 200px' }"
        >
          <template
            v-for="(span, index) in spans"
            :key="slices[index]?.id ?? index"
          >
            <path
              v-if="pathOf(span) !== ''"
              data-testid="wheel-slice"
              :data-game="slices[index]?.id"
              :d="pathOf(span)"
              :fill="miniSliceFill(index, spans.length)"
              :stroke="WHEEL_COLOURS.ink"
              :stroke-width="winner === index ? 9 : 4"
              stroke-linejoin="round"
            />
          </template>
        </g>
        <circle
          cx="200"
          cy="200"
          :r="WHEEL_RADIUS"
          fill="none"
          :stroke="WHEEL_COLOURS.ink"
          stroke-width="6.5"
        />
      </svg>
      <!-- The hub with Compibert's head (hand-off: today's compibert-head.svg), 54 px from md and 46 on a phone. -->
      <span class="absolute top-1/2 left-1/2 grid size-[46px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-pill border-[3px] border-edge bg-surface md:size-[54px]">
        <Compibert
          variant="head"
          :size="34"
          class="md:hidden"
        />
        <Compibert
          variant="head"
          :size="40"
          class="max-md:hidden"
        />
      </span>
      <!-- The pointer on top. -->
      <span class="absolute -top-3 left-1/2 size-0 -translate-x-1/2 border-x-[11px] border-t-[20px] border-x-transparent border-t-line" />
    </div>
    <span class="absolute top-2.5 left-3 inline-flex h-[26px] items-center gap-1.5 rounded-pill border-2 border-edge bg-surface px-2.5 text-[12px] font-extrabold">
      <AppIcon
        :icon="WheelIcon"
        :size="13"
      />
      {{ caption }}
    </span>
  </div>
</template>
