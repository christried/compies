import { describe, expect, it } from 'vitest'
import { emoteSeen, type EmoteSight } from '../../app/utils/emote/emote-seen'

// Whether an Emote that arrives is drawn (#1027, spec #1029 § Flying Emotes with the operator's decisions): on every view of the Event page unless the tab is hidden, the
// viewer's own Tour is up, the page's read does not know the sender, or the air is full. A Clip is no part of the question any more.

const sight = (overrides: Partial<EmoteSight> = {}): EmoteSight => ({ hidden: false, tour: false, known: true, flying: 0, cap: 12, ...overrides })

describe('emoteSeen', () => {
  it('draws an Emote of a known sender on a visible tab with no Tour up', () => {
    expect(emoteSeen(sight())).toBe(true)
  })

  it('drops it while the tab is hidden', () => {
    expect(emoteSeen(sight({ hidden: true }))).toBe(false)
  })

  it('drops it while the viewer\'s own Tour is up', () => {
    expect(emoteSeen(sight({ tour: true }))).toBe(false)
  })

  it('drops it for a sender the page\'s read does not know', () => {
    expect(emoteSeen(sight({ known: false }))).toBe(false)
  })

  it('draws the twelfth of twelve and drops the one over the cap', () => {
    expect(emoteSeen(sight({ flying: 11, cap: 12 }))).toBe(true)
    expect(emoteSeen(sight({ flying: 12, cap: 12 }))).toBe(false)
    expect(emoteSeen(sight({ flying: 7, cap: 8 }))).toBe(true)
    expect(emoteSeen(sight({ flying: 8, cap: 8 }))).toBe(false)
  })
})
