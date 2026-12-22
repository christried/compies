import { describe, expect, it } from 'vitest'
import {
  choiceRejection,
  drawCandidates,
  lastGameSpinRejection,
  openGames,
  pickBanPoolWarning,
  freePlaces,
  revealChoices,
  runningTurn,
  seatedParties,
  takeOutRejection,
  tieGamePending,
  turnComplete,
  turnStartRejection,
  waitingPicks,
  type ChoiceFacts,
  type ChoiceInput,
  type TurnFacts,
  type TurnStartInput,
} from '../../shared/pick-ban'
import { bracketPairings } from '../../shared/bracket'
import type { DrawFacts, RoundFacts } from '../../shared/rounds'
import type { SessionTimes } from '../../shared/session-state'

// The turns of Pick & Ban (#1068, spec #1066 § Turns): what a turn needs, the places and the open games, a Party's choice, the early end and
// the reveal with its draw.

const at = (hour: number, minute = 0) => Date.UTC(2090, 10, 7, hour, minute)
const sessions: SessionTimes[] = [{ startsAt: at(18), startedAt: at(19), endedAt: null }]
const settings = { teamCount: 3, gameCount: 5, selectionMode: 'pick_ban' } as const

const round = (id: string, fields: Partial<RoundFacts> = {}): RoundFacts => ({ id, setAt: at(19), putBackAt: null, resultAt: null, ...fields })
const draw = (roundId: string, gameId: string, fields: Partial<DrawFacts> = {}): DrawFacts => ({ roundId, gameId, source: 'pool', outcome: 'set', ...fields })
const turn = (id: string, fields: Partial<TurnFacts> = {}): TurnFacts => ({ id, kind: 'pick', startedAt: at(20), endsAt: at(20, 1), parties: [1, 2, 3], pairing: null, outcome: 'revealed', settledAt: at(20, 1), ...fields })
const choice = (turnId: string, team: number, gameId: string, result: ChoiceFacts['result'] = 'picked', leftPoolAt: number | null = null): ChoiceFacts => ({ turnId, team, gameId, result, leftPoolAt })

/** A random source that answers these numbers in turn, and refuses one the draw could not use. */
function fixed(...answers: number[]) {
  const left = [...answers]
  return (n: number) => {
    const next = left.shift()
    if (next === undefined || next >= n) throw new Error(`no answer below ${n}`)
    return next
  }
}

describe('the Parties with a Player', () => {
  it('are the teams with a seated Player, ascending', () => {
    expect(seatedParties({ 3: 1, 1: 2 })).toEqual([1, 3])
    expect(seatedParties({})).toEqual([])
    expect(seatedParties({ 2: 0 })).toEqual([])
  })
})

describe('the waiting picks', () => {
  const pool = ['chess', 'halo', 'kart', 'uno']

  it('are the picked games that are in the Game pool and not taken, oldest reveal first, each with its Parties', () => {
    const turns = [turn('t2', { settledAt: at(21) }), turn('t1')]
    const choices = [choice('t2', 1, 'uno'), choice('t1', 2, 'kart'), choice('t1', 3, 'kart'), choice('t1', 1, 'halo', 'not_drawn')]
    expect(waitingPicks({ turns, choices, pool, draws: [], rounds: [] })).toEqual([
      { gameId: 'kart', by: [2, 3], at: at(20, 1) },
      { gameId: 'uno', by: [1], at: at(21) },
    ])
  })

  it('leave out a game that is played, and take it back when its Round was put back', () => {
    const turns = [turn('t1')]
    const choices = [choice('t1', 1, 'kart')]
    const draws = [draw('a', 'kart')]
    expect(waitingPicks({ turns, choices, pool, draws, rounds: [round('a')] })).toEqual([])
    expect(waitingPicks({ turns, choices, pool, draws, rounds: [round('a', { putBackAt: at(21) })] })).toEqual([{ gameId: 'kart', by: [1], at: at(20, 1) }])
  })

  it('leave out a game that left the Game pool, a ban and a choice of a turn not revealed', () => {
    const turns = [turn('t1'), turn('t2', { kind: 'ban' }), turn('t3', { outcome: null, settledAt: null })]
    const choices = [choice('t1', 1, 'gone'), choice('t2', 1, 'halo', 'banned'), choice('t3', 2, 'uno', null)]
    expect(waitingPicks({ turns, choices, pool, draws: [], rounds: [] })).toEqual([])
  })
})

