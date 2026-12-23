import { describe, expect, it } from 'vitest'
import { BONUS_VETO_MAX, bonusVetoCounts, bonusVetoRejection, drawOutcome, gameTaken, gamesLeft, isBeingDrawn, isOpen, opensWindow, poolWarning, roundsStarted, roundState, setRejection, spinRejection, vetoRejection, vetoesLeftByParty, waitsForRespin, type DrawFacts, type RoundFacts, type SetInput, type SpinInput, type VetoInput } from '../../shared/rounds'
import type { SessionTimes } from '../../shared/session-state'
import { WINDOW_MS } from '../draw-offsets'
import { floorsAt } from '../../shared/settings'

// The round rules (#228, spec #218 § Rounds): the games left in the Game pool, a Round's state, how many Rounds have
// started (the Game count's floor) and why the Host cannot set the next game now.

const at = (hour: number) => Date.UTC(2090, 10, 7, hour)

const round = (id: string, fields: Partial<RoundFacts> = {}): RoundFacts => ({ id, setAt: at(19), putBackAt: null, resultAt: null, ...fields })
const draw = (roundId: string, gameId: string, fields: Partial<DrawFacts> = {}): DrawFacts => ({ roundId, gameId, source: 'pool', outcome: 'set', ...fields })
const open = (roundId: string): DrawFacts => draw(roundId, 'halo', { outcome: null })
const vetoed = (roundId: string, gameId = 'halo'): DrawFacts => draw(roundId, gameId, { outcome: 'vetoed' })

describe('roundState', () => {
  it('is being drawn until the game is set, then set', () => {
    expect(roundState({ setAt: null })).toBe('drawn')
    expect(roundState({ setAt: at(19) })).toBe('set')
  })
})

describe('open Rounds and Rounds started', () => {
  it('counts a Round from its start until the Host puts it back, drawn or set', () => {
    const rounds = [round('a'), round('b', { setAt: null }), round('c', { putBackAt: at(20) })]

    expect(roundsStarted(rounds)).toBe(2)
  })

  it('lists a set Round that was not put back as open', () => {
    const rounds = [round('a'), round('b', { setAt: null }), round('c', { putBackAt: at(20) })]

    expect(rounds.filter(isOpen).map(row => row.id)).toEqual(['a'])
  })

  it('no longer lists a set Round once its Result is entered (#273)', () => {
    const rounds = [round('a'), round('b', { resultAt: at(20) }), round('c', { setAt: null })]

    expect(rounds.filter(isOpen).map(row => row.id)).toEqual(['a'])
  })

  it('still counts a Round with a Result as started, so its game stays taken (#273)', () => {
    const rounds = [round('a', { resultAt: at(20) }), round('b', { putBackAt: at(21) })]

    expect(roundsStarted(rounds)).toBe(1)
    expect(gameTaken('kart', [draw('a', 'kart')], rounds)).toBe(true)
  })
})

describe('gamesLeft', () => {
  const pool = ['halo', 'kart', 'chess', 'uno']

  it('is the whole pool before any draw', () => {
    expect(gamesLeft(pool, [], [])).toEqual(pool)
  })

  it('takes a game out of the pool when it is set, played or open alike, and keeps the pool\'s order', () => {
    const rounds = [round('a'), round('b', { setAt: null })]

    expect(gamesLeft(pool, [draw('a', 'kart'), draw('b', 'uno', { outcome: null })], rounds)).toEqual(['halo', 'chess'])
  })

  it('puts a game back into the pool when the Round of a pool game is put back', () => {
    const rounds = [round('a', { putBackAt: at(20) })]

    expect(gamesLeft(pool, [draw('a', 'kart')], rounds)).toEqual(pool)
  })

  it('never returns a game from the library: it was never in the pool, so a put back leaves the pool as it is', () => {
    const rounds = [round('a', { putBackAt: at(20) })]

    expect(gamesLeft(pool, [draw('a', 'zelda', { source: 'library' })], rounds)).toEqual(pool)
  })

  it('does not let a put back return a pool game that another draw has taken', () => {
    const rounds = [round('a'), round('b', { putBackAt: at(20) })]

    expect(gamesLeft(pool, [draw('a', 'kart'), draw('b', 'kart', { source: 'library' })], rounds)).toEqual(['halo', 'chess', 'uno'])
  })

  it('counts a vetoed draw as gone for good, also when its Round was put back', () => {
    const rounds = [round('a', { putBackAt: at(20) })]
    const draws = [draw('a', 'kart', { outcome: 'vetoed' }), draw('a', 'uno')]

    expect(gamesLeft(pool, draws, rounds)).toEqual(['halo', 'chess', 'uno'])
  })

  it('ignores a drawn game that is not in the pool any more', () => {
    expect(gamesLeft(['halo'], [draw('a', 'removed')], [round('a')])).toEqual(['halo'])
  })
})

