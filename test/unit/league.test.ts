import { describe, expect, it } from 'vitest'
import { LEAGUE_POINTS_DEFAULT, leagueDaysOff, leagueGames, leaguePairings, leagueShape, leagueTable, standingsAndEndOfLeague, tieBreaksOf, trailingInPairing, type LeagueFacts } from '../../shared/league'
import { nextPairing, pairingState, partiesLeft, winnerFixed, type LeaguePoints, type Pairing } from '../../shared/pairing-plan'

// The League (#694, GLOSSARY: League, Matchday; the rules in docs/design_handoff_compies/31-turnierbaum-und-liga.md): the Matchdays of 3 to 8 Parties
// and who has the day off, the Pairings once the seeding, the Results and the Walkovers are known, the table with its order, and the end.

/** The Matchdays as short texts: the Seeds of each Pairing, and the Seed with the day off. */
const matchdaysOf = (parties: number) => Object.values(Object.groupBy(leagueShape(parties), pairing => pairing.matchday))
  .map(pairings => pairings!.map(({ seeds }) => seeds.join('–')).join(', '))

describe('the Matchdays of a League', () => {
  it('lays three to eight Parties out as a circle: Seed 1 stays, the others move on by one place', () => {
    expect(matchdaysOf(3)).toEqual(['2–3', '1–3', '1–2'])
    expect(matchdaysOf(4)).toEqual(['1–4, 2–3', '1–3, 2–4', '1–2, 3–4'])
    expect(matchdaysOf(5)).toEqual(['2–5, 3–4', '1–5, 2–3', '1–4, 3–5', '1–3, 2–4', '1–2, 4–5'])
    expect(matchdaysOf(6)).toEqual(['1–6, 2–5, 3–4', '1–5, 4–6, 2–3', '1–4, 3–5, 2–6', '1–3, 2–4, 5–6', '1–2, 3–6, 4–5'])
    expect(matchdaysOf(8)[0]).toBe('1–8, 2–7, 3–6, 4–5')
    expect(matchdaysOf(8)[1]).toBe('1–7, 6–8, 2–5, 3–4')
  })

  it('gives each Party of an odd number one day off, and none of an even number', () => {
    expect(leagueDaysOff(3)).toEqual([1, 2, 3])
    expect(leagueDaysOff(5)).toEqual([1, 4, 2, 5, 3])
    expect([...leagueDaysOff(7)].sort()).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect([4, 6, 8].map(leagueDaysOff)).toEqual([3, 5, 7].map(days => Array(days).fill(null)))
  })

  it.each([[3, 3, 3], [4, 3, 6], [5, 5, 10], [6, 5, 15], [7, 7, 21], [8, 7, 28]])('has %i Parties meet each other once, on %i Matchdays in %i Rounds, nobody twice a day', (parties, matchdays, games) => {
    const shape = leagueShape(parties)
    expect(leagueGames(parties)).toBe(games)
    expect(shape.map(({ number }) => number)).toEqual(Array.from({ length: games }, (_, index) => index + 1))
    expect(new Set(shape.map(({ seeds }) => seeds.join('–'))).size).toBe(games)
    expect(shape.every(({ seeds: [one, two] }) => one >= 1 && one < two && two <= parties)).toBe(true)
    // The Matchdays follow each other in the order of the numbers.
    expect(shape.map(({ matchday }) => matchday)).toEqual(shape.map(({ matchday }) => matchday).sort((a, b) => a - b))
    const days = Object.values(Object.groupBy(shape, ({ matchday }) => matchday)).map(day => day!.flatMap(({ seeds }) => seeds))
    expect(days).toHaveLength(matchdays)
    for (const [index, seeds] of days.entries()) {
      expect(new Set(seeds).size).toBe(seeds.length)
      if (parties % 2 === 1) expect(seeds).not.toContain(leagueDaysOff(parties)[index])
    }
  })
})

/**
 * A League in play on Parties whose number is their Seed: `results` names a Pairing by its two Parties, the lower first, with the winner or `level`;
 * `walkovers` the ones decided without a game, `open` those whose Round has no Result yet. The Round of Pairing n has the id `r<n>`.
 */
