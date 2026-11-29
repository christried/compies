import { describe, expect, it } from 'vitest'
import { placeTooltip } from '~/utils/common/tooltip-placement'

// Where the app's tooltip sits (#873): under its button, centred, as the Notes toolbar's did; above when the window has no room below; never past an
// edge of the window, so it never widens the page. A 390 × 844 phone window and a 120 × 32 tooltip.
const viewport = { width: 390, height: 844 }
const size = { width: 120, height: 32 }
const button = (left: number, top: number, side = 40) => ({ left, top, right: left + side, bottom: top + side })

const inside = ({ top, left }: { top: number, left: number }) => {
  expect(left).toBeGreaterThanOrEqual(8)
  expect(left + size.width).toBeLessThanOrEqual(viewport.width - 8)
  expect(top).toBeGreaterThanOrEqual(8)
  expect(top + size.height).toBeLessThanOrEqual(viewport.height - 8)
}

describe('placeTooltip (#873)', () => {
  it('sits under its button, centred, 4 px below it', () => {
    expect(placeTooltip({ anchor: button(175, 400), size, viewport })).toEqual({ top: 444, left: 135, side: 'below' })
  })

  it('keeps inside at the left edge', () => {
    const placed = placeTooltip({ anchor: button(0, 400), size, viewport })
    expect(placed.left).toBe(8)
    inside(placed)
  })

  it('keeps inside at the right edge', () => {
    const placed = placeTooltip({ anchor: button(350, 400), size, viewport })
    expect(placed.left).toBe(262)
    inside(placed)
  })

  it('keeps inside at the top edge', () => {
    const placed = placeTooltip({ anchor: button(175, 0), size, viewport })
    expect(placed.side).toBe('below')
    inside(placed)
  })

  it('goes above its button at the bottom edge', () => {
    const placed = placeTooltip({ anchor: button(175, 804), size, viewport })
    expect(placed).toEqual({ top: 768, left: 135, side: 'above' })
    inside(placed)
  })

  it('keeps inside in a corner', () => {
    inside(placeTooltip({ anchor: button(350, 804), size, viewport }))
    inside(placeTooltip({ anchor: button(0, 0), size, viewport }))
  })

  it('keeps a tooltip as wide as the window at its left margin', () => {
    expect(placeTooltip({ anchor: button(350, 400), size: { width: 374, height: 32 }, viewport }).left).toBe(8)
  })
})