describe('gameTaken (F14)', () => {
  it('is true for a game with a draw in a Round that stands: open, played or set', () => {
    const rounds = [round('a'), round('b', { setAt: null })]

    expect(gameTaken('kart', [draw('a', 'kart')], rounds)).toBe(true)
    expect(gameTaken('uno', [draw('b', 'uno', { outcome: null })], rounds)).toBe(true)
  })

  it('is true for a vetoed game, also when its Round waits for a respin and when it was put back later', () => {
    expect(gameTaken('kart', [vetoed('a', 'kart')], [round('a', { setAt: null })])).toBe(true)
    expect(gameTaken('kart', [vetoed('a', 'kart'), draw('a', 'uno')], [round('a', { putBackAt: at(20) })])).toBe(true)
  })

  it('is false for a game nobody drew, and for a game whose set Round was put back', () => {
    expect(gameTaken('kart', [draw('a', 'halo')], [round('a')])).toBe(false)
    expect(gameTaken('kart', [draw('a', 'kart')], [round('a', { putBackAt: at(20) })])).toBe(false)
  })

  it('treats a library game like a pool game', () => {
    expect(gameTaken('zelda', [draw('a', 'zelda', { source: 'library' })], [round('a')])).toBe(true)
    expect(gameTaken('zelda', [draw('a', 'zelda', { source: 'library' })], [round('a', { putBackAt: at(20) })])).toBe(false)
  })
})

describe('the Game count floor', () => {
  const facts = { playersPerTeam: [2, 3], roundsStarted: 4, vetoesCast: [] }

  it('is the Rounds started', () => {
    expect(floorsAt(facts, 2).gameCount).toBe(4)
    expect(floorsAt({ ...facts, roundsStarted: 0 }, 2).gameCount).toBe(0)
  })

  it('counts all teams of an Event that has not got a team count yet', () => {
    expect(floorsAt(facts).teamSize).toBe(3)
  })

  it('keeps the Team size floor of the teams that remain', () => {
    expect(floorsAt(facts, 1).teamSize).toBe(2)
  })
})

