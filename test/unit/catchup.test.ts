import { describe, expect, it } from 'vitest'
import { banGameRejection, banRejection, banTurn, bansToCome, comingRound, newRoundRejection, type BanFacts, type BanTurnInput } from '../../shared/catchup'
import { trailingTeams } from '../../shared/finish'
import { standingsOf } from '../../shared/results'
import type { DrawFacts, RoundFacts } from '../../shared/rounds'
import type { SessionTimes } from '../../shared/session-state'

// The catch-up turn (#666, spec #1060 § Loser's Advantage): when a new Round can be drawn, which Round a ban is for, and when a ban is open
// for a Trailing Party.

const at = (hour: number) => Date.UTC(2090, 10, 7, hour)
const sessions: SessionTimes[] = [{ startsAt: at(18), startedAt: at(19), endedAt: null }]

const round = (id: string, fields: Partial<RoundFacts> = {}): RoundFacts => ({ id, setAt: at(19), putBackAt: null, resultAt: at(20), ...fields })
const draw = (roundId: string, gameId: string, fields: Partial<DrawFacts> = {}): DrawFacts => ({ roundId, gameId, source: 'pool', outcome: 'set', ...fields })
const ban = (team: number, forRound: number, gameId: string | null): BanFacts => ({ team, forRound, gameId })

/** Three Parties after one Round with a Result: team 3 trails alone. */
const played = [round('a')]
const playedDraws = [draw('a', 'uno')]
const wheel = ['halo', 'kart', 'chess']

function input(fields: Partial<BanTurnInput> & Partial<BanTurnInput['round']> = {}): BanTurnInput {
  const { loserAdvantage = true, trailing = [3], bans = [], ...roundFields } = fields
  return {
    loserAdvantage,
    trailing,
    bans,
    round: { settings: { teamCount: 3, gameCount: 5, selectionMode: 'lucky_wheel' }, sessions, seats: { 1: 1, 2: 1, 3: 1 }, rounds: played, draws: playedDraws, left: wheel, ...roundFields },
  }
}

describe('the Round a ban is for', () => {
  it('is the Round drawn next, counted over every Round the Event began', () => {
    expect(comingRound(0)).toBe(1)
    expect(comingRound(3)).toBe(4)
  })

  it('counts a put-back Round: it began, so the Round after it brings a ban of its own', () => {
    const rounds = [round('a'), round('b', { resultAt: null, putBackAt: at(21) })]

    expect(banTurn(input({ rounds, draws: [...playedDraws, draw('b', 'halo')] })).forRound).toBe(3)
  })
})

describe('whether a new Round can be drawn', () => {
  it('is the spin\'s own rule, asked for the Host', () => {
    expect(newRoundRejection(input().round)).toBeNull()
    expect(newRoundRejection(input({ sessions: [] }).round)).toBe('no_running_session')
    expect(newRoundRejection(input({ seats: { 1: 1, 2: 1 } }).round)).toBe('teams_empty')
    expect(newRoundRejection(input({ settings: { teamCount: 3, gameCount: 1, selectionMode: 'lucky_wheel' } }).round)).toBe('game_count_reached')
    expect(newRoundRejection(input({ settings: { teamCount: 3, gameCount: 5, selectionMode: 'admin_pick' } }).round)).toBe('no_wheel')
    expect(newRoundRejection(input({ left: [] }).round)).toBe('pool_empty')
  })

  it('is refused while a Draw is open', () => {
    const rounds = [...played, round('b', { setAt: null, resultAt: null })]

    expect(newRoundRejection(input({ rounds, draws: [...playedDraws, draw('b', 'halo', { outcome: null })] }).round)).toBe('round_being_drawn')
  })

  it('is refused while a Round waits for a respin: the spin goes into that Round, which is no new one', () => {
    const rounds = [...played, round('b', { setAt: null, resultAt: null })]

    expect(newRoundRejection(input({ rounds, draws: [...playedDraws, draw('b', 'halo', { outcome: 'vetoed' })] }).round)).toBe('respin_waiting')
  })
})

