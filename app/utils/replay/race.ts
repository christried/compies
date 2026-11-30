// The Battle replay's race (05-assets.md § Battle replay storyboard, 9a „Wettrennen“; reference/BattleReplay.dc.html): one lane per
// Party, a token that moves on game by game to its cumulative points. This file is the pure part: the beats per game, the lanes'
// sizes, the token's x. The prototype of #1075 feeds it made-up data; #684 feeds it an Event's Results (and its Standings rule).

/** One lane: the Party's Team colour (1 to 8), its name, and the short text the token carries. */
export interface RaceParty {
  colour: number
  name: string
  short: string
}

/** One game: its name and the points each Party took in it, in the order of the parties. */
export interface RaceGame {
  name: string
  points: number[]
}

/** What one game does to the race. Parties are indices into the parties. */
export interface RaceBeat {
  /** The cumulative points after this game. */
  totals: number[]
  /** The Party with the most points in this game (the first of them), the one that hops. */
  gameWinner: number
  /** The Parties that took points in this game: each gets a „+N“ chip. */
  scored: number[]
  /** The Parties in front after this game (several in a Tie). */
  leaders: number[]
  /** Whether the front changed with this game (never on the first one): the FÜHRUNG stamp. */
  leaderChanged: boolean
}

/** Seconds: the intro in which the lanes draw in (05-assets: 0–0.8 s), one game's length (BattleReplay.dc.html `STEP = 1.45`), the end. */
export const RACE_INTRO = 0.8
export const RACE_STEP = 1.45
export const RACE_END = 1.6

/** Where game `index` starts (its label `g{index}`); `raceAt(games.length)` is the label `end`. */
export function raceAt(index: number): number {
  return RACE_INTRO + index * RACE_STEP
}

export function raceBeats(parties: readonly RaceParty[], games: readonly RaceGame[]): RaceBeat[] {
  let totals = parties.map(() => 0)
  let front = ''
  return games.map((game, index) => {
    totals = totals.map((total, party) => total + (game.points[party] ?? 0))
    const top = Math.max(...totals)
    const leaders = totals.flatMap((total, party) => (total === top ? [party] : []))
    const best = Math.max(...parties.map((_, party) => game.points[party] ?? 0))
    const key = leaders.join(',')
    const leaderChanged = index > 0 && key !== front
    front = key
    return {
      totals,
      gameWinner: parties.findIndex((_, party) => (game.points[party] ?? 0) === best),
      scored: parties.flatMap((_, party) => ((game.points[party] ?? 0) > 0 ? [party] : [])),
      leaders,
      leaderChanged,
    }
  })
}

/** The lane's height and the token's size by the number of lanes (05-assets: ≤ 4 58/42, ≤ 6 46/34, ≤ 8 38/28). */
export function raceLanes(count: number): { lane: number, token: number } {
  if (count <= 4) return { lane: 58, token: 42 }
  if (count <= 6) return { lane: 46, token: 34 }
  return { lane: 38, token: 28 }
}

/** A token's x in a track `width` wide, for `points` of the final top score `max` (BattleReplay.dc.html `xOf`). */
export function raceX(points: number, max: number, width: number, token: number): number {
  return 4 + (width - token - 52) * points / Math.max(1, max)
}
