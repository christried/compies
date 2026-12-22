<script setup lang="ts">
import { reducedMotion, wheelLabelFlip } from '~/utils/common/motion'
import { jumpTo, HISTORY_HEADING_ID } from '~/utils/event/jump'
import { sliceSpans } from '~/utils/rounds/wheel'
import { bulbsLit } from '~/utils/rounds/wheel-bulbs'
import { WHEEL_COLOURS, WHEEL_RADIUS, sliceFill, wheelLabelSize, wheelLabelText } from '~/utils/rounds/wheel-look'
import type { FinishedWheelView } from '~~/shared/stage'
import { WheelIcon } from '~/utils/common/memphis-icons'

// The uncovered wheel of a finished Event (#1031, 21-spieleabend § FinishedWheel, frames E2, E4, E5): the Lucky Wheel's disc (WheelDisc), at rest, with the games
// that were on it at the Finish, the same names as a list for reading, and how many games the Draws took off it. The stage lists the block only while the
// read has the wheel and the viewer does not wait for the Award ceremony (event-stage.ts). `reveal`: the uncover arrived while this page was open, so
// the placeholders flip to the real names once and the region says so once; a viewer who opens the page later sees the names at once.
const props = withDefaults(defineProps<{
  wheel: FinishedWheelView
  /** The Host's name for „{host} hat das Rad aufgedeckt“; empty or missing: „Der Host“. */
  hostName?: string
  reveal?: boolean
  /** The server's clock in epoch ms (the page's useServerClock), for the bulbs' pattern at mount; the wheel stands still, so a local clock does too. */
  serverNow?: () => number
}>(), { hostName: undefined, reveal: false, serverNow: () => Date.now() })

const { t, tm, rt } = useI18n()
const headingId = useId()

const count = computed(() => props.wheel.slices.length)
const empty = computed(() => count.value === 0)
const host = computed(() => props.hostName || t('countdown.hostFallback'))
const names = computed(() => props.wheel.slices.map(slice => slice.name))
const wheelLabel = computed(() => (empty.value ? t('wheel.finished.ariaEmpty') : t('wheel.finished.aria', { n: count.value, games: names.value.join(', ') }, count.value)))
const drawnLine = computed(() => (empty.value ? t('wheel.finished.drawnAll', { n: props.wheel.drawn }, props.wheel.drawn) : t('wheel.finished.drawn', { n: props.wheel.drawn }, props.wheel.drawn)))
// The disc at rest: no spin, no flapper, no Compibert, nothing to press. Its bulbs show the pattern of the moment it mounts and stand still (all lit
// under Reduced motion), and its labels stand upright, since it never turns.
const spans = computed(() => sliceSpans(count.value, -1, 0))
const fills = computed(() => spans.value.map((_, index) => sliceFill(index, count.value)))
const bulbs = ref(bulbsLit(null, null, false))
onMounted(() => (bulbs.value = bulbsLit(null, props.serverNow(), reducedMotion())))

/** A label as drawn and its size (#263). */
const labelOf = (text: string) => ({ text: wheelLabelText(text), size: wheelLabelSize(wheelLabelText(text), count.value) })
// The placeholders a Member saw before the uncover: the copy's list in its order, one per slice, and „???“ past its end (#949, as LuckyWheel draws them).
const placeholders = computed(() => (tm('wheel.placeholders') as unknown as Parameters<typeof rt>[0][]).map(message => rt(message)))
const placeholderAt = (index: number) => placeholders.value[index] ?? t('wheel.placeholderQ')

/**
 * A label, upright: the right half reads outward from the hub as the live wheel does, the left half is turned half a turn and reads inward, so no
 * name stands on its head. The wheel never turns, so this holds.
 */
function upright(index: number): { transform: string, x: number, anchor: 'start' | 'end' } {
  const span = spans.value[index]!
  const middle = (span.start + span.end) / 2
  return middle > 180
    ? { transform: `rotate(${middle + 90} 200 200)`, x: 200 - (WHEEL_RADIUS - 12), anchor: 'start' }
    : { transform: `rotate(${middle - 90} 200 200)`, x: 200 + WHEEL_RADIUS - 12, anchor: 'end' }
}

// The uncover, live: the placeholders stand over the real names until their flip, then go. A viewer who opens the page later gets no `reveal`.
const root = useTemplateRef<HTMLElement>('root')
const flipping = ref(props.reveal && count.value > 0)
onMounted(() => {
  if (!flipping.value) return
  const animations = props.wheel.slices.flatMap((_, index) => {
    const outgoing = root.value?.querySelector(`[data-flip-out="${index}"]`)
    const incoming = root.value?.querySelector(`[data-flip-in="${index}"]`)
    return outgoing && incoming ? wheelLabelFlip(outgoing, incoming, index) : []
  })
  if (animations.length === 0) flipping.value = false
  else void Promise.all(animations.map(animation => animation.finished)).catch(() => {}).finally(() => (flipping.value = false))
})

