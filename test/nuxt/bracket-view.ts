import type { BoardTeam, EventView } from '~~/shared/event'
import type { RoundGame } from '~~/shared/game'
import { bracketGames, bracketPairings, standingsAndEndOfBracket } from '~~/shared/bracket'
import { nextPairing, pairingState } from '~~/shared/pairing-plan'
import { defaultSettings, type EventSettings } from '~~/shared/settings'
import type { ResultView, RoundView } from '~~/shared/stage'

// The parts of an Event read that a Tournament bracket fills (#693), worked out by the server's own rules, so no test shows a state the server never sends.

const INSTANT = '2026-10-30T19:30:00.000Z'
export const bracketGame = (id: string, name = `Spiel ${id}`): RoundGame => ({ id, name, imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }) as RoundGame

interface Played {
  names: (string | null)[]
  thirdPlace?: boolean
  drawn?: boolean
  /** The Pairings with a Round, in the order they were played: the winner, or null while it runs. */
  rounds?: [pairing: number, winner: number | null, scores?: [string, string]][]
  walkovers?: Record<number, number>
  host?: boolean
  settings?: Partial<EventSettings>
}

/** The read of a bracket whose Seeds are the team numbers. */
export function bracketRead({ names, thirdPlace = false, drawn = true, rounds = [], walkovers = {}, host = false, settings = {} }: Played) {
  const teamCount = names.length
  const pairings = bracketPairings({
    teamCount,
    thirdPlace,
    seeding: drawn ? names.map((_, index) => index + 1) : null,
    walkovers: Object.entries(walkovers).map(([pairing, winner]) => ({ pairing: Number(pairing), winner })),
    rounds: rounds.map(([pairing, winner]) => ({ id: `r${pairing}`, pairing, putBackAt: null, winner })),
  })
  const next = drawn ? nextPairing(pairings) : 'pairing_waits'
  const { standings, end } = standingsAndEndOfBracket(pairings, teamCount)
  const teams: BoardTeam[] = names.map((name, index) => ({ position: index + 1, name }))
  const results: ResultView[] = rounds.filter(([, winner]) => winner !== null).map(([pairing, winner, scores], index) => ({
    roundId: `r${pairing}`,
    number: index + 1,
    game: bracketGame(`g${pairing}`),
    places: pairings[pairing - 1]!.sides.map(({ team }, side) => ({ team: team!, place: team === winner ? 1 : 2, points: 0, score: scores?.[side] ?? null })).sort((a, b) => a.place - b.place),
    corrected: false,
    correctedAt: null,
    resultAt: INSTANT,
  }))
  const open: RoundView[] = rounds.filter(([, winner]) => winner === null).map(([pairing]) => ({ id: `r${pairing}`, startedAt: INSTANT, setAt: INSTANT, game: bracketGame(`g${pairing}`) }))
  const known = pairings.filter(pairing => pairing.sides.every(side => side.team !== null))
  return {
    settings: { ...defaultSettings(), teamCount, teamSize: 2, gameCount: bracketGames(teamCount, thirdPlace), pairingPlan: { kind: 'bracket', thirdPlace }, ...settings } as EventSettings,
    teams,
    pairingPlan: {
      kind: 'bracket',
      drawn,
      pairings: pairings.map(pairing => ({ ...pairing, state: pairingState(pairing) })),
      next: typeof next === 'string' ? null : next.number,
      host: host ? { give: known.filter(pairing => pairingState(pairing) === 'ready').map(pairing => pairing.number), takeBack: known.filter(pairing => pairing.walkover).map(pairing => pairing.number) } : null,
    } as EventView['pairingPlan'],
    standings,
    end: { ...end, finish: null, lastGame: null },
    results,
    rounds: open,
  }
}
