<script setup lang="ts">
import { VolumeX } from '@lucide/vue'
import { VOLUME_KEY_STEP, VOLUME_PAGE_STEP, VOLUME_STEP, type VolumeKey } from '~/utils/sound/volume'

// The Volume's three sliders (#1032, spec #1029 § Volume, 21-spieleabend § SoundPanel, VolumeSlider): Allgemein, Emotes and Clip, each 0 to
// 100 %, in a group „Lautstärke“. The Sound panel (header) and the Profil card show this same block, and both read and write `useSound()`'s
// levels, so a level moved in one shows in the other. With Ton off the off note shows above the sliders and describes each, and the sliders keep
// their values, wear the off look and can still be moved (no `aria-disabled`). A drag moves in whole numbers, the arrow keys by 5, PageUp and
// PageDown by 10, Home and End to 0 and 100. On release (`change`: the thumb let go, or a key step) the general and the Emote slider play their
// sample (`useCueSample`), once per key step.
/** The Profil card: from md up each slider is one row (`RangeSlider`'s `wide`). */
defineProps<{ wide?: boolean }>()

const { t } = useI18n()
const sound = useSound()
const sample = useCueSample()
const offId = useId()

const rows: { key: VolumeKey, label: string, help: string }[] = [
  { key: 'general', label: t('sound.volume.general'), help: t('sound.volume.generalHelp') },
  { key: 'emotes', label: t('sound.volume.emotes'), help: t('sound.volume.emotesHelp') },
  { key: 'clip', label: t('sound.volume.clip'), help: t('sound.volume.clipHelp') },
]

const off = computed(() => !sound.enabled.value)
</script>

<template>
  <div class="flex flex-col gap-3">
    <p
      v-if="off"
      :id="offId"
      class="m-0 flex items-center gap-2 rounded-[10px] border-2 border-dashed border-ink-3 bg-paper-2 px-3 py-2 text-[13px] font-bold text-ink-2"
    >
      <AppIcon
        :icon="VolumeX"
        :size="16"
      />
      {{ t('sound.panel.off') }}
    </p>
    <div
      role="group"
      :aria-label="t('sound.volume.label')"
      class="flex flex-col gap-0.5"
    >
      <RangeSlider
        v-for="row in rows"
        :key="row.key"
        :model-value="sound.volumes.value[row.key]"
        :min="0"
        :max="100"
        :step="VOLUME_STEP"
        :key-step="VOLUME_KEY_STEP"
        :page-step="VOLUME_PAGE_STEP"
        :label="row.label"
        :help="row.help"
        :value-text="t('sound.volume.value', { n: sound.volumes.value[row.key] })"
        :describedby="off ? offId : undefined"
        look="volume"
        :off="off"
        :wide="wide"
        @update:model-value="value => sound.setVolume(row.key, value)"
        @change="sample(row.key)"
      />
    </div>
  </div>
</template>
