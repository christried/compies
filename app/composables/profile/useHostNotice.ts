import { SETUP_PATH } from '~/utils/profile/auth-guard'
import { TOUR_CALM_MS } from '~~/shared/tour'

/**
 * The notice „Du darfst jetzt hosten“ (#461, spec #1092): `open` once a notice waits for the signed-in User and the page has been calm for
 * the Tour's calm second (TOUR_CALM_MS, the wait `useCalmFor` shares with the Tour) after the browser was idle: no dialog, sheet or menu is open („Was ist neu“ included, so the two never stack) and nothing holds the
 * page (`usePageHold`: a Tour, a Clip, a running stage). It keeps away from profile setup. Any of these coming up resets the wait; the check is made
 * again right before it opens. `dismiss` is every way of closing it: cleared at once, saved in the background; a failed save shows it again after a load.
 */
export function useHostNotice() {
  const user = useAuthUser()
  const route = useRoute()
  const { busy } = useOpenLayers()
  const { held } = usePageHold()

  const open = ref(false)
  const idle = ref(false)
  const ready = computed(() => idle.value && !!user.value?.hostNoticeWaiting && !busy.value && !held.value && route.path !== SETUP_PATH)
  const calmFor = useCalmFor(() => ready.value, TOUR_CALM_MS)

  onMounted(() => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => void (idle.value = true), { timeout: 3000 })
    else setTimeout(() => void (idle.value = true), 1000)
  })
  // Once open it stays open: the dialog itself is an open layer, which ends the calm.
  watch(calmFor, (now) => {
    if (now >= TOUR_CALM_MS && ready.value) open.value = true
  })

  async function dismiss() {
    open.value = false
    if (!user.value?.hostNoticeWaiting) return
    user.value = { ...user.value, hostNoticeWaiting: false }
    try {
      await $fetch('/api/me/host-notice', { method: 'POST' })
    }
    catch {
      // The notice shows again on the next load.
    }
  }

  return { open, dismiss }
}