describe('setRejection', () => {
  const sessions: SessionTimes[] = [{ startsAt: at(18), startedAt: at(19), endedAt: null }]
  const input = (fields: Partial<SetInput> = {}): SetInput => ({
    isHost: true,
    settings: { teamCount: 2, gameCount: 3 },
    sessions,
    seats: { 1: 2, 2: 2 },
    rounds: [],
    draws: [],
    ...fields,
  })

  it('lets the Host set the next game in a running Session with equal teams', () => {
    expect(setRejection(input())).toBeNull()
  })

  it('refuses anyone but the Host', () => {
    expect(setRejection(input({ isHost: false }))).toBe('not_host')
  })

  it('asks only the next Pairing\'s two Parties, and says when none can be played (#693)', () => {
    const next = { number: 2, parties: [1, 3] as [number, number] }
    const four = { settings: { teamCount: 4, gameCount: 3 }, seats: { 1: 2, 2: 1, 3: 2 } }
    expect(setRejection(input(four))).toBe('teams_empty')
    expect(setRejection(input({ ...four, next }))).toBeNull()
    expect(setRejection(input({ ...four, seats: { 1: 2, 2: 2, 3: 1, 4: 2 }, next }))).toBe('teams_uneven')
    // Without a Pairing to play the teams are not asked: what is missing is a Result, or nothing.
    expect(setRejection(input({ ...four, next: 'pairing_waits' }))).toBe('pairing_waits')
    expect(setRejection(input({ ...four, next: 'game_count_reached' }))).toBe('game_count_reached')
    expect(setRejection(input({ ...four, sessions: [], next: 'pairing_waits' }))).toBe('no_running_session')
  })

  it('refuses without a running Session: none started, or the Session ended', () => {
    expect(setRejection(input({ sessions: [{ startsAt: at(18), startedAt: null, endedAt: null }] }))).toBe('no_running_session')
    expect(setRejection(input({ sessions: [{ startsAt: at(18), startedAt: at(19), endedAt: at(22) }] }))).toBe('no_running_session')
    expect(setRejection(input({ sessions: [] }))).toBe('no_running_session')
  })

  it('refuses an Event that is not set up', () => {
    expect(setRejection(input({ settings: null }))).toBe('not_set_up')
  })

  it('refuses uneven teams and empty teams, by the rule that starts a Session', () => {
    expect(setRejection(input({ seats: { 1: 2, 2: 1 } }))).toBe('teams_uneven')
    expect(setRejection(input({ seats: { 1: 2 } }))).toBe('teams_empty')
  })

  it('refuses once as many Rounds have started as the Game count, drawn ones and set ones alike', () => {
    const started = [round('a'), round('b', { setAt: null }), round('c')]

    expect(setRejection(input({ rounds: started }))).toBe('game_count_reached')
  })

  it('does not count a Round that was put back', () => {
    const rounds = [round('a'), round('b'), round('c', { putBackAt: at(20) })]

    expect(setRejection(input({ rounds }))).toBeNull()
  })

  it('refuses while a Round is being drawn', () => {
    expect(setRejection(input({ rounds: [round('a', { setAt: null })], draws: [open('a')] }))).toBe('round_being_drawn')
  })

  it('names the first reason in this order: Host, running Session, teams, Game count, a Round being drawn', () => {
    const drawn = [round('a'), round('b'), round('c', { setAt: null })]
    const worst = input({ isHost: false, sessions: [], seats: { 1: 1, 2: 2 }, rounds: drawn, draws: [open('c')] })

    expect(setRejection(worst)).toBe('not_host')
    expect(setRejection({ ...worst, isHost: true })).toBe('no_running_session')
    expect(setRejection({ ...worst, isHost: true, sessions })).toBe('teams_uneven')
    expect(setRejection({ ...worst, isHost: true, sessions, seats: { 1: 2, 2: 2 } })).toBe('game_count_reached')
    expect(setRejection({ ...worst, isHost: true, sessions, seats: { 1: 2, 2: 2 }, settings: { teamCount: 2, gameCount: 9 } })).toBe('round_being_drawn')
  })
})

describe('spinRejection', () => {
  const sessions: SessionTimes[] = [{ startsAt: at(18), startedAt: at(19), endedAt: null }]
  const input = (fields: Partial<SpinInput> = {}): SpinInput => ({
    isHost: true,
    settings: { teamCount: 2, gameCount: 3, selectionMode: 'lucky_wheel' },
    sessions,
    seats: { 1: 2, 2: 2 },
    rounds: [],
    draws: [],
    left: ['halo', 'kart'],
    ...fields,
  })

  it('lets the Host spin a Lucky Wheel with games left', () => {
    expect(spinRejection(input())).toBeNull()
  })

  it('gives the reasons of setting a game, in their order', () => {
    expect(spinRejection(input({ isHost: false }))).toBe('not_host')
    expect(spinRejection(input({ sessions: [] }))).toBe('no_running_session')
    expect(spinRejection(input({ seats: { 1: 2, 2: 1 } }))).toBe('teams_uneven')
    expect(spinRejection(input({ rounds: [round('a'), round('b'), round('c')] }))).toBe('game_count_reached')
    expect(spinRejection(input({ rounds: [round('a', { setAt: null })], draws: [open('a')] }))).toBe('round_being_drawn')
  })

  it('refuses Host pick: there is no wheel to spin', () => {
    expect(spinRejection(input({ settings: { teamCount: 2, gameCount: 3, selectionMode: 'admin_pick' } }))).toBe('no_wheel')
  })

  it('refuses an empty wheel, after every reason of setting a game', () => {
    expect(spinRejection(input({ left: [] }))).toBe('pool_empty')
    expect(spinRejection(input({ left: [], rounds: [round('a', { setAt: null })], draws: [open('a')] }))).toBe('round_being_drawn')
  })
})

