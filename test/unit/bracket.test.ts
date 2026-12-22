import { describe, expect, it } from 'vitest'
import { bracketGames, bracketPairings, bracketShape, standingsAndEndOfBracket, type BracketFacts } from '../../shared/bracket'
import { nextPairing, partiesLeft, partiesOf, type Pairing } from '../../shared/pairing-plan'

// The Tournament bracket (#693, GLOSSARY: Tournament bracket; the rules in docs/design_handoff_compies/31-turnierbaum-und-liga.md): the Pairings
// of 3 to 8 Parties with their Byes, who plays them once the seeding, the Results and the Walkovers are known, the Standings and the end.

/** A side as a short text: the Seed that starts there, or where its Party comes from. */
const side = ({ seed, from }: { seed: number | null, from: { pairing: number, as: string } | null }) => (from ? `${from.as} ${from.pairing}` : `seed ${seed}`)
const shapeOf = (parties: number, thirdPlace = false) => bracketShape(parties, thirdPlace).map(({ number, stage, sides }) => `${number} ${stage}: ${side(sides[0])} – ${side(sides[1])}`)

describe('the shape of a bracket', () => {
  it('gives the first Seed of three Parties a Bye into the final', () => {
    expect(shapeOf(3)).toEqual(['1 semi: seed 2 – seed 3', '2 final: seed 1 – winner 1'])
  })

  it('starts four Parties in the semi-finals, 1 with 4 and 2 with 3', () => {
    expect(shapeOf(4)).toEqual(['1 semi: seed 1 – seed 4', '2 semi: seed 2 – seed 3', '3 final: winner 1 – winner 2'])
  })

  it('gives five Parties one quarter-final and three Byes', () => {
    expect(shapeOf(5)).toEqual(['1 quarter: seed 4 – seed 5', '2 semi: seed 1 – winner 1', '3 semi: seed 2 – seed 3', '4 final: winner 2 – winner 3'])
  })

  it('gives six Parties two quarter-finals and two Byes', () => {
    expect(shapeOf(6)).toEqual(['1 quarter: seed 4 – seed 5', '2 quarter: seed 3 – seed 6', '3 semi: seed 1 – winner 1', '4 semi: seed 2 – winner 2', '5 final: winner 3 – winner 4'])
  })

  it('gives seven Parties three quarter-finals and one Bye', () => {
    expect(shapeOf(7)).toEqual(['1 quarter: seed 4 – seed 5', '2 quarter: seed 2 – seed 7', '3 quarter: seed 3 – seed 6', '4 semi: seed 1 – winner 1', '5 semi: winner 2 – winner 3', '6 final: winner 4 – winner 5'])
  })

  it('fills the quarter-finals with eight Parties, Seeds 1 and 2 on two sides of the tree', () => {
    expect(shapeOf(8)).toEqual([
      '1 quarter: seed 1 – seed 8', '2 quarter: seed 4 – seed 5', '3 quarter: seed 2 – seed 7', '4 quarter: seed 3 – seed 6',
      '5 semi: winner 1 – winner 2', '6 semi: winner 3 – winner 4', '7 final: winner 5 – winner 6',
    ])
  })

  it('plays the match for third place before the final, between the losers of the semi-finals', () => {
    expect(shapeOf(4, true).slice(2)).toEqual(['3 third: loser 1 – loser 2', '4 final: winner 1 – winner 2'])
    expect(shapeOf(8, true).slice(6)).toEqual(['7 third: loser 5 – loser 6', '8 final: winner 5 – winner 6'])
  })

  it('counts one Round per Pairing, one more with the match for third place', () => {
    expect([3, 4, 5, 6, 7, 8].map(parties => bracketGames(parties, false))).toEqual([2, 3, 4, 5, 6, 7])
    expect([4, 5, 6, 7, 8].map(parties => bracketGames(parties, true))).toEqual([4, 5, 6, 7, 8])
  })
})

/**
 * A bracket in play: `seeding` are the team positions by Seed, `won` maps a Pairing's number to the winner of its Result, `open` are the Pairings
 * whose Round has no Result yet, `walkovers` the ones decided without a Round. The Round of Pairing n has the id `r<n>`.
 */
function play({ teamCount, thirdPlace = false, seeding = Array.from({ length: teamCount }, (_, index) => index + 1), won = {}, open = [], walkovers = {}, putBack = [] }: {
  teamCount: number
  thirdPlace?: boolean
  seeding?: number[] | null
  won?: Record<number, number>
  open?: number[]
  walkovers?: Record<number, number>
  putBack?: number[]
}): Pairing[] {
  const at = '2026-12-04T20:00:00.000Z'
  const facts: BracketFacts = {
    teamCount,
    thirdPlace,
    seeding,
    walkovers: Object.entries(walkovers).map(([pairing, winner]) => ({ pairing: Number(pairing), winner })),
    rounds: [
      ...Object.entries(won).map(([pairing, winner]) => ({ id: `r${pairing}`, pairing: Number(pairing), putBackAt: null, winner })),
      ...open.map(pairing => ({ id: `r${pairing}`, pairing, putBackAt: null, winner: null })),
      ...putBack.map(pairing => ({ id: `gone${pairing}`, pairing, putBackAt: at, winner: null })),
    ],
  }
  return bracketPairings(facts)
}
const teams = (pairings: Pairing[]) => pairings.map(pairing => pairing.sides.map(({ team }) => team))

