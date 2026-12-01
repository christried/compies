// What holds the page (#461, spec #1092 story 8): a Tour, a Clip, the Award ceremony, a replay or a Running Session's stage is up. The Event page knows
// these alone, and the notice „Du darfst jetzt hosten“ in the app's shell waits for them, so the page adds one hold per part that may be up. The
// ceremony and the replay are dialogs and count in `useOpenLayers` too. The count is `useState`, so a server render shares none with the next.

/** `held` is true while any part holds the page; `hold(up)` (call it in `setup`) counts one part while `up()` is true, on the client only. */
export function usePageHold() {
  const count = useState('page-holds', () => 0)

  function hold(up: () => boolean) {
    if (!import.meta.client) return
    let holding = false
    const set = (value: boolean) => {
      if (value === holding) return
      holding = value
      count.value += value ? 1 : -1
    }
    watch(up, set, { immediate: true })
    // A part removed while up never sees `up()` turn false.
    onScopeDispose(() => set(false))
  }

  return { held: computed(() => count.value > 0), hold }
}
