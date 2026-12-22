import { describe, expect, it } from 'vitest'
import { type Block, stageFocus } from '../../app/utils/event/event-stage'

// The one card in focus (#1139, 28-gedrucktes-dunkel.md § Shadows): the block that has the top of the stage under the Head and the notices.
describe('stageFocus', () => {
  it.each<[string, Block[], Block | null]>([
    ['the Standings on top', ['head', 'standings', 'board', 'cards'], 'standings'],
    ['the wheel that has just been spun', ['head', 'reopen', 'wheel', 'rounds', 'standings'], 'wheel'],
    ['the Sessions between two Sessions', ['head', 'tie', 'cards', 'board'], 'cards'],
    ['the card that waits for the Award ceremony, although it is pinned', ['head', 'pending', 'cards'], 'pending'],
    ['a group of cards on top: none of them', ['head', 'rounds', 'wheel', 'standings'], null],
    ['the Game board on top', ['head', 'board', 'cards'], null],
    ['a stage of pinned blocks only', ['head', 'reopen'], null],
    ['an empty stage', [], null],
  ])('%s', (_case, blocks, focus) => {
    expect(stageFocus(blocks)).toBe(focus)
  })
})
