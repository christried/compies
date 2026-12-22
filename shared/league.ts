// The League (GLOSSARY: League, Matchday; ADR 0022, #694; the rules in docs/design_handoff_compies/31-turnierbaum-und-liga.md): the Pairings of 3 to 8
// Parties, in which everyone meets everyone once, who has the day off, the points, the table with its order, and the end. Nothing of it is stored: it is
// worked out from the seeding, the Results and the Walkovers every time. What it shares with the bracket is in shared/pairing-plan.ts. Pure. The Worker
// does not import this file.

import type { EndFacts } from './finish'
import { isDecided, pairingOutcome, partiesOf, type LeaguePoints, type Pairing, type PairingSide, type PlannedRound, type Walkover } from './pairing-plan'
import type { ResultPlace, Standing } from './results'

export const LEAGUE_PARTIES_MIN = 3
/** The points a new League suggests. */
export const LEAGUE_POINTS_DEFAULT: LeaguePoints = { win: 3, level: 1, lost: 0 }
/** The most points a game can bring, as a place of a Points table (`POINTS_MAX`). */
export const LEAGUE_POINTS_MAX = 99

/** Whether the three numbers are a League's: 0 to 99 each, a win more than a level game, a level game no less than a lost one. They are whole numbers already. */
export function leaguePointsValid({ win, level, lost }: LeaguePoints): boolean {
  return lost >= 0 && level >= lost && win > level && win <= LEAGUE_POINTS_MAX
}

/** A Pairing of the shape: its number, its Matchday and the two Seeds that meet, the lower first. */
export interface LeagueShapePairing { number: number, matchday: number, seeds: readonly [number, number] }

/**
 * The Matchdays of `parties` Parties, each the two halves of a circle facing each other: Seed 1 stays, the others move on by one place per Matchday.
 * With an odd number a place in the circle is empty, and whoever faces it has the day off.
 */
function circle(parties: number): { seeds: readonly [number, number][], off: number | null }[] {
  const places = parties + (parties % 2)
  const others = Array.from({ length: places - 1 }, (_, index) => index + 2)
  return others.map((_, day) => {
    const ring = [1, ...others.map((_, index) => others[(index - day + others.length) % others.length]!)]
    const meetings = Array.from({ length: places / 2 }, (_, index): [number, number] => {
      const [one, two] = [ring[index]!, ring[places - 1 - index]!]
      return one < two ? [one, two] : [two, one]
    })
    // The empty place is the number past the last Seed.
    return { seeds: meetings.filter(([, two]) => two <= parties), off: meetings.find(([, two]) => two > parties)?.[0] ?? null }
  })
}

/** The Pairings for `parties` Parties (3 to 8), numbered in the order they are played: Matchday by Matchday. */
export function leagueShape(parties: number): LeagueShapePairing[] {
  return circle(parties).flatMap(({ seeds }, day) => seeds.map(pair => ({ matchday: day + 1, seeds: pair }))).map((pairing, index) => ({ number: index + 1, ...pairing }))
}

/** The Seed that has the day off, Matchday by Matchday; null on each with an even number of Parties, which all play. */
export function leagueDaysOff(parties: number): (number | null)[] {
  return circle(parties).map(({ off }) => off)
}

/** How many Rounds a League has: one per Pairing. It is the Event's Game count. */
export function leagueGames(parties: number): number {
  return parties * (parties - 1) / 2
}

export interface LeagueFacts {
  teamCount: number
  /** The team positions by Seed (index 0 = Seed 1), drawn at the first Session start; null before it. */
  seeding: readonly number[] | null
  walkovers: readonly Walkover[]
  /** The Event's Rounds, put-back ones too. */
  rounds: readonly PlannedRound[]
}