describe('Vetoes left', () => {
  it('is the Veto allowance plus the Bonus Vetoes of the Party, minus the Vetoes it cast', () => {
    const ledger = { allowances: [3, 3, 3], bonusTeams: [2, 2], castTeams: [1, 2, 2, 2] }

    expect(vetoesLeftByParty(ledger)).toEqual([2, 2, 3])
  })

  it('counts every Veto cast, settled or not: a Veto spent in a put-back Round stays spent', () => {
    // The ledger knows team numbers only: which draw or Round a Veto sits in does not change what it spent.
    expect(vetoesLeftByParty({ allowances: [2, 2], bonusTeams: [], castTeams: [1, 1] })).toEqual([0, 2])
  })

  it('has none at an allowance of 0, never drops below zero, and has no Parties without allowances', () => {
    expect(vetoesLeftByParty({ allowances: [0, 0], bonusTeams: [], castTeams: [] })).toEqual([0, 0])
    expect(vetoesLeftByParty({ allowances: [1], bonusTeams: [], castTeams: [1, 1] })).toEqual([0])
    expect(vetoesLeftByParty({ allowances: [], bonusTeams: [], castTeams: [] })).toEqual([])
  })

  describe('with a Handicap (#817)', () => {
    it('counts each Party from its own allowance', () => {
      expect(vetoesLeftByParty({ allowances: [0, 2, 5], bonusTeams: [], castTeams: [] })).toEqual([0, 2, 5])
    })

    it('puts the Bonus Vetoes on top of each Party\'s own number and takes its casts off', () => {
      // Team 1: 0 + 2 Bonus - 1 cast. Team 2: 4 + 0 - 3. Team 3: 1 + 1 - 0.
      const ledger = { allowances: [0, 4, 1], bonusTeams: [1, 1, 3], castTeams: [1, 2, 2, 2] }

      expect(vetoesLeftByParty(ledger)).toEqual([1, 1, 2])
    })

    it('leaves a Party at 0 without a Veto while another has some, and the window opens for that one', () => {
      const left = vetoesLeftByParty({ allowances: [0, 1], bonusTeams: [], castTeams: [] })

      expect(left).toEqual([0, 1])
      expect(opensWindow(left)).toBe(true)
      expect(opensWindow(vetoesLeftByParty({ allowances: [0, 1], bonusTeams: [], castTeams: [2] }))).toBe(false)
    })
  })
})

describe('opensWindow', () => {
  it('opens when some Party has a Veto left', () => {
    expect(opensWindow([0, 1])).toBe(true)
    expect(opensWindow([2, 3])).toBe(true)
  })

  it('does not open when no Party has one', () => {
    expect(opensWindow([0, 0])).toBe(false)
    expect(opensWindow([])).toBe(false)
  })

  it('for a pick counts the other Parties only: the picking Party casts no Veto on its own pick (#665)', () => {
    expect(opensWindow([0, 0, 3], 3)).toBe(false)
    expect(opensWindow([0, 1, 3], 3)).toBe(true)
    expect(opensWindow([2, 0], 1)).toBe(false)
    expect(opensWindow([2, 0], null)).toBe(true)
  })
})

describe('drawOutcome', () => {
  it('is vetoed with any Veto and set with none', () => {
    expect(drawOutcome(0)).toBe('set')
    expect(drawOutcome(1)).toBe('vetoed')
    expect(drawOutcome(3)).toBe('vetoed')
  })
})

