<script setup lang="ts">
import { SIGN_IN_PROVIDERS, type SignInProvider } from '~~/shared/auth'

// The card „Verbundene Konten“ on the Profil page (screen 25, shipped trimmed in 0.11, #677, spec #1078): one SettingsRow per service in the order of
// `SIGN_IN_PROVIDERS`, with its mark, its name and whether the User is connected with it. Never an email or the User's name at a service (story 2): the read
// carries neither (`useProviderAccounts`). The actions are the caller's: the slot `connect` fills the control of a service that is not connected („Verbinden“,
// #1080), the slot `disconnect` the control of a connected one („Trennen“, #1082); both get the row's `provider` and `titleId`. The slot `notes` goes under
// the rows (each a `ProfileCardNotice`). While the read is out, or after it failed, a row has no status and no control.
defineSlots<{
  connect?: (props: { provider: SignInProvider, titleId: string }) => unknown
  disconnect?: (props: { provider: SignInProvider, titleId: string }) => unknown
  notes?: () => unknown
}>()

const { t } = useI18n()
const { connected, failed } = useProviderAccounts()

function status(provider: SignInProvider): string | undefined {
  const state = connected(provider)
  if (state === null) return undefined
  return state ? t('accounts.connected') : t('accounts.notConnected')
}
</script>

<template>
  <ProfileRowsCard
    :title="t('accounts.title')"
    title-id="connected-accounts-title"
  >
    <SettingsRow
      v-for="provider in SIGN_IN_PROVIDERS"
      :key="provider"
      :data-provider="provider"
      :title="t(`auth.provider.${provider}`)"
      :description="status(provider)"
    >
      <template #icon>
        <BrandIcon
          :provider="provider"
          :size="18"
        />
      </template>
      <template #default="{ titleId }">
        <slot
          v-if="connected(provider) === true"
          name="disconnect"
          v-bind="{ provider, titleId }"
        />
        <slot
          v-else-if="connected(provider) === false"
          name="connect"
          v-bind="{ provider, titleId }"
        />
      </template>
    </SettingsRow>

    <template #notes>
      <ProfileCardNotice
        v-if="failed"
        tone="critical"
      >
        {{ t('accounts.loadFailed') }}
      </ProfileCardNotice>

      <slot name="notes" />
    </template>
  </ProfileRowsCard>
</template>