function play(teamCount: number, results: Record<string, number | 'level'> = {}, { walkovers = {}, open = [], seeding = Array.from({ length: teamCount }, (_, index) => index + 1) }: {
  walkovers?: Record<string, number>
  open?: string[]
  seeding?: number[] | null
} = {}): Pairing[] {
  const numberOf = (key: string) => leagueShape(teamCount).find(({ seeds }) => seeds.join('–') === key)!.number
  const facts: LeagueFacts = {
    teamCount,
    seeding,
    walkovers: Object.entries(walkovers).map(([key, winner]) => ({ pairing: numberOf(key), winner })),
    rounds: [
      ...Object.entries(results).map(([key, result]) => ({ id: `r${numberOf(key)}`, pairing: numberOf(key), putBackAt: null, winner: result === 'level' ? null : result, level: result === 'level' })),
      ...open.map(key => ({ id: `r${numberOf(key)}`, pairing: numberOf(key), putBackAt: null, winner: null, level: false })),
    ],
  }
  return leaguePairings(facts)
}

describe('the Pairings of a League', () => {
  it('have no Parties before the draw, and the drawn ones on their Seeds from then on', () => {
    expect(play(4, {}, { seeding: null }).flatMap(({ sides }) => sides.map(({ team, seed }) => [team, seed])).slice(0, 2)).toEqual([[null, 1], [null, 4]])
    const pairings = play(4, {}, { seeding: [3, 1, 4, 2] })
    expect(pairings.map(({ sides }) => sides.map(({ team }) => team))).toEqual([[3, 2], [1, 4], [3, 4], [1, 2], [3, 1], [4, 2]])
    expect(pairings.map(({ matchday, stage }) => [matchday, stage])).toEqual([[1, null], [1, null], [2, null], [2, null], [3, null], [3, null]])
  })

  it('are decided by a win, a level game or a Walkover', () => {
    const pairings = play(4, { '1–4': 4, '2–3': 'level' }, { walkovers: { '1–3': 3 }, open: ['2–4'] })
    expect(pairings.map(pairingState)).toEqual(['decided', 'decided', 'decided', 'running', 'ready', 'ready'])
    expect(pairings[0]).toMatchObject({ winner: 4, level: false, walkover: false, roundId: 'r1' })
    expect(pairings[1]).toMatchObject({ winner: null, level: true })
    expect(pairings[2]).toMatchObject({ winner: 3, level: false, walkover: true, roundId: null })
  })

  it('come one after the other, and none waits for another or keeps its winner', () => {
    const pairings = play(4, { '1–4': 4 }, { open: ['2–3'] })
    expect(nextPairing(pairings)).toEqual({ number: 3, parties: [1, 3] })
    expect(nextPairing(play(3, { '2–3': 'level' }, { open: ['1–3', '1–2'] }))).toBe('game_count_reached')
    expect(pairings.some(({ number }) => winnerFixed(pairings, number))).toBe(false)
  })

  it('leave out a Party that has met everybody', () => {
    expect(partiesLeft(play(3, { '1–3': 'level', '1–2': 1 }))).toEqual([2, 3])
    expect(partiesLeft(play(3, { '1–3': 'level', '1–2': 1, '2–3': 'level' }))).toEqual([])
  })
})

const POINTS = LEAGUE_POINTS_DEFAULT
const ranks = (pairings: Pairing[], teamCount: number, points: LeaguePoints = POINTS) => standingsAndEndOfLeague(pairings, teamCount, points).standings.map(({ team, rank, points: own }) => `${rank}. team ${team} (${own})`)

