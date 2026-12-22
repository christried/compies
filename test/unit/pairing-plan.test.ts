import { describe, expect, it } from 'vitest'
import { bracketPairings } from '../../shared/bracket'
import { pairingResultValid, pairingState, walkoverRejection, winnerFixed, type Pairing, type WalkoverInput } from '../../shared/pairing-plan'

// What every Pairing plan shares (#693, ADR 0022): the Result of a Pairing, when its winner stays, and why a Walkover is refused.

/** Five Parties on their own numbers as Seeds: 1 quarter-final 4–5, semi-finals 2 (1 – winner) and 3 (2–3), 4 the final. */
function five(rounds: Record<number, number | null>, walkovers: Record<number, number> = {}): Pairing[] {
  return bracketPairings({
    teamCount: 5,
    thirdPlace: false,
    seeding: [1, 2, 3, 4, 5],
    walkovers: Object.entries(walkovers).map(([pairing, winner]) => ({ pairing: Number(pairing), winner })),
    rounds: Object.entries(rounds).map(([pairing, winner]) => ({ id: `r${pairing}`, pairing: Number(pairing), putBackAt: null, winner })),
  })
}

describe('pairingState', () => {
  it('says what a Pairing waits for', () => {
    expect(five({ 3: null }).map(pairingState)).toEqual(['ready', 'waiting', 'running', 'waiting'])
    expect(five({ 1: 4 }, { 3: 2 }).map(pairingState)).toEqual(['decided', 'ready', 'decided', 'waiting'])
  })
})

describe('pairingResultValid', () => {
  it('takes the two Parties on Place 1 and 2, in any order', () => {
    expect(pairingResultValid([{ team: 5, place: 1 }, { team: 4, place: 2 }], [4, 5])).toBe(true)
    expect(pairingResultValid([{ team: 5, place: 2 }, { team: 4, place: 1 }], [4, 5])).toBe(true)
  })

  it('refuses a Shared place, a stranger, a third Party and a missing one', () => {
    expect(pairingResultValid([{ team: 4, place: 1 }, { team: 5, place: 1 }], [4, 5])).toBe(false)
    expect(pairingResultValid([{ team: 4, place: 1 }, { team: 3, place: 2 }], [4, 5])).toBe(false)
    expect(pairingResultValid([{ team: 4, place: 1 }, { team: 5, place: 2 }, { team: 3, place: 3 }], [4, 5])).toBe(false)
    expect(pairingResultValid([{ team: 4, place: 1 }], [4, 5])).toBe(false)
    expect(pairingResultValid([{ team: 4, place: 1 }, { team: 4, place: 2 }], [4, 5])).toBe(false)
  })
})

describe('pairingResultValid in a League (#694)', () => {
  it('takes both Parties on Place 1 too, and nothing else on a Shared place', () => {
    expect(pairingResultValid([{ team: 4, place: 1 }, { team: 5, place: 1 }], [4, 5], true)).toBe(true)
    expect(pairingResultValid([{ team: 4, place: 1 }, { team: 5, place: 2 }], [4, 5], true)).toBe(true)
    expect(pairingResultValid([{ team: 4, place: 2 }, { team: 5, place: 2 }], [4, 5], true)).toBe(false)
    expect(pairingResultValid([{ team: 4, place: 1 }, { team: 3, place: 1 }], [4, 5], true)).toBe(false)
  })
})

describe('winnerFixed', () => {
  it('keeps the winner once the next Pairing has a Round or a Walkover, and not before', () => {
    expect(winnerFixed(five({ 1: 4, 3: 2 }), 1)).toBe(false)
    expect(winnerFixed(five({ 1: 4, 2: null }), 1)).toBe(true)
    expect(winnerFixed(five({ 1: 4 }, { 2: 1 }), 1)).toBe(true)
    // The final follows from the semi-finals alone.
    expect(winnerFixed(five({ 1: 4, 2: 1, 3: 2, 4: null }), 1)).toBe(true)
    expect(winnerFixed(five({ 1: 4, 2: 1, 3: 2 }), 2)).toBe(false)
  })

  it('does not count a next Pairing whose Round waits for a respin', () => {
    expect(winnerFixed(five({ 1: 4, 2: null }), 1, 'r2')).toBe(false)
    expect(winnerFixed(five({ 1: 4, 2: null }), 1, 'r3')).toBe(true)
  })
})

describe('walkoverRejection', () => {
  const ask = (pairings: Pairing[], number: number, winner: number | null, more: Partial<WalkoverInput> = {}) => walkoverRejection({ isHost: true, phase: 'running', pairings, number, winner, ...more })

  it('lets the Host decide a Pairing whose Parties are known and which has no Round', () => {
    expect(ask(five({}), 1, 5)).toBeNull()
    expect(ask(five({}), 3, 2)).toBeNull()
  })

  it('lets them change their mind until the next Pairing has begun', () => {
    expect(ask(five({}, { 1: 5 }), 1, 4)).toBeNull()
    expect(ask(five({}, { 1: 5 }), 1, null)).toBeNull()
    expect(ask(five({ 2: null }, { 1: 5 }), 1, 4)).toBe('pairing_begun')
    expect(ask(five({ 2: null }, { 1: 5 }), 1, null)).toBe('pairing_begun')
  })

  it('refuses in this order: not the Host, not running, no such Pairing, a Party missing, a stranger, a Round that stands', () => {
    expect(ask(five({}), 1, 5, { isHost: false, phase: 'finished' })).toBe('not_host')
    expect(ask([], 1, 5)).toBe('pairing_not_found')
    expect(ask(five({}), 5, 5)).toBe('pairing_not_found')
    expect(ask(five({}), 5, 5, { phase: 'finished' })).toBe('wrong_phase')
    expect(ask(five({}), 2, 1, { phase: 'finished' })).toBe('wrong_phase')
    expect(ask(five({}), 2, 1)).toBe('pairing_waits')
    expect(ask(five({}), 1, 3)).toBe('invalid_value')
    expect(ask(five({ 1: null }), 1, 4)).toBe('pairing_begun')
    expect(ask(five({ 1: 4 }), 1, 5)).toBe('pairing_begun')
  })

  it('takes a Round along that waits for a respin', () => {
    expect(ask(five({ 1: null }), 1, 4, { respinRoundId: 'r1' })).toBeNull()
    expect(ask(five({ 1: null, 3: null }), 1, 4, { respinRoundId: 'r3' })).toBe('pairing_begun')
  })
})
