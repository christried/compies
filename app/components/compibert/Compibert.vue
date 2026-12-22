<script setup lang="ts">
import fullSvg from '~/assets/compibert/compibert-full.svg?raw'
import headSvg from '~/assets/compibert/compibert-head.svg?raw'
// The baked stills of the head moods (#819): imported from server/assets/compibert/, so there is one copy; the rig and GSAP stay out (ADR 0015).
import confusedSvg from '~~/server/assets/compibert/compibert-head-confused.svg?raw'
import sadSvg from '~~/server/assets/compibert/compibert-head-sad.svg?raw'
import { PARTY_HAT } from '~/utils/compibert/compibert-hat'
import type { CompibertMood } from '~/utils/compibert/compibert-mood'
import { hatPop } from '~/utils/common/motion'

// The flat figure held still: every head on its own, and the boot splash's full body before the rig is there. The rig that moves is
// `CompibertRig`; a body or a bust that stands still on a page is a picture of the 3D figure, `CompibertPicture` (ADR 0023).
const props = withDefaults(defineProps<{
  variant?: 'head' | 'full'
  /** Width in px; without it the rig fills its container's width. Full is 404 × 344, the head is square. */
  size?: number
  accessory?: 'partyhat'
  /** A baked mood for the head crop on the empty and full-page states (#819): a still, never the rig. Ignored by the full figure and with an accessory. */
  mood?: CompibertMood
}>(), { variant: 'head', size: undefined, accessory: undefined, mood: undefined })

const VIEW_BOX = { full: '0 36 404 344', head: '212 40 192 192' }
const ASPECT = { full: '404 / 344', head: '1' }
// Lid rect y for open eyes: −(2·ry + 10), ry = 24.2 (rig mount step 4).
const OPEN_LID = 'translate(0 -58.4)'

const rootEl = useTemplateRef<HTMLElement>('root')

const uid = useId()

// The mood the head wears, if any: only the plain head crop (a hat sits on the rig's head, not on a baked one).
const shownMood = computed(() => (props.variant === 'head' && !props.accessory ? props.mood : undefined))

const markup = computed(() => {
  // Each instance needs its own ids for filters and clip paths; element ids would repeat, so they go.
  const prefix = `cb${uid.replace(/\W/g, '')}_`
  let svg = (shownMood.value ? { confused: confusedSvg, sad: sadSvg }[shownMood.value] : props.variant === 'head' ? headSvg : fullSvg)
    .replace(/ id="compibert[^"]*"/g, '')
    .replace(/id="cb_/g, `id="${prefix}`)
    .replace(/url\(#cb_/g, `url(#${prefix}`)
    // The baked clip paths are `c0`, `c1` (the bake numbers them).
    .replace(/id="c(\d)/g, `id="${prefix}c$1`)
    .replace(/url\(#c(\d)/g, `url(#${prefix}c$1`)
    .replace(/<rect class="compibert-lid-/g, `<rect transform="${OPEN_LID}" class="compibert-lid-`)
    .replace(/viewBox="[^"]*"/, `viewBox="${VIEW_BOX[props.variant]}" width="100%" height="100%"`)
  // Outline: light = hard shadow, dark = sticker rim. None for the head crop.
  if (props.variant === 'full') svg = svg.replace('<g class="cb-fig">', `<g class="cb-fig" style="filter:var(--cb-outline)">`)
  if (props.accessory === 'partyhat') svg = svg.replace(/<\/svg>$/, `${PARTY_HAT}</svg>`)
  return { svg, prefix }
})

// The hat pops once when it appears on an open page (04-motion § Compibert, #38). After the flush: the v-html above is new by then. Mounting with
// the hat, hydration and a re-read that keeps it never pop; the hat going away pops nothing.
watch(() => props.accessory, (now, before) => {
  if (now !== 'partyhat' || before === 'partyhat') return
  const art = rootEl.value?.querySelector('.compibert-hat-art')
  if (art) hatPop(art)
}, { flush: 'post' })
</script>

<template>
  <!-- eslint-disable vue/no-v-html -- the rig is our own static asset, not user content -->
  <span
    ref="root"
    class="compibert block flex-none"
    :class="variant === 'full' ? 'overflow-visible' : 'overflow-hidden'"
    :style="{
      'width': size ? `${size}px` : '100%',
      'aspectRatio': ASPECT[variant],
      '--cb-hard': `url(#${markup.prefix}hrd)`,
      '--cb-sticker': `url(#${markup.prefix}stk)`,
    }"
    :data-mood="shownMood"
    aria-hidden="true"
    v-html="markup.svg"
  />
</template>

<style>
.compibert {
  --cb-outline: var(--cb-hard);
}
[data-theme=dark] .compibert {
  --cb-outline: var(--cb-sticker);
}
/* System twin under the dark media query (#402). */
@media (prefers-color-scheme: dark) {
  [data-theme=system] .compibert {
    --cb-outline: var(--cb-sticker);
  }
}
.compibert > svg {
  display: block;
  overflow: inherit;
}
</style>