// One polite announcement when the wheel appears live: the region is in the DOM first, its text comes after the mount, so a screen reader reads it.
const live = ref('')
onMounted(() => {
  if (props.reveal) void nextTick(() => (live.value = t('wheel.finished.live')))
})
</script>

<template>
  <section
    ref="root"
    :aria-labelledby="headingId"
    class="flex animate-enter flex-col gap-3.5 rounded-[16px] border-(length:--cp-bw) border-edge bg-surface p-3.5 text-ink shadow-stage md:px-4.5 md:pt-4 md:pb-4.5"
  >
    <div class="flex min-h-8 flex-wrap items-center gap-2.5">
      <span
        aria-hidden="true"
        class="grid size-8 flex-none place-items-center rounded-full border-2 border-line bg-primary text-on-primary"
      >
        <AppIcon
          :icon="WheelIcon"
          :size="17"
        />
      </span>
      <h2
        :id="headingId"
        class="m-0 min-w-0 flex-1 font-display text-[24px] leading-none font-normal md:text-[28px]"
      >
        {{ t('wheel.finished.title') }}
      </h2>
    </div>
    <p class="m-0 text-[14px] font-bold text-pretty text-ink-2">
      {{ t(empty ? 'wheel.finished.metaEmpty' : 'wheel.finished.meta', { host }) }}
    </p>

    <div class="flex flex-col items-center gap-3.5 md:grid md:grid-cols-[300px_minmax(0,1fr)] md:items-start md:gap-7">
      <div
        role="img"
        :aria-label="wheelLabel"
        class="relative size-60 flex-none md:size-[300px]"
      >
        <span
          v-if="empty"
          class="absolute inset-0 grid place-items-center rounded-full border-(length:--cp-bw) border-dashed border-ink-3 bg-paper-2 text-[14px] font-extrabold text-ink-2"
        >
          {{ t('wheel.finished.empty') }}
        </span>
        <WheelDisc
          v-else
          :spans="spans"
          :fills="fills"
          :angle="0"
          :bulbs="bulbs"
          :flapper-angle="null"
        >
          <!-- The labels turn from the placeholders on a live uncover: the flip animates each text, so the placement is on the group around it (a CSS
               transform would replace a text's own `transform`). -->
          <!-- eslint-disable vue/multiline-html-element-content-newline -- SVG text in a slot, which the rule takes for HTML: a line break would be part of the label -->
          <template #label="{ index }">
            <g :transform="upright(index).transform">
              <text
                :data-testid="`wheel-label-${index}`"
                :data-flip-in="flipping ? index : undefined"
                :x="upright(index).x"
                y="200"
                :text-anchor="upright(index).anchor"
                dominant-baseline="central"
                :font-size="labelOf(names[index] ?? '').size"
                font-weight="800"
                :fill="WHEEL_COLOURS.ink"
                style="transform-box: fill-box; transform-origin: center"
              >{{ labelOf(names[index] ?? '').text }}</text>
              <text
                v-if="flipping"
                :data-testid="`wheel-placeholder-${index}`"
                :data-flip-out="index"
                :x="upright(index).x"
                y="200"
                :text-anchor="upright(index).anchor"
                dominant-baseline="central"
                :font-size="labelOf(placeholderAt(index)).size"
                font-weight="800"
                :fill="WHEEL_COLOURS.ink"
                style="transform-box: fill-box; transform-origin: center"
              >{{ labelOf(placeholderAt(index)).text }}</text>
            </g>
          </template>
          <!-- eslint-enable vue/multiline-html-element-content-newline -->
        </WheelDisc>
      </div>

      <div class="flex min-w-0 flex-col gap-2.5 self-stretch">
        <template v-if="!empty">
          <b class="text-[14px]">{{ t('wheel.finished.left', { n: count }) }}</b>
          <ul class="m-0 grid list-none grid-cols-1 gap-x-4 gap-y-1 p-0 md:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
            <li
              v-for="(slice, index) in wheel.slices"
              :key="slice.id"
              class="flex min-h-9 min-w-0 items-center gap-2.5 text-[15px] font-bold"
            >
              <span
                aria-hidden="true"
                class="size-3.5 flex-none rounded-full border-2 border-line"
                :style="{ background: sliceFill(index, count) }"
              />
              <span class="min-w-0 truncate">{{ slice.name }}</span>
            </li>
          </ul>
        </template>
        <p class="m-0 text-[13px] font-semibold text-pretty text-ink-2">
          {{ drawnLine }}
          <a
            :href="`#${HISTORY_HEADING_ID}`"
            class="font-extrabold text-ink underline decoration-2 underline-offset-3"
            @click.prevent="jumpTo(HISTORY_HEADING_ID)"
          >{{ t('wheel.finished.toHistory') }}</a>
        </p>
      </div>
    </div>

    <p
      aria-live="polite"
      class="sr-only"
    >
      {{ live }}
    </p>
  </section>
</template>
