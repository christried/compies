import { SETUP_PATH } from '~/utils/profile/auth-guard'

/** How long the page stays calm before the notice opens: the Tour's calm second, so whichever of the two waits longer finds the other up. */
export const HOST_NOTICE_CALM_MS = 1000

/**
 * The notice „Du darfst jetzt hosten“ (#461, spec #1092): `open` once a notice waits for the signed-in User and the page has been calm for
 * HOST_NOTICE_CALM_MS after the browser was idle: no dialog, sheet or menu is open („Was ist neu“ included, so the two never stack) and nothing holds the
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
  const ready = computed(() => idle.value && !!user.value?.hostNotice && !busy.value && !held.value && route.path !== SETUP_PATH)
  let timer: ReturnType<typeof setTimeout> | undefined

  onMounted(() => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => void (idle.value = true), { timeout: 3000 })
    else setTimeout(() => void (idle.value = true), 1000)
    watch(ready, (now) => {
      clearTimeout(timer)
      if (now && !open.value) timer = setTimeout(() => void (open.value = ready.value), HOST_NOTICE_CALM_MS)
    }, { immediate: true })
  })
  onBeforeUnmount(() => clearTimeout(timer))

  async function dismiss() {
    open.value = false
    if (!user.value?.hostNotice) return
    user.value = { ...user.value, hostNotice: false }
    try {
      await $fetch('/api/me/host-notice', { method: 'POST' })
    }
    catch {
      // The notice shows again on the next load.
    }
  }

  return { open, dismiss }
}
