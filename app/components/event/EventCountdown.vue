<script setup lang="ts">
import { Pause, RotateCcw } from '@lucide/vue'
import type { Component } from 'vue'
import { MD_QUERY } from '~/composables/common/useMediaQuery'
import { countdownClock, PIP_COUNT, smallerTitleFit, titleFitGuess, type TitleFit, type Tone } from '~/utils/event/countdown-card'
import type { CountdownCommand } from '~~/shared/countdown'
import type { CountdownView } from '~~/shared/stage'
import { PlayIcon, StopwatchIcon } from '~/utils/common/memphis-icons'

// The Countdown on the stage (#236, spec #218 § Countdown; its motion and graphics #340, 13-countdown, 04-motion § Countdown): the time
// left from the server's clock and the stored facts on every animation frame while it runs, rounded up to whole seconds. Nothing counts
// down by itself, so every Member sees the same moment (ceil((endsAt − serverNow) / 1000)). `useCountdownCard` owns the frame (`countdownFrame`,
// a function of those facts and the ticker's value: a viewer who opens the page at 7 s gets the 7 row at once), the status region, the tick
// on each second and the burst at zero (#363). This component keeps the layout, the frame's mapping to classes, meta, timer text and
// actions, and the focus hand-over. No pill: the clock shows the state (#802). A Countdown title (#1026, 21-spieleabend § EventCountdown) takes
// the heading's place in every state; on a phone its size steps down until it fits the head row, so the card's height stays fixed.
const props = withDefaults(defineProps<{
  countdown: CountdownView
  /** The server's clock in epoch ms (the page's useServerClock): the time left is measured against it, not the User's clock. */
  serverNow: () => number
  isHost: boolean
  /** Sends the Host's command; resolves to whether the server took it (the page's send). */
  command: (action: CountdownCommand) => Promise<boolean>
  /** The Host's name for the Members' lines. */
  hostName?: string
  /**
   * The card appeared while the page was open (the stage had rendered the Event without a Countdown): the status region then says it was set.
   * A card that is there when the page opens, by load or by a client navigation, says nothing (13-countdown § Accessibility, #332).
   */
  announceSet?: boolean
}>(), { hostName: undefined, announceSet: false })

const { t } = useI18n()
const headingId = useId()
const actionsRow = useTemplateRef<HTMLElement>('actionsRow')
const heading = useTemplateRef<HTMLElement>('heading')

const { frame, live, words, durationSet } = useCountdownCard(props)

const host = computed(() => props.hostName ?? t('countdown.hostFallback'))

// The title's size on a phone: guessed by its length until the heading can be measured, then the first size at which it fits on one line
// (`scrollWidth > clientWidth` overflows), else two lines at 16 px. On desktop it is one line at 28 px, which always fits.
const wide = useMediaQuery(MD_QUERY)
const fit = ref<TitleFit>(titleFitGuess(props.countdown.title ?? ''))
async function measureFit() {
  const title = props.countdown.title
  if (title === null) return
  fit.value = titleFitGuess(title)
  const element = heading.value
  // Not laid out (no width): the guess stays. On desktop the size does not step down.
  if (!element || element.clientWidth === 0 || wide.value !== false) return
  let next: TitleFit | null = 'large'
  while (next) {
    fit.value = next
    await nextTick()
    if (element.scrollWidth <= element.clientWidth) return
    next = smallerTitleFit(next)
  }
}
onMounted(() => {
  void measureFit()
  window.addEventListener('resize', measureFit)
})
onBeforeUnmount(() => window.removeEventListener('resize', measureFit))
watch([() => props.countdown.title, wide], () => void measureFit(), { flush: 'post' })

const FIT_CLASS: Record<TitleFit, string> = {
  large: 'overflow-hidden text-[24px] leading-none whitespace-nowrap',
  medium: 'overflow-hidden text-[18px] leading-none whitespace-nowrap',
  small: 'line-clamp-2 text-[16px] leading-[16px] text-balance wrap-anywhere',
}
const headingClass = computed(() => (props.countdown.title === null ? 'text-[24px] leading-none' : FIT_CLASS[fit.value]))

