<script setup lang="ts">
import { Bell, BellOff } from '@lucide/vue'

// The row „Push“ of the Profil card „Einstellungen“ (#1089, spec #1085 stories 4 to 9 and 23; screen 25, the artboard's „Push-Benachrichtigungen“ with the spec's
// word): this device's Push messages, like Ton a fact of the device and not of the User. Where the browser can push, a switch that shows whether this device is
// registered and turns it on (through the browser's dialog when it has not been asked) and off (deleting the registration). Where the browser blocks push, the
// description says so and how to allow it; where it cannot push, it says that; on an iPhone or iPad in the browser it says push needs the installed app and
// „Anleitung“ opens the install steps. Until the device is read (after mount) the switch is off and disabled.
const { t } = useI18n()
const push = usePushDevice()
const busy = ref(false)
const failed = ref(false)
const guide = ref(false)

const description = computed(() => {
  switch (push.state.value) {
    case 'blocked': return t('settings.pushBlocked')
    case 'unavailable': return t('settings.pushUnavailable')
    case 'iosBrowser': return t('pwa.iosNote')
    default: return t('settings.pushHelp')
  }
})
const hasSwitch = computed(() => push.state.value === null || push.state.value === 'on' || push.state.value === 'off')

async function choose(on: boolean) {
  // The switch stays focusable while this runs (aria-disabled, #785): a click still arrives, so it is turned away here.
  if (busy.value || push.state.value === null) return
  failed.value = false
  busy.value = true
  try {
    if (on) await push.turnOn()
    else await push.turnOff()
  }
  catch {
    failed.value = true
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
    <SettingsRow
      :icon="push.state.value === 'on' ? Bell : BellOff"
      :title="t('settings.push')"
      :description="description"
    >
      <template #default="{ titleId, descriptionId }">
        <ToggleSwitch
          v-if="hasSwitch"
          :model-value="push.state.value === 'on'"
          :labelledby="titleId"
          :describedby="descriptionId"
          :disabled="push.state.value === null || busy"
          @update:model-value="choose"
        />
        <AppButton
          v-else-if="push.state.value === 'iosBrowser'"
          variant="secondary"
          size="md"
          :aria-describedby="descriptionId"
          @click="guide = true"
        >
          {{ t('settings.pushGuide') }}
        </AppButton>
      </template>
    </SettingsRow>

    <div
      v-if="failed"
      class="px-[18px] pt-1.5 pb-3"
    >
      <NoticeBanner tone="critical">
        {{ t('settings.pushFailed') }}
      </NoticeBanner>
    </div>

    <IosInstallSheet
      :open="guide"
      @close="guide = false"
    />
  </div>
</template>
