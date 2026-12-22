<script setup lang="ts">
import type { DockAction } from '~/components/event/HostDock.vue'
import type { ClipReopen } from '~/composables/rounds/useClipReopen'
import { clockTick } from '~/utils/common/motion'
import { clockText, vetoActionShown, vetoBarState } from '~/utils/rounds/veto-bar'
import type { BoardTeam } from '~~/shared/event'
import type { VetoView } from '~~/shared/stage'
import { PadlockIcon, PlayIcon } from '~/utils/common/memphis-icons'

// The Veto bar (review 0.7, F4; 02-components § VetoWindow, 04-motion § Veto window, reference App Spielrunde „Clip + Veto-Fenster“,
// „Eigenes Veto versiegelt“): the Veto window's action in a fixed layer above the clip, because the stage is long and the hold button
// sat below the fold. A Player of a Party sees it while the window is open: the time left, what the Party may do, and the hold
// button (VetoButton) or its locked pill. The Stands and a Host outside the teams get no bar; the inline VetoWindow shows
// them the time. At the desktop width it is a pill that leaves the side panel free, on a phone it floats above the tab bar. For a Host with
// a bar the Host dock gives way (#1111, the page): `hostActions`, what still applies in the window, wait behind the bar's own „Mehr“ (VetoBarMore), so the
// two bars never lie over each other, and the toasts sit above it (`useHostDock().raise`). It rises in with `animate-veto-in` and leaves with the fade the clip uses.
// In free-for-all (#1057, spec #1053 story 24) the Veto is the single Player's: every line says „Du“ or „Dein“, and none names a team.
const props = defineProps<{
  /** The Vetoes of the read (#816): the wheel's own, or under Host pick their own (#1049). */
  vetoes: VetoView
  /** The Event's Teams: the lock names the Party, never the Player who cast (#355). */
  teams: readonly BoardTeam[]
  /** A Party is a single Player (team size 1): the bar speaks to „du“ instead of „euer Team“. */
  solo?: boolean
  /** The server's time in epoch ms (useServerClock). */
  serverNow: () => number
  /** Casts the viewer's Party's Veto on a draw; resolves to whether the server took it. */
  cast: (drawId: string) => Promise<boolean>
  /** „Zum Video“ (#956): opens this device's closed Clip again; the page hands it in only while the Clip runs and this device closed it. */
  reopenClip?: ClipReopen
  /** The Host's actions that still apply in the window (#1111); none for anyone else, and the bar then has no „Mehr“. */
  hostActions?: DockAction[]
  /** The Clip shows on this device: „Mehr“ keeps its menu clear of it. */
  clipShown?: boolean
}>()

const { t } = useI18n()
const { raise } = useHostDock()
const vetoes = computed(() => props.vetoes)
const { open, secondsLeft } = useVetoClock(() => vetoes.value.draw, props.serverNow)

const own = computed(() => vetoes.value.own)
const shown = computed(() => open.value && vetoActionShown(own.value))
// The page leaves room under its blocks while the bar covers the bottom.
const emit = defineEmits<{ shown: [shown: boolean] }>()
watch(shown, value => emit('shown', value), { immediate: true })
const state = computed(() => (own.value ? vetoBarState(own.value) : 'ready'))
const left = computed(() => vetoes.value.left[(own.value?.team ?? 1) - 1] ?? 0)
const { ffa, nameOf } = useParties(() => props.teams)
const title = computed(() => {
  if (state.value === 'cast' && own.value) return ffa.value ? t('veto.byPartyFfa') : t('veto.byParty', { team: nameOf(own.value.team) })
  return t(props.solo || ffa.value ? 'veto.soloLeft' : 'veto.partyLeft', left.value)
})
const sub = computed(() => ({ ready: t('veto.hint'), cast: t(ffa.value ? 'veto.hintSealedFfa' : 'veto.hintSealed'), none: '', ownPick: '' })[state.value])

// How far up the bar reaches, for the toasts (#1111): its own `bottom` and height, which the rise's transform does not touch. Held sideways it is a column on
// the right that reaches over half the window: the toasts stay down there then (as the Emote corner, useFlyingEmotes).
const root = useTemplateRef<HTMLElement>('root')
function reach() {
  if (!root.value) return raise(0)
  const top = (Number.parseFloat(getComputedStyle(root.value).bottom) || 0) + root.value.offsetHeight
  raise(top < window.innerHeight / 2 ? top : 0)
}
let observer: ResizeObserver | undefined
watch(root, () => {
  observer?.disconnect()
  if (root.value && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(reach)
    observer.observe(root.value)
  }
  reach()
}, { flush: 'post' })
onMounted(() => window.addEventListener('resize', reach))
onBeforeUnmount(() => {
  window.removeEventListener('resize', reach)
  observer?.disconnect()
  raise(0)
})

