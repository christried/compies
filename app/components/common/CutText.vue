<script setup lang="ts">
// Text that may be cut with „…“ (#873, #1039): its element (`as`, a span by default) holds the text, and while the text is cut the app's tooltip
// (AppTooltip `cut`) shows it in full. The caller cuts it with its own classes (`truncate`, `line-clamp-2`), which fall through with every other
// attribute. `anchor` passes on to AppTooltip (the link around a cut label); `plain` draws the text with no tooltip, for a crumb that is never cut.
withDefaults(defineProps<{
  text: string
  as?: string
  /** AppTooltip's `anchor`: the ancestor whose hover and focus show the tooltip. */
  anchor?: string
  /** No tooltip: text that is never cut. */
  plain?: boolean
}>(), { as: 'span', anchor: undefined, plain: false })
</script>

<template>
  <!-- eslint-disable vue/multiline-html-element-content-newline -- the text of an element that may be cut: a line break would be a space in it -->
  <component
    :is="as"
  >{{ text }}<AppTooltip
    v-if="!plain"
    cut
    :anchor="anchor"
  >{{ text }}</AppTooltip></component>
</template>
