<script setup lang="ts">
import { Eye, FerrisWheel } from '@lucide/vue'
import { jumpTo, HISTORY_HEADING_ID } from '~/utils/event/jump'
import { sliceFill } from '~/utils/rounds/wheel-look'
import type { FinishedWheelView } from '~~/shared/stage'

// The uncovered wheel of a finished Event (#1031, 21-spieleabend § FinishedWheel, frames E2, E4, E5): the Lucky Wheel itself, read-only, with the games
// that were on it at the Finish, the same names as a list for reading, and how many games the Draws took off it. The stage lists the block only while the
// read has the wheel and the viewer does not wait for the Award ceremony (event-stage.ts). `reveal`: the uncover arrived while this page was open, so
// the placeholders flip to the real names once and the region says so once; a viewer who opens the page later sees the names at once.
const props = withDefaults(defineProps<{
  wheel: FinishedWheelView
  /** The Host's name for „{host} hat das Rad aufgedeckt“; empty or missing: „Der Host“. */
  hostName?: string
  reveal?: boolean
  /** The server's clock in epoch ms (the page's useServerClock); the wheel stands still, so a local clock does too. */
  serverNow?: () => number
}>(), { hostName: undefined, reveal: false, serverNow: () => Date.now() })

const { t } = useI18n()
const headingId = useId()

const count = computed(() => props.wheel.slices.length)
const empty = computed(() => count.value === 0)
const host = computed(() => props.hostName || t('countdown.hostFallback'))
const names = computed(() => props.wheel.slices.map(slice => slice.name))
const wheelLabel = computed(() => (empty.value ? t('wheel.finished.ariaEmpty') : t('wheel.finished.aria', { n: count.value, games: names.value.join(', ') }, count.value)))
const drawnLine = computed(() => (empty.value ? t('wheel.finished.drawnAll', { n: props.wheel.drawn }, props.wheel.drawn) : t('wheel.finished.drawn', { n: props.wheel.drawn }, props.wheel.drawn)))
/** What the Lucky Wheel draws: the games without a spin; nothing of the wheel is hidden any more. */
const wheelView = computed(() => ({ count: count.value, slices: props.wheel.slices, spin: null }))

// One polite announcement when the wheel appears live: the region is in the DOM first, its text comes after the mount, so a screen reader reads it.
const live = ref('')
onMounted(() => {
  if (props.reveal) void nextTick(() => (live.value = t('wheel.finished.live')))
})
</script>

<template>
  <section
    :aria-labelledby="headingId"
    class="flex animate-enter flex-col gap-3.5 rounded-[16px] border-(length:--cp-bw) border-line bg-surface p-3.5 text-ink shadow-card md:px-4.5 md:pt-4 md:pb-4.5"
  >
    <div class="flex min-h-8 flex-wrap items-center gap-2.5">
      <span
        aria-hidden="true"
        class="grid size-8 flex-none place-items-center rounded-full border-2 border-line bg-primary text-on-primary"
      >
        <AppIcon
          :icon="FerrisWheel"
          :size="17"
        />
      </span>
      <h2
        :id="headingId"
        class="m-0 min-w-0 flex-1 font-display text-[24px] leading-none font-normal md:text-[28px]"
      >
        {{ t('wheel.finished.title') }}
      </h2>
      <span class="inline-flex h-6 flex-none items-center gap-[5px] rounded-full border-2 border-line bg-surface px-[9px] text-[12px] font-extrabold">
        <AppIcon
          :icon="Eye"
          :size="13"
        />
        {{ t('wheel.finished.badge') }}
      </span>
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
        <LuckyWheel
          v-else
          read-only
          :reveal="reveal"
          :wheel="wheelView"
          :hidden="false"
          :is-host="false"
          :server-now="serverNow"
        />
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
