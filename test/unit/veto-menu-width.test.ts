import { describe, expect, it } from 'vitest'
import { vetoMenuWidth } from '~/utils/event/veto-menu-width'

// The Veto bar's „Mehr“ menu beside a Clip 720 px wide, centred, its lower edge at 560 px; the menu's left edge is the bar's padding box, 27 px.
const clipIn = (width: number) => ({ bottom: 560, left: (width - 720) / 2 })

describe('vetoMenuWidth (#1111, #509)', () => {
  it('is full width without a Clip and where the window leaves the room beside it', () => {
    expect(vetoMenuWidth({ menu: { top: 200, left: 27 }, clip: null })).toBe(320)
    expect(vetoMenuWidth({ menu: { top: 200, left: 27 }, clip: clipIn(1440) })).toBe(320)
  })

  it.each([[1366, 284], [1280, 241]])('is as wide as the room left of the Clip in a window of %i px', (width, expected) => {
    expect(vetoMenuWidth({ menu: { top: 200, left: 27 }, clip: clipIn(width) })).toBe(expected)
  })

  it('has no place in a narrower window, unless it opens under the Clip', () => {
    expect(vetoMenuWidth({ menu: { top: 200, left: 27 }, clip: clipIn(1100) })).toBeNull()
    expect(vetoMenuWidth({ menu: { top: 572, left: 27 }, clip: clipIn(1100) })).toBe(320)
  })
})