/** The Pairings of the League with everything known now: their Parties, their Rounds and how they ended. All its Parties are known from the draw on. */
export function leaguePairings({ teamCount, seeding, walkovers, rounds }: LeagueFacts): Pairing[] {
  const sideOf = (seed: number): PairingSide => ({ team: seeding?.[seed - 1] ?? null, seed, from: null })
  return leagueShape(teamCount).map(({ number, matchday, seeds }) => ({ number, stage: null, matchday, sides: [sideOf(seeds[0]), sideOf(seeds[1])], ...pairingOutcome(number, rounds, walkovers) }))
}

/** The points a Place brings in a Result of a League; `places` are the whole Result's: both Parties on Place 1 were level. */
export function leaguePlacePoints(place: number, places: readonly Pick<ResultPlace, 'place'>[], points: LeaguePoints): number {
  if (place !== 1) return points.lost
  return places.every(entry => entry.place === 1) ? points.level : points.win
}

/** A Party's row in the table of a League: its place in the Standings, and its games won, level and lost. A Walkover is among them. */
export interface LeagueRow extends Standing { won: number, level: number, lost: number }

/** Each Party's points and games over these Pairings, by its team position. */
function talliesOf(pairings: readonly Pairing[], teams: readonly number[], points: LeaguePoints): Map<number, Omit<LeagueRow, 'rank'>> {
  const tallies = new Map(teams.map(team => [team, { team, points: 0, won: 0, level: 0, lost: 0 }]))
  for (const pairing of pairings) {
    if (!isDecided(pairing)) continue
    for (const team of partiesOf(pairing) ?? []) {
      const row = tallies.get(team)!
      const how = pairing.winner === null ? 'level' : pairing.winner === team ? 'won' : 'lost'
      row[how]++
      row.points += points[how === 'won' ? 'win' : how]
    }
  }
  return tallies
}

/**
 * The table of a League, first rank first: by points, then by the points among all Parties that are level on them (the direct meeting), then by games won.
 * Whoever is still level shares the rank; the rows of a shared rank follow by team.
 */
export function leagueTable(pairings: readonly Pairing[], teamCount: number, points: LeaguePoints): LeagueRow[] {
  const teams = Array.from({ length: teamCount }, (_, index) => index + 1)
  const rows = [...talliesOf(pairings, teams, points).values()]
  const direct = directPoints(pairings, rows, points)
  const order = (a: (typeof rows)[number], b: (typeof rows)[number]) => b.points - a.points || direct.get(b.team)! - direct.get(a.team)! || b.won - a.won
  return rows
    .map(row => ({ ...row, rank: 1 + rows.filter(other => order(other, row) < 0).length }))
    .sort((a, b) => a.rank - b.rank || a.team - b.team)
}

/** The entries that share a key, each group in the order it came. The page runs this too, and `Map.groupBy` is missing in Safari before 17.4. */
function groupsBy<T>(entries: readonly T[], key: (entry: T) => number): T[][] {
  return [...new Set(entries.map(key))].map(value => entries.filter(entry => key(entry) === value))
}

/** Each Party's points among all Parties that are level on points with it: the direct meeting. */
function directPoints(pairings: readonly Pairing[], rows: readonly Pick<LeagueRow, 'team' | 'points'>[], points: LeaguePoints): Map<number, number> {
  return new Map(groupsBy(rows, row => row.points).flatMap((level) => {
    const group = level.map(({ team }) => team)
    const among = talliesOf(pairings.filter(pairing => partiesOf(pairing)?.every(team => group.includes(team))), group, points)
    return group.map(team => [team, among.get(team)!.points] as const)
  }))
}

/** What put Parties with equal points in their order: `count` is each one's points from the direct meetings (`direct`), or its games won (`wins`). */
export interface TieBreak { by: 'direct' | 'wins', rows: { team: number, count: number }[] }

/**
 * Where equal points did not decide the order of a `leagueTable`, and what did, first rank first: the direct meeting for all that are level on points, then the games won for those it left
 * level. Parties that share their rank have no entry of their own.
 */
