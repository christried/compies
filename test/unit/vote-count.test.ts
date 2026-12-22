import { describe, expect, it } from 'vitest'
import { voteCountTone } from '~/utils/poll/vote-look'

// The vote count on the Event page is coloured by the Has voted rule (#798): everyone green, some yellow, nobody red.
// The colour does not carry the meaning alone (the numbers stay in the text), but it must read in Hell and in Dunkel.
describe('voteCountTone', () => {
  it.each([
    [3, 3, 'text-success-fg'],
    [1, 1, 'text-success-fg'],
    [2, 3, 'text-warning-fg'],
    [1, 3, 'text-warning-fg'],
    [0, 3, 'text-error-fg'],
    // No future Slot left: nobody has voted (server/domain/poll.ts hasVoted), so 0 of 0 is red.
    [0, 0, 'text-error-fg'],
  ])('%i of %i reads %s', (voted, total, tone) => {
    expect(voteCountTone({ voted, total })).toBe(tone)
  })
})
