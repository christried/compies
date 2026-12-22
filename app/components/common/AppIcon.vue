<script setup lang="ts">
import type { Component } from 'vue'

// One icon: our own (app/utils/common/memphis-icons.ts) or Lucide's. Decorative: the label next to it carries the meaning.
const props = withDefaults(defineProps<{
  icon: Component
  size?: number
  /** Colour of the offset copy behind the icon (active nav items). */
  offset?: string
}>(), { size: 18, offset: undefined })

// Icon.dc.html draws the offset copy 1.8 units right and down of the 24-unit grid. It is a flat print: an own icon's fill and mark take its colour too.
const shift = computed(() => `${props.size * 1.8 / 24}px`)
</script>

<template>
  <span
    class="inline-grid flex-none"
    aria-hidden="true"
  >
    <component
      :is="icon"
      v-if="offset"
      :size="size"
      class="col-start-1 row-start-1"
      :style="{ 'color': offset, 'translate': `${shift} ${shift}`, '--cp-icon-fill': 'currentColor', '--cp-icon-mark': 'currentColor' }"
    />
    <component
      :is="icon"
      :size="size"
      class="relative col-start-1 row-start-1"
    />
  </span>
</template>