const TONE_FILL: Record<Tone, string> = { calm: 'bg-paper-2', run: 'bg-primary', warn: 'bg-warning', err: 'bg-error' }
const TONE_TEXT: Record<Tone, string> = { calm: 'text-ink', run: 'text-on-primary', warn: 'text-on-warning', err: 'text-on-error' }
const DIGIT_TEXT = { 'ink': 'text-ink', 'warning-fg': 'text-warning-fg', 'error-fg': 'text-error-fg' } as const
const tileClass = computed(() => {
  const { tone, digitFg, view } = frame.value
  return [TONE_FILL[tone], digitFg === 'on' ? TONE_TEXT[tone] : DIGIT_TEXT[digitFg], view === 'paused' ? 'border-dashed' : 'border-solid']
})

const characters = computed(() => [...frame.value.text])
const pips = computed(() => Array.from({ length: PIP_COUNT }, (_, i) => i < (frame.value.pips ?? 0)))
const pipFill = computed(() => (frame.value.warning ? 'bg-warning' : 'bg-error'))
const fillWidth = computed(() => `${Math.round(frame.value.fill * 10000) / 100}%`)
const fillEdge = computed(() => frame.value.fill > 0 && frame.value.fill < 1)

/** The grey line by the buttons (#802): none for the Host while ready, and none for anybody while paused (the clock and the badge say it). */
const meta = computed((): string | null => {
  const { view, s } = frame.value
  if (view === 'running') return t('countdown.meta.set', { time: countdownClock(Math.ceil(props.countdown.durationMs / 1000)) })
  if (view === 'ready') return props.isHost ? null : t('countdown.meta.ready', { time: countdownClock(s), host: host.value })
  if (view === 'paused') return null
  return t(props.isHost ? 'countdown.meta.doneHost' : 'countdown.meta.done', { host: host.value })
})

/** What the screen reader can read on demand (the sr-only timer; implicit `aria-live="off"`, so it may change every second). */
const timerText = computed(() => {
  const { view, s } = frame.value
  if (view === 'done') return t('countdown.sr.timerDone')
  if (view === 'ready') {
    const title = props.countdown.title
    return title === null ? t('countdown.sr.timerReady', { duration: durationSet.value }) : t('countdown.sr.timerReadyTitled', { duration: durationSet.value, title })
  }
  return t(view === 'paused' ? 'countdown.sr.timerPaused' : 'countdown.sr.timer', { duration: words(s) })
})

/** The Host's controls by state: ready starts, running pauses, paused resumes or resets, at zero only a reset. */
const actions = computed((): { command: CountdownCommand, label: string, icon: Component }[] => {
  const { view } = frame.value
  if (view === 'ready') return [{ command: 'start', label: t('countdown.start'), icon: PlayIcon }]
  if (view === 'running') return [{ command: 'pause', label: t('countdown.pause'), icon: Pause }]
  if (view === 'paused') return [{ command: 'start', label: t('countdown.resume'), icon: PlayIcon }, { command: 'reset', label: t('countdown.reset'), icon: RotateCcw }]
  // At zero („Zeit ist um“): only a reset.
  return [{ command: 'reset', label: t('countdown.reset'), icon: RotateCcw }]
})

// Focus stays in the card after a Host action: the button that was pressed is gone when the state changes (Starten becomes Pausieren), so the
// first button of the new set takes the focus, once it is rendered. The press may resolve before or after the new state arrives.
const actionsKey = computed(() => actions.value.map(action => action.command).join())
let focusPendingSince: number | null = null
const FOCUS_WAIT_MS = 5000

function focusFirstAction() {
  actionsRow.value?.querySelector('button')?.focus()
}

