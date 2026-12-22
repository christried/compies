// Whether a Host dock is on screen. HostDock attaches while it is mounted, and ToastStack lifts its
// toasts above the dock (or above the crown button on phones) while one is attached. The Veto bar takes the dock's place in a Host's Veto window (#1111):
// it says how far up it reaches (`raise`), so the toasts sit above whichever bar shows.
export function useHostDock() {
  const attached = useState('host-dock-attached', () => 0)
  const raised = useState('veto-bar-reach', () => 0)

  return {
    docked: computed(() => attached.value > 0),
    /** How far the Veto bar's top edge is above the window's bottom, in px; 0 while none lies there. */
    raised: readonly(raised),
    raise(px: number) {
      raised.value = px
    },
    /** Counts one dock in; the returned function counts it out again. */
    attach() {
      attached.value += 1
      return () => {
        attached.value -= 1
      }
    },
  }
}
