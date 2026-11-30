import { describe, expect, it } from 'vitest'
import { banPills, catchupPills } from '../../app/utils/standings/catchup-pills'
import type { BanView, PickView } from '../../shared/stage'

// The Standings' pill while a ban turn is open (#1063, decision 1, 24-aufholjagd § Leaderboard): „Bannt“ for a Party whose ban is open, „Hat gebannt“ for one
// that banned or passed while another Trailing Party still bans, nothing once all decided or while no turn is open.
const turn = (states: ('open' | 'banned' | 'passed')[]): BanView => ({
  forRound: 3,
  closed: null,
  parties: states.map((state, index) => ({ team: index + 2, state, game: state === 'banned' ? { id: 'g', name: 'Halo' } : null })),
  own: null,
})

describe('banPills', () => {
  it('marks a Party that bans', () => {
    expect(banPills(turn(['open']))).toEqual({ 2: 'bans' })
  })

  it('marks both Parties that ban together, and the one that is done while the other still bans', () => {
    expect(banPills(turn(['open', 'open']))).toEqual({ 2: 'bans', 3: 'bans' })
    expect(banPills(turn(['banned', 'open']))).toEqual({ 2: 'banned', 3: 'bans' })
    expect(banPills(turn(['passed', 'open']))).toEqual({ 2: 'banned', 3: 'bans' })
  })

  it('has no pill once every Party decided, while the turn is closed, or without a turn', () => {
    expect(banPills(turn(['banned']))).toEqual({})
    expect(banPills(turn(['banned', 'passed']))).toEqual({})
    expect(banPills({ ...turn([]), closed: 'not_trailing' } as unknown as BanView)).toEqual({})
    expect(banPills(null)).toEqual({})
  })
})

// Loser's Pick (#1064, decision 1, 24-aufholjagd § Leaderboard E3): „Sucht aus“ for the one Party that picks, while its turn is open; none while the wheel decides.
describe('catchupPills', () => {
  const picks = (fields: Partial<PickView>): PickView => ({ forRound: 4, number: 4, closed: null, trailing: [3], picker: 3, vetoed: 0, own: null, ...fields })

  it('marks the Party that picks, also when it picks again after a Veto', () => {
    expect(catchupPills({ bans: null, picks: picks({}) })).toEqual({ 3: 'picks' })
    expect(catchupPills({ bans: null, picks: picks({ vetoed: 1 }) })).toEqual({ 3: 'picks' })
  })

  it('has no pill while the wheel decides or the turn is closed', () => {
    expect(catchupPills({ bans: null, picks: picks({ trailing: [2, 3], picker: null }) })).toEqual({})
    expect(catchupPills({ bans: null, picks: picks({ closed: 'round_being_drawn', trailing: [], picker: null }) })).toEqual({})
    expect(catchupPills({ bans: null, picks: null })).toEqual({})
  })

  it('carries the ban turn\'s pills', () => {
    expect(catchupPills({ bans: turn(['banned', 'open']), picks: null })).toEqual({ 2: 'banned', 3: 'bans' })
  })
})