/** The last ten seconds turn red and tick once a second (04-motion § Veto window); a reduced-motion page does not pulse. */
const urgent = computed(() => secondsLeft.value <= 10)
const clock = useTemplateRef<HTMLElement>('clock')
watch(secondsLeft, () => {
  if (shown.value && urgent.value && clock.value) clockTick(clock.value)
})
</script>

<template>
  <Transition
    enter-active-class="animate-veto-in"
    leave-active-class="transition-opacity dur-base ease-in"
    leave-to-class="opacity-0"
  >
    <section
      v-if="shown && own"
      ref="root"
      data-testid="veto-bar"
      data-tour="veto-bar"
      data-tour-edge="veto"
      data-emote-floor
      :aria-label="t('veto.title')"
      class="fixed right-2.5 bottom-[90px] left-2.5 layer-veto flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[20px] border-(length:--cp-bw) border-edge bg-surface py-2.5 pr-2.5 pl-4 shadow-card sideways:right-2.5 sideways:left-auto sideways:w-(--cp-veto-side-w) sideways:gap-y-1.5 sideways:rounded-[16px] sideways:py-2 sideways:pl-3 md:right-[calc(var(--cp-panel-w)+24px)] md:bottom-5 md:left-6 md:flex-nowrap md:rounded-pill"
      :class="reopenClip && 'md:max-lg:flex-wrap md:max-lg:rounded-[20px]'"
    >
      <span class="flex flex-none flex-col items-center leading-none">
        <span
          ref="clock"
          role="timer"
          :aria-label="t('veto.timeLeft', { time: clockText(secondsLeft) })"
          class="timer text-[34px] tabular-nums sideways:text-[28px] md:text-[40px]"
          :class="urgent ? 'text-error-fg' : 'text-ink'"
        >{{ clockText(secondsLeft) }}</span>
      </span>
      <VetoBarMore
        v-if="hostActions?.length"
        :actions="hostActions"
        :clip-shown="clipShown"
      />
      <div
        class="flex flex-1 flex-col leading-snug"
        :class="hostActions?.length ? 'min-w-[calc(100%-146px)] md:min-w-32' : 'min-w-[calc(100%-90px)] md:min-w-40'"
      >
        <b class="text-[14px] sideways:line-clamp-3 sideways:text-[13px] sideways:leading-tight">{{ title }}</b>
        <span
          v-if="sub"
          class="text-[12px] text-ink-2 sideways:sr-only"
        >{{ sub }}</span>
      </div>
      <!-- „Zum Video“ (#956): the Clip this device closed, back at the second everybody is at, while it runs. -->
      <AppButton
        v-if="reopenClip"
        variant="secondary"
        size="md"
        class="flex-none"
        @click="reopenClip()"
      >
        <AppIcon
          :icon="PlayIcon"
          :size="16"
        />
        {{ t('clip.reopen') }}
      </AppButton>
      <!-- The column takes the locked pill's width at md (#218): a fixed 260 px cut its label to „Vet…“ beside the stamp. The ready hold keeps its 260 px minimum. -->
      <div class="w-full flex-none md:w-auto md:min-w-[260px]">
        <!-- The picking Party's own pick (#1064, 24-aufholjagd § VetoWindow): the locked look with its reason, dashed on paper-2, no hold. -->
        <div
          v-if="state === 'ownPick'"
          data-testid="veto-own-pick"
          aria-disabled="true"
          class="flex h-control-lg w-full items-center gap-2.5 rounded-pill border-(length:--cp-bw) border-dashed border-ink-3 bg-paper-2 px-5 font-extrabold text-ink-2 sideways:gap-1.5 sideways:px-2.5"
        >
          <AppIcon
            :icon="PadlockIcon"
            :size="18"
          />
          <span class="min-w-0 truncate">{{ t(ffa ? 'veto.ownPickFfa' : 'veto.ownPick') }}</span>
        </div>
        <VetoButton
          v-else
          :own="own"
          :open="open"
          :cast="() => cast(vetoes.draw!.drawId)"
        />
      </div>
    </section>
  </Transition>
</template>
