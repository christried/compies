<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'

// One primary per view. MVP covers the variants and sizes the shell needs;
// disabled-with-reason is aria-disabled (still focusable, reason linked via aria-describedby).
const props = withDefaults(defineProps<{
  /** discord and twitch: the sign-in buttons in their brand's fill (#792). hot: Pick & Ban's „Bannen starten“ (#1069). */
  variant?: 'primary' | 'secondary' | 'hot' | 'discord' | 'twitch'
  /** card: the buttons of the Event page's Session cards and its calendar and invite row (#49). */
  size?: 'md' | 'card' | 'lg' | 'xl'
  /** Renders a NuxtLink instead of a button. */
  to?: RouteLocationRaw
  /** The page's head button that starts something new: the aura glow (#471). Never two on a page, never a form's submit. */
  aura?: boolean
}>(), { variant: 'primary', size: 'md', to: undefined, aura: false })

const NuxtLink = resolveComponent('NuxtLink')

// No 36 px size: it would fall under the 44 px hit-target rule. Two heights, both on the control tokens (#1140): md is 44 px, the others 52. xl = sign-in buttons, with the larger text. The card size is one
// set with its siblings on a Session card (#49): same text size and weight whatever the variant.
const SIZE = { md: 'h-control-md px-4 text-small', card: 'h-control-lg px-4.5 text-body', lg: 'h-control-lg px-5 text-body', xl: 'h-control-lg px-6 text-body-lg' }
const VARIANT = {
  primary: 'bg-primary text-on-primary',
  secondary: 'bg-surface text-ink',
  hot: 'bg-hot text-on-hot',
  // The reduced-motion hover tint darkens these fills with black, so the white text keeps 4.5:1 in Dunkel too (#812).
  discord: 'bg-discord text-on-discord [--cp-tint-ink:#000]',
  twitch: 'bg-twitch text-on-twitch [--cp-tint-ink:#000]',
}

// Primary weighs 800 except on a card, where it matches the secondary 700.
const weight = computed(() => ((props.variant === 'primary' || props.variant === 'hot') && props.size !== 'card' ? 'font-extrabold' : 'font-bold'))
</script>

<template>
  <component
    :is="to ? NuxtLink : 'button'"
    :to="to"
    :type="to ? undefined : 'button'"
    class="outline-memphis inline-flex items-center justify-center gap-2 rounded-pill shadow-btn whitespace-nowrap no-underline lift reduced:transition-colors motion-reduce:transition-colors disabled:pointer-events-none aria-disabled:border-dashed aria-disabled:border-ink-3 aria-disabled:bg-paper-2 aria-disabled:text-ink-3 aria-disabled:shadow-none aria-disabled:hover:translate-y-0 aria-disabled:hover:shadow-none aria-disabled:hover:bg-none aria-disabled:active:translate-0"
    :class="[SIZE[size], VARIANT[variant], weight, { aura: props.aura }]"
  >
    <slot name="icon" />
    <slot />
  </component>
</template>