describe('a waiting pick under a Pairing plan (#693)', () => {
  const kart = [choice('t1', 2, 'kart')]
  const turns = [turn('t1', { pairing: 3, parties: [2, 3] })]
  /** Five Parties on their own numbers as Seeds: Pairing 3 is 2 against 3, and Pairing 2 waits for the winner of Pairing 1. */
  const plan = (played: Record<number, number | null>, respinRoundId: string | null = null) => ({
    respinRoundId,
    pairings: bracketPairings({ teamCount: 5, thirdPlace: false, seeding: [1, 2, 3, 4, 5], walkovers: [], rounds: Object.entries(played).map(([pairing, winner]) => ({ id: `r${pairing}`, pairing: Number(pairing), putBackAt: null, winner })) }),
  })
  const waits = (now: ReturnType<typeof plan>, of = turns) => waitingPicks({ turns: of, choices: kart, pool: ['kart'], draws: [], rounds: [], plan: now })

  it('waits for the Pairing of its turn, until that has a game', () => {
    expect(waits(plan({ 1: 5 }))).toEqual([{ gameId: 'kart', by: [2], at: at(20, 1), pairing: 3 }])
    expect(waits(plan({ 3: null }))).toEqual([])
    expect(waits(plan({ 3: null }, 'r3'))).toHaveLength(1)
    expect(waits(plan({ 3: 2 }))).toEqual([])
  })

  it('waits no more once one of the turn\'s Parties is not in the Pairing', () => {
    const semi = [turn('t1', { pairing: 2, parties: [1, 5] })]
    expect(waits(plan({ 1: 5 }), semi)).toHaveLength(1)
    expect(waits(plan({ 1: 4 }), semi)).toEqual([])
    expect(waits(plan({}), semi)).toEqual([])
  })
})

describe('a waiting pick whose game left the Game pool', () => {
  const turns = [turn('t1'), turn('t2', { settledAt: at(22) })]

  it('is gone for good: back in the pool, the game is open and takes no place', () => {
    const choices = [choice('t1', 1, 'kart', 'picked', at(21)), choice('t1', 2, 'halo')]
    const waiting = waitingPicks({ turns, choices, pool: ['halo', 'kart', 'uno'], draws: [], rounds: [] })

    expect(waiting).toEqual([{ gameId: 'halo', by: [2], at: at(20, 1) }])
    expect(openGames({ pool: ['halo', 'kart', 'uno'], draws: [], rounds: [], waiting })).toEqual(['kart', 'uno'])
    expect(freePlaces({ gameCount: 5, roundsStarted: 0, waiting: waiting.length })).toBe(4)
  })

  it('waits again only by a new pick, which names its own Parties', () => {
    const choices = [choice('t1', 1, 'kart', 'picked', at(21)), choice('t2', 3, 'kart')]

    expect(waitingPicks({ turns, choices, pool: ['kart'], draws: [], rounds: [] })).toEqual([{ gameId: 'kart', by: [3], at: at(22) }])
  })
})

describe('the open games', () => {
  it('are the pool\'s games that are neither waiting nor taken, in the pool\'s order', () => {
    const waiting = [{ gameId: 'kart', by: [1], at: at(20) }]
    expect(openGames({ pool: ['chess', 'halo', 'kart', 'uno'], draws: [draw('a', 'halo')], rounds: [round('a')], waiting })).toEqual(['chess', 'uno'])
  })
})

describe('the places', () => {
  it('are the Game count less the Rounds started and the waiting picks', () => {
    expect(freePlaces({ gameCount: 5, roundsStarted: 2, waiting: 1 })).toBe(2)
    expect(freePlaces({ gameCount: 5, roundsStarted: 0, waiting: 0 })).toBe(5)
  })

  it('are never below 0: a lowered Game count leaves more picks waiting than it has room for', () => {
    expect(freePlaces({ gameCount: 3, roundsStarted: 2, waiting: 4 })).toBe(0)
  })
})

