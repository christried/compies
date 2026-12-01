import { leadersOf } from '~~/shared/finish'
import { standingsOf, type Standing } from '~~/shared/results'
import type { ResultLineView, ResultView } from '~~/shared/stage'
import { joinNames } from '~~/shared/list'
import type { Translate } from '../setup/settings-summary'

// The Battle replay's race (05-assets.md § Battle replay storyboard, 9a „Wettrennen“; reference/BattleReplay.dc.html): one lane per
// Party, a token that moves on game by game to its cumulative points. This file is the pure part: the beats per game, the lanes' sizes,
// the token's x. The positions after each game are the Standings after that game (`standingsOf`, `leadersOf`), from the Results as the
// finished page's read carries them, Corrections included (#684).

/** One game: its name and every Party's line of its Result (the points by the Event's Points table, as the read computed them). */
export interface RaceGame {
  name: string
  places: readonly Pick<ResultLineView, 'team' | 'place' | 'points'>[]
}

/** What one game does to the race. Parties are team positions (1 to 8), except in `totals`. */
export interface RaceBeat {
  /** The cumulative points after this game, index 0 = team 1. */
  totals: number[]
  /** The Standings after this game. */
  standings: Standing[]
  /** The Party on Place 1 in this game (the first by team on a Shared place): the one that hops. */
  gameWinner: number
  /** The Parties that took points in this game, ascending: each gets a „+N“ chip. */
  scored: number[]
  /** The Parties on rank 1 after this game (several while they are level; every Winner after the last game). */
  leaders: number[]
  /**
   * Where the FÜHRUNG stamp goes when the front changed with this game (never on the first one): the first leader that was not in the front
   * before (the storyboard's „new leader“: the one that took the lead or drew level), or the first leader when the front only shrank. null
   * while the front stays as it was.
   */
  newLeader: number | null
}

/** Seconds: the intro in which the lanes draw in (05-assets: 0–0.8 s), one game's length (BattleReplay.dc.html `STEP = 1.45`), the end. */
export const RACE_INTRO = 0.8
export const RACE_STEP = 1.45
export const RACE_END = 1.6

/** Where game `index` starts (its label `g{index}`); `raceAt(games.length)` is the label `end`. */
export function raceAt(index: number): number {
  return RACE_INTRO + index * RACE_STEP
}

/** The games of a finished Event's replay: every Round with a Result, in the order of their numbers. */
export function raceGames(results: readonly Pick<ResultView, 'number' | 'game' | 'places'>[]): RaceGame[] {
  return [...results].sort((a, b) => a.number - b.number).map(result => ({ name: result.game.name, places: result.places }))
}

/** The beats of `games` for `teamCount` Parties: the Standings after each game and what the race shows of it. */
export function raceBeats(teamCount: number, games: readonly RaceGame[]): RaceBeat[] {
  let totals = Array.from({ length: teamCount }, () => 0)
  let front: number[] = []
  return games.map((game, index) => {
    totals = totals.map((total, party) => total + (game.places.find(line => line.team === party + 1)?.points ?? 0))
    const standings = standingsOf(totals)
    const leaders = leadersOf(standings)
    const changed = index > 0 && leaders.join(',') !== front.join(',')
    const newLeader = changed ? (leaders.find(team => !front.includes(team)) ?? leaders[0]!) : null
    front = leaders
    const top = Math.min(...game.places.map(line => line.place))
    return {
      totals,
      standings,
      gameWinner: Math.min(...game.places.filter(line => line.place === top).map(line => line.team)),
      scored: game.places.filter(line => line.points > 0).map(line => line.team).sort((a, b) => a - b),
      leaders,
      newLeader,
    }
  })
}

/**
 * What the replay says: after each game its Standings (the calm variant's live line, one per frame), every Winner (the end's cut-in), and the
 * end's line with them (the final line under the track, and the only thing the running replay announces). `nameOf` is the Party face's name.
 */
export function raceSpeech(beats: readonly RaceBeat[], games: readonly RaceGame[], nameOf: (team: number) => string, t: Translate): { after: string[], winners: string, finale: string } {
  const after = beats.map((beat, game) => t('replay.after', {
    n: game + 1,
    game: games[game]!.name,
    rows: beat.standings.map(row => t('replay.row', { rank: row.rank, party: nameOf(row.team), points: t('table.points', { n: row.points }, row.points) })).join('; '),
  }))
  const last = beats.at(-1)
  if (!last) return { after, winners: '', finale: '' }
  const points = last.totals[last.leaders[0]! - 1]!
  const winners = joinNames(last.leaders.map(nameOf))
  return { after, winners, finale: t(last.leaders.length > 1 ? 'replay.tie' : 'replay.wins', { names: winners, n: points }, points) }
}

/** The lane's height and the token's size by the number of lanes (05-assets: ≤ 4 58/42, ≤ 6 46/34, ≤ 8 38/28). */
export function raceLanes(count: number): { lane: number, token: number } {
  if (count <= 4) return { lane: 58, token: 42 }
  if (count <= 6) return { lane: 46, token: 34 }
  return { lane: 38, token: 28 }
}

/** The right end of the race: the final top score, at least 1 (so a race with no points has a scale). */
export function raceTop(beats: readonly RaceBeat[]): number {
  return Math.max(1, ...(beats.at(-1)?.totals ?? [0]))
}

/** A token's top in the track: centred in its lane. `party` is 0-based (team position − 1). */
export function raceTokenTop(party: number, { lane, token }: { lane: number, token: number }): number {
  return party * lane + lane / 2 - token / 2
}

/** A token's x in a track `width` wide, for `points` of the final top score `max` (BattleReplay.dc.html `xOf`). */
export function raceX(points: number, max: number, width: number, token: number): number {
  return 4 + (width - token - 52) * points / Math.max(1, max)
}

/**
 * `raceX` as CSS for a box as wide as the track (the calm variant's still frames, which measure nothing). `raceX` is linear in the width, so
 * it is its value for no width plus its share of the track's: one formula for both.
 */
export function raceLeft(points: number, max: number, token: number): string {
  const at = (width: number) => raceX(points, max, width, token)
  return `calc(${at(0)}px + ${Math.round((at(100) - at(0)) * 1e4) / 1e4}%)`
}
