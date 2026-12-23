import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PairingResultSheet from '~/components/pairings/PairingResultSheet.vue'
import PairingWalkoverDialog from '~/components/pairings/PairingWalkoverDialog.vue'
import { pairingPlanKey } from '~/composables/pairings/usePairings'
import type { Parties } from '~/utils/board/party-face'
import type { SeenSeat } from '~~/shared/board'
import type { ResultPlace } from '~~/shared/results'
import { bracketRead } from './bracket-view'
import { clickButton, dialog } from './event-page'
import { leagueRead } from './league-view'
import { ffaParties, LONG_NAME, playerId, withPartiesOf } from './ffa-parties'

// The two forms about one Pairing (#693): the Result for exactly two and the Host's Walkover. Both name Parties by position, so in free-for-all they say whom
// the Host saw there (#1120, `useSeenSeats`).

const NAMES = ['Kiki', LONG_NAME, 'Bo', 'Dana']
const sat = ffaParties(NAMES)
/** Kiki (Seat 1) and Dana (Seat 4), who play the first semi-final, have swapped. */
const swapped: Parties = { ...sat, members: [{ ...sat.members[3]!, team: 1 }, sat.members[1]!, sat.members[2]!, { ...sat.members[0]!, team: 4 }] }
const atFirst = [{ team: 1, userId: playerId(1) }, { team: 4, userId: playerId(4) }]
const then = [{ team: 1, userId: playerId(4) }, { team: 4, userId: playerId(1) }]
const ffa = { format: 'ffa' as const, teamSize: 1 }

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined
beforeEach(() => {
  document.body.innerHTML = ''
})
afterEach(() => {
  page?.unmount()
  page = undefined
})