describe('the Parties of a bracket', () => {
  it('has empty places until the seeding is drawn', () => {
    expect(teams(play({ teamCount: 5, seeding: null }))).toEqual([[null, null], [null, null], [null, null], [null, null]])
  })

  it('puts the drawn Parties on their Seeds', () => {
    const pairings = play({ teamCount: 5, seeding: [3, 5, 1, 2, 4] })
    expect(teams(pairings)).toEqual([[2, 4], [3, null], [5, 1], [null, null]])
    expect(pairings[0]!.sides.map(({ seed }) => seed)).toEqual([4, 5])
  })

  it('moves the winner on and the loser of a semi-final to the match for third place', () => {
    const pairings = play({ teamCount: 4, thirdPlace: true, won: { 1: 4, 2: 2 } })
    expect(teams(pairings)).toEqual([[1, 4], [2, 3], [1, 3], [4, 2]])
    expect(pairings[3]!.sides.map(({ seed }) => seed)).toEqual([4, 2])
    expect(pairings.map(({ winner }) => winner)).toEqual([4, 2, null, null])
  })

  it('decides a Pairing by a Walkover as by a Result, without a Round', () => {
    const pairings = play({ teamCount: 4, won: { 1: 1 }, walkovers: { 2: 3 } })
    expect(pairings[1]).toMatchObject({ winner: 3, walkover: true, roundId: null })
    expect(teams(pairings)[2]).toEqual([1, 3])
  })

  it('names the Round that stands and forgets one that was put back', () => {
    const pairings = play({ teamCount: 4, open: [1], putBack: [2] })
    expect(pairings.map(({ roundId }) => roundId)).toEqual(['r1', null, null])
  })
})

describe('the next Pairing', () => {
  it('is the first one that has no Round and whose Parties are known', () => {
    expect(nextPairing(play({ teamCount: 5 }))).toEqual({ number: 1, parties: [4, 5] })
    // The quarter-final is still played: the second semi-final needs nobody from it, the first one does.
    expect(nextPairing(play({ teamCount: 5, open: [1] }))).toEqual({ number: 3, parties: [2, 3] })
    expect(nextPairing(play({ teamCount: 5, won: { 1: 5 }, open: [3] }))).toEqual({ number: 2, parties: [1, 5] })
  })

  it('waits while the Pairings left need a Result', () => {
    expect(nextPairing(play({ teamCount: 5, open: [1, 3] }))).toBe('pairing_waits')
    expect(nextPairing(play({ teamCount: 5, seeding: null }))).toBe('pairing_waits')
  })

  it('is none once every Pairing has its Round or its Walkover', () => {
    expect(nextPairing(play({ teamCount: 3, won: { 1: 2 }, open: [2] }))).toBe('game_count_reached')
    expect(nextPairing(play({ teamCount: 3, won: { 1: 2 }, walkovers: { 2: 1 } }))).toBe('game_count_reached')
  })

  it('stays the Pairing whose Round waits for a respin', () => {
    expect(nextPairing(play({ teamCount: 8, open: [1, 2] }), 'r1')).toEqual({ number: 1, parties: [1, 8] })
  })

  it('stays the Pairing a turn or a waiting pick is for, while it can be played', () => {
    const pairings = play({ teamCount: 5, won: { 1: 5 } })
    expect(nextPairing(pairings, null, 3)).toEqual({ number: 3, parties: [2, 3] })
    expect(nextPairing(pairings, null, 4)).toEqual({ number: 2, parties: [1, 5] })
    expect(nextPairing(play({ teamCount: 5, won: { 1: 5 }, open: [2, 3] }), 'r2', 3)).toEqual({ number: 2, parties: [1, 5] })
  })

  it('comes again after its Round was put back', () => {
    expect(nextPairing(play({ teamCount: 4, putBack: [1] }))).toEqual({ number: 1, parties: [1, 4] })
  })
})

