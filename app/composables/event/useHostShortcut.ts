/** The shortcut H (02-components § HostDock): `target` gives the button the Host's bar on screen takes the focus with, the dock's first or the Veto bar's „Mehr“ (#1111). */
export function useHostShortcut(target: () => HTMLElement | null | undefined) {
  function onShortcut(event: KeyboardEvent) {
    const from = event.target as HTMLElement | null
    if (event.key.toLowerCase() !== 'h' || event.metaKey || event.ctrlKey || event.altKey) return
    if (from && (from.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(from.tagName))) return
    const button = target()
    // An inert dock (the page makes it so while a Tour shows, #462) takes no focus.
    if (button && !button.closest('[inert]')) button.focus()
  }
  onMounted(() => window.addEventListener('keydown', onShortcut))
  onBeforeUnmount(() => window.removeEventListener('keydown', onShortcut))
}
