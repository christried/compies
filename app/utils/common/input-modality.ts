// What the User reached the page with last: a pointer (mouse, pen, touch) or the keyboard. The tooltip (#873) shows at once on a focus the keyboard brought
// and never on the focus of a press, a tap included: a touch screen's tap focuses its button after the pointer is up, so the press itself is not enough to
// tell. One pair of listeners for the whole document, in the capture phase, so a handler that stops a key does not hide it.
let pointer = false
let tracking = false

export function trackInputModality() {
  if (tracking || typeof document === 'undefined') return
  tracking = true
  document.addEventListener('pointerdown', () => {
    pointer = true
  }, { capture: true, passive: true })
  document.addEventListener('keydown', () => {
    pointer = false
  }, { capture: true, passive: true })
}

/** The last input was a pointer's press, not a key. */
export const lastInputWasPointer = () => pointer
