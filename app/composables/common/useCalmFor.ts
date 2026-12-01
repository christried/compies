// The calm wait (#461, #462): the Tour and the notice „Du darfst jetzt hosten“ each open only once the page has been calm for TOUR_CALM_MS, and any
// break starts the wait again. One wait for both, so they cannot drift.

/**
 * How long `calm()` has held without a break: 0 until it has held for all of `ms`, then `ms`; back to 0 the moment it turns false. It runs on the
 * client only, from mount, so a server render reads 0.
 */
export function useCalmFor(calm: () => boolean, ms: number): Readonly<Ref<number>> {
  const calmFor = ref(0)
  let timer: ReturnType<typeof setTimeout> | undefined

  onMounted(() => {
    watch(calm, (now) => {
      clearTimeout(timer)
      calmFor.value = 0
      if (now) timer = setTimeout(() => void (calmFor.value = ms), ms)
    }, { immediate: true })
  })
  onBeforeUnmount(() => clearTimeout(timer))

  return readonly(calmFor)
}