describe('when a ban is open', () => {
  it('is open for the one Trailing Party, for the Round drawn next', () => {
    const turn = banTurn(input())

    expect(turn).toEqual({ forRound: 2, closed: null, parties: [{ team: 3, state: 'open', gameId: null }], banned: [] })
    expect(banRejection(turn, 3)).toBeNull()
  })

  it('is open for each of two Parties that trail together, at the same time', () => {
    const turn = banTurn(input({ trailing: [2, 3] }))

    expect(turn.parties).toEqual([{ team: 2, state: 'open', gameId: null }, { team: 3, state: 'open', gameId: null }])
    expect(banRejection(turn, 2)).toBeNull()
    expect(banRejection(turn, 3)).toBeNull()
  })

  it('follows the rule of the Trailing Party: none before the first Result, none while every Party is level', () => {
    const none = standingsOf([0, 0, 0])
    const level = standingsOf([2, 2, 2])

    expect(banTurn(input({ trailing: trailingTeams(none, false), rounds: [], draws: [] })).parties).toEqual([])
    expect(banTurn(input({ trailing: trailingTeams(level, true) })).parties).toEqual([])
    expect(banRejection(banTurn(input({ trailing: trailingTeams(level, true) })), 3)).toBe('not_trailing')
    expect(banTurn(input({ trailing: trailingTeams(standingsOf([3, 1, 1]), true) })).parties.map(party => party.team)).toEqual([2, 3])
  })

  it('is closed without the option', () => {
    const turn = banTurn(input({ loserAdvantage: false }))

    expect(turn).toMatchObject({ closed: 'no_loser_advantage', parties: [] })
    expect(banRejection(turn, 3)).toBe('no_loser_advantage')
  })

  it('is closed while no Session runs', () => {
    expect(banRejection(banTurn(input({ sessions: [] })), 3)).toBe('no_running_session')
  })

  it('is closed while no new Round can be drawn: the Game count is reached, the teams are uneven, the wheel is empty', () => {
    expect(banRejection(banTurn(input({ settings: { teamCount: 3, gameCount: 1, selectionMode: 'lucky_wheel' } })), 3)).toBe('game_count_reached')
    expect(banRejection(banTurn(input({ seats: { 1: 2, 2: 1, 3: 1 } })), 3)).toBe('teams_uneven')
    expect(banRejection(banTurn(input({ left: [] })), 3)).toBe('pool_empty')
  })

  it('is closed while a Draw is open: the Host\'s spin and a game the Host sets with a Veto close it for everyone', () => {
    const rounds = [...played, round('b', { setAt: null, resultAt: null })]
    const turn = banTurn(input({ trailing: [2, 3], rounds, draws: [...playedDraws, draw('b', 'halo', { outcome: null })] }))

    expect(turn).toMatchObject({ closed: 'round_being_drawn', parties: [] })
    expect(banRejection(turn, 2)).toBe('round_being_drawn')
    expect(banRejection(turn, 3)).toBe('round_being_drawn')
  })

  it('stays closed after a Veto: the repeated spin brings no ban, also when the first one lapsed', () => {
    const rounds = [...played, round('b', { setAt: null, resultAt: null })]
    const turn = banTurn(input({ rounds, draws: [...playedDraws, draw('b', 'halo', { outcome: 'vetoed' })] }))

    expect(turn).toMatchObject({ closed: 'respin_waiting', parties: [] })
    expect(banRejection(turn, 3)).toBe('respin_waiting')
  })

  it('is open again for the Round after: a ban made for an earlier Round does not count', () => {
    const rounds = [...played, round('b', { resultAt: null })]
    const turn = banTurn(input({ rounds, draws: [...playedDraws, draw('b', 'kart')], bans: [ban(3, 2, 'halo')], left: ['chess', 'go'] }))

    expect(turn).toMatchObject({ forRound: 3, closed: null, parties: [{ team: 3, state: 'open', gameId: null }], banned: [] })
    expect(banRejection(turn, 3)).toBeNull()
  })

  it('is made once the Party has banned: a second Player of the Party is refused', () => {
    const turn = banTurn(input({ bans: [ban(3, 2, 'halo')], left: ['kart', 'chess'] }))

    expect(turn).toMatchObject({ parties: [{ team: 3, state: 'banned', gameId: 'halo' }], banned: ['halo'] })
    expect(banRejection(turn, 3)).toBe('ban_already_made')
  })

  it('is made once the Party has passed', () => {
    const turn = banTurn(input({ bans: [ban(3, 2, null)] }))

    expect(turn).toMatchObject({ parties: [{ team: 3, state: 'passed', gameId: null }], banned: [] })
    expect(banRejection(turn, 3)).toBe('ban_already_made')
  })

  it('stays open for the second of two Trailing Parties when the first has banned', () => {
    const turn = banTurn(input({ trailing: [2, 3], bans: [ban(2, 2, 'halo')], left: ['kart', 'chess'] }))

    expect(turn.parties).toEqual([{ team: 2, state: 'banned', gameId: 'halo' }, { team: 3, state: 'open', gameId: null }])
    expect(banRejection(turn, 2)).toBe('ban_already_made')
    expect(banRejection(turn, 3)).toBeNull()
  })

  it('is refused for a Party that does not trail, and for a Member who plays in none', () => {
    const turn = banTurn(input())

    expect(banRejection(turn, 1)).toBe('not_trailing')
    expect(banRejection(turn, null)).toBe('not_a_player')
    expect(banRejection(banTurn(input({ loserAdvantage: false })), null)).toBe('not_a_player')
  })
})