async function press(action: CountdownCommand, event: MouseEvent) {
  const hadFocus = event.currentTarget === document.activeElement
  const keyAtPress = actionsKey.value
  const taken = await props.command(action)
  if (!taken || !hadFocus) return
  if (actionsKey.value !== keyAtPress) {
    await nextTick()
    focusFirstAction()
  }
  else focusPendingSince = Date.now()
}

watch(actionsKey, () => {
  if (focusPendingSince !== null && Date.now() - focusPendingSince < FOCUS_WAIT_MS) focusFirstAction()
  focusPendingSince = null
}, { flush: 'post' })
</script>

<template>
  <section
    ref="root"
    data-cd="card"
    :aria-labelledby="headingId"
    class="relative flex animate-enter flex-col gap-3.5 rounded-[16px] border-(length:--cp-bw) border-edge bg-surface p-3.5 md:px-4.5 md:pt-4 md:pb-4.5"
    :class="frame.view === 'done' ? 'shadow-[6px_6px_0_var(--cp-error)]' : 'shadow-stage'"
  >
    <div class="flex min-h-8 items-center gap-2.5">
      <span
        aria-hidden="true"
        class="grid size-8 flex-none place-items-center rounded-full border-2 border-line bg-primary text-on-primary"
      >
        <AppIcon
          :icon="StopwatchIcon"
          :size="17"
        />
      </span>
      <h2
        :id="headingId"
        ref="heading"
        class="m-0 min-w-0 flex-1 font-display font-normal md:text-[28px] md:leading-none"
        :class="headingClass"
      >
        <template v-if="countdown.title !== null">
          <span class="sr-only">{{ t('countdown.titled', { title: countdown.title }) }}</span>
          <span aria-hidden="true">{{ countdown.title }}</span>
          <AppTooltip cut>
            {{ countdown.title }}
          </AppTooltip>
        </template>
        <template v-else>
          {{ t('countdown.title') }}
        </template>
      </h2>
    </div>

    <div class="flex flex-col items-center gap-3 md:grid md:grid-cols-[300px_minmax(0,1fr)] md:gap-5.5">
      <div
        ref="tile"
        data-testid="countdown-tile"
        data-cd="tile"
        class="relative grid h-[100px] place-items-center self-stretch rounded-[12px] border-(length:--cp-bw) border-line transition-colors dur-fast ease-snap md:h-[132px] motion-reduce:transition-none reduced:transition-none"
        :class="tileClass"
      >
        <span
          ref="ringA"
          data-cd="ringA"
          aria-hidden="true"
          class="pointer-events-none absolute inset-[-3px] rounded-[12px] border-(length:--cp-bw) border-error opacity-0"
        />
        <span
          ref="ringB"
          data-cd="ringB"
          aria-hidden="true"
          class="pointer-events-none absolute inset-[-3px] rounded-[12px] border-(length:--cp-bw) border-error opacity-0"
        />
        <span
          role="timer"
          class="sr-only"
        >{{ timerText }}</span>
        <span
          ref="digits"
          data-testid="countdown-digits"
          data-cd="digits"
          aria-hidden="true"
          class="inline-flex"
          :style="{ transform: `scale(${frame.scale.toFixed(3)})` }"
        >
          <span
            ref="pulse"
            data-testid="countdown-time"
            data-cd="pulse"
            class="inline-flex items-baseline font-timer text-[68px] leading-[.9] font-normal whitespace-nowrap tabular-nums md:text-[96px]"
          >
            <span
              v-for="(character, index) in characters"
              :key="index"
              class="inline-block text-center"
              :style="{ width: character === ':' ? 'var(--cp-timer-sep)' : 'var(--cp-timer-slot)' }"
            >{{ character }}</span>
          </span>
        </span>
        <!-- The ghost's box is 1.315 times the tile at rest and 1.644 in the burst, and the stamp's box is held at scale 2.4 until its drop: the
          wrappers clip those empty boxes, so the page does not scroll sideways at 390 px (#379). The rings and the digits are not clipped:
          they radiate past the tile on purpose. -->
        <span
          v-if="frame.view === 'done'"
          aria-hidden="true"
          class="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <span
            ref="ghost"
            data-cd="ghost"
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 grid place-items-center font-timer text-[68px] leading-[.9] opacity-0 md:text-[96px]"
            style="transform: scale(1.315)"
          >1</span>
        </span>
        <span
          v-if="frame.view === 'paused'"
          data-cd="badge"
          aria-hidden="true"
          class="absolute top-2 right-2 grid size-[30px] place-items-center rounded-full border-2 border-line bg-surface text-ink"
        >
          <AppIcon
            :icon="Pause"
            :size="15"
          />
        </span>
        <!-- The stamp's box is held at scale 2.4 until its drop, so its wrapper clips it horizontally on phones only (#379): that keeps the
          page from widening at 390 px, while the drop's vertical spill and the desktop drop stay as designed. -->
        <span
          v-if="frame.view === 'done'"
          aria-hidden="true"
          class="pointer-events-none absolute inset-0 max-md:overflow-x-clip"
        >
          <span
            ref="stamp"
            data-cd="stamp"
            aria-hidden="true"
            class="absolute top-1/2 left-1/2 rounded-[8px] border-(length:--cp-bw) border-line bg-surface px-2.75 py-1.75 font-num text-[19px] leading-none whitespace-nowrap text-ink shadow-sm md:px-3.5 md:py-2.25 md:text-[24px]"
            style="transform: translate(-50%, -50%) rotate(-6deg)"
          >{{ t('countdown.stamp') }}</span>
        </span>
      </div>

      <div class="flex min-w-0 flex-col justify-center gap-3 self-stretch">
        <div
          v-if="frame.pips === null"
          aria-hidden="true"
          class="h-4 overflow-hidden rounded-pill border-(length:--cp-bw-thin) border-line bg-paper-2"
        >
          <span
            data-cd="fill"
            class="block h-full bg-primary"
            :class="fillEdge ? 'border-r-(length:--cp-bw-thin) border-r-line' : ''"
            :style="{ width: fillWidth, backgroundImage: frame.view === 'paused' ? 'repeating-linear-gradient(-45deg, transparent 0 6px, var(--cp-line-soft) 6px 12px)' : 'none' }"
          />
        </div>
        <div
          v-else
          aria-hidden="true"
          class="grid h-4 grid-cols-10 gap-[5px]"
        >
          <span
            v-for="(lit, index) in pips"
            :key="index"
            data-pip
            :data-lit="lit ? 'true' : 'false'"
            class="rounded-[5px] border-(length:--cp-bw-thin)"
            :class="lit ? ['border-solid border-line', pipFill] : 'border-dashed border-ink-3 bg-transparent'"
          />
        </div>
        <div
          v-if="meta || (isHost && actions.length > 0)"
          class="flex flex-wrap items-center gap-3"
        >
          <span
            v-if="meta"
            data-testid="countdown-meta"
            class="min-w-0 flex-[1_1_200px] text-[14px] font-bold text-pretty text-ink-2"
          >{{ meta }}</span>
          <div
            v-if="isHost && actions.length > 0"
            ref="actionsRow"
            data-testid="countdown-actions"
            class="flex basis-full gap-2.5 md:basis-auto"
          >
            <AppButton
              v-for="action in actions"
              :key="action.command"
              variant="secondary"
              class="flex-1 md:flex-none"
              @click="press(action.command, $event)"
            >
              <template #icon>
                <AppIcon
                  :icon="action.icon"
                  :size="18"
                />
              </template>
              {{ action.label }}
            </AppButton>
          </div>
        </div>
      </div>
    </div>

    <p
      role="status"
      aria-live="polite"
      class="sr-only"
    >
      {{ live }}
    </p>
  </section>
</template>