describe('the Standings of a League', () => {
  it('suggest 3, 1 and 0 points', () => {
    expect(LEAGUE_POINTS_DEFAULT).toEqual({ win: 3, level: 1, lost: 0 })
  })

  it('share the first rank among everybody before the first Result', () => {
    expect(ranks(play(3), 3)).toEqual(['1. team 1 (0)', '1. team 2 (0)', '1. team 3 (0)'])
  })

  it('count the plan\'s three numbers, those for a lost game too', () => {
    const pairings = play(3, { '1–2': 2, '1–3': 'level', '2–3': 2 })
    expect(ranks(pairings, 3)).toEqual(['1. team 2 (6)', '2. team 1 (1)', '2. team 3 (1)'])
    expect(ranks(pairings, 3, { win: 5, level: 3, lost: 1 })).toEqual(['1. team 2 (10)', '2. team 1 (4)', '2. team 3 (4)'])
  })

  it('put the winner of the direct meeting first when two are level on points', () => {
    // 1 and 3 have six points each, and 3 won against 1. 2 and 4 have three each, and 4 won against 2.
    const pairings = play(4, { '1–4': 1, '2–3': 2, '1–3': 3, '2–4': 4, '1–2': 1, '3–4': 3 })
    expect(ranks(pairings, 4)).toEqual(['1. team 3 (6)', '2. team 1 (6)', '3. team 4 (3)', '4. team 2 (3)'])
  })

  it('count the points among all that are level when they are more than two', () => {
    // 1, 2 and 3 have six points each. Among the three 1 won both games, 2 one and 3 none.
    const pairings = play(5, {
      '1–2': 1, '1–3': 1, '2–3': 2, '1–4': 4, '1–5': 5, '2–4': 2, '2–5': 5, '3–4': 3, '3–5': 3, '4–5': 'level',
    })
    expect(ranks(pairings, 5)).toEqual(['1. team 5 (7)', '2. team 1 (6)', '3. team 2 (6)', '4. team 3 (6)', '5. team 4 (4)'])
  })

  it('put the more games won first when the direct meeting is level too', () => {
    // 1 and 2 have four points each and were level against each other: 1 with a win and a level game, 2 with four level ones.
    const pairings = play(5, { '1–2': 'level', '1–3': 1, '1–4': 4, '1–5': 5, '2–3': 'level', '2–4': 'level', '2–5': 'level', '3–4': 4, '3–5': 5 })
    expect(ranks(pairings, 5)).toEqual(['1. team 4 (7)', '1. team 5 (7)', '3. team 1 (4)', '4. team 2 (4)', '5. team 3 (1)'])
  })

  it('share the rank among those still level, and draw no lots', () => {
    // Each beat one and lost to one.
    expect(ranks(play(3, { '1–2': 1, '2–3': 2, '1–3': 3 }), 3)).toEqual(['1. team 1 (3)', '1. team 2 (3)', '1. team 3 (3)'])
    expect(ranks(play(4, { '1–4': 1, '2–4': 2, '3–4': 3, '1–2': 'level', '2–3': 'level', '1–3': 'level' }), 4)).toEqual(['1. team 1 (5)', '1. team 2 (5)', '1. team 3 (5)', '4. team 4 (0)'])
  })

  it('count a Walkover as a win with its points, in the direct meeting and among the games won too', () => {
    expect(ranks(play(3, { '2–3': 2 }, { walkovers: { '1–3': 1, '1–2': 1 } }), 3)).toEqual(['1. team 1 (6)', '2. team 2 (3)', '3. team 3 (0)'])
    // 1 got its win against 3 without a game, 2 by playing: nothing sets them apart.
    expect(ranks(play(4, { '2–3': 2, '1–2': 'level' }, { walkovers: { '1–3': 1 } }), 4).slice(0, 2)).toEqual(['1. team 1 (4)', '1. team 2 (4)'])
  })

  it('give the table with won, level and lost games', () => {
    expect(leagueTable(play(3, { '2–3': 'level', '1–3': 3 }, { walkovers: { '1–2': 2 } }), 3, POINTS)).toEqual([
      { team: 2, rank: 1, points: 4, won: 1, level: 1, lost: 0 },
      { team: 3, rank: 1, points: 4, won: 1, level: 1, lost: 0 },
      { team: 1, rank: 3, points: 0, won: 0, level: 0, lost: 2 },
    ])
  })
})

