<script setup lang="ts">
// The Sound panel's content (#1032, 21-spieleabend § SoundPanel): the switch „Ton“ on top, with its line „Gilt nur auf diesem Gerät.“, and under
// it the Volume's sliders. The header's Sound button shows it in a popover from md up and in a sheet below (`SoundButton`); the Profil card has
// its own switch row and shows `VolumeSliders` alone.
const { t } = useI18n()
const sound = useSound()
const uid = useId()
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex items-center gap-3">
      <div class="flex min-w-0 flex-1 flex-col leading-[1.3]">
        <b
          :id="`${uid}-title`"
          class="text-[15px] font-extrabold"
        >{{ t('common.sound') }}</b>
        <span
          :id="`${uid}-help`"
          class="text-[12px] text-ink-2"
        >{{ t('sound.panel.device') }}</span>
      </div>
      <ToggleSwitch
        data-autofocus
        :model-value="sound.enabled.value"
        :labelledby="`${uid}-title`"
        :describedby="`${uid}-help`"
        @update:model-value="sound.toggle"
      />
    </div>
    <VolumeSliders />
  </div>
</template>
