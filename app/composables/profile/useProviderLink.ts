import { isSignInProvider, LINK_AUTHORIZATION_PARAMS, type SignInProvider } from '~~/shared/auth'
import { linkNotice, type LinkNotice } from '~/utils/profile/link-error'

/** Where „Verbinden“ comes back to after a link; the providers list on it reads the new state. */
const LINKED_URL = '/profil'

/**
 * „Verbinden“ on Profil (#1080): `connect` starts Better Auth's link flow for the signed-in User and sends the browser to the service, `busy` is the service
 * it is starting, and `notice` is the line for a link that came back without one (`?provider=…&error=…` from Better Auth's callback) or a start that failed
 * here. Shared state, so the button of a row and the line under the rows agree.
 */
export function useProviderLink() {
  const route = useRoute()
  const busy = useState<SignInProvider | null>('provider-link-busy', () => null)
  const failedHere = useState<SignInProvider | null>('provider-link-failed', () => null)

  const notice = computed<(LinkNotice & { provider: SignInProvider | null }) | null>(() => {
    if (busy.value) return null
    if (failedHere.value) return { ...linkNotice(null), provider: failedHere.value }
    const error = route.query.error
    if (typeof error !== 'string') return null
    const provider = route.query.provider
    // A line that names a service needs one the app knows; without it, the plain line.
    return isSignInProvider(provider) ? { ...linkNotice(error), provider } : { ...linkNotice(null), provider: null }
  })

  async function connect(provider: SignInProvider) {
    busy.value = provider
    failedHere.value = null
    try {
      const { url } = await $fetch<{ url: string }>('/api/auth/link-social', {
        method: 'POST',
        body: {
          provider,
          callbackURL: LINKED_URL,
          errorCallbackURL: `${LINKED_URL}?${new URLSearchParams({ provider })}`,
          additionalParams: LINK_AUTHORIZATION_PARAMS[provider],
          disableRedirect: true,
        },
      })
      // Not navigateTo: it stops the app scope first, and the page would flash until the service's page replaces ours (#32).
      window.location.href = url
    }
    catch {
      busy.value = null
      failedHere.value = provider
    }
  }

  /** Coming back with the browser's back button can restore Profil from the bfcache, mid-redirect. */
  function resetOnRestore(event: PageTransitionEvent) {
    if (event.persisted) busy.value = null
  }

  return { busy, notice, connect, resetOnRestore }
}