describe('the Trailing Party of a Pairing', () => {
  it('is the one of the two that stands lower, whoever is last in the table', () => {
    const { standings } = standingsAndEndOfLeague(play(4, { '1–4': 1, '2–3': 2, '1–3': 1 }), 4, POINTS)
    expect(standings.map(({ team, rank }) => [team, rank])).toEqual([[1, 1], [2, 2], [3, 3], [4, 3]])
    expect(trailingInPairing(standings, [2, 4])).toEqual([4])
    expect(trailingInPairing(standings, [1, 2])).toEqual([2])
  })

  it('is nobody when the two share a rank, as before the first Result', () => {
    const { standings } = standingsAndEndOfLeague(play(4, { '1–4': 1, '2–3': 2, '1–3': 1 }), 4, POINTS)
    expect(trailingInPairing(standings, [3, 4])).toEqual([])
    expect(trailingInPairing(standingsAndEndOfLeague(play(4), 4, POINTS).standings, [1, 4])).toEqual([])
  })
})

describe('the end of a League', () => {
  const end = (pairings: Pairing[], teamCount: number, points: LeaguePoints = POINTS) => standingsAndEndOfLeague(pairings, teamCount, points).end

  it('is complete after the last Pairing, and counts no game for a Walkover', () => {
    expect(end(play(3, { '2–3': 2, '1–3': 1 }), 3)).toEqual({ played: 2, gameCount: 3, complete: false, tie: null, decided: false })
    expect(end(play(3, { '2–3': 2, '1–3': 1, '1–2': 1 }), 3)).toEqual({ played: 3, gameCount: 3, complete: true, tie: null, decided: true })
    expect(end(play(3, { '2–3': 2, '1–3': 1 }, { walkovers: { '1–2': 1 } }), 3)).toEqual({ played: 2, gameCount: 2, complete: true, tie: null, decided: true })
  })

  it('is a Tie when the first rank is shared then, and none before', () => {
    expect(end(play(3, { '1–2': 1, '2–3': 2, '1–3': 3 }), 3)).toEqual({ played: 3, gameCount: 3, complete: true, tie: [1, 2, 3], decided: false })
    expect(end(play(3, { '2–3': 'level' }), 3)).toMatchObject({ complete: false, tie: null })
    // Level on points with the direct meeting won is no Tie.
    expect(end(play(4, { '1–4': 1, '2–3': 2, '1–3': 3, '2–4': 4, '1–2': 1, '3–4': 3 }), 4)).toMatchObject({ complete: true, tie: null, decided: true })
  })

  it('is decided once nobody can reach the first Party\'s points any more', () => {
    // 1 has nine points and is done; 2 has three and one game left.
    expect(end(play(4, { '1–4': 1, '2–3': 2, '1–3': 1, '2–4': 4, '1–2': 1 }), 4)).toEqual({ played: 5, gameCount: 6, complete: false, tie: null, decided: true })
    // 1 has six points and one game left, 2 three and two.
    expect(end(play(4, { '1–4': 1, '2–3': 2, '1–3': 1 }), 4)).toMatchObject({ decided: false })
  })

  it('counts the points a lost game still brings the first Party', () => {
    // 1 has ten points and comes to twelve at least; 3 and 4 have seven, one of them can come to twelve, and both lost to 1.
    const pairings = play(4, { '1–3': 1, '1–4': 1, '2–3': 3, '2–4': 4 })
    expect(end(pairings, 4, { win: 5, level: 3, lost: 2 })).toMatchObject({ decided: true })
  })

  it('looks at the direct meeting of whoever can still draw level', () => {
    // 1 is done with six points. 2 or 3 can come to six, and both lost to 1.
    expect(end(play(4, { '1–2': 1, '1–3': 1, '1–4': 4, '2–4': 2, '3–4': 3 }), 4)).toMatchObject({ complete: false, decided: true })
    // Here 4, which beat 1, can.
    expect(end(play(4, { '1–2': 1, '1–3': 1, '1–4': 4, '2–3': 2, '3–4': 3 }), 4)).toMatchObject({ complete: false, decided: false })
  })

  it.each<[string, LeaguePoints]>([['3 / 1 / 0', POINTS], ['2 / 1 / 1', { win: 2, level: 1, lost: 1 }], ['5 / 3 / 2', { win: 5, level: 3, lost: 2 }], ['1 / 0 / 0', { win: 1, level: 0, lost: 0 }]])(
    'is decided exactly when no way the games left can end changes who is first, with %s points', (_, points) => {
      const keys = leagueShape(4).map(({ seeds }) => seeds)
      const outcomes = ([one, two]: readonly [number, number]) => [one, two, 'level'] as const
      type Results = Record<string, number | 'level'>
      /** Every way to play these Pairings to their end on top of what has been played. */
      const every = (left: readonly (readonly [number, number])[], played: Results): Results[] => {
        const [next, ...more] = left
        return next ? outcomes(next).flatMap(outcome => every(more, { ...played, [next.join('–')]: outcome })) : [played]
      }
      const first = (results: Results) => leagueTable(play(4, results), 4, points).filter(row => row.rank === 1).map(({ team }) => team).join()
      const seen = new Set<boolean>()
      // Three games are left: each choice of them, after every way the other three can have ended.
      for (const left of [[3, 4, 5], [1, 3, 5], [0, 2, 4], [2, 3, 5]]) {
        for (const played of every(keys.filter((_, index) => !left.includes(index)), {})) {
          const leader = first(played)
          const stays = !leader.includes(',') && every(left.map(index => keys[index]!), played).every(results => first(results) === leader)
          const { decided } = end(play(4, played), 4, points)
          expect({ played, decided }).toEqual({ played, decided: stays })
          seen.add(decided)
        }
      }
      expect(seen).toEqual(new Set([true, false]))
    })
})

