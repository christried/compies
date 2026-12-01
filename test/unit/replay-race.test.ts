import { describe, expect, it } from 'vitest'
import { raceBeats, raceGames, raceLanes, raceLeft, raceTokenTop, raceTop, raceX } from '../../app/utils/replay/race'
import type { ResultView } from '../../shared/stage'

// The Battle replay's race (#684): the lanes' positions after each game are the Standings after that game, a pure function of the Results
// as the finished page's read carries them (Corrections included), in the order of their numbers.

type Line = [team: number, place: number, points: number]

function result(number: number, name: string, lines: Line[], corrected = false): ResultView {
  return {
    roundId: `round-${number}`,
    number,
    game: { id: `game-${number}`, name } as ResultView['game'],
    places: lines.map(([team, place, points]) => ({ team, place, points, score: null })),
    corrected,
    correctedAt: corrected ? '2026-11-20T21:00:00.000Z' : null,
    resultAt: '2026-11-20T20:00:00.000Z',
  }
}

const ranks = (beat: { standings: { team: number, rank: number, points: number }[] }) => beat.standings.map(row => [row.team, row.rank, row.points])

describe('raceGames', () => {
  it('takes the Rounds in the order of their numbers, with the game name and the lines as they stand', () => {
    const games = raceGames([result(2, 'Mario Kart 8', [[2, 1, 3], [1, 2, 1]]), result(1, 'Rocket League', [[1, 1, 3], [2, 2, 1]])])
    expect(games.map(game => game.name)).toEqual(['Rocket League', 'Mario Kart 8'])
    expect(games[1]!.places).toEqual([{ team: 2, place: 1, points: 3, score: null }, { team: 1, place: 2, points: 1, score: null }])
  })
})

describe('raceBeats: the Standings after each game', () => {
  it('moves three Parties on game by game with plain Results', () => {
    const beats = raceBeats(3, raceGames([
      result(1, 'Rocket League', [[1, 1, 3], [2, 2, 2], [3, 3, 1]]),
      result(2, 'Mario Kart 8', [[3, 1, 3], [2, 2, 2], [1, 3, 1]]),
      result(3, 'Codenames', [[3, 1, 3], [1, 2, 2], [2, 3, 1]]),
    ]))
    expect(beats.map(ranks)).toEqual([
      [[1, 1, 3], [2, 2, 2], [3, 3, 1]],
      [[1, 1, 4], [2, 1, 4], [3, 1, 4]],
      [[3, 1, 7], [1, 2, 6], [2, 3, 5]],
    ])
    expect(beats.map(beat => beat.totals)).toEqual([[3, 2, 1], [4, 4, 4], [6, 5, 7]])
    expect(beats.map(beat => beat.leaders)).toEqual([[1], [1, 2, 3], [3]])
    // The FÜHRUNG stamp goes on the first leader that was not in the front before: team 2 joins team 1, then team 3 leads alone.
    expect(beats.map(beat => beat.newLeader)).toEqual([null, 2, 3])
    expect(beats.map(beat => beat.gameWinner)).toEqual([1, 3, 3])
  })

  it('stamps the Party that draws level, not the one that led already', () => {
    const beats = raceBeats(3, raceGames([
      result(1, 'Rocket League', [[1, 1, 3], [2, 2, 1], [3, 3, 0]]),
      result(2, 'Mario Kart 8', [[2, 1, 2], [1, 2, 0], [3, 3, 0]]),
      result(3, 'Codenames', [[1, 1, 3], [2, 2, 1], [3, 3, 0]]),
      result(4, 'Tetris 99', [[3, 1, 1], [1, 2, 0], [2, 3, 0]]),
    ]))
    expect(beats.map(beat => beat.leaders)).toEqual([[1], [1, 2], [1], [1]])
    // [1] → [1, 2]: team 2 is new in the front. [1, 2] → [1]: nobody is new, team 1 leads alone. [1] → [1]: no stamp.
    expect(beats.map(beat => beat.newLeader)).toEqual([null, 2, 1, null])
  })

  it('gives a Shared place the same points and the same rank', () => {
    const beats = raceBeats(4, raceGames([
      result(1, 'Overcooked 2', [[2, 1, 4], [4, 1, 4], [1, 3, 2], [3, 4, 0]]),
    ]))
    expect(ranks(beats[0]!)).toEqual([[2, 1, 4], [4, 1, 4], [1, 3, 2], [3, 4, 0]])
    expect(beats[0]!.leaders).toEqual([2, 4])
    // Both share Place 1; the first by team hops.
    expect(beats[0]!.gameWinner).toBe(2)
    // Only the Parties that took points get a „+N“.
    expect(beats[0]!.scored).toEqual([1, 2, 4])
  })

  it('uses a corrected Result as it stands now', () => {
    // Round 1 was corrected: team 2 now has Place 1. The read carries the corrected lines only.
    const beats = raceBeats(2, raceGames([
      result(1, 'Tetris 99', [[2, 1, 3], [1, 2, 1]], true),
      result(2, 'Fall Guys', [[1, 1, 3], [2, 2, 1]]),
    ]))
    expect(beats.map(ranks)).toEqual([
      [[2, 1, 3], [1, 2, 1]],
      [[1, 1, 4], [2, 1, 4]],
    ])
  })

  it('ends a Tie with every Winner in front', () => {
    const beats = raceBeats(2, raceGames([
      result(1, 'Among Us', [[1, 1, 3], [2, 2, 1]]),
      result(2, 'Gang Beasts', [[2, 1, 3], [1, 2, 1]]),
    ]))
    expect(beats.at(-1)!.leaders).toEqual([1, 2])
    expect(ranks(beats.at(-1)!)).toEqual([[1, 1, 4], [2, 1, 4]])
  })

  it('counts a Party without a line in a game as 0 points', () => {
    const beats = raceBeats(3, raceGames([result(1, 'Codenames', [[3, 1, 5]])]))
    expect(beats[0]!.totals).toEqual([0, 0, 5])
    expect(beats[0]!.scored).toEqual([3])
  })

  it('runs one game with eight Parties', () => {
    const lines: Line[] = [[8, 1, 8], [7, 2, 6], [6, 3, 5], [5, 4, 4], [4, 5, 3], [3, 6, 2], [2, 7, 1], [1, 8, 0]]
    const beats = raceBeats(8, raceGames([result(1, 'Pummel Party', lines)]))
    expect(beats).toHaveLength(1)
    expect(ranks(beats[0]!)).toEqual([[8, 1, 8], [7, 2, 6], [6, 3, 5], [5, 4, 4], [4, 5, 3], [3, 6, 2], [2, 7, 1], [1, 8, 0]])
    expect(beats[0]!.newLeader).toBeNull()
  })

  it('runs 30 games to the final Standings', () => {
    // Team 1 wins the even games, team 2 the odd ones; game 30 goes to team 2 with 5 points.
    const results = Array.from({ length: 30 }, (_, index) => {
      const number = index + 1
      const last = number === 30
      return number % 2 === 0 && !last
        ? result(number, `Spiel ${number}`, [[1, 1, 3], [2, 2, 1]])
        : result(number, `Spiel ${number}`, [[2, 1, last ? 5 : 3], [1, 2, 1]])
    })
    const beats = raceBeats(2, raceGames(results))
    expect(beats).toHaveLength(30)
    expect(ranks(beats[0]!)).toEqual([[2, 1, 3], [1, 2, 1]])
    expect(ranks(beats[1]!)).toEqual([[1, 1, 4], [2, 1, 4]])
    // 14 even games for team 1 (3 each) and 15 odd ones and game 30 (1 each); team 2: 15 odd at 3, game 30 at 5, 14 even at 1.
    expect(ranks(beats[29]!)).toEqual([[2, 1, 64], [1, 2, 58]])
    expect(beats[29]!.leaders).toEqual([2])
  })
})