describe('vetoRejection', () => {
  const stopAt = at(19)
  const vetoEndsAt = stopAt + WINDOW_MS
  const open_ = { stopAt, vetoEndsAt, outcome: null }
  const input = (fields: Partial<VetoInput> = {}): VetoInput => ({
    viewerTeam: 1,
    draw: open_,
    now: stopAt + 1000,
    running: true,
    castTeams: [],
    left: 2,
    ...fields,
  })

  it('lets a Player of a Party with a Veto left cast one while the window is open', () => {
    expect(vetoRejection(input())).toBeNull()
  })

  it('refuses a Party that only watches the Pairing, after the window\'s own reasons (#693)', () => {
    expect(vetoRejection(input({ parties: [1, 3] }))).toBeNull()
    expect(vetoRejection(input({ parties: [2, 3] }))).toBe('not_in_pairing')
    expect(vetoRejection(input({ parties: [2, 3], left: 0 }))).toBe('not_in_pairing')
    expect(vetoRejection(input({ parties: [2, 3], draw: null }))).toBe('no_veto_window')
  })

  it('refuses the picking Party on its own pick, and lets every other Party cast (#665)', () => {
    const picked = { ...open_, team: 1 }

    expect(vetoRejection(input({ draw: picked }))).toBe('own_pick')
    expect(vetoRejection(input({ draw: picked, viewerTeam: 2 }))).toBeNull()
    // A spin and a game the Host set have no picking Party.
    expect(vetoRejection(input({ draw: { ...open_, team: null } }))).toBeNull()
    // The window's own reasons come first, the Party's cast and its Vetoes left after: an own pick is refused whatever the Party has left.
    expect(vetoRejection(input({ draw: { ...picked, outcome: 'vetoed' } }))).toBe('veto_window_closed')
    expect(vetoRejection(input({ draw: picked, left: 0 }))).toBe('own_pick')
  })

  it('refuses a viewer who is no Player: on the Stands or without a Member', () => {
    expect(vetoRejection(input({ viewerTeam: null }))).toBe('not_a_player')
  })

  it('refuses once the Session has ended: a window does not outlive its Session (F15)', () => {
    expect(vetoRejection(input({ running: false }))).toBe('no_running_session')
  })

  it('refuses a draw without a window, and a draw that does not exist', () => {
    expect(vetoRejection(input({ draw: { stopAt, vetoEndsAt: null, outcome: 'set' } }))).toBe('no_veto_window')
    expect(vetoRejection(input({ draw: null }))).toBe('no_veto_window')
  })

  // The window's edges themselves (stop - 1, stop, end - 1, end) are pinned in draw-timeline.test.ts; this is the wiring.
  it('refuses from the end of the window on', () => {
    expect(vetoRejection(input({ now: vetoEndsAt }))).toBe('veto_window_closed')
  })

  it('refuses a draw that has settled, whatever the clock says', () => {
    expect(vetoRejection(input({ draw: { stopAt, vetoEndsAt, outcome: 'vetoed' }, now: stopAt + 1 }))).toBe('veto_window_closed')
  })

  it('refuses a second Veto of the Party on the same draw, but not after another Party\'s', () => {
    expect(vetoRejection(input({ castTeams: [2, 1] }))).toBe('veto_already_cast')
    expect(vetoRejection(input({ castTeams: [2] }))).toBeNull()
  })

  it('refuses a Party without a Veto left', () => {
    expect(vetoRejection(input({ left: 0 }))).toBe('no_vetoes_left')
  })

  it('names the first reason in this order: Player, Session, window, closed, already cast, none left', () => {
    const worst = input({ viewerTeam: null, running: false, draw: null, now: vetoEndsAt + 1, castTeams: [1], left: 0 })

    expect(vetoRejection(worst)).toBe('not_a_player')
    expect(vetoRejection({ ...worst, viewerTeam: 1 })).toBe('no_running_session')
    expect(vetoRejection({ ...worst, viewerTeam: 1, running: true })).toBe('no_veto_window')
    expect(vetoRejection({ ...worst, viewerTeam: 1, running: true, draw: open_ })).toBe('veto_window_closed')
    expect(vetoRejection({ ...worst, viewerTeam: 1, running: true, draw: open_, now: stopAt })).toBe('veto_already_cast')
    expect(vetoRejection({ ...worst, viewerTeam: 1, running: true, draw: open_, now: stopAt, castTeams: [] })).toBe('no_vetoes_left')
  })
})

