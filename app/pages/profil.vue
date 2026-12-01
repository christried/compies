<script setup lang="ts">
import { LogOut } from '@lucide/vue'
import { canDisconnect } from '~~/shared/auth'

// Profil (screen 25, shipped trimmed, #399): one column, the card „Profil“, the card „Einstellungen“ (#400), the card „Verbundene Konten“ (#677) with „Verbinden“ (#1080) and „Trennen“ while two services are connected (#1082), „Abmelden“ and the section „Konto löschen“ (#918).
const { t } = useI18n()
useHead({ title: () => t('profile.title') })
const signOut = useSignOut()
const { providers } = useProviderAccounts()
</script>

<template>
  <AppShell kind="hub">
    <div class="mx-auto flex w-full max-w-[640px] flex-col gap-4">
      <h1 class="m-0 font-display text-[32px] leading-none md:text-[44px]">
        {{ t('profile.title') }}
      </h1>

      <ProfileCard />

      <SettingsCard />

      <ConnectedAccountsCard>
        <template #connect="{ provider }">
          <ProviderConnectButton :provider="provider" />
        </template>
        <template #disconnect="{ provider, titleId }">
          <ProviderDisconnect
            v-if="providers && canDisconnect(providers)"
            :provider="provider"
            :title-id="titleId"
          />
        </template>
        <template #notes>
          <ProviderLinkNotice />
          <ProfileCardNotice
            v-if="providers && !canDisconnect(providers)"
            tone="info"
          >
            {{ t('accounts.lastOne') }}
          </ProfileCardNotice>
        </template>
      </ConnectedAccountsCard>

      <button
        type="button"
        class="inline-flex min-h-11 items-center gap-1.5 self-start px-1 text-[14px] font-bold text-ink underline decoration-2 decoration-line-soft underline-offset-4 hover:decoration-line focus-visible:focus-ring"
        @click="signOut"
      >
        <AppIcon
          :icon="LogOut"
          :size="16"
        />
        {{ t('auth.logout') }}
      </button>

      <AccountDeleteSection />
    </div>
  </AppShell>
</template>
