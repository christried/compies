import { describe, expect, it } from 'vitest'
import { type Block, stageFocus, type StageTurns } from '../../app/utils/event/event-stage'

// The one card in focus (#1139, 28-gedrucktes-dunkel.md § Shadows): the block with the running turn, else the one that has the top of the stage under the Head
// and the notices.
const STANDINGS_ON_TOP: Block[] = ['head', 'standings', 'wheel', 'board', 'cards']
const PICK_BAN: Block[] = ['head', 'rounds', 'pickBan', 'waiting', 'standings', 'board']
const picks = (picker: number | null, closed: string | null = null) => ({ closed, picker }) as unknown as StageTurns['picks']
const bans = (...states: ('open' | 'banned' | 'passed')[]) => ({ parties: states.map((state, index) => ({ team: index + 1, state, game: null })) }) as unknown as StageTurns['bans']
const turn = { turn: {} } as unknown as StageTurns['pickBan']
const pickDrawn = { draw: { kind: 'pick', team: 1 }, revealed: null } as unknown as StageTurns['vetoes']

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
    expect(stageFocus(blocks, {})).toBe(focus)
  })

  it.each<[string, Block[], StageTurns, Block | null]>([
    ['a Party picks under Loser\'s Pick, below the Standings', STANDINGS_ON_TOP, { picks: picks(4) }, 'wheel'],
    ['a Party bans under Loser\'s Advantage, below the Standings', STANDINGS_ON_TOP, { bans: bans('open') }, 'wheel'],
    ['one of two Parties still bans', STANDINGS_ON_TOP, { bans: bans('banned', 'open') }, 'wheel'],
    ['a turn of Pick & Ban, below the open Rounds', PICK_BAN, { pickBan: turn }, 'pickBan'],
    ['every Party has banned: the top again', STANDINGS_ON_TOP, { bans: bans('banned', 'passed') }, 'standings'],
    ['nobody trails alone, so the wheel decides: the top', STANDINGS_ON_TOP, { picks: picks(null) }, 'standings'],
    ['the pick is made and its Veto window runs: the wheel block has risen by itself', ['head', 'wheel', 'standings'], { picks: picks(null, 'round_being_drawn'), vetoes: pickDrawn }, 'wheel'],
    ['no turn of Pick & Ban runs, with a Round open: none', PICK_BAN, { pickBan: { turn: null } as unknown as StageTurns['pickBan'] }, null],
    ['a turn whose block the page does not list: the top', ['head', 'cards', 'board'], { bans: bans('open') }, 'cards'],
  ])('%s', (_case, blocks, turns, focus) => {
    expect(stageFocus(blocks, turns)).toBe(focus)
  })
})