describe('what puts Parties with equal points in their order', () => {
  const breaks = (pairings: Pairing[], teamCount: number) => tieBreaksOf(pairings, leagueTable(pairings, teamCount, POINTS), POINTS)

  it('is the direct meeting of two', () => {
    // 1 and 2 have six points, and 2 beat 1; 3 and 4 have three, and 3 beat 4.
    expect(breaks(play(4, { '1–2': 2, '1–3': 1, '1–4': 1, '2–3': 3, '2–4': 2, '3–4': 4 }), 4)).toEqual([
      { by: 'direct', rows: [{ team: 2, count: 3 }, { team: 1, count: 0 }] },
      { by: 'direct', rows: [{ team: 4, count: 3 }, { team: 3, count: 0 }] },
    ])
  })

  it('is the games won where the direct meeting parts nobody, or is still to come', () => {
    // 1 won once; 2 played level three times and met 1 without a winner.
    expect(breaks(play(5, { '1–2': 'level', '1–3': 1, '1–4': 4, '1–5': 5, '2–3': 'level', '2–4': 'level', '2–5': 'level', '3–4': 4, '3–5': 5 }), 5).find(({ rows }) => rows.some(({ team }) => team === 1))).toEqual({ by: 'wins', rows: [{ team: 1, count: 1 }, { team: 2, count: 0 }] })
  })

  it('names both when the direct meeting parts only some of them', () => {
    const table = [{ team: 1, rank: 1, points: 4, won: 1, level: 1, lost: 0 }, { team: 2, rank: 2, points: 4, won: 1, level: 1, lost: 0 }, { team: 3, rank: 3, points: 4, won: 0, level: 4, lost: 0 }]
    expect(tieBreaksOf(play(4, { '1–2': 1 }), table, POINTS)).toEqual([
      { by: 'direct', rows: [{ team: 1, count: 3 }, { team: 2, count: 0 }, { team: 3, count: 0 }] },
      { by: 'wins', rows: [{ team: 2, count: 1 }, { team: 3, count: 0 }] },
    ])
  })

  it('is nothing for Parties that share their rank, nor before the first Result', () => {
    expect(breaks(play(3, { '1–2': 1, '2–3': 2, '1–3': 3 }), 3)).toEqual([])
    expect(breaks(play(4), 4)).toEqual([])
  })
})
