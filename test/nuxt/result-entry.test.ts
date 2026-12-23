import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ResultEntry from '~/components/rounds/ResultEntry.vue'
import type { SeenSeat } from '~~/shared/board'
import type { BoardTeam } from '~~/shared/event'
import type { ResultView } from '~~/shared/stage'
import type { RoundGame } from '~~/shared/game'
import type { ResultPlace } from '~~/shared/results'
import type { PointsTable } from '~~/shared/settings'
import { kitty, signInAs } from './auth'
import { dialog } from './event-page'
import type { Parties } from '~/utils/board/party-face'
import { ffaParties, playerId, withPartiesOf } from './ffa-parties'

// The result sheet (#273, spec #272, screen 16): the Parties in team order, ordered with the arrow buttons (the drag is the same move), „gleichauf“
// between neighbours, an optional Score, the points each row earns, and one save that sends the Places. Nothing goes out before the save.

const game: RoundGame = { id: 'g-kart', name: 'Mario Kart', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }
const teams = (names: (string | null)[]): BoardTeam[] => names.map((name, index) => ({ position: index + 1, name }))
const three = teams(['Wilde Gurken', 'Die Füchse', null])
const linear3: PointsTable = { preset: 'linear', values: [2, 1, 0] }

type Props = { open?: boolean, game?: RoundGame, teams?: BoardTeam[], pointsTable?: PointsTable, kicker?: { number: number, total: number } | null, correction?: Pick<ResultView, 'number' | 'places'> | null, save?: (places: ResultPlace[], seen?: SeenSeat[]) => Promise<boolean> }
let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mount(props: Props = {}) {
  page = await mountSuspended(ResultEntry, { props: { open: true, game, teams: three, pointsTable: linear3, save: async () => true, ...props } })
  await flushPromises()
  return page
}

const sheet = () => dialog()!
const rows = () => [...sheet().querySelectorAll<HTMLElement>('[aria-label="Platzierung"] > li')]
const nameOf = (row: HTMLElement) => row.querySelector('[data-name]')!.textContent!.trim()
const names = () => rows().map(nameOf)
const button = (label: string) => sheet().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
const scoreField = (team: string) => sheet().querySelector<HTMLInputElement>(`input[aria-label="Score ${team} (optional)"]`)!
const footerButton = (label: string) => [...sheet().querySelectorAll<HTMLButtonElement>('footer button')].find(item => item.textContent?.trim() === label)!
const saveButton = () => footerButton('Ergebnis speichern')

async function click(element: HTMLElement) {
  element.click()
  await flushPromises()
}

async function type(input: HTMLInputElement, text: string) {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flushPromises()
}

beforeEach(() => {
  signInAs(kitty)
  document.body.innerHTML = ''
})

afterEach(() => {
  page?.unmount()
  page = undefined
})

describe('the result sheet', () => {
  describe('in correction mode (#275)', () => {
    const line = (team: number, place: number, score: string | null = null) => ({ team, place, points: 0, score })
    /** Team 1 and 2 share Place 1, team 3 is third; Scores on 1 and 3. */
    const shared = { number: 3, places: [line(1, 1, '16'), line(2, 1), line(3, 3, '8')] }
    const correctionSave = () => footerButton('Korrektur speichern')

    it('sends exactly the stored Places when nothing was touched', async () => {
      const save = vi.fn(async (_places: ResultPlace[]) => true)
      await mount({ correction: shared, save })

      await click(correctionSave())

      expect(save).toHaveBeenCalledWith([
        { team: 1, place: 1, score: '16' },
        { team: 2, place: 1, score: null },
        { team: 3, place: 3, score: '8' },
      ], undefined)
    })

    it('sends a changed order and a changed Score as changed', async () => {
      const save = vi.fn(async (_places: ResultPlace[]) => true)
      await mount({ correction: shared, save })

      await click(button('Nach unten: Die Füchse'))
      await type(scoreField('Team Gelb'), '9')
      await click(correctionSave())

      expect(save).toHaveBeenCalledWith([
        { team: 1, place: 1, score: '16' },
        { team: 3, place: 2, score: '9' },
        { team: 2, place: 3, score: null },
      ], undefined)
    })

    it('stays open with the draft when the server refused, and closes when it took the Correction', async () => {
      const save = vi.fn(async (_places: ResultPlace[]) => false)
      const entry = await mount({ correction: shared, save })

      await type(scoreField('Die Füchse'), '5')
      await click(correctionSave())
      expect(save).toHaveBeenCalledTimes(1)
      expect(entry.emitted('close')).toBeUndefined()
      expect(scoreField('Die Füchse').value).toBe('5')

      save.mockResolvedValue(true)
      await click(correctionSave())
      expect(entry.emitted('close')).toHaveLength(1)
    })
  })

  it('sends once when „Ergebnis speichern“ is pressed again while the save is pending, then closes on true', async () => {
    let answer: (taken: boolean) => void = () => undefined
    const save = vi.fn(() => new Promise<boolean>((resolve) => {
      answer = resolve
    }))
    const entry = await mount({ save })

    await click(saveButton())
    await click(saveButton())

    expect(save).toHaveBeenCalledTimes(1)
    expect(saveButton().disabled).toBe(true)
    expect(entry.emitted('close')).toBeUndefined()

    answer(true)
    await flushPromises()
    expect(entry.emitted('close')).toHaveLength(1)
  })

  it('stays open with the order and the Scores when the server refused, and can save again', async () => {
    const save = vi.fn(async () => false)
    const entry = await mount({ save })
    await click(button('Nach unten: Wilde Gurken'))
    await type(scoreField('Die Füchse'), '16:12')

    await click(saveButton())

    expect(entry.emitted('close')).toBeUndefined()
    expect(dialog()).not.toBeNull()
    expect(names()).toEqual(['Die Füchse', 'Wilde Gurken', 'Team Gelb'])
    expect(scoreField('Die Füchse').value).toBe('16:12')
    expect(saveButton().disabled).toBe(false)
    await click(saveButton())
    expect(save).toHaveBeenCalledTimes(2)
  })
})

