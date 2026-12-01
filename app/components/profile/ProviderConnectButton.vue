<script setup lang="ts">
import type { SignInProvider } from '~~/shared/auth'

// „Verbinden“ at a service the User is not connected with, in Profil's „Verbundene Konten“ (#1080): it sends the User to the service to confirm the link
// (`useProviderLink`). While it is on its way the button says where to, and both buttons wait (aria-disabled, as SettingsCard explains, not `disabled`).
const props = defineProps<{ provider: SignInProvider }>()

const { t } = useI18n()
const { busy, connect, resetOnRestore } = useProviderLink()
const name = computed(() => t(`auth.provider.${props.provider}`))

function start() {
  if (busy.value) return
  void connect(props.provider)
}

onMounted(() => window.addEventListener('pageshow', resetOnRestore))
onBeforeUnmount(() => window.removeEventListener('pageshow', resetOnRestore))
</script>

<template>
  <AppButton
    variant="secondary"
    size="md"
    :aria-disabled="busy ? true : undefined"
    :aria-label="busy === provider ? undefined : t('accounts.connectLabel', { provider: name })"
    @click="start"
  >
    {{ busy === provider ? t('auth.redirecting', { provider: name }) : t('accounts.connect') }}
  </AppButton>
</template>
