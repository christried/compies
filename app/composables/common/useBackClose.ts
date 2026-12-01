import type { Ref } from 'vue'

// The back gesture closes a layer (#1076): opening puts one entry on the history, with the same address and the router's state, so the back gesture
// (a phone's swipe, the browser's button) takes that entry off and closes the layer instead of leaving the page. A layer closed another way takes its
// entry off itself, so the next back gesture leaves the page as before. The router sees the pop as a visit to the same page, which keeps it in place.
export function useBackClose(open: Ref<boolean>, onClose: () => void) {
  let pushed = false

  function forget() {
    pushed = false
    window.removeEventListener('popstate', onPopState)
  }

  function onPopState() {
    forget()
    onClose()
  }

  watch(open, (isOpen) => {
    if (isOpen && !pushed) {
      history.pushState({ ...history.state }, '')
      pushed = true
      window.addEventListener('popstate', onPopState)
    }
    else if (!isOpen && pushed) {
      forget()
      history.back()
    }
  })

  // A page that goes while the layer is open (a navigation) leaves its entry: it holds the same address, so a back gesture lands on the page.
  onScopeDispose(() => {
    if (pushed) forget()
  })
}