describe('the lanes', () => {
  it('sizes lanes and tokens by the number of Parties (05-assets)', () => {
    expect([2, 4, 5, 6, 7, 8].map(raceLanes)).toEqual([
      { lane: 58, token: 42 }, { lane: 58, token: 42 }, { lane: 46, token: 34 }, { lane: 46, token: 34 }, { lane: 38, token: 28 }, { lane: 38, token: 28 },
    ])
  })

  it('places a token by its points against the final top score', () => {
    expect(raceX(0, 20, 400, 28)).toBe(4)
    expect(raceX(20, 20, 400, 28)).toBe(4 + 400 - 28 - 52)
    expect(raceX(0, 0, 400, 28)).toBe(4)
  })

  it('places a token in CSS the same way, for a box as wide as the track', () => {
    // 42 px tokens: 4 px from the left at 0 points, 94 px short of the right edge (token + 52) at the top score.
    expect(raceLeft(0, 4, 42)).toBe('calc(4px + 0%)')
    expect(raceLeft(2, 4, 42)).toBe('calc(-43px + 50%)')
    expect(raceLeft(4, 4, 42)).toBe('calc(-90px + 100%)')
  })

  it('takes the final top score as the right end, at least 1', () => {
    const beats = raceBeats(2, raceGames([result(1, 'Tetris 99', [[2, 1, 3], [1, 2, 1]]), result(2, 'Fall Guys', [[1, 1, 3], [2, 2, 2]])]))
    expect(raceTop(beats)).toBe(5)
    expect(raceTop(raceBeats(2, raceGames([result(1, 'Tetris 99', [[1, 1, 0], [2, 2, 0]])])))).toBe(1)
    expect(raceTop([])).toBe(1)
  })

  it('centres each token in its lane', () => {
    expect([0, 1, 2].map(party => raceTokenTop(party, raceLanes(3)))).toEqual([8, 66, 124])
    expect(raceTokenTop(7, raceLanes(8))).toBe(7 * 38 + 5)
  })
})
