import { describe, expect, it } from 'vitest'
import { placeClipPanel } from '~/utils/sound/clip-panel-placement'

// Where the Sound panel opens from the Clip's bar (#1110): beside the Clip or under its button, and never over the player (YouTube's rule, #509). jsdom
// lays nothing out, so the numbers are the desktop's: a Clip 720 px wide, centred under the header, its bar's button 40 px, a panel of 320 × 330.
const size = { width: 320, height: 330 }
const clipAt = (left: number) => ({ top: 74, bottom: 560, left, right: left + 720 })
const buttonAt = (left: number, top = 504) => ({ top, bottom: top + 40, left: left + 15, right: left + 55 })

describe('placeClipPanel', () => {
  it('stands left of the Clip where the window has the room, its bottom on the button\'s', () => {
    expect(placeClipPanel({ clip: clipAt(360), button: buttonAt(360), size, viewport: { width: 1440, height: 780 } })).toEqual({ left: 28, top: 214 })
  })

  it('stays inside a low window beside the Clip', () => {
    expect(placeClipPanel({ clip: clipAt(600), button: buttonAt(600, 200), size, viewport: { width: 1920, height: 400 } })).toEqual({ left: 268, top: 12 })
  })

  it('opens under the button in a narrower window that is tall enough', () => {
    expect(placeClipPanel({ clip: clipAt(152), button: buttonAt(152), size, viewport: { width: 1024, height: 1366 } })).toEqual({ left: 167, top: 556 })
  })

  it('has no place where it would lie over the player or leave the window', () => {
    expect(placeClipPanel({ clip: clipAt(323), button: buttonAt(323), size, viewport: { width: 1366, height: 650 } })).toBeNull()
    expect(placeClipPanel({ clip: clipAt(600), button: buttonAt(600), size, viewport: { width: 1920, height: 340 } })).toBeNull()
  })
})
