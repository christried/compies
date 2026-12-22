<script setup lang="ts">
import { MEMPHIS_SIZES, shapeCentre, type MemphisPlace, type MemphisShape } from '~/utils/shell/memphis-shapes'

// The page's background shapes (#1138, #1112, note 29-memphis-formen): flat, printed in ink, in the margins beside the column. `AppShell` shows the
// calm set on every page; the Event page puts its own set there (`StageShapes.vue`). Decoration: `aria-hidden`, no pointer, no text.
// The layer is fixed under the header and has no z-index: it comes before the page's column in the shell, and the column is positioned, so the page
// paints over it without a stacking context of its own. Place and size are in `shapes.css`. The drift is CSS (ADR 0015), transform only; reduced motion shows the still frame.
defineProps<{ shapes: readonly MemphisShape[] }>()

const place = (shape: MemphisShape, at: MemphisPlace, prefix: string) => ({
  [`--${prefix}-y`]: at.y,
  [`--${prefix}-x`]: shapeCentre(shape.kind, at),
  [`--${prefix}-w`]: `${MEMPHIS_SIZES[shape.kind].w * at.scale}px`,
  [`--${prefix}-h`]: `${MEMPHIS_SIZES[shape.kind].h * at.scale}px`,
})

// A tab in the background draws no frames anyway; paused, the shapes also stand where they stood when the User comes back.
const hidden = ref(false)
const onVisibility = () => (hidden.value = document.visibilityState === 'hidden')
onMounted(() => document.addEventListener('visibilitychange', onVisibility))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibility))

const RIM = 'M50 4a46 46 0 1 0 0 92a46 46 0 1 0 0-92zM50 26a24 24 0 1 1 0 48a24 24 0 1 1 0-48z'
const BULBS = [[82.3, 63.4], [63.4, 82.3], [36.6, 82.3], [17.7, 63.4], [17.7, 36.6], [36.6, 17.7], [63.4, 17.7], [82.3, 36.6]]
const ZIGZAG = 'M4 36 24 10 44 36 64 10 84 36 104 10V36L84 62 64 36 44 62 24 36 4 62z'
const HAT = 'M8 74 40 6 92 62z'
const PIPS = [[14, 14], [62, 14], [38, 38], [14, 62], [62, 62]]
</script>

<template>
  <div
    aria-hidden="true"
    data-layer="shapes"
    :data-paused="hidden || undefined"
    class="memphis-shapes pointer-events-none fixed top-[calc(3.5rem+var(--cp-bw))] right-0 bottom-0 left-0 overflow-hidden md:top-[calc(var(--cp-header-h)+var(--cp-bw))]"
  >
    <svg
      v-for="(shape, index) in shapes"
      :key="index"
      class="memphis-shape [animation:var(--drift)] motion-reduce:animate-none reduced:animate-none"
      :class="[shape.side === 'left' ? 'memphis-shape-left' : 'memphis-shape-right', !shape.narrow && (shape.roomy ? 'max-lg:hidden' : 'max-md:hidden'), !shape.wide && 'md:hidden']"
      :viewBox="`0 0 ${MEMPHIS_SIZES[shape.kind].w} ${MEMPHIS_SIZES[shape.kind].h}`"
      :style="{
        ...(shape.wide && place(shape, shape.wide, 'wide')),
        ...(shape.narrow && place(shape, shape.narrow, 'narrow')),
        'fill': `var(--cp-${shape.colour})`,
        '--drift': `cp-shape-drift-${shape.side} ${shape.legSeconds}s var(--cp-ease-io) ${shape.delaySeconds}s infinite alternate`,
      }"
    >
      <template v-if="shape.kind === 'ring'">
        <path
          class="memphis-shape-shadow"
          transform="translate(5 5)"
          :d="RIM"
        />
        <path :d="RIM" />
        <circle
          v-for="[x, y] in BULBS"
          :key="`${x} ${y}`"
          class="memphis-shape-bulb"
          :cx="x"
          :cy="y"
          r="4.5"
        />
      </template>
      <template v-else-if="shape.kind === 'zigzag'">
        <path
          class="memphis-shape-shadow"
          transform="translate(5 5)"
          :d="ZIGZAG"
        />
        <path :d="ZIGZAG" />
      </template>
      <template v-else-if="shape.kind === 'hat'">
        <path
          class="memphis-shape-shadow"
          transform="translate(5 5)"
          :d="HAT"
        />
        <path :d="HAT" />
        <path d="M27 34 60 28M18 53 77 45.6" />
      </template>
      <template v-else>
        <template
          v-for="[x, y] in PIPS"
          :key="`${x} ${y}`"
        >
          <circle
            class="memphis-shape-shadow"
            :cx="x! + 4"
            :cy="y! + 4"
            r="11"
          />
          <circle
            :cx="x"
            :cy="y"
            r="11"
          />
        </template>
      </template>
    </svg>
  </div>
</template>