describe('the game that decides a Tie', () => {
  it('is pending from „Letztes Spiel“ until a Round has its Result after it, also after a put-back', () => {
    expect(tieGamePending(null, [])).toBe(false)
    expect(tieGamePending(at(22), [round('a', { resultAt: at(21) })])).toBe(true)
    expect(tieGamePending(at(22), [round('a', { resultAt: at(21) }), round('b', { putBackAt: at(23) })])).toBe(true)
    expect(tieGamePending(at(22), [round('a', { resultAt: at(21) }), round('b', { setAt: at(22), resultAt: at(23) })])).toBe(false)
  })

  it('is not ended by the Result of a Round set before it, even in the same instant (#1070)', () => {
    expect(tieGamePending(at(22), [round('a', { setAt: at(21), resultAt: at(22) })])).toBe(true)
    expect(tieGamePending(at(22), [round('a', { setAt: at(21), resultAt: at(22) }), round('b', { setAt: at(22), resultAt: at(24) })])).toBe(false)
  })
})

describe('what a turn needs', () => {
  function input(fields: Partial<TurnStartInput> = {}): TurnStartInput {
    return { kind: 'pick', isHost: true, settings, sessions, seats: { 1: 1, 2: 1, 3: 1 }, running: false, tieGame: false, open: 4, places: 2, ...fields }
  }

  it('starts for the Host of a Pick & Ban Event with a Running Session, a Party with a Player, a free place and an open game', () => {
    expect(turnStartRejection(input())).toBeNull()
  })

  it('is refused in the order of its reasons', () => {
    expect(turnStartRejection(input({ isHost: false, sessions: [] }))).toBe('not_host')
    expect(turnStartRejection(input({ sessions: [], settings: null }))).toBe('no_running_session')
    expect(turnStartRejection(input({ settings: null }))).toBe('not_set_up')
    expect(turnStartRejection(input({ settings: { ...settings, selectionMode: 'lucky_wheel' }, running: true }))).toBe('no_pick_ban')
    expect(turnStartRejection(input({ running: true, tieGame: true }))).toBe('turn_running')
    expect(turnStartRejection(input({ tieGame: true, seats: {} }))).toBe('tie_game_pending')
    expect(turnStartRejection(input({ seats: {}, places: 0 }))).toBe('no_party_playing')
    expect(turnStartRejection(input({ places: 0, open: 0 }))).toBe('places_full')
    expect(turnStartRejection(input({ open: 0 }))).toBe('no_open_game')
  })

  it('needs one open game for a pick turn', () => {
    expect(turnStartRejection(input({ open: 1 }))).toBeNull()
  })

  it('needs one more open game than Parties with a Player for a ban turn', () => {
    expect(turnStartRejection(input({ kind: 'ban', open: 3 }))).toBe('too_few_open_games')
    expect(turnStartRejection(input({ kind: 'ban', open: 4 }))).toBeNull()
    // An empty Team does not count: two Parties need three open games.
    expect(turnStartRejection(input({ kind: 'ban', open: 3, seats: { 1: 1, 3: 2 } }))).toBeNull()
  })

  it('is for the next Pairing under a Pairing plan, whose two Parties alone count (#693)', () => {
    const next = { number: 2, parties: [1, 3] as [number, number] }
    expect(turnStartRejection(input({ next }))).toBeNull()
    expect(turnStartRejection(input({ next, seats: { 2: 1 } }))).toBe('no_party_playing')
    // Two Parties ban, so three open games are enough, whoever else is seated.
    expect(turnStartRejection(input({ kind: 'ban', open: 3, next }))).toBeNull()
    expect(turnStartRejection(input({ next: 'pairing_waits', places: 0 }))).toBe('pairing_waits')
    expect(turnStartRejection(input({ next: 'game_count_reached', places: 0 }))).toBe('places_full')
    expect(turnStartRejection(input({ next: 'pairing_waits', running: true }))).toBe('turn_running')
    // One pick waits at a time: the Pairings after it still get their turns, so the places are not full.
    expect(turnStartRejection(input({ next, places: 0 }))).toBe('pick_waits')
    expect(turnStartRejection(input({ kind: 'ban', open: 9, next, places: 0 }))).toBe('pick_waits')
  })

  it('needs a free place for a ban turn too', () => {
    expect(turnStartRejection(input({ kind: 'ban', places: 0, open: 9 }))).toBe('places_full')
  })
})

