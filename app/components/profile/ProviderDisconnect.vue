<script setup lang="ts">
import { Unlink } from '@lucide/vue'
import { SIGN_IN_PROVIDERS, type DisconnectedProviderAccount, type SignInProvider } from '~~/shared/auth'

// „Trennen“ at a connected service in „Verbundene Konten“ (#1082, spec #1078 stories 11 to 15): the button, named with its row's title, and the confirmation
// that says the User cannot sign in with that service as this User any more, and that a later sign-in with it makes a new account unless the emails match
// (ADR 0009). After the disconnect the list is read again and the Profile picture the server answers shows at once (it gives way when it came from that
// service). The caller shows it only while two services are connected: the server refuses the last one (`last_provider_account`).
const props = defineProps<{
  provider: SignInProvider
  /** The id of the row's title, so the button reads „Trennen Discord“. */
  titleId: string
}>()

const { t } = useI18n()
const { toast } = useToast()
const user = useAuthUser()
const { refresh } = useProviderAccounts()
const buttonId = useId()
const asking = ref(false)
const busy = ref(false)

const service = computed(() => t(`auth.provider.${props.provider}`))
const other = computed(() => t(`auth.provider.${SIGN_IN_PROVIDERS.find(provider => provider !== props.provider)}`))

async function disconnect() {
  if (busy.value) return
  busy.value = true
  try {
    const answer = await $fetch<DisconnectedProviderAccount>(`/api/me/accounts/${props.provider}`, { method: 'DELETE' })
    // Only the picture is taken: a snapshot of the whole User can carry an older Appearance (#404).
    if (user.value) user.value = { ...user.value, image: answer.image }
    toast({ tone: 'success', text: t('accounts.disconnected', { service: service.value }) })
  }
  catch (failure) {
    toast({ tone: 'error', text: t(apiErrorKey(failure, 'accounts.disconnectFailed')) })
  }
  finally {
    asking.value = false
    busy.value = false
    await refresh()
  }
}
</script>

<template>
  <AppButton
    :id="buttonId"
    variant="secondary"
    size="md"
    :aria-labelledby="`${buttonId} ${titleId}`"
    @click="asking = true"
  >
    {{ t('accounts.disconnect') }}
  </AppButton>

  <ConfirmModal
    :open="asking"
    :title="t('accounts.disconnectTitle', { service })"
    :icon="Unlink"
    :confirm-label="t('accounts.disconnect')"
    :loading="busy"
    tone="hot"
    @confirm="disconnect"
    @cancel="asking = false"
  >
    <p class="m-0">
      {{ t('accounts.disconnectText', { service, other }) }}
    </p>
  </ConfirmModal>
</template>
