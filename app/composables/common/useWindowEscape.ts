import type { Ref } from 'vue'

// Escape closes a layer from anywhere while it is open (the Award ceremony's and the Battle replay's): on a desktop the side panel stays visible
// and clickable, so focus can sit outside the dialog. Inside it, the dialog's `useDialog` `onKeydown` has closed it already and prevented the
// default, so it closes once.
export function useWindowEscape(open: Readonly<Ref<boolean>>, onClose: () => void) {
  function onWindowKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.defaultPrevented && open.value) onClose()
  }
  onMounted(() => window.addEventListener('keydown', onWindowKeydown))
  onBeforeUnmount(() => window.removeEventListener('keydown', onWindowKeydown))
}
