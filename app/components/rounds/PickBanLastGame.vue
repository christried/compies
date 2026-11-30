<script setup lang="ts">
import { Clock, FerrisWheel, Gamepad2, Lock } from '@lucide/vue'
import { reasonKey } from '~/utils/common/api-error'
import { reducedMotion } from '~/utils/common/motion'
import { drawFrame, tieDrawSpin } from '~/utils/rounds/pick-ban-stage'
import { sliceSpans } from '~/utils/rounds/wheel'
import { miniSliceFill } from '~/utils/rounds/wheel-look'
import type { EventView } from '~~/shared/event'

// The face `lastGame` of Pick & Ban's block (#1070, spec #1066 story 32, decision 4, 25-pick-und-ban § face `lastGame`, frames F4 and F5): after the last
// game the Standings hold a Tie on place 1, and the game that decides it comes from the Glücksrad over the open and the waiting games, with no turn and no
// choice. The mini wheel shows those games until the spin, then plays the server's spin (`tieSpin`, the same `DrawSpin` as a place of the draw) from its
// instants, so every device sees the same spin; the drawn game starts with its Clip and no Veto window. The Host spins („„Letztes Spiel“ drehen“: the
// last game and its spin in one, or the spin again after a put-back), or, without a game left, adds the last game and sets it directly; everyone else
// reads that the Host spins. A spin the read refuses says its reason.
const props = defineProps<{
  view: EventView
  /** The server's time in epoch ms (useServerClock). */
  serverNow: () => number
  /** The Host adds the last game, which spins under Pick & Ban (useStageActions); resolves to whether the server took it. */
  lastGame: () => Promise<boolean>
  /** The Host spins again for the game that decides the Tie; resolves to whether the server took it. */
  spin: () => Promise<boolean>
}>()

const { t } = useI18n()
const pb = computed(() => props.view.pickBan!)
const isHost = computed(() => props.view.event.isHost)
const hostName = computed(() => props.view.members.find(member => member.isHost)?.name ?? '')

/** A game's name and cover, by id: the pool's face. */
function gameOf(id: string) {
  const face = props.view.pool?.find(game => game.id === id)
  return { id, name: face?.name ?? '' }
}

const tieSpin = computed(() => (pb.value.tieSpin ? tieDrawSpin(pb.value.tieSpin) : null))
const ticker = useServerTicker(props.serverNow, { until: () => tieSpin.value?.stopAt ?? null })
/** Server time; before mount a spin counts as stopped, so the server's render shows where it lands. */
const now = computed(() => ticker.value ?? Number.POSITIVE_INFINITY)
const reduced = ref(false)
onMounted(() => void (reduced.value = reducedMotion()))

/** The games in the wheel: the spin's, or before it the open and the waiting games. */
const candidates = computed(() => (tieSpin.value ? tieSpin.value.slices : [...pb.value.open, ...pb.value.waiting.map(pick => pick.gameId)]))
const stopped = computed(() => tieSpin.value !== null && now.value >= tieSpin.value.stopAt)
const frame = computed(() => (tieSpin.value
  ? drawFrame([tieSpin.value], now.value, reduced.value)
  : { slices: candidates.value, spans: sliceSpans(candidates.value.length, -1, 0), angle: 0, winner: -1 }))
const wheelSlices = computed(() => frame.value.slices.map(gameOf))
const caption = computed(() => t(stopped.value ? 'pickBan.lastGame.drawnCaption' : tieSpin.value ? 'pickBan.lastGame.spinning' : 'pickBan.lastGame.caption'))
const drawn = computed(() => (stopped.value && tieSpin.value ? gameOf(tieSpin.value.game) : null))

/** The Tie's game that runs without a spin: the Host set it directly. */
const setGame = computed(() => (pb.value.tieGame && !tieSpin.value ? props.view.rounds[0]?.game ?? null : null))

