import type { BoardTeam, EventView } from '~~/shared/event'
import { LEAGUE_POINTS_DEFAULT, leagueDaysOff, leaguePairings, leaguePlacePoints, leagueTable, standingsAndEndOfLeague } from '~~/shared/league'
import { isDecided, nextPairing, pairingState, type LeaguePoints } from '~~/shared/pairing-plan'
import { defaultSettings, plannedSettings, type EventSettings } from '~~/shared/settings'
import type { ResultView, RoundView } from '~~/shared/stage'
import { bracketGame } from './bracket-view'

// The parts of an Event read that a League fills (#694), worked out by the server's own rules as bracket-view.ts does it for the bracket.

const INSTANT = '2026-10-30T19:30:00.000Z'

interface Played {
  names: (string | null)[]
  points?: LeaguePoints
  drawn?: boolean
  /** The Pairings with a Round, in the order they were played: the winner, `level`, or null while it runs. */
  rounds?: [pairing: number, outcome: number | 'level' | null, scores?: [string, string]][]
  walkovers?: Record<number, number>
  host?: boolean
  finished?: boolean
  settings?: Partial<EventSettings>
}

/** The read of a League whose Seeds are the team numbers. */
export function leagueRead({ names, points = LEAGUE_POINTS_DEFAULT, drawn = true, rounds = [], walkovers = {}, host = false, finished = false, settings = {} }: Played) {
  const teamCount = names.length
  const pairings = leaguePairings({
    teamCount,
    seeding: drawn ? names.map((_, index) => index + 1) : null,
    walkovers: Object.entries(walkovers).map(([pairing, winner]) => ({ pairing: Number(pairing), winner })),
    rounds: rounds.map(([pairing, outcome]) => ({ id: `r${pairing}`, pairing, putBackAt: null, winner: outcome === 'level' ? null : outcome, level: outcome === 'level' })),
  })
  const next = drawn && !finished ? nextPairing(pairings) : 'pairing_waits'
  const { standings, end } = standingsAndEndOfLeague(pairings, teamCount, points)
  const teams: BoardTeam[] = names.map((name, index) => ({ position: index + 1, name }))
  const results: ResultView[] = rounds.filter(([, outcome]) => outcome !== null).map(([pairing, outcome, scores], index) => {
    const places = pairings[pairing - 1]!.sides.map(({ team }, side) => ({ team: team!, place: outcome === 'level' || team === outcome ? 1 : 2, score: scores?.[side] ?? null }))
    return {
      roundId: `r${pairing}`,
      number: index + 1,
      game: bracketGame(`g${pairing}`),
      places: places.map(line => ({ ...line, points: leaguePlacePoints(line.place, places, points) })).sort((a, b) => a.place - b.place),
      corrected: false,
      correctedAt: null,
      resultAt: INSTANT,
    }
  })
  const open: RoundView[] = rounds.filter(([, outcome]) => outcome === null).map(([pairing]) => ({ id: `r${pairing}`, startedAt: INSTANT, setAt: INSTANT, game: bracketGame(`g${pairing}`) }))
  const pairingPlan: EventSettings['pairingPlan'] = { kind: 'league', points }
  return {
    settings: { ...defaultSettings(), teamCount, teamSize: 2, ...plannedSettings(pairingPlan, teamCount), pairingPlan, ...settings } as EventSettings,
    teams,
    pairingPlan: {
      kind: 'league',
      drawn,
      pairings: pairings.map(pairing => ({ ...pairing, state: pairingState(pairing) })),
      next: typeof next === 'string' ? null : next.number,
      host: host && drawn ? { give: pairings.filter(pairing => !isDecided(pairing) && pairing.roundId === null).map(({ number }) => number), takeBack: pairings.filter(({ walkover }) => walkover).map(({ number }) => number) } : null,
      league: { points, daysOff: drawn ? leagueDaysOff(teamCount) : leagueDaysOff(teamCount).map(() => null), table: leagueTable(pairings, teamCount, points) },
    } as EventView['pairingPlan'],
    standings,
    end: { ...end, finish: null, lastGame: null },
    results,
    rounds: open,
  }
}
