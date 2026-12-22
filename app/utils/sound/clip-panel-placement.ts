// Where the Sound panel opens from the Clip's bar (#1110). Pure, so it can be tested without a layout engine: the caller measures the rects. YouTube forbids
// covering an embedded player (#509), so it never opens over the video above its button: it stands left of the Clip, its bottom on the button's, else
// under the button. Null when the window has room for neither: the panel is then the sheet it is on a phone.
interface Rect { top: number, bottom: number, left: number, right: number }

const GAP = 12
const EDGE = 12

export function placeClipPanel({ clip, button, size, viewport }: {
  clip: Rect
  button: Rect
  size: { width: number, height: number }
  viewport: { width: number, height: number }
}): { top: number, left: number } | null {
  const beside = clip.left - GAP - size.width
  if (beside >= EDGE && size.height + 2 * EDGE <= viewport.height) {
    return { left: beside, top: Math.min(Math.max(EDGE, button.bottom - size.height), viewport.height - EDGE - size.height) }
  }
  const under = button.bottom + GAP
  return under + size.height + EDGE <= viewport.height ? { left: button.left, top: under } : null
}
