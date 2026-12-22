<script setup lang="ts">
import { CircleCheck } from '@lucide/vue'
import { reducedMotion } from '~/utils/common/motion'
import { drawFrame, drawSpins, drawStep } from '~/utils/rounds/pick-ban-stage'
import { miniSliceFill } from '~/utils/rounds/wheel-look'
import type { PickBanDrawView } from '~~/shared/stage'
import { GamepadIcon } from '~/utils/common/memphis-icons'

// The draw of a Pick turn's reveal (#1069, 25-pick-und-ban § PickBanBoard face `reveal`, „Draw“, frames C4 and C5): the mini Glücksrad beside one row
// per place, and the games still in the wheel as chips in their slices' fills. It plays the server's draw from the reveal's instant (`drawSpins`), one
// spin per place, so every device shows the same place at the same time; a late joiner sees the places drawn so far, and after the last one the
// wheel rests with nothing left to draw. The grid is 300 px | the rest from md, stacked on a phone. Each drawn place is announced once.
const props = defineProps<{
  draw: PickBanDrawView
  /** The reveal's instant (ISO): the draw's clock starts there. */
  at: string
  /** A game's name and cover by id; a game that left the pool since has its name only. */
  gameOf: (id: string) => { id: string, name: string, cover: string | null }
  /** The server's time in epoch ms (useServerClock). */
  serverNow: () => number
}>()

const { t } = useI18n()

const spins = computed(() => drawSpins(props.draw, props.at))
const ticker = useServerTicker(props.serverNow, { until: () => spins.value.at(-1)?.stopAt ?? null })
/** Server time; before mount the draw counts as done, so the server's render shows the places as they end. */
const now = computed(() => ticker.value ?? Number.POSITIVE_INFINITY)
const reduced = ref(false)
onMounted(() => void (reduced.value = reducedMotion()))

const step = computed(() => drawStep(spins.value, now.value))
const frame = computed(() => drawFrame(spins.value, now.value, reduced.value))
const wheelSlices = computed(() => frame.value.slices.map(props.gameOf))
/** The games still in the wheel: none once every place is drawn. */
const inWheel = computed(() => (step.value.done ? [] : spins.value[step.value.placed]?.slices ?? []).map(props.gameOf))
const caption = computed(() => (step.value.done ? t('pickBan.drawDone') : t('pickBan.drawCaption', { n: step.value.placed + 1, total: spins.value.length })))

const places = computed(() => spins.value.map((spin, index) => ({
  place: spin.place,
  game: index < step.value.placed ? props.gameOf(spin.game) : null,
  spinning: index === step.value.placed && !step.value.done,
})))

// The last place drawn, announced once while the page watches (a load announces nothing).
const announcement = ref('')
watch(() => step.value.placed, (placed, before) => {
  const spin = spins.value[placed - 1]
  if (spin && before !== undefined && placed > before) announcement.value = t('pickBan.drawn', { game: props.gameOf(spin.game).name, n: spin.place })
})
</script>

<template>
  <div
    data-draw
    class="grid gap-4 md:grid-cols-[300px_minmax(0,1fr)]"
  >
    <MiniWheel
      :slices="wheelSlices"
      :spans="frame.spans"
      :angle="frame.angle"
      :winner="frame.winner"
      :caption="caption"
    />
    <div class="flex min-w-0 flex-col gap-2.5">
      <ol
        :aria-label="t('pickBan.drawPlaces')"
        class="m-0 flex list-none flex-col gap-1.5 p-0"
      >
        <li
          v-for="row in places"
          :key="row.place"
          data-place
          :data-game="row.game?.id"
          class="flex min-h-12 items-center gap-2.5 rounded-[12px] px-2.5 py-1"
          :class="row.game ? 'border-[3px] border-line bg-surface' : row.spinning ? 'border-[3px] border-line bg-paper-2 shadow-card' : 'border-2 border-edge bg-paper-2'"
        >
          <span class="w-16 flex-none text-[13px] font-extrabold">{{ t('pickBan.stPlace', { n: row.place }) }}</span>
          <img
            v-if="row.game?.cover"
            :src="row.game.cover"
            alt=""
            class="size-8 flex-none rounded-[8px] border-2 border-edge object-cover"
          >
          <span
            v-else
            aria-hidden="true"
            class="grid size-8 flex-none place-items-center rounded-[8px] bg-paper-2"
            :class="row.game ? 'border-2 border-line' : 'border-2 border-dashed border-ink-3'"
          >
            <AppIcon
              v-if="row.game"
              :icon="GamepadIcon"
              :size="14"
            />
          </span>
          <b class="min-w-0 flex-1 text-[15px] font-extrabold [overflow-wrap:anywhere]">{{ row.game?.name ?? (row.spinning ? t('pickBan.drawSpinning') : t('pickBan.drawLater')) }}</b>
          <AppIcon
            v-if="row.game"
            :icon="CircleCheck"
            :size="18"
            class="flex-none text-success-fg"
          />
        </li>
      </ol>
      <div
        v-if="inWheel.length > 0"
        class="flex flex-col gap-1.5"
      >
        <span class="text-[12px] font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ t('pickBan.drawInWheel', { n: inWheel.length }) }}</span>
        <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0">
          <li
            v-for="(game, index) in inWheel"
            :key="game.id"
            data-in-wheel
            class="inline-flex h-8 items-center gap-1.5 rounded-pill border-2 border-edge bg-surface pr-2.5 pl-1.5 text-[13px] font-extrabold"
          >
            <span
              aria-hidden="true"
              class="size-4 rounded-pill border-2 border-line"
              :style="{ background: miniSliceFill(index, inWheel.length) }"
            />
            {{ game.name }}
          </li>
        </ul>
      </div>
    </div>
    <p
      role="status"
      aria-live="polite"
      class="sr-only"
    >
      {{ announcement }}
    </p>
  </div>
</template>