export function tieBreaksOf(pairings: readonly Pairing[], table: readonly LeagueRow[], points: LeaguePoints): TieBreak[] {
  const direct = directPoints(pairings, table, points)
  const differ = (counts: number[]) => new Set(counts).size > 1
  return groupsBy(table, row => row.points).flatMap((level) => {
    const met = level.map(({ team }) => ({ team, count: direct.get(team)! }))
    const parted: TieBreak[] = differ(met.map(({ count }) => count)) ? [{ by: 'direct', rows: met }] : []
    const wins = groupsBy(level, ({ team }) => direct.get(team)!)
      .map(rows => rows.map(({ team, won }) => ({ team, count: won })))
      .filter(rows => differ(rows.map(({ count }) => count)))
    return [...parted, ...wins.map((rows): TieBreak => ({ by: 'wins', rows }))]
  })
}

/**
 * Whether the first rank belongs to one Party alone and no way the Pairings left can end changes that. Nobody else may be able to pass it on points: all their
 * games won against all its games lost. Whoever can just draw level does so only that way, so the order among the level ones is known and is looked at.
 */
function firstIsDecided(pairings: readonly Pairing[], table: readonly LeagueRow[], points: LeaguePoints): boolean {
  const [first, second] = table
  if (!first || second?.rank === 1) return false
  const left = pairings.filter(pairing => !isDecided(pairing))
  const gamesLeft = (team: number) => left.filter(pairing => partiesOf(pairing)?.includes(team)).length
  const least = first.points + gamesLeft(first.team) * points.lost
  const most = (row: LeagueRow) => row.points + gamesLeft(row.team) * points.win
  const rivals = table.filter(row => row.team !== first.team)
  if (rivals.some(row => most(row) > least)) return false

  const drawsLevel = rivals.filter(row => most(row) === least).map(({ team }) => team)
  // Every group of them that can draw level together: its Parties win what they have left, so no two of them may still meet.
  const groups = drawsLevel.reduce<number[][]>((all, team) => [...all, ...all.map(group => [...group, team])], [[]])
  return groups.every((group) => {
    if (left.some(pairing => partiesOf(pairing)?.every(team => group.includes(team)))) return true
    const ended = pairings.map((pairing): Pairing => {
      if (isDecided(pairing)) return pairing
      const parties: readonly number[] = partiesOf(pairing) ?? []
      const winner = parties.find(team => group.includes(team)) ?? (parties.includes(first.team) ? parties.find(team => team !== first.team)! : null)
      return { ...pairing, winner, level: winner === null }
    })
    const [leader, next] = leagueTable(ended, table.length, points)
    return leader!.team === first.team && next?.rank !== 1
  })
}

/**
 * The Standings and the end of a League, in the shape every Event has (shared/finish.ts). `gameCount` counts the Rounds there are to play, so a Walkover takes
 * one away. A first rank that several share after the last Pairing is a Tie; `decided` says that the first rank can no longer change.
 */
export function standingsAndEndOfLeague(pairings: readonly Pairing[], teamCount: number, points: LeaguePoints): { standings: Standing[], end: EndFacts } {
  const table = leagueTable(pairings, teamCount, points)
  const complete = pairings.every(isDecided)
  const leaders = table.filter(row => row.rank === 1).map(({ team }) => team)
  return {
    standings: table.map(({ team, rank, points: own }) => ({ team, rank, points: own })),
    end: {
      played: pairings.filter(pairing => isDecided(pairing) && !pairing.walkover).length,
      gameCount: pairings.filter(pairing => !pairing.walkover).length,
      complete,
      tie: complete && leaders.length > 1 ? leaders : null,
      decided: firstIsDecided(pairings, table, points),
    },
  }
}

/** The Trailing Party of a Pairing (GLOSSARY: Trailing Party): the one of its two that stands lower; nobody while they share a rank. */
export function trailingInPairing(standings: readonly Standing[], parties: readonly number[]): number[] {
  const rankOf = (team: number) => standings.find(row => row.team === team)?.rank ?? 1
  const lowest = Math.max(...parties.map(rankOf))
  const trailing = parties.filter(team => rankOf(team) === lowest)
  return trailing.length === parties.length ? [] : trailing
}