describe('the Parties still in', () => {
  it('are those with a Pairing to play, the losers of the semi-finals only while third place is open', () => {
    expect(partiesLeft(play({ teamCount: 5 }))).toEqual([1, 2, 3, 4, 5])
    expect(partiesLeft(play({ teamCount: 5, won: { 1: 5 } }))).toEqual([1, 2, 3, 5])
    expect(partiesLeft(play({ teamCount: 4, won: { 1: 1, 2: 2 } }))).toEqual([1, 2])
    expect(partiesLeft(play({ teamCount: 4, thirdPlace: true, won: { 1: 1, 2: 2 } }))).toEqual([1, 2, 3, 4])
    expect(partiesLeft(play({ teamCount: 3, won: { 1: 2, 2: 1 } }))).toEqual([])
  })

  it('gives the two Parties of a Pairing, or none while one is missing', () => {
    const pairings = play({ teamCount: 5 })
    expect(partiesOf(pairings[0]!)).toEqual([4, 5])
    expect(partiesOf(pairings[1]!)).toBeNull()
  })
})

const ranks = (pairings: Pairing[], teamCount: number) => standingsAndEndOfBracket(pairings, teamCount).standings.map(({ team, rank, points }) => `${rank}. team ${team} (${points})`)

describe('the Standings of a bracket', () => {
  it('shares the first rank among everybody before the first Result', () => {
    expect(ranks(play({ teamCount: 3 }), 3)).toEqual(['1. team 1 (0)', '1. team 2 (0)', '1. team 3 (0)'])
  })

  it('gives a Party its rank once it is out, and leaves the first rank to those still in', () => {
    expect(ranks(play({ teamCount: 8, won: { 1: 1, 2: 5 } }), 8)).toEqual([
      '1. team 1 (1)', '1. team 2 (0)', '1. team 3 (0)', '1. team 5 (1)', '1. team 6 (0)', '1. team 7 (0)', '5. team 4 (0)', '5. team 8 (0)',
    ])
  })

  it('ends with the winner of the final, its loser, and both losers of the semi-finals on third', () => {
    expect(ranks(play({ teamCount: 5, won: { 1: 5, 2: 1, 3: 3, 4: 3 } }), 5)).toEqual(['1. team 3 (2)', '2. team 1 (1)', '3. team 2 (0)', '3. team 5 (1)', '5. team 4 (0)'])
  })

  it('ranks the match for third place third and fourth', () => {
    expect(ranks(play({ teamCount: 4, thirdPlace: true, won: { 1: 1, 2: 2, 3: 3, 4: 2 } }), 4)).toEqual(['1. team 2 (2)', '2. team 1 (1)', '3. team 3 (1)', '4. team 4 (0)'])
  })

  it('shares third while the match for third place is open, also when the final is already over', () => {
    expect(ranks(play({ teamCount: 4, thirdPlace: true, won: { 1: 1, 2: 2 }, open: [3] }), 4)).toEqual(['1. team 1 (1)', '1. team 2 (1)', '3. team 3 (0)', '3. team 4 (0)'])
    expect(ranks(play({ teamCount: 4, thirdPlace: true, won: { 1: 1, 2: 2, 4: 1 }, open: [3] }), 4)).toEqual(['1. team 1 (2)', '2. team 2 (1)', '3. team 3 (0)', '3. team 4 (0)'])
  })

  it('makes the loser of the only semi-final of three Parties third', () => {
    expect(ranks(play({ teamCount: 3, won: { 1: 3, 2: 3 } }), 3)).toEqual(['1. team 3 (2)', '2. team 1 (0)', '3. team 2 (0)'])
  })

  it('counts a Walkover for the rank and not as a game won', () => {
    expect(ranks(play({ teamCount: 3, won: { 1: 3 }, walkovers: { 2: 3 } }), 3)).toEqual(['1. team 3 (1)', '2. team 1 (0)', '3. team 2 (0)'])
  })
})

describe('the end of a bracket', () => {
  const end = (pairings: Pairing[]) => standingsAndEndOfBracket(pairings, 4).end

  it('is complete when every Pairing has a winner, and never a Tie', () => {
    expect(end(play({ teamCount: 4, won: { 1: 1, 2: 2 } }))).toEqual({ played: 2, gameCount: 3, complete: false, tie: null, decided: false })
    expect(end(play({ teamCount: 4, won: { 1: 1, 2: 2, 3: 2 } }))).toEqual({ played: 3, gameCount: 3, complete: true, tie: null, decided: true })
  })

  it('counts no game for a Walkover', () => {
    expect(end(play({ teamCount: 4, won: { 1: 1 }, walkovers: { 2: 2 } }))).toEqual({ played: 1, gameCount: 2, complete: false, tie: null, decided: false })
    expect(end(play({ teamCount: 4, won: { 1: 1, 3: 1 }, walkovers: { 2: 2 } }))).toEqual({ played: 2, gameCount: 2, complete: true, tie: null, decided: true })
  })

  it('is decided by the final while the match for third place is left', () => {
    expect(end(play({ teamCount: 4, thirdPlace: true, won: { 1: 1, 2: 2, 4: 2 } }))).toEqual({ played: 3, gameCount: 4, complete: false, tie: null, decided: true })
  })
})