describe('a Party\'s choice', () => {
  const running = turn('t1', { outcome: null, settledAt: null })
  function input(fields: Partial<ChoiceInput> = {}): ChoiceInput {
    return { running, turnId: 't1', team: 2, chosen: [1], gameId: 'halo', open: ['halo', 'kart'], now: at(20) + 30_000, ...fields }
  }

  it('is taken from a Player of a counted Party that has not chosen, for an open game of the running turn', () => {
    expect(choiceRejection(input())).toBeNull()
  })

  it('is refused for the Stands and a Host outside the Parties', () => {
    expect(choiceRejection(input({ team: null }))).toBe('not_a_player')
  })

  it('is refused for an earlier turn, for no turn and from the turn\'s end on', () => {
    expect(choiceRejection(input({ turnId: 't0' }))).toBe('turn_over')
    expect(choiceRejection(input({ running: undefined }))).toBe('turn_over')
    expect(choiceRejection(input({ now: at(20, 1) }))).toBe('turn_over')
    expect(choiceRejection(input({ now: at(20, 1) - 1 }))).toBeNull()
  })

  it('is refused for a Party that got its first Player while the turn ran', () => {
    expect(choiceRejection(input({ running: { ...running, parties: [1, 3] } }))).toBe('party_not_counted')
  })

  it('is refused a second time in a Party, before the game is looked at', () => {
    expect(choiceRejection(input({ chosen: [1, 2], gameId: 'gone' }))).toBe('choice_already_made')
  })

  it('is refused for a game that is not open', () => {
    expect(choiceRejection(input({ gameId: 'uno' }))).toBe('game_not_open')
  })
})

describe('the early end', () => {
  const running = turn('t1', { outcome: null, settledAt: null })

  it('comes when every counted Party has chosen', () => {
    expect(turnComplete(running, [1, 2], [1, 2, 3])).toBe(false)
    expect(turnComplete(running, [1, 2, 3], [1, 2, 3])).toBe(true)
  })

  it('does not wait for a Team or Slot that lost its last Player', () => {
    expect(turnComplete(running, [1, 3], [1, 3])).toBe(true)
    expect(turnComplete(running, [], [])).toBe(true)
  })

  it('does not wait for a Party that got its first Player while the turn ran', () => {
    expect(turnComplete({ ...running, parties: [1, 2] }, [1, 2], [1, 2, 3])).toBe(true)
  })
})

describe('the running turn', () => {
  it('is the one without an outcome', () => {
    const open = turn('t2', { outcome: null, settledAt: null })
    expect(runningTurn([turn('t1'), open])).toBe(open)
    expect(runningTurn([turn('t1', { outcome: 'cancelled' })])).toBeUndefined()
  })
})

describe('the reveal', () => {
  const none = fixed()
  const pick = (team: number, gameId: string) => ({ team, gameId })

  it('bans every chosen game, one chosen twice once', () => {
    const reveal = revealChoices({ kind: 'ban', choices: [pick(1, 'halo'), pick(2, 'halo'), pick(3, 'kart')], open: ['halo', 'kart', 'uno'], places: 0 }, none)
    expect(reveal).toEqual({ results: [{ team: 1, result: 'banned' }, { team: 2, result: 'banned' }, { team: 3, result: 'banned' }], places: null, drawn: null })
  })

  it('counts a chosen game that is no longer open as no choice', () => {
    const reveal = revealChoices({ kind: 'ban', choices: [pick(1, 'gone'), pick(2, 'kart')], open: ['kart', 'uno'], places: 3 }, none)
    expect(reveal.results).toEqual([{ team: 1, result: 'void' }, { team: 2, result: 'banned' }])
  })

  it('takes every pick without a draw while the places cover the different games', () => {
    const reveal = revealChoices({ kind: 'pick', choices: [pick(1, 'halo'), pick(2, 'halo'), pick(3, 'kart')], open: ['halo', 'kart', 'uno'], places: 2 }, none)
    expect(reveal).toEqual({ results: [{ team: 1, result: 'picked' }, { team: 2, result: 'picked' }, { team: 3, result: 'picked' }], places: 2, drawn: null })
  })

  it('lists the games a draw is made from once each, by the first Party that picked them', () => {
    expect(drawCandidates([pick(3, 'kart'), pick(1, 'halo'), pick(2, 'kart')])).toEqual(['halo', 'kart'])
  })

  it('draws one place from more different picks, and leaves the others open', () => {
    const choices = [pick(1, 'halo'), pick(2, 'kart'), pick(3, 'uno')]
    const reveal = revealChoices({ kind: 'pick', choices, open: ['halo', 'kart', 'uno'], places: 1 }, fixed(1))
    expect(reveal).toEqual({ results: [{ team: 1, result: 'not_drawn' }, { team: 2, result: 'picked' }, { team: 3, result: 'not_drawn' }], places: 1, drawn: ['kart'] })
  })

  it('draws several places one by one, each from the games still in the wheel', () => {
    const choices = [pick(1, 'halo'), pick(2, 'kart'), pick(3, 'uno'), pick(4, 'uno'), pick(5, 'chess')]
    // The wheel holds halo, kart, uno, chess: index 2 is uno, then index 2 of halo, kart, chess is chess.
    const reveal = revealChoices({ kind: 'pick', choices, open: ['chess', 'halo', 'kart', 'uno'], places: 2 }, fixed(2, 2))
    expect(reveal.drawn).toEqual(['uno', 'chess'])
    expect(reveal.results).toEqual([
      { team: 1, result: 'not_drawn' },
      { team: 2, result: 'not_drawn' },
      { team: 3, result: 'picked' },
      { team: 4, result: 'picked' },
      { team: 5, result: 'picked' },
    ])
  })

  it('draws nothing without a place: every pick stays open', () => {
    const reveal = revealChoices({ kind: 'pick', choices: [pick(1, 'halo'), pick(2, 'kart')], open: ['halo', 'kart'], places: 0 }, none)
    expect(reveal).toEqual({ results: [{ team: 1, result: 'not_drawn' }, { team: 2, result: 'not_drawn' }], places: 0, drawn: [] })
  })

  it('gives every game the same chance: each answer of the random source takes another game', () => {
    const choices = [pick(1, 'halo'), pick(2, 'kart'), pick(3, 'uno')]
    const drawn = [0, 1, 2].map(answer => revealChoices({ kind: 'pick', choices, open: ['halo', 'kart', 'uno'], places: 1 }, fixed(answer)).drawn)
    expect(drawn).toEqual([['halo'], ['kart'], ['uno']])
  })

  it('reveals nothing for a turn nobody chose in', () => {
    expect(revealChoices({ kind: 'pick', choices: [], open: ['halo'], places: 2 }, none)).toEqual({ results: [], places: 2, drawn: null })
  })
})

