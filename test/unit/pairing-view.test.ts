import { describe, expect, it } from 'vitest'
import { bracketPairings, bracketShape, type BracketFacts } from '../../shared/bracket'
import { pairingState } from '../../shared/pairing-plan'
import type { PairingPlanView } from '../../shared/stage'
import { bracketLayout, stagesByNews } from '../../app/utils/pairings/bracket-layout'
import { pairingMark, pairingOfRound, pairingOnStage, sideLabel, titleParts } from '../../app/utils/pairings/pairing-view'

// How the page shows a Pairing plan (#693): the tree's lines, the phone's order, what a Pairing is called and which one is on the stage.

function planOf(teamCount: number, facts: Partial<BracketFacts> = {}, next: number | null = null): PairingPlanView {
  const seeding = Array.from({ length: teamCount }, (_, index) => index + 1)
  const pairings = bracketPairings({ teamCount, thirdPlace: false, seeding, walkovers: [], rounds: [], ...facts })
  return { kind: 'bracket', drawn: facts.seeding !== null, pairings: pairings.map(pairing => ({ ...pairing, state: pairingState(pairing) })), next, host: null }
}
const round = (pairing: number, winner: number | null) => ({ id: `r${pairing}`, pairing, putBackAt: null, winner })

describe('bracketLayout', () => {
  const tree = (parties: number, thirdPlace = false) => {
    const { rows, columns, third } = bracketLayout(bracketShape(parties, thirdPlace))
    return { rows, columns: columns.map(({ stage, cells }) => [stage, ...cells.map(({ pairing, start, span, line }) => [pairing.number, start, span, line && line.map(at => Math.round(at * 100))])]), third: third?.number ?? null }
  }

  it('sets eight Parties as a full tree, each Pairing in the middle of the two it follows from', () => {
    expect(tree(8, true)).toEqual({
      rows: 4,
      columns: [
        ['quarter', [1, 1, 1, null], [2, 2, 1, null], [3, 3, 1, null], [4, 4, 1, null]],
        ['semi', [5, 1, 2, [25, 75]], [6, 3, 2, [25, 75]]],
        ['final', [8, 1, 4, [25, 75]]],
      ],
      third: 7,
    })
  })

  it('takes no row for a Bye: five Parties need two rows, and a single line stays level', () => {
    expect(tree(5)).toEqual({
      rows: 2,
      columns: [['quarter', [1, 1, 1, null]], ['semi', [2, 1, 1, [50, 50]], [3, 2, 1, null]], ['final', [4, 1, 2, [25, 75]]]],
      third: null,
    })
  })

  it('leads the lines to the middle when the halves are not the same height (seven Parties)', () => {
    expect(tree(7).columns[2]).toEqual(['final', [6, 1, 3, [17, 67]]])
  })

  it('sets three Parties in one row', () => {
    expect(tree(3)).toEqual({ rows: 1, columns: [['semi', [1, 1, 1, null]], ['final', [2, 1, 1, [50, 50]]]], third: null })
  })
})

describe('stagesByNews', () => {
  const order = (plan: PairingPlanView) => stagesByNews(plan).map(({ stage, pairings }) => [stage, ...pairings.map(pairing => pairing.number)])

  it('starts with the stage that is played, its next Pairing first, and ends with the decided ones', () => {
    expect(order(planOf(8, { rounds: [round(1, 1), round(2, null)] }, 3))).toEqual([['quarter', 2, 3, 4, 1], ['semi', 5, 6], ['final', 7]])
    expect(order(planOf(8, { rounds: [1, 2, 3, 4].map(pairing => round(pairing, { 1: 1, 2: 4, 3: 2, 4: 3 }[pairing]!)) }, 5))).toEqual([['semi', 5, 6], ['final', 7], ['quarter', 1, 2, 3, 4]])
  })

  it('starts with the final once everything is decided', () => {
    expect(order(planOf(4, { rounds: [round(1, 1), round(2, 2), round(3, 1)] }))).toEqual([['final', 3], ['semi', 1, 2]])
  })
})

describe('pairingMark', () => {
  it('tells the running Pairing from the next one', () => {
    const plan = planOf(4, { rounds: [round(1, null)] }, 2)
    expect(plan.pairings.map(pairing => pairingMark(plan, pairing))).toEqual(['running', 'next', null])
  })

  it('calls a Pairing whose game fell to a Veto the next one again', () => {
    const plan = planOf(4, { rounds: [round(1, null)] }, 1)
    expect(pairingMark(plan, plan.pairings[0]!)).toBe('next')
  })
})

describe('titleParts', () => {
  it('counts the Pairings of a stage that has several, and names the only one of a stage', () => {
    const { pairings } = planOf(6, { thirdPlace: true })
    expect(pairings.map(pairing => titleParts(pairing, pairings))).toEqual([
      { stage: 'quarter', index: 1 }, { stage: 'quarter', index: 2 }, { stage: 'semi', index: 1 }, { stage: 'semi', index: 2 }, { stage: 'third', index: null }, { stage: 'final', index: null },
    ])
  })
})

describe('sideLabel', () => {
  it('says who a side waits for, a Bye, and nothing of a Party that played its way there', () => {
    const { pairings } = planOf(5, { thirdPlace: true, rounds: [round(1, 4)] })
    expect(sideLabel(pairings[1]!, pairings[1]!.sides[0], pairings)).toEqual({ kind: 'party', team: 1, bye: true })
    expect(sideLabel(pairings[1]!, pairings[1]!.sides[1], pairings)).toEqual({ kind: 'party', team: 4, bye: false })
    expect(sideLabel(pairings[3]!, pairings[3]!.sides[0], pairings)).toMatchObject({ kind: 'from', as: 'loser', pairing: { number: 2 } })
  })

  it('shows an empty place before the draw, a Bye with it', () => {
    const { pairings } = planOf(3, { seeding: null })
    expect(sideLabel(pairings[0]!, pairings[0]!.sides[0], pairings)).toEqual({ kind: 'open', bye: false })
    expect(sideLabel(pairings[1]!, pairings[1]!.sides[0], pairings)).toEqual({ kind: 'open', bye: true })
  })
})

describe('pairingOnStage', () => {
  it('is the Pairing whose game is being drawn, else the next one', () => {
    const plan = planOf(4, { rounds: [round(1, null)] }, 2)
    expect(pairingOnStage(plan, [])).toMatchObject({ number: 1 })
    expect(pairingOnStage(plan, [{ id: 'r1' }])).toMatchObject({ number: 2 })
    expect(pairingOnStage(null, [])).toBeNull()
  })

  it('finds the Pairing of a Round', () => {
    const plan = planOf(4, { rounds: [round(2, null)] })
    expect(pairingOfRound(plan, 'r2')).toMatchObject({ number: 2 })
    expect(pairingOfRound(plan, 'other')).toBeNull()
  })
})
