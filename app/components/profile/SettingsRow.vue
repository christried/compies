<script setup lang="ts">
import type { Component } from 'vue'

// One setting on the Profil page's card „Einstellungen“ (screen 25, artboard `App Bibliothek & Profil` ?s=profile, Einstellungen, #400):
// an icon tile, a title, an optional description and the control in the slot. The slot gets the title's and the description's ids,
// so the control is named and described by them. A wide control (a SegmentedControl, #404) wraps under the text when the row is narrow. A mark that is not a Lucide
// icon (BrandIcon, „Verbundene Konten“ #677) goes into the slot `icon` instead of the prop, in the same tile.
const props = defineProps<{
  icon?: Component
  title: string
  description?: string
}>()

const uid = useId()
const titleId = `${uid}-title`
const descriptionId = computed(() => (props.description ? `${uid}-description` : undefined))
</script>

<template>
  <div class="flex min-h-[72px] flex-wrap items-center gap-x-3.5 gap-y-2 px-4 py-2.5">
    <span class="grid size-10 flex-none place-items-center rounded-md border-2 border-edge bg-paper-2">
      <slot name="icon">
        <AppIcon
          v-if="icon"
          :icon="icon"
          :size="18"
        />
      </slot>
    </span>
    <div class="flex min-w-[140px] flex-1 flex-col leading-tight">
      <b
        :id="titleId"
        class="text-body"
      >{{ title }}</b>
      <span
        v-if="description"
        :id="descriptionId"
        class="text-caption text-pretty text-ink-2"
      >{{ description }}</span>
    </div>
    <div class="ml-auto max-w-full flex-none">
      <slot v-bind="{ titleId, descriptionId }" />
    </div>
  </div>
</template>