// Playing the picks (#1070, spec #1066 § Playing).
describe('„Herausnehmen“', () => {
  const waiting = [{ gameId: 'kart' }, { gameId: 'uno' }]
  const base = { isHost: true, settings, running: false, waiting, gameId: 'kart' }

  it('takes a waiting pick out for the Host while no turn runs', () => {
    expect(takeOutRejection(base)).toBeNull()
  })

  it('is refused in its order: the Host, a set-up Event of the mode, no running turn, a game that waits', () => {
    expect(takeOutRejection({ ...base, isHost: false, settings: null })).toBe('not_host')
    expect(takeOutRejection({ ...base, settings: null })).toBe('not_set_up')
    expect(takeOutRejection({ ...base, settings: { selectionMode: 'admin_pick' } })).toBe('no_pick_ban')
    expect(takeOutRejection({ ...base, running: true, gameId: 'chess' })).toBe('turn_running')
    expect(takeOutRejection({ ...base, gameId: 'chess' })).toBe('not_waiting')
  })
})

describe('the Glücksrad of „Letztes Spiel“', () => {
  it('spins only while the game that decides a Tie is still to be played, after the reasons of the set, with a game left', () => {
    expect(lastGameSpinRejection({ set: null, tieGame: true, left: 3 })).toBeNull()
    expect(lastGameSpinRejection({ set: 'game_count_reached', tieGame: true, left: 3 })).toBe('game_count_reached')
    expect(lastGameSpinRejection({ set: 'turn_running', tieGame: false, left: 3 })).toBe('turn_running')
    expect(lastGameSpinRejection({ set: null, tieGame: false, left: 3 })).toBe('no_wheel')
    expect(lastGameSpinRejection({ set: null, tieGame: true, left: 0 })).toBe('pool_empty')
  })
})

describe('the live pool warning in Pick & Ban', () => {
  it('warns when the open games no longer cover the free places, and not while they do, exactly enough included', () => {
    expect(pickBanPoolWarning({ open: 2, places: 3 })).toEqual({ needed: 3, have: 2, pickBan: true })
    expect(pickBanPoolWarning({ open: 3, places: 3 })).toBeNull()
    expect(pickBanPoolWarning({ open: 5, places: 3 })).toBeNull()
    expect(pickBanPoolWarning({ open: 0, places: 0 })).toBeNull()
  })
})
