<script setup lang="ts">
import { Check, Plus, Share2 } from '@lucide/vue'

// The three steps to put Compies on the Home screen of an iPhone or iPad (#929, screen 29 state „iOS-Anleitung“), in an `AppSheet`. Opened by Home's install
// hint, by the Event page's question about push and by the Profil row „Push“ (#1089), since push needs the installed app there: so the sheet says that too
// (decision 11 of 0.34 brings back the line 0.23 dropped). The opener decides what closing it stores.
defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()

// The number, the text and the icon of each row (screen 29, the artboard's „iOS-Anleitung“).
const steps = [
  { text: 'pwa.iosStep1', icon: Share2 },
  { text: 'pwa.iosStep2', icon: Plus },
  { text: 'pwa.iosStep3', icon: Check },
] as const
</script>

<template>
  <AppSheet
    :open="open"
    :title="t('pwa.iosTitle')"
    @close="emit('close')"
  >
    <ol class="m-0 flex list-none flex-col gap-3.5 p-0">
      <li
        v-for="(step, index) in steps"
        :key="step.text"
        class="flex items-center gap-3"
      >
        <span
          class="grid h-[30px] w-[30px] flex-none place-items-center rounded-full border-[2.5px] border-line bg-primary text-[13px] font-extrabold text-on-primary"
          aria-hidden="true"
        >{{ index + 1 }}</span>
        <span class="flex-1 text-[15px] text-pretty">{{ t(step.text) }}</span>
        <AppIcon
          :icon="step.icon"
          :size="20"
        />
      </li>
    </ol>
    <p class="m-0 mt-4 text-[13px] text-pretty text-ink-2">
      {{ t('pwa.iosNote') }}
    </p>
  </AppSheet>
</template>