// Free-for-all (#1057, spec #1053 story 23; 23-alle-gegen-alle § C): one row per Player with their Place, Shared place and Score.
describe('the result sheet in free-for-all', () => {
  // #1120: a swap in another tab while the sheet is open. The rows name positions, so the save says whom the Host saw there.
  describe('when Players change Seats while it is open', () => {
    const sat = ffaParties(['Kiki', 'Bo', 'Dana'])
    const [kiki, bo, dana] = sat.members
    /** Kiki and Dana have swapped. */
    const swapped: Parties = { ...sat, members: [{ ...dana!, team: 1 }, bo!, { ...kiki!, team: 3 }] }
    const seenAtFirst = [{ team: 1, userId: playerId(1) }, { team: 2, userId: playerId(2) }, { team: 3, userId: playerId(3) }]
    const seenThen = [{ team: 1, userId: playerId(3) }, { team: 2, userId: playerId(2) }, { team: 3, userId: playerId(1) }]

    async function mountWith(parties: Ref<Parties>, props: Props) {
      page = await mountSuspended(ResultEntry, { props: { open: true, game, teams: [...sat.teams], pointsTable: linear3, save: async () => true, ...props }, global: withPartiesOf(() => parties.value) })
      await flushPromises()
    }

    it('says whom the Host saw at the opening, stays open when it is refused and starts again on the board of now', async () => {
      const parties = shallowRef(sat)
      const save = vi.fn(async (_places: ResultPlace[], _seen?: SeenSeat[]) => {
        parties.value = swapped
        return save.mock.calls.length > 1
      })
      await mountWith(parties, { save })
      await click(button('Nach oben: Bo'))
      await type(scoreField('Kiki'), '21')

      await click(saveButton())

      expect(save.mock.calls[0]![1]).toEqual(seenAtFirst)
      expect(dialog()).not.toBeNull()
      expect(names()).toEqual(['Dana', 'Bo', 'Kiki'])
      expect(scoreField('Dana').value).toBe('')

      await click(saveButton())
      expect(save.mock.calls[1]![1]).toEqual(seenThen)
    })

    it('says whom the Host saw at the opening also when the names changed before the save', async () => {
      const parties = shallowRef(sat)
      const save = vi.fn(async (_places: ResultPlace[], _seen?: SeenSeat[]) => false)
      await mountWith(parties, { save })
      parties.value = swapped
      await flushPromises()

      await click(saveButton())

      expect(save.mock.calls[0]![1]).toEqual(seenAtFirst)
    })

    it('keeps the order and the Scores when a refusal had another reason', async () => {
      await mountWith(shallowRef(sat), { save: async () => false })
      await click(button('Nach oben: Bo'))
      await type(scoreField('Kiki'), '21')

      await click(saveButton())

      expect(names()).toEqual(['Bo', 'Kiki', 'Dana'])
      expect(scoreField('Kiki').value).toBe('21')
    })
  })
})
