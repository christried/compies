// Where the app's tooltip sits next to its anchor (#873). Pure, so it can be tested without a layout engine: the caller measures the rects. Under the anchor
// and centred, as the Notes toolbar's tooltip was; above it when the window has no room below; clamped to the window, so it never reaches past an edge and
// never widens the page. The tooltip is fixed and teleported to the body, so no scrolling list, sheet or dialog clips it.
interface Rect { top: number, bottom: number, left: number, right: number }

export interface TooltipPlacement {
  top: number
  left: number
  side: 'above' | 'below'
}

const GAP = 4
const EDGE = 8

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

export function placeTooltip({ anchor, size, viewport }: {
  anchor: Rect
  size: { width: number, height: number }
  viewport: { width: number, height: number }
}): TooltipPlacement {
  const fitsBelow = anchor.bottom + GAP + size.height <= viewport.height - EDGE
  const fitsAbove = anchor.top - GAP - size.height >= EDGE
  const side: TooltipPlacement['side'] = fitsBelow || !fitsAbove ? 'below' : 'above'
  const top = side === 'below' ? anchor.bottom + GAP : anchor.top - GAP - size.height
  const centre = (anchor.left + anchor.right) / 2
  return {
    top: clamp(top, EDGE, Math.max(EDGE, viewport.height - EDGE - size.height)),
    left: clamp(centre - size.width / 2, EDGE, Math.max(EDGE, viewport.width - EDGE - size.width)),
    side,
  }
}
