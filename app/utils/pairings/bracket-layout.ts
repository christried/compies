import type { KnockoutStage, PairingSource } from '~~/shared/pairing-plan'
import type { PairingPlanView, PairingView } from '~~/shared/stage'
import { pairingMark } from './pairing-view'

// Where the bracket's Pairings stand on the page (#693, docs/design_handoff_compies/31-turnierbaum-und-liga.md § What the screens show): the tree of a wide stage, and the order of
// the stages where there is no room for one. Pure, so BracketTree only draws it.

/** What the layout reads of a Pairing; the shape's and the read's Pairings both have it. */
type Placed = { number: number, stage: KnockoutStage | null, sides: readonly [{ from: PairingSource | null }, { from: PairingSource | null }] }

export interface BracketCell<P> {
  pairing: P
  /** The rows of the tree the Pairing's card stands in the middle of: the first (from 1) and how many. */
  start: number
  span: number
  /** The upright line before the card, from and to as parts of the cell's height; null when both Parties start here. */
  line: [number, number] | null
}

/**
 * The tree: a column per stage, each Pairing in the middle of the rows its feeders take. A Bye takes no row, so a tree of five Parties is as tall as its two
 * semi-finals. The match for third place hangs on no line of the tree and stands on its own.
 */
export function bracketLayout<P extends Placed>(pairings: readonly P[]): { rows: number, columns: { stage: KnockoutStage, cells: BracketCell<P>[] }[], third: P | null } {
  const cells = new Map<number, BracketCell<P>>()
  let rows = 0
  const place = (pairing: P): BracketCell<P> => {
    const start = rows + 1
    const feeders = pairing.sides.flatMap(({ from }) => (from ? [place(pairings.find(entry => entry.number === from.pairing)!)] : []))
    if (feeders.length === 0) rows += 1
    const span = rows - start + 1
    const middles = feeders.map(cell => (cell.start - start + cell.span / 2) / span)
    const cell: BracketCell<P> = { pairing, start, span, line: feeders.length === 0 ? null : [Math.min(0.5, ...middles), Math.max(0.5, ...middles)] }
    cells.set(pairing.number, cell)
    return cell
  }
  place(pairings.find(pairing => pairing.stage === 'final')!)
  const columns = (['quarter', 'semi', 'final'] as const)
    .map(stage => ({ stage, cells: [...cells.values()].filter(cell => cell.pairing.stage === stage).sort((a, b) => a.start - b.start) }))
    .filter(column => column.cells.length > 0)
  return { rows, columns, third: pairings.find(pairing => pairing.stage === 'third') ?? null }
}

const MARK_ORDER = { running: 0, next: 1 } as const

/**
 * The stages one below the other: first the one that is played now and what comes after it, then the decided ones, the latest first. Inside a stage the running
 * Pairing leads, then the next one, the others that are open and the decided ones.
 */
export function stagesByNews(plan: PairingPlanView): { stage: KnockoutStage, pairings: PairingView[] }[] {
  const rank = (pairing: PairingView) => {
    const mark = pairingMark(plan, pairing)
    return mark ? MARK_ORDER[mark] : pairing.winner === null ? 2 : 3
  }
  const stages = [...new Set(plan.pairings.map(pairing => pairing.stage))].filter(stage => stage !== null).map(stage => ({
    stage,
    pairings: plan.pairings.filter(pairing => pairing.stage === stage).sort((a, b) => rank(a) - rank(b) || a.number - b.number),
  }))
  const decided = stages.filter(({ pairings }) => pairings.every(pairing => pairing.winner !== null))
  return [...stages.filter(stage => !decided.includes(stage)), ...decided.reverse()]
}