// The Host's action: before the last game is added, „Letztes Spiel“ (the raise and the spin, or the raise alone without a game left); after a put-back the spin again.
const tieStands = computed(() => props.view.end?.tie != null)
const action = computed(() => {
  if (!isHost.value || tieSpin.value || setGame.value) return null
  if (tieStands.value) {
    const rejection = props.view.end?.lastGame?.rejection ?? null
    const empty = candidates.value.length === 0
    return {
      label: t(empty ? 'pickBan.lastGame.add' : 'pickBan.lastGame.spin'),
      line: rejection ? t(reasonKey(rejection, 'lastGame')) : t(empty ? 'pickBan.lastGame.addHelp' : 'pickBan.lastGame.spinHelp'),
      blocked: rejection !== null,
      run: props.lastGame,
    }
  }
  if (candidates.value.length === 0) return null
  const rejection = props.view.setGame?.spinRejection ?? null
  return { label: t('pickBan.lastGame.spin'), line: rejection ? t(reasonKey(rejection)) : t('pickBan.lastGame.spinHelp'), blocked: rejection !== null, run: props.spin }
})
const notice = computed(() => {
  if (drawn.value) return t('pickBan.lastGame.drawn', { game: drawn.value.name })
  if (setGame.value) return t('pickBan.lastGame.playing', { game: setGame.value.name })
  if (tieSpin.value) return null
  if (candidates.value.length === 0 && !(isHost.value && tieStands.value)) return isHost.value ? t('pickBan.lastGame.emptyHost') : t('pickBan.lastGame.empty', { host: hostName.value })
  return isHost.value ? null : t('pickBan.lastGame.wait', { host: hostName.value })
})

const reasonId = useId()
const running = ref(false)
async function run() {
  const current = action.value
  if (!current || current.blocked || running.value) return
  running.value = true
  try {
    await current.run()
  }
  finally {
    running.value = false
  }
}

// The game the spin drew, announced once while the page watches (a load announces nothing).
const announcement = ref('')
watch(stopped, (now, before) => {
  if (now && before === false && drawn.value) announcement.value = t('pickBan.lastGame.drawnLive', { game: drawn.value.name })
})
</script>

<template>
  <div
    data-last-game
    class="grid gap-4 md:grid-cols-[300px_minmax(0,1fr)]"
  >
    <MiniWheel
      :slices="wheelSlices"
      :spans="frame.spans"
      :angle="frame.angle"
      :winner="frame.winner"
      :caption="caption"
    />
    <div class="flex min-w-0 flex-col gap-3">
      <div
        v-if="!stopped && candidates.length > 0"
        class="flex flex-col gap-1.5"
      >
        <span class="text-[12px] font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ t('pickBan.drawInWheel', { n: candidates.length }) }}</span>
        <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0">
          <li
            v-for="(id, index) in candidates"
            :key="id"
            data-in-wheel
            class="inline-flex h-8 items-center gap-1.5 rounded-pill border-2 border-line bg-surface pr-2.5 pl-1.5 text-[13px] font-extrabold"
          >
            <span
              aria-hidden="true"
              class="size-4 rounded-pill border-2 border-line"
              :style="{ background: miniSliceFill(index, candidates.length) }"
            />
            {{ gameOf(id).name }}
          </li>
        </ul>
      </div>
      <p
        v-if="notice"
        data-notice
        class="m-0 flex items-start gap-2.5 rounded-[14px] border-2 border-line bg-paper-2 px-3.5 py-3 text-[14px] font-bold text-pretty"
      >
        <AppIcon
          :icon="drawn || setGame ? Gamepad2 : Clock"
          :size="17"
          class="mt-px flex-none"
        />
        {{ notice }}
      </p>
      <div
        v-if="action"
        class="flex flex-col gap-1.5"
      >
        <AppButton
          data-spin-last-game
          size="lg"
          class="w-full"
          :aria-disabled="action.blocked || running ? 'true' : undefined"
          :aria-describedby="reasonId"
          @click="run"
        >
          <AppIcon
            :icon="FerrisWheel"
            :size="18"
          />
          {{ action.label }}
          <AppIcon
            v-if="action.blocked"
            :icon="Lock"
            :size="15"
          />
        </AppButton>
        <span
          :id="reasonId"
          class="text-center text-[13px] font-bold text-pretty"
          :class="action.blocked ? 'text-ink' : 'text-ink-2'"
        >{{ action.line }}</span>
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
