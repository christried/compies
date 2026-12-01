<script setup lang="ts">
import { SIGN_IN_PROVIDERS, type SignInProvider } from '~~/shared/auth'

// The card „Verbundene Konten“ on the Profil page (screen 25, shipped trimmed in 0.11, #677, spec #1078): one SettingsRow per service in the order of
// `SIGN_IN_PROVIDERS`, with its mark, its name and whether the User is connected with it. Never an email or the User's name at a service (story 2): the read
// carries neither (`useProviderAccounts`). The actions are the caller's: the slot `connect` fills the control of a service that is not connected („Verbinden“,
// #1080), the slot `disconnect` the control of a connected one („Trennen“, #1082); both get the row's `provider`, `titleId` and `descriptionId`. The slot `notes`
// goes under the rows (a line or a notice of an action). While the read is out, or after it failed, a row has no status and no control.
defineSlots<{
  connect?: (props: { provider: SignInProvider, titleId: string, descriptionId?: string }) => unknown
  disconnect?: (props: { provider: SignInProvider, titleId: string, descriptionId?: string }) => unknown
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
  <section
    aria-labelledby="connected-accounts-title"
    class="outline-memphis flex flex-col rounded-xl bg-surface pt-[18px] pb-1.5 shadow-card"
  >
    <h2
      id="connected-accounts-title"
      class="m-0 px-[18px] pb-1.5 text-[20px]"
    >
      {{ t('accounts.title') }}
    </h2>

    <div class="flex flex-col divide-y-[1.5px] divide-line-soft">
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
        <template #default="{ titleId, descriptionId }">
          <slot
            v-if="connected(provider) === true"
            name="disconnect"
            v-bind="{ provider, titleId, descriptionId }"
          />
          <slot
            v-else-if="connected(provider) === false"
            name="connect"
            v-bind="{ provider, titleId, descriptionId }"
          />
        </template>
      </SettingsRow>
    </div>

    <div
      v-if="failed"
      class="px-[18px] pt-1.5 pb-3"
    >
      <NoticeBanner tone="critical">
        {{ t('accounts.loadFailed') }}
      </NoticeBanner>
    </div>

    <slot name="notes" />
  </section>
</template>