describe('a Round waiting for a respin', () => {
  it('stands, has no game, and has only vetoed draws', () => {
    const waiting = round('a', { setAt: null })

    expect(waitsForRespin(waiting, [vetoed('a'), vetoed('a', 'kart')])).toBe(true)
    expect(isBeingDrawn(waiting, [vetoed('a'), vetoed('a', 'kart')])).toBe(false)
  })

  it('is being drawn while a draw of it is open, also after an earlier draw was vetoed', () => {
    const drawn = round('a', { setAt: null })

    expect(isBeingDrawn(drawn, [open('a')])).toBe(true)
    expect(isBeingDrawn(drawn, [vetoed('a'), open('a')])).toBe(true)
    expect(waitsForRespin(drawn, [vetoed('a'), open('a')])).toBe(false)
  })

  it('is neither once its game is set, or when the Host put it back', () => {
    expect(waitsForRespin(round('a'), [vetoed('a'), draw('a', 'kart')])).toBe(false)
    expect(isBeingDrawn(round('a'), [draw('a', 'kart')])).toBe(false)
    expect(waitsForRespin(round('a', { setAt: null, putBackAt: at(20) }), [vetoed('a')])).toBe(false)
  })

  it('does not block setting or spinning, and adds no Round: the Game count does not refuse it', () => {
    const rounds = [round('a'), round('b'), round('c', { setAt: null })]
    const draws = [vetoed('c')]
    const sessions: SessionTimes[] = [{ startsAt: at(18), startedAt: at(19), endedAt: null }]
    const base = { isHost: true, sessions, seats: { 1: 2, 2: 2 }, rounds, draws }

    expect(setRejection({ ...base, settings: { teamCount: 2, gameCount: 3 } })).toBeNull()
    expect(spinRejection({ ...base, settings: { teamCount: 2, gameCount: 3, selectionMode: 'lucky_wheel' }, left: ['kart'] })).toBeNull()
    expect(spinRejection({ ...base, settings: { teamCount: 2, gameCount: 3, selectionMode: 'lucky_wheel' }, left: [] })).toBe('pool_empty')
  })
})

describe('Bonus Vetoes (#233)', () => {
  const wheel = { teamCount: 2, selectionMode: 'lucky_wheel' as const }
  const base = { isHost: true, settings: wheel, phase: 'running' as const, team: 1, granted: [0, 0] }

  it('is granted to a Party of a Lucky Wheel Event while the Host asks', () => {
    expect(bonusVetoRejection(base)).toBeNull()
  })

  it('is granted to a Party of a Host pick Event too (#816)', () => {
    expect(bonusVetoRejection({ ...base, settings: { teamCount: 2, selectionMode: 'admin_pick' } })).toBeNull()
  })

  it('is refused to anyone but the Host, before anything else', () => {
    expect(bonusVetoRejection({ ...base, isHost: false, settings: null, team: 9 })).toBe('not_host')
  })

  it('is refused for an Event that is not set up', () => {
    expect(bonusVetoRejection({ ...base, settings: null })).toBe('not_set_up')
  })

  it('is refused once the Event has finished, and not before', () => {
    expect(bonusVetoRejection({ ...base, phase: 'finished' })).toBe('wrong_phase')
    expect(bonusVetoRejection({ ...base, phase: 'date_set' })).toBeNull()
  })

  it('is refused for a team the Event does not have', () => {
    expect(bonusVetoRejection({ ...base, team: 0 })).toBe('invalid_value')
    expect(bonusVetoRejection({ ...base, team: 3 })).toBe('invalid_value')
    expect(bonusVetoRejection({ ...base, team: 1.5 })).toBe('invalid_value')
  })

  it('is refused at 9 for one Party, while another Party may still get one', () => {
    expect(BONUS_VETO_MAX).toBe(9)
    expect(bonusVetoRejection({ ...base, granted: [9, 8], team: 1 })).toBe('bonus_veto_limit')
    expect(bonusVetoRejection({ ...base, granted: [9, 8], team: 2 })).toBeNull()
    expect(bonusVetoRejection({ ...base, granted: [8, 0], team: 1 })).toBeNull()
  })

  it('checks the reasons in their order: the Host, the settings, the Phase, the team, the limit', () => {
    expect(bonusVetoRejection({ ...base, isHost: false, settings: null })).toBe('not_host')
    expect(bonusVetoRejection({ ...base, settings: null, team: 9 })).toBe('not_set_up')
    expect(bonusVetoRejection({ ...base, phase: 'finished', team: 9, granted: [9, 9] })).toBe('wrong_phase')
    expect(bonusVetoRejection({ ...base, team: 9, granted: [9, 9] })).toBe('invalid_value')
  })

  it('asks the Event-level reasons only without a team: a Party at its limit does not refuse the Event', () => {
    expect(bonusVetoRejection({ ...base, team: null, granted: [9, 9] })).toBeNull()
    expect(bonusVetoRejection({ ...base, team: null, phase: 'finished' })).toBe('wrong_phase')
  })

  it('counts the Bonus Vetoes of each Party, index 0 = team 1, zero for a Party without any', () => {
    expect(bonusVetoCounts([2, 1, 2], 3)).toEqual([1, 2, 0])
    expect(bonusVetoCounts([], 2)).toEqual([0, 0])
  })
})

