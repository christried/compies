<script setup lang="ts">
import type { Component } from 'vue'

// The stage block both catch-up rules share (#1063, 24-aufholjagd § AufholjagdBlock, frames A1 to B10): one region (a section named by its title) with the icon disc, the
// kicker of the rule, an optional pill, the title (the region's name) and a line of text, then the panel's body and its actions. LoserBanPanel
// (Loser's Advantage) fills it now; the pick (#1064) fills it with its own body. `emphasis` is the block's weight: `act` for the Party whose
// turn it is (3 px line, the card shadow, the disc in the rule's colour), `wait` for everyone else and `result` once the turn is decided (the
// calm line and shadow; `result` keeps the disc's colour). The title is announced once when it changes, and when the block appears: the
// polite status below, which says „{kicker}: {title}“.
const props = withDefaults(defineProps<{
  kicker: string
  icon: Component
  title: string
  text: string
  /** A short state beside the kicker, ink on paper („2. Pick“); none when the title and the text say enough. */
  pill?: string | null
  emphasis: 'act' | 'wait' | 'result'
  /** The disc's colour under `act` and `result`: `hot` for the ban, `primary` for the pick; `paper` keeps it calm. */
  tone?: 'hot' | 'primary' | 'paper'
}>(), { pill: null, tone: 'paper' })

defineSlots<{
  default?: () => unknown
  actions?: () => unknown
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
</script>

<template>
  <section
    :aria-labelledby="titleId"
    data-aufholjagd
    :data-emphasis="emphasis"
    class="flex min-w-0 flex-col gap-3.5 rounded-[16px] border-line bg-surface p-4 text-ink md:px-[22px] md:py-5"
    :class="emphasis === 'act' ? 'border-[3px] shadow-card' : 'border-(length:--cp-bw) shadow-sm'"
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
          <span class="text-[12px] font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ kicker }}</span>
          <span
            v-if="pill"
            class="inline-flex h-6 items-center rounded-pill bg-ink px-[9px] text-[12px] font-extrabold whitespace-nowrap text-paper"
          >{{ pill }}</span>
        </div>
        <h2
          :id="titleId"
          class="m-0 font-display text-[28px] leading-[1.02] font-normal text-balance [overflow-wrap:anywhere] md:text-[32px]"
        >
          {{ title }}
        </h2>
        <p class="m-0 text-[15px] font-semibold text-pretty text-ink-2">
          {{ text }}
        </p>
      </div>
    </div>
    <slot />
    <div
      v-if="$slots.actions"
      class="flex flex-wrap items-start gap-3 pt-0.5"
    >
      <slot name="actions" />
    </div>
    <p
      role="status"
      aria-live="polite"
      class="sr-only"
    >
      {{ announcement }}
    </p>
  </section>
</template>
