<script setup lang="ts">
import type { Component } from 'vue'
import { catchupFade } from '~/utils/rounds/catchup-motion'

// The stage block both catch-up rules share (#1063, 24-aufholjagd § AufholjagdBlock, frames A1 to B10), and Pick & Ban's (#1069, 25-pick-und-ban § PickBanBoard: „Shell as AufholjagdBlock“): one region (a section named by its title) with the icon disc, the
// kicker of the rule, an optional pill, the title (the region's name) and a line of text, then the panel's body and its actions. LoserBanPanel
// (Loser's Advantage) fills it now; the pick (#1064) fills it with its own body. `emphasis` is the block's weight: `act` for the Party whose
// turn it is (3 px line, the card shadow, the disc in the rule's colour), `wait` for everyone else and `result` once the turn is decided (the
// calm line and shadow; `result` keeps the disc's colour). The title is announced once when it changes, and when the block appears: the
// polite status below, which says „{kicker}: {title}“. A new title swaps in with a fade. The actions are a row at the end of the block from md and the action bar
// above the tab bar on a phone (CatchupActionBar).
const props = withDefaults(defineProps<{
  kicker: string
  icon: Component
  title: string
  text: string
  /** A short state beside the kicker, ink on paper („2. Pick“); none when the title and the text say enough. */
  pill?: string | null
  /** The pill's fill: `ink` on paper, or `paper` with a line (Pick & Ban's quieter pills, „Zeit pro Zug: 60 s“). */
  pillTone?: 'ink' | 'paper'
  emphasis: 'act' | 'wait' | 'result'
  /** The disc's colour under `act` and `result`: `hot` for the ban, `primary` for the pick; `paper` keeps it calm. */
  tone?: 'hot' | 'primary' | 'paper'
  /** A Party's turn runs in the block: in Dunkel it takes the stage's accent, also for who only waits (28-gedrucktes-dunkel.md § Shadows). */
  turnRuns?: boolean
}>(), { pill: null, pillTone: 'ink', tone: 'paper' })

defineSlots<{
  default?: () => unknown
  /** `narrow`: the actions stand in the phone's action bar, not in the block. */
  actions?: (props: { narrow: boolean }) => unknown
}>()

const { t } = useI18n()
const titleId = useId()

const DISC = { hot: 'bg-hot text-on-hot', primary: 'bg-primary text-on-primary', paper: 'bg-paper-2 text-ink' } as const
const disc = computed(() => DISC[props.emphasis === 'wait' ? 'paper' : props.tone])

// The announcement is set after mount and on every new title, so a screen reader hears it once per change (a status that is in the first render is not read).
const announcement = ref('')
const announce = () => {
  announcement.value = t('catchup.announce', { kicker: props.kicker, title: props.title })
}
onMounted(() => nextTick(announce))
watch(() => props.title, announce)

// A new title swaps in with a fade (24-aufholjagd § 04-motion addition: „block title swap `dur-base`“); the title the block appears with does not.
const heading = useTemplateRef<HTMLElement>('heading')
watch(() => props.title, () => {
  if (heading.value) catchupFade(heading.value)
}, { flush: 'post' })
</script>

<template>
  <section
    :aria-labelledby="titleId"
    data-aufholjagd
    :data-emphasis="emphasis"
    class="flex min-w-0 flex-col gap-3.5 rounded-card border-edge bg-surface p-4 text-ink md:px-[22px] md:py-5"
    :class="emphasis === 'act' ? 'border-[3px] shadow-stage' : ['border-(length:--cp-bw) shadow-sm', turnRuns && 'dark:shadow-stage']"
  >
    <div class="flex items-start gap-3">
      <span
        aria-hidden="true"
        class="grid size-10 flex-none place-items-center rounded-pill border-[2.5px] border-line"
        :class="disc"
      >
        <AppIcon
          :icon="icon"
          :size="20"
        />
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-1.5">
        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span class="text-caption font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ kicker }}</span>
          <span
            v-if="pill"
            data-pill
            class="inline-flex h-6 items-center rounded-pill px-[9px] text-caption font-extrabold whitespace-nowrap"
            :class="pillTone === 'ink' ? 'bg-ink text-paper' : 'border-2 border-edge bg-paper-2 text-ink'"
          >{{ pill }}</span>
        </div>
        <h2
          :id="titleId"
          ref="heading"
          class="m-0 font-display text-h2 font-normal text-balance [overflow-wrap:anywhere]"
        >
          {{ title }}
        </h2>
        <p class="m-0 text-body font-semibold text-pretty text-ink-2">
          {{ text }}
        </p>
      </div>
    </div>
    <slot />
    <!-- The actions: a row in the block from md, the action bar above the tab bar on a phone (CatchupActionBar), which says whether it is the bar. -->
    <CatchupActionBar
      v-if="$slots.actions"
      :label="t('catchup.announce', { kicker, title })"
    >
      <template #default="{ narrow }">
        <slot
          name="actions"
          :narrow="narrow"
        />
      </template>
    </CatchupActionBar>
    <p
      role="status"
      aria-live="polite"
      class="sr-only"
    >
      {{ announcement }}
    </p>
  </section>
</template>