describe('the game of a ban', () => {
  it('is a game on the wheel', () => {
    const turn = banTurn(input())

    expect(banGameRejection(turn, 'halo', wheel)).toBeNull()
    expect(banGameRejection(turn, 'uno', wheel)).toBe('game_not_on_wheel')
  })

  it('never empties the wheel: the last game stays', () => {
    const turn = banTurn(input({ left: ['halo'] }))

    expect(banGameRejection(turn, 'halo', ['halo'])).toBe('ban_empties_wheel')
    expect(banGameRejection(turn, 'halo', ['halo', 'kart'])).toBeNull()
  })

  it('may be the game another Party has just banned for the same Round: both bans count, and the game leaves once', () => {
    const turn = banTurn(input({ trailing: [2, 3], bans: [ban(2, 2, 'halo')], left: ['kart'] }))

    expect(banGameRejection(turn, 'halo', ['kart'])).toBeNull()
  })

  it('is no game banned for an earlier Round', () => {
    const rounds = [...played, round('b', { resultAt: null })]
    const turn = banTurn(input({ rounds, draws: [...playedDraws, draw('b', 'kart')], bans: [ban(3, 2, 'halo')], left: ['chess', 'go'] }))

    expect(banGameRejection(turn, 'halo', ['chess', 'go'])).toBe('game_not_on_wheel')
  })
})

describe('the bans that can still come', () => {
  /** After one Round of five, for the Round drawn next (2). */
  const come = (fields: Partial<Parameters<typeof bansToCome>[0]> = {}) => bansToCome({ loserAdvantage: true, trailing: [3], bans: [], forRound: 2, gameCount: 5, roundsStarted: 1, ...fields })

  it('are one per Trailing Party for every Round not begun yet', () => {
    expect(come()).toBe(4)
    expect(come({ trailing: [2, 3] })).toBe(8)
  })

  it('are less the bans and passes the Trailing Parties already made for the coming Round', () => {
    expect(come({ bans: [ban(3, 2, 'halo')] })).toBe(3)
    expect(come({ trailing: [2, 3], bans: [ban(2, 2, null)] })).toBe(7)
    // A ban for an earlier Round, and one of a Party that no longer trails, take nothing off.
    expect(come({ forRound: 3, roundsStarted: 2, bans: [ban(3, 2, 'halo')] })).toBe(3)
    expect(come({ bans: [ban(1, 2, 'halo')] })).toBe(4)
  })

  it('are none without the option, while nobody trails and once every Round has begun', () => {
    expect(come({ loserAdvantage: false })).toBe(0)
    expect(come({ trailing: [] })).toBe(0)
    expect(come({ forRound: 6, roundsStarted: 5, bans: [ban(3, 6, 'halo')] })).toBe(0)
  })
})
