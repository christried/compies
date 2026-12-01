<script setup lang="ts">
import { Compass, Play, Sun, Volume2, VolumeX, Zap } from '@lucide/vue'
import type { TourKind } from '~~/shared/tour'

// The card „Einstellungen“ on the Profil page (screen 25, shipped trimmed, #400): one SettingsRow per setting. Ton is the device's Sound
// (GLOSSARY § Sound), the same state as the header's button, stored as before; under its row the Volume's three sliders (#1032, 21-spieleabend
// § SettingsCard), the same block and levels as the header's Sound panel, indented to the text column. Push is this device's Push messages (#1089,
// `PushSettingRow`), next to Ton since both belong to the device. Weniger Bewegung is the device's Reduced motion (GLOSSARY,
// #680): a tap shows it at once and saves it in a cookie; a failed save switches back with a notice. Darstellung is the User's Appearance (GLOSSARY § Appearance,
// #404): a tap shows it at once and saves it; a failed save switches back with a notice. Rundgang (GLOSSARY: Tour, #649) sets the User's
// stored Tour version back to 0, so the Tour shows again; a failed reset changes nothing and says so. A User with the Host permission gets
// two buttons there, one per Tour (the Tour for Members, the Host tour; #1093), each started on the next Event page that calls for it. Proberunde
// (#1098, spec #1095 story 5), a row of its own right under it so the Host's two buttons keep their row, opens the Tour's demo at any time on its own
// page (`/proberunde`), whatever its stored „seen“ says.
const { t } = useI18n()
const sound = useSound()
const motion = useReducedMotionSetting()
const appearance = useAppearance()
const { reset: resetSeen } = useTourSeen()
const { toast } = useToast()
const user = useAuthUser()
const canHost = computed(() => user.value?.canHost === true)
const tourResetting = ref(false)
const tourResetFailed = ref(false)

async function resetTour(kind: TourKind = 'member') {
  // The button is aria-disabled while this runs (a native `disabled` would drop the focus, AppButton): a click still arrives, so it is turned away here (#785).
  if (tourResetting.value) return
  tourResetFailed.value = false
  tourResetting.value = true
  try {
    await resetSeen(kind)
    toast({ tone: 'success', text: t(kind === 'host' ? 'settings.tourResetHostDone' : 'settings.tourResetDone') })
  }
  catch {
    tourResetFailed.value = true
  }
  finally {
    tourResetting.value = false
  }
}
</script>

<template>
  <ProfileRowsCard
    :title="t('settings.title')"
    title-id="settings-card-title"
  >
    <div>
      <SettingsRow
        :icon="sound.enabled.value ? Volume2 : VolumeX"
        :title="t('common.sound')"
        :description="t('settings.soundHelp')"
      >
        <template #default="{ titleId, descriptionId }">
          <ToggleSwitch
            :model-value="sound.enabled.value"
            :labelledby="titleId"
            :describedby="descriptionId"
            @update:model-value="sound.toggle"
          />
        </template>
      </SettingsRow>
      <VolumeSliders
        wide
        class="pr-4 pb-3 pl-[70px]"
      />
    </div>

    <PushSettingRow />

    <SettingsRow
      :icon="Zap"
      :title="t('settings.motion')"
      :description="t('settings.motionHelp')"
    >
      <template #default="{ titleId, descriptionId }">
        <ToggleSwitch
          :model-value="motion.reduced.value"
          :labelledby="titleId"
          :describedby="descriptionId"
          @update:model-value="motion.choose"
        />
      </template>
    </SettingsRow>

    <SettingsRow
      :icon="Sun"
      :title="t('settings.appearance')"
      :description="t('settings.appearanceHelp')"
    >
      <template #default="{ descriptionId }">
        <SegmentedControl
          :model-value="appearance.appearance.value"
          :options="appearance.choices.value"
          :label="t('settings.appearance')"
          :aria-describedby="descriptionId"
          @update:model-value="appearance.choose"
        />
      </template>
    </SettingsRow>

    <SettingsRow
      :icon="Compass"
      :title="t('settings.tour')"
      :description="t(canHost ? 'settings.tourHelpHost' : 'settings.tourHelp')"
    >
      <template #default="{ descriptionId }">
        <div
          v-if="canHost"
          class="flex flex-wrap justify-end gap-2"
        >
          <AppButton
            variant="secondary"
            size="md"
            :aria-disabled="tourResetting || undefined"
            :aria-describedby="descriptionId"
            @click="resetTour('member')"
          >
            {{ t('settings.tourAgainMember') }}
          </AppButton>
          <AppButton
            variant="secondary"
            size="md"
            :aria-disabled="tourResetting || undefined"
            :aria-describedby="descriptionId"
            @click="resetTour('host')"
          >
            {{ t('settings.tourAgainHost') }}
          </AppButton>
        </div>
        <AppButton
          v-else
          variant="secondary"
          size="md"
          :aria-disabled="tourResetting || undefined"
          :aria-describedby="descriptionId"
          @click="resetTour('member')"
        >
          {{ t('settings.tourAgain') }}
        </AppButton>
      </template>
    </SettingsRow>

    <SettingsRow
      :icon="Play"
      :title="t('settings.demo')"
      :description="t('settings.demoHelp')"
    >
      <template #default="{ descriptionId }">
        <AppButton
          variant="secondary"
          size="md"
          to="/proberunde"
          :aria-describedby="descriptionId"
        >
          {{ t('settings.demoStart') }}
        </AppButton>
      </template>
    </SettingsRow>

    <template #notes>
      <ProfileCardNotice
        v-if="appearance.failed.value"
        tone="critical"
      >
        {{ t('settings.appearanceSaveFailed') }}
      </ProfileCardNotice>

      <ProfileCardNotice
        v-if="motion.failed.value"
        tone="critical"
      >
        {{ t('settings.motionSaveFailed') }}
      </ProfileCardNotice>

      <ProfileCardNotice
        v-if="tourResetFailed"
        tone="critical"
      >
        {{ t('settings.tourResetFailed') }}
      </ProfileCardNotice>
    </template>
  </ProfileRowsCard>
</template>
