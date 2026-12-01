import type { ProviderAccountsView, SignInProvider } from '~~/shared/auth'

/** The fetch key of the signed-in User's Provider accounts; „Verbinden“ (#1080) and „Trennen“ (#1082) refresh it after their action. */
const PROVIDER_ACCOUNTS_KEY = 'provider-accounts'

/**
 * Which services the signed-in User is connected with (#677, `GET /api/me/accounts`), for Profil's „Verbundene Konten“. One fetch key, so every caller shares the
 * same list. `providers` is null until the first answer and after a failed read (`failed`); `connected` answers null then, so nothing claims a state it does not
 * know. `refresh` reads again, for an action that changed the User's Provider accounts.
 */
export function useProviderAccounts() {
  const { data, error, refresh } = useFetch<ProviderAccountsView>('/api/me/accounts', { key: PROVIDER_ACCOUNTS_KEY })
  const providers = computed(() => data.value?.providers ?? null)

  function connected(provider: SignInProvider): boolean | null {
    return providers.value ? providers.value.includes(provider) : null
  }

  return { providers, connected, failed: computed(() => error.value != null), refresh }
}