const radios = () => [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
const labels = () => [...dialog()!.querySelectorAll('label b')].map(label => label.textContent)
const chosen = () => radios().map(radio => radio.checked)
const scores = () => [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="text"]')].map(input => input.value)

describe('the Walkover dialog', () => {
  async function mount(parties: Ref<Parties>, save: (number: number, team: number | null, seen?: SeenSeat[]) => Promise<boolean>, walkovers = {}) {
    const read = bracketRead({ names: [null, null, null, null], host: true, walkovers, settings: ffa })
    const provide = { ...withPartiesOf(() => parties.value).provide, [pairingPlanKey as symbol]: () => read.pairingPlan }
    page = await mountSuspended(PairingWalkoverDialog, { props: { number: 1, plan: read.pairingPlan!, teams: read.teams, save }, global: { provide } })
    await flushPromises()
  }

  it('says whom the Host saw at the opening, and asks again when somebody else sits there', async () => {
    const parties = shallowRef(sat)
    const save = vi.fn(async (_number: number, _team: number | null, _seen?: SeenSeat[]) => {
      parties.value = swapped
      return save.mock.calls.length > 1
    })
    await mount(parties, save)
    radios()[0]!.click()
    await clickButton(dialog(), 'Kampflos entscheiden')
    await flushPromises()

    expect(save.mock.calls[0]).toEqual([1, 1, atFirst])
    expect(labels()).toEqual(['Dana gewinnt', 'Kiki gewinnt'])
    expect(chosen()).toEqual([false, false])

    radios()[1]!.click()
    await clickButton(dialog(), 'Kampflos entscheiden')
    expect(save.mock.calls[1]).toEqual([1, 4, then])
  })

  it('takes a Walkover back without naming anybody', async () => {
    const save = vi.fn(async () => true)
    await mount(shallowRef(sat), save, { 1: 4 })
    radios()[0]!.click()
    await clickButton(dialog(), 'Änderung speichern')

    expect(save.mock.calls).toEqual([[1, null]])
    expect(page!.emitted('close')).toHaveLength(1)
  })
})

describe('the result sheet of a Pairing', () => {
  type Save = (places: ResultPlace[], seen?: SeenSeat[]) => Promise<boolean>
  async function mount(parties: Ref<Parties>, save: Save, { rounds = [[1, null]] as Parameters<typeof bracketRead>[0]['rounds'], correct = false, respin = null as number | null } = {}) {
    const read = bracketRead({ names: [null, null, null, null], rounds, settings: ffa })
    // The next Draw is for the Pairing whose Round waits for a respin.
    const plan = respin === null ? read.pairingPlan : { ...read.pairingPlan!, next: respin }
    const provide = { ...withPartiesOf(() => parties.value).provide, [pairingPlanKey as symbol]: () => plan }
    page = await mountSuspended(PairingResultSheet, { props: { open: true, pairing: read.pairingPlan!.pairings[0]!, game: null, teams: read.teams, correction: correct ? read.results[0]! : null, save }, global: { provide } })
    await flushPromises()
  }

  it('says whom the Host saw, and starts again on the board of now when it is refused for that', async () => {
    const parties = shallowRef(sat)
    const save = vi.fn<Save>(async () => {
      parties.value = swapped
      return false
    })
    await mount(parties, save)
    radios()[1]!.click()
    await clickButton(dialog(), 'Ergebnis speichern')
    await flushPromises()

    expect(save.mock.calls).toEqual([[[{ team: 4, place: 1, score: null }, { team: 1, place: 2, score: null }], atFirst]])
    expect(labels()).toEqual(['Dana', 'Kiki'])
    expect(chosen()).toEqual([false, false])
  })

  it('keeps what was entered when a refusal had another reason', async () => {
    await mount(shallowRef(sat), async () => false)
    radios()[1]!.click()
    await clickButton(dialog(), 'Ergebnis speichern')
    await flushPromises()

    expect(chosen()).toEqual([false, true])
  })

  it('opens a Correction on the saved Result, and changes the winner while the next Pairing has not begun', async () => {
    await mount(shallowRef(sat), async () => true, { rounds: [[1, 4, ['2', '3']]], correct: true })

    expect(dialog()!.textContent).toContain('Spiel 1 korrigieren')
    expect(chosen()).toEqual([false, true])
    expect(scores()).toEqual(['2', '3'])
    expect(radios().map(radio => radio.disabled)).toEqual([false, false])
  })

  it('leaves the winner open while the next Pairing only waits for a respin, which the Correction takes along', async () => {
    await mount(shallowRef(sat), async () => true, { rounds: [[1, 4], [2, 2], [3, null]], correct: true, respin: 3 })

    expect(radios().map(radio => radio.disabled)).toEqual([false, false])
  })

  it('locks the winner of a Correction once the next Pairing has begun, and says why', async () => {
    await mount(shallowRef(sat), async () => true, { rounds: [[1, 4], [2, 2], [3, null]], correct: true })

    expect(radios().map(radio => radio.disabled)).toEqual([true, false])
    expect(dialog()!.textContent).toContain('Wer gewonnen hat, steht fest: Die nächste Begegnung hat schon begonnen.')
  })

  it('opens the Correction of a level League game on „unentschieden“, and can give it a winner (#694)', async () => {
    const read = leagueRead({ names: [null, null, null, null], rounds: [[1, 'level', ['2', '2']], [3, null]], settings: ffa })
    const provide = { ...withPartiesOf(() => sat).provide, [pairingPlanKey as symbol]: () => read.pairingPlan }
    const save = vi.fn<Save>(async () => true)
    page = await mountSuspended(PairingResultSheet, { props: { open: true, pairing: read.pairingPlan!.pairings[0]!, game: null, teams: read.teams, correction: read.results[0]!, save }, global: { provide } })
    await flushPromises()

    expect(chosen()).toEqual([false, false, true])
    expect(radios().some(radio => radio.disabled)).toBe(false)
    expect(dialog()!.textContent).toContain('Die Tabelle rechnet nach dem Speichern neu')
    radios()[1]!.click()
    await clickButton(dialog(), 'Korrektur speichern')
    expect(save.mock.calls[0]![0]).toEqual([{ team: 4, place: 1, score: '2' }, { team: 1, place: 2, score: '2' }])
  })
})
