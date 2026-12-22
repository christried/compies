// The Tournament bracket (GLOSSARY: Tournament bracket, Knockout stage, Seed, Bye; ADR 0022, #693; the rules in
// docs/design_handoff_compies/31-turnierbaum-und-liga.md): the Pairings of 3 to 8 Parties, who plays them once the seeding, the Results and the Walkovers are
// known, the Standings and the end. Nothing of it is stored: it is worked out from those facts every time. What it shares with the League is in
// shared/pairing-plan.ts. Pure. The Worker does not import this file.

import type { EndFacts } from './finish'
import type { KnockoutStage, Pairing, PairingSide, PairingSource, Walkover } from './pairing-plan'
import type { Standing } from './results'

export const BRACKET_PARTIES_MIN = 3
/** From this many Parties on there are two semi-finals, so a match for third place. */
export const THIRD_PLACE_PARTIES_MIN = 4

/** Where a side of the shape starts: the Seed that sits there from the draw on, or the Pairing its Party comes from. */
type ShapeSide = { seed: number, from: null } | { seed: null, from: PairingSource }
export interface ShapePairing { number: number, stage: KnockoutStage, sides: readonly [ShapeSide, ShapeSide] }

/** The Seeds that would meet in the first stage of a full tree, top to bottom: 1 and 2 meet in the final at the earliest. */
const FIRST_STAGE = {
  4: [[1, 4], [2, 3]],
  8: [[1, 8], [4, 5], [2, 7], [3, 6]],
} as const

/**
 * The Pairings for `parties` Parties (3 to 8), numbered in the order they are played: the quarter-finals, the semi-finals, the match for third place,
 * the final. A Seed whose opponent does not exist has a Bye: it starts one stage later, and the Bye is no Pairing.
 */
export function bracketShape(parties: number, thirdPlace: boolean): ShapePairing[] {
  const pairings: ShapePairing[] = []
  const add = (stage: KnockoutStage, one: ShapeSide, two: ShapeSide) => {
    const number = pairings.length + 1
    pairings.push({ number, stage, sides: [one, two] })
    return number
  }
  const of = (pairing: number, as: PairingSource['as']): ShapeSide => ({ seed: null, from: { pairing, as } })

  const first = parties > 4 ? FIRST_STAGE[8] : FIRST_STAGE[4]
  let stage: KnockoutStage = parties > 4 ? 'quarter' : 'semi'
  let sides = first.map(([one, two]): ShapeSide => (two > parties ? { seed: one, from: null } : of(add(stage, { seed: one, from: null }, { seed: two, from: null }), 'winner')))
  if (sides.length === 4) {
    stage = 'semi'
    sides = [of(add(stage, sides[0]!, sides[1]!), 'winner'), of(add(stage, sides[2]!, sides[3]!), 'winner')]
  }
  if (thirdPlace && parties >= THIRD_PLACE_PARTIES_MIN) add('third', of(sides[0]!.from!.pairing, 'loser'), of(sides[1]!.from!.pairing, 'loser'))
  add('final', sides[0]!, sides[1]!)
  return pairings
}

/** How many Rounds a bracket has: one per Pairing, so one less than the Parties, and the match for third place. It is the Event's Game count. */
export function bracketGames(parties: number, thirdPlace: boolean): number {
  return parties - 1 + (thirdPlace ? 1 : 0)
}

export interface BracketFacts {
  teamCount: number
  thirdPlace: boolean
  /** The team positions by Seed (index 0 = Seed 1), drawn at the first Session start; null before it. */
  seeding: readonly number[] | null
  walkovers: readonly Walkover[]
  /** The Event's Rounds, put-back ones too: the Pairing each plays and, once it has its Result, the Party on Place 1. */
  rounds: readonly { id: string, pairing: number | null, putBackAt: unknown, winner: number | null }[]
}

/** The Pairings of the bracket with everything known now: their Parties, their Rounds and their winners. */
export function bracketPairings({ teamCount, thirdPlace, seeding, walkovers, rounds }: BracketFacts): Pairing[] {
  const pairings: Pairing[] = []
  const sideOf = ({ seed, from }: ShapeSide): PairingSide => {
    if (from === null) return { team: seeding?.[seed - 1] ?? null, seed, from }
    // The Pairing a Party comes from has a lower number, so it is worked out already.
    const { winner, sides } = pairings[from.pairing - 1]!
    const side = winner === null ? undefined : sides.find(entry => (entry.team === winner) === (from.as === 'winner'))
    return { team: side?.team ?? null, seed: side?.seed ?? null, from }
  }
  for (const { number, stage, sides } of bracketShape(teamCount, thirdPlace)) {
    const round = rounds.find(entry => entry.pairing === number && entry.putBackAt === null)
    const walkover = round ? undefined : walkovers.find(entry => entry.pairing === number)
    pairings.push({ number, stage, sides: [sideOf(sides[0]), sideOf(sides[1])], roundId: round?.id ?? null, winner: round?.winner ?? walkover?.winner ?? null, walkover: walkover !== undefined })
  }
  return pairings
}

/** The rank of the winner and of the loser of a decided Pairing; the winner of a quarter-final or a semi-final plays on and has none yet. */
const RANKS: Record<KnockoutStage, { winner: number | null, loser: number }> = {
  quarter: { winner: null, loser: 5 },
  semi: { winner: null, loser: 3 },
  third: { winner: 3, loser: 4 },
  final: { winner: 1, loser: 2 },
}

/**
 * The Standings and the end of a bracket, in the shape every Event has (shared/finish.ts). A Party gets its rank when it is out: the loser of the final 2,
 * the match for third place 3 and 4, without it both losers of the semi-finals 3, those of the quarter-finals 5. Who is still in shares rank 1.
 * `points` are the games won, a Walkover not among them. `gameCount` counts the Rounds there are to play, so a Walkover takes one away. There is no Tie;
 * `decided` is the final's winner, so the Host may finish while the match for third place is left.
 */
export function standingsAndEndOfBracket(pairings: readonly Pairing[], teamCount: number): { standings: Standing[], end: EndFacts } {
  const ranks = new Map<number, number>()
  const won = new Map<number, number>()
  // In the plan's order: the match for third place comes after the semi-finals and overwrites their losers' shared rank.
  for (const { stage, sides, winner, walkover } of pairings) {
    if (winner === null) continue
    if (!walkover) won.set(winner, (won.get(winner) ?? 0) + 1)
    for (const { team } of sides) {
      const rank = team === winner ? RANKS[stage].winner : RANKS[stage].loser
      if (team !== null && rank !== null) ranks.set(team, rank)
    }
  }
  const standings = Array.from({ length: teamCount }, (_, index) => index + 1)
    .map(team => ({ team, rank: ranks.get(team) ?? 1, points: won.get(team) ?? 0 }))
    .sort((a, b) => a.rank - b.rank || a.team - b.team)

  const played = pairings.filter(pairing => pairing.winner !== null && !pairing.walkover).length
  const gameCount = pairings.filter(pairing => !pairing.walkover).length
  const decided = pairings.some(pairing => pairing.stage === 'final' && pairing.winner !== null)
  return { standings, end: { played, gameCount, complete: pairings.every(pairing => pairing.winner !== null), tie: null, decided } }
}