describe('the pool warning (#234)', () => {
  it('without a Veto left counts the Game count less the Rounds started', () => {
    expect(poolWarning({ left: 3, gameCount: 5, roundsStarted: 1, roundsWaiting: 0, vetoesLeft: [0, 0] })).toEqual({ needed: 4, have: 3 })
    expect(poolWarning({ left: 4, gameCount: 5, roundsStarted: 1, roundsWaiting: 0, vetoesLeft: [0, 0] })).toBeNull()
  })

  it('under Host pick adds the Vetoes left of every Party, as under the Lucky Wheel (#816)', () => {
    // Host pick, allowance 2 for both Parties, one Veto of team 2 cast: 2 + 1 left on top of the four Rounds still to start.
    const vetoesLeft = vetoesLeftByParty({ allowances: [2, 2], bonusTeams: [], castTeams: [2] })

    expect(poolWarning({ left: 6, gameCount: 5, roundsStarted: 1, roundsWaiting: 0, vetoesLeft })).toEqual({ needed: 7, have: 6 })
    expect(poolWarning({ left: 7, gameCount: 5, roundsStarted: 1, roundsWaiting: 0, vetoesLeft })).toBeNull()
  })

  it('under the Lucky Wheel adds the Vetoes left of every Party', () => {
    expect(poolWarning({ left: 13, gameCount: 10, roundsStarted: 0, roundsWaiting: 0, vetoesLeft: [2, 2] })).toEqual({ needed: 14, have: 13 })
    expect(poolWarning({ left: 14, gameCount: 10, roundsStarted: 0, roundsWaiting: 0, vetoesLeft: [2, 2] })).toBeNull()
  })

  it('counts Bonus Vetoes with the Vetoes left, cast ones spent', () => {
    // Allowance 1 for both Parties, two Bonus Vetoes for team 2, one Veto of team 1 cast: team 1 has 0 left, team 2 has 4.
    const vetoesLeft = vetoesLeftByParty({ allowances: [1, 1], bonusTeams: [2, 2, 2], castTeams: [1] })

    expect(vetoesLeft).toEqual([0, 4])
    expect(poolWarning({ left: 5, gameCount: 3, roundsStarted: 0, roundsWaiting: 0, vetoesLeft })).toEqual({ needed: 7, have: 5 })
    expect(poolWarning({ left: 7, gameCount: 3, roundsStarted: 0, roundsWaiting: 0, vetoesLeft })).toBeNull()
  })

  it('adds up the Parties\' own numbers under a Handicap (#817)', () => {
    // Handicap 0, 3 and 1, a Bonus Veto for team 1, one Veto of team 2 cast: 1 + 2 + 1 left on top of the three Rounds still to start.
    const vetoesLeft = vetoesLeftByParty({ allowances: [0, 3, 1], bonusTeams: [1], castTeams: [2] })

    expect(vetoesLeft).toEqual([1, 2, 1])
    expect(poolWarning({ left: 6, gameCount: 4, roundsStarted: 1, roundsWaiting: 0, vetoesLeft })).toEqual({ needed: 7, have: 6 })
    expect(poolWarning({ left: 7, gameCount: 4, roundsStarted: 1, roundsWaiting: 0, vetoesLeft })).toBeNull()
  })

  it('counts a Round waiting for a respin as not started, so it needs its game again', () => {
    // Two Rounds started, one of them waiting for a respin: one game for it, one for the Round still to start.
    expect(poolWarning({ left: 1, gameCount: 3, roundsStarted: 2, roundsWaiting: 1, vetoesLeft: [0, 0] })).toEqual({ needed: 2, have: 1 })
    expect(poolWarning({ left: 2, gameCount: 3, roundsStarted: 2, roundsWaiting: 1, vetoesLeft: [0, 0] })).toBeNull()
  })

  it('adds the bans that can still come under Loser\'s Advantage (#666)', () => {
    // Four Rounds still to start, two Vetoes left and four bans to come.
    expect(poolWarning({ left: 9, gameCount: 5, roundsStarted: 1, roundsWaiting: 0, vetoesLeft: [1, 1], bansToCome: 4 })).toEqual({ needed: 10, have: 9 })
    expect(poolWarning({ left: 10, gameCount: 5, roundsStarted: 1, roundsWaiting: 0, vetoesLeft: [1, 1], bansToCome: 4 })).toBeNull()
  })
})
