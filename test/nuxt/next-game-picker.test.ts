import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NextGamePicker from '~/components/rounds/NextGamePicker.vue'
import type { GameTag, GameView, PoolGame } from '~~/shared/game'
import { kitty, signInAs } from './auth'
import { clickButton, dialog, restoreScreen, stubScreen } from './event-page'
import { notesFromLines, type NotesDoc } from '~~/shared/notes-doc'
import { eventNotesContext } from './helpers/event-notes-context'
import { FORMATTED_NOTES, readFormatted } from './helpers/formatted-notes'

// The switch „Veto erlauben“ in the picker for the next game (#232, spec #218 § „Nächstes Spiel setzen“, stories 50 and 53): as the mode has
// it by default every time the sheet opens (#1049), there only while some Party has a Veto left, and its value goes out with the game that is picked.

const halo: PoolGame = { id: 'g-halo', name: 'Halo', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], notes: null, price: null, storeUrl: null, archived: false }

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

// `eventNotes` and `eventName` are the Event page's context (#821): the picker reads them from it, not from props.
async function mount({ eventNotes, eventName, ...props }: { open?: boolean, vetoSwitch?: boolean, vetoByDefault?: boolean, pool?: PoolGame[], eventNotes?: Record<string, NotesDoc> | null, eventName?: string } = {}) {
  const { global } = eventNotesContext({ notes: eventNotes ?? null, ...(eventName === undefined ? {} : { eventName }) })
  page = await mountSuspended(NextGamePicker, { props: { open: true, pool: [halo], busy: false, ...props }, global })
  await flushPromises()
  return page
}

const vetoSwitch = () => dialog()?.querySelector<HTMLButtonElement>('button[role="switch"]') ?? null
const pickHalo = async () => {
  dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Halo auswählen"]')!.click()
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

// Loser's Pick (#1064, 24-aufholjagd § NextGamePicker C6, decision 9): while a Party picks, one line says what the Host's set ends.
describe('the line about a pick the set ends', () => {
  it('stands under the title while a Party picks', async () => {
    page = await mountSuspended(NextGamePicker, { props: { open: true, pool: [halo], busy: false, interrupts: 'Wilde Gurken suchen gerade aus.' }, global: eventNotesContext({ notes: null }).global })
    await flushPromises()

    expect(dialog()!.textContent).toContain('Wilde Gurken suchen gerade aus.')
  })

  it('is not there otherwise', async () => {
    await mount()

    expect(dialog()!.querySelector('[data-interrupts]')).toBeNull()
  })
})

describe('the Veto switch of the picker', () => {
  it('is off by default, named „Veto erlauben“ with the 60 seconds as its help', async () => {
    await mount({ vetoSwitch: true })

    const toggle = vetoSwitch()!
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(toggle.textContent).toContain('Veto erlauben')
    expect(toggle.textContent).toContain('Die Parteien können das Spiel dann im Veto-Fenster ablehnen.')
  })

  it('is absent without the switch prop, as when no Party has a Veto left', async () => {
    await mount()

    expect(vetoSwitch()).toBeNull()
    expect(dialog()!.textContent).not.toContain('Veto erlauben')
  })

  it('is on when the sheet opens with the Veto by default, as under Host pick (#1049)', async () => {
    await mount({ vetoSwitch: true, vetoByDefault: true })

    expect(vetoSwitch()!.getAttribute('aria-checked')).toBe('true')
  })

  it('shows "Setzen" as disabled (dashed, flat) until a game is chosen (F22)', async () => {
    await mount()

    const button = [...dialog()!.querySelectorAll('button')].find(element => element.textContent?.trim() === 'Setzen')!
    expect(button.disabled).toBe(true)
    expect(button.className).toContain('disabled:border-dashed')
    expect(button.className).toContain('disabled:bg-paper-2')
  })

  it('keeps its pool rows still on hover: a row with buttons has no `to` and does not open (#608)', async () => {
    await mount()

    const rows = [...dialog()!.querySelectorAll('li')].map(row => row.firstElementChild as HTMLElement)
    expect(rows.length).toBeGreaterThan(0)
    // The root of the card, not the picker's own ＋ and ✕ buttons: they lift, the row does not.
    for (const row of rows) expect(row.classList.contains('lift')).toBe(false)
  })

  it('sends the game with no Veto allowed when the switch stays off', async () => {
    await mount({ vetoSwitch: true })
    await pickHalo()

    await clickButton(dialog(), 'Setzen')

    expect(page!.emitted('pick')).toEqual([['g-halo', false]])
  })

  it('sends the game with the Veto allowed when the switch is on', async () => {
    await mount({ vetoSwitch: true })
    await pickHalo()
    vetoSwitch()!.click()
    await flushPromises()
    expect(vetoSwitch()!.getAttribute('aria-checked')).toBe('true')

    await clickButton(dialog(), 'Setzen')

    expect(page!.emitted('pick')).toEqual([['g-halo', true]])
  })

  it('is off again when the sheet opens the next time', async () => {
    await mount({ vetoSwitch: true })
    vetoSwitch()!.click()
    await flushPromises()
    expect(vetoSwitch()!.getAttribute('aria-checked')).toBe('true')

    await page!.setProps({ open: false })
    await page!.setProps({ open: true })
    await flushPromises()

    expect(vetoSwitch()!.getAttribute('aria-checked')).toBe('false')
  })
})

describe('the sheet\'s footer', () => {
  it('keeps „Setzen“ in the sticky footer, so it stays in view under a long library list (#218)', async () => {
    const pool = Array.from({ length: 40 }, (_, index) => ({ ...halo, id: `g-${index}`, name: `Spiel ${index}` }))
    await mount({ vetoSwitch: true, pool })

    const footer = dialog()!.querySelector('footer')!
    expect(footer.textContent).toContain('Setzen')
    expect(footer.className).toContain('sticky')
    expect(footer.className).toContain('-bottom-5')
  })
})

// The library list the sheet's game browser fetches (#336): one endpoint for the file, each test sets what it answers.
function libraryGame(n: number, name: string, overrides: Partial<GameView> = {}): GameView {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    name,
    imageUrl: null,
    youtubeId: null,
    clipStart: 0,
    clipLength: 30,
    playersMin: null,
    playersMax: null,
    suitabilities: [],
    updatedAt: '2026-01-15T10:00:00.000Z',
    notes: null,
    tags: [],
    archived: false,
    price: null,
    storeUrl: null,
    ...overrides,
  }
}

let libraryGames: GameView[] = []
let libraryTags: GameTag[] = []
let libraryEventCounts: Record<string, number> = {}
let libraryLastPlayed: Record<string, string> = {}
registerEndpoint('/api/games', {
  method: 'GET',
  handler: () => ({ games: libraryGames, tagsInUse: libraryTags, eventCounts: libraryEventCounts, lastPlayed: libraryLastPlayed }),
})

describe('the Tag filter of the library list (#336)', () => {
  const retroKart = libraryGame(1, 'Retro Kart', { tags: [{ key: 'retro', label: 'Retro' }] })
  const coop = libraryGame(2, 'Pandemie', { tags: [{ key: 'co-op', label: 'Co-op' }] })
  const chess = libraryGame(3, 'Schach')

  const tagSelect = () => dialog()!.querySelector<HTMLSelectElement>('select[aria-label="Tag"]')!
  const cardNames = (list: string) => [...dialog()!.querySelectorAll(`${list} li`)].map(card => card.querySelector('b, a')!.textContent!.trim())
  const libraryCards = () => cardNames('ul[aria-label="Bibliothek"]')
  const poolCards = () => cardNames('ul[aria-label="Spiele, die im Pool noch übrig sind"]')
  const pick = async (value: string) => {
    tagSelect().value = value
    tagSelect().dispatchEvent(new Event('change'))
    await flushPromises()
  }

  beforeEach(async () => {
    signInAs({ ...kitty, canHost: true })
    await clearNuxtData('games')
    useState('game-library').value = null
    libraryGames = [retroKart, coop, chess]
    libraryTags = [{ key: 'retro', label: 'Retro' }, { key: 'co-op', label: 'Co-op' }]
  })

  it('offers the Tags in use by label, and no player count or „Passt zu“', async () => {
    await mount()
    await vi.waitFor(() => expect(libraryCards()).toHaveLength(3))

    expect([...tagSelect().querySelectorAll('option')].map(option => option.textContent!.trim())).toEqual(['Tag', 'Co-op', 'Retro'])
    expect(dialog()!.querySelector('select[aria-label="Spielerzahl"]')).toBeNull()
    expect(dialog()!.querySelector('select[aria-label="Passt zu"]')).toBeNull()
    expect(dialog()!.querySelector('select[aria-label="Sortierung"]')).toBeNull()
  })

  it('narrows the library cards to the Tag and leaves the pool list alone; „Alle“ resets it', async () => {
    await mount()
    await vi.waitFor(() => expect(libraryCards()).toHaveLength(3))

    await pick('retro')

    expect(libraryCards()).toEqual(['Retro Kart'])
    expect(poolCards()).toEqual(['Halo'])

    const all = [...dialog()!.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Alle')!
    all.click()
    await flushPromises()

    expect(libraryCards()).toHaveLength(3)
    expect(tagSelect().value).toBe('')
  })

  it('keeps the ✓ of a library card in the last child of its card, on the bottom edge (#351)', async () => {
    await mount()
    await vi.waitFor(() => expect(libraryCards()).toHaveLength(3))

    const check = dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Retro Kart auswählen"]')!
    const card = check.closest('ul[aria-label="Bibliothek"] > li')!.firstElementChild as HTMLElement
    expect(card.lastElementChild!.contains(check)).toBe(true)
  })

  it('shows no „in 2 Events“ on a library card: the marker is the library page\'s (#733)', async () => {
    libraryEventCounts = { [retroKart.id]: 2 }
    await mount()
    await vi.waitFor(() => expect(libraryCards()).toHaveLength(3))

    expect(dialog()!.textContent).not.toContain('Events')
    expect(dialog()!.textContent).not.toContain('in 2')
    libraryEventCounts = {}
  })

  it('shows no „zuletzt am“ on a library card: the date is the library page\'s and the „Spiele“ step\'s (#900)', async () => {
    libraryLastPlayed = { [retroKart.id]: '2026-11-02T23:30:00.000Z' }
    await mount()
    await vi.waitFor(() => expect(libraryCards()).toHaveLength(3))

    expect(dialog()!.textContent).not.toContain('zuletzt')
    libraryLastPlayed = {}
  })

  it('marks no pool row and lists no Archived library game: the Host\'s picker has no Archived game to show (#726)', async () => {
    libraryGames = [retroKart, coop, libraryGame(4, 'Altes Spiel', { archived: true })]
    await mount()
    await vi.waitFor(() => expect(libraryCards()).toHaveLength(2))

    expect(libraryCards()).toEqual(['Retro Kart', 'Pandemie'])
    expect(poolCards()).toEqual(['Halo'])
    expect(dialog()!.textContent).not.toContain('Altes Spiel')
    expect(dialog()!.textContent).not.toContain('Archiviert')
  })

  it('starts each opening of the sheet without a Tag', async () => {
    await mount()
    await vi.waitFor(() => expect(libraryCards()).toHaveLength(3))
    await pick('co-op')
    expect(tagSelect().value).toBe('co-op')

    await page!.setProps({ open: false })
    await page!.setProps({ open: true })
    await flushPromises()

    await vi.waitFor(() => expect(tagSelect().value).toBe(''))
  })
})

describe('the library list of the picker (#369)', () => {
  const cardNames = (list: string) => [...dialog()!.querySelectorAll(`${list} li`)].map(card => card.querySelector('b, a')!.textContent!.trim())
  const libraryCards = () => cardNames('ul[aria-label="Bibliothek"]')
  const poolCards = () => cardNames('ul[aria-label="Spiele, die im Pool noch übrig sind"]')
  const moreButton = () => [...dialog()!.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Mehr laden')
  const pool = Array.from({ length: 45 }, (_, index) => ({ ...halo, id: `g-pool-${index}`, name: `Pool ${index + 1}` }))

  beforeEach(async () => {
    signInAs({ ...kitty, canHost: true })
    await clearNuxtData('games')
    useState('game-library').value = null
    libraryGames = Array.from({ length: 41 }, (_, index) => libraryGame(index + 1, `Spiel ${index + 1}`))
    libraryTags = []
  })

  it('draws the first 40 library cards, and the pool list in full', async () => {
    await mount({ pool })
    await vi.waitFor(() => expect(libraryCards()).toHaveLength(40))

    expect(poolCards()).toHaveLength(45)
  })

  it('draws card 41 with „Mehr laden“, and its ✓ picks it for the footer', async () => {
    await mount({ pool })
    await vi.waitFor(() => expect(libraryCards()).toHaveLength(40))

    moreButton()!.click()
    await flushPromises()
    expect(libraryCards()).toHaveLength(41)
    dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Spiel 41 auswählen"]')!.click()
    await flushPromises()

    expect(dialog()!.querySelector('footer')!.textContent).toContain('Spiel 41')
    const set = [...dialog()!.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Setzen')!
    expect(set.disabled).toBe(false)
  })

  it('starts each opening of the sheet on the first 40 cards', async () => {
    await mount({ pool })
    await vi.waitFor(() => expect(libraryCards()).toHaveLength(40))
    moreButton()!.click()
    await flushPromises()
    expect(libraryCards()).toHaveLength(41)

    await page!.setProps({ open: false })
    await page!.setProps({ open: true })
    await flushPromises()

    await vi.waitFor(() => expect(libraryCards()).toHaveLength(40))
  })
})

// The Notes button of a game in the picker (#436): on a pool game and a library game with Notes, and on no other; Escape closes its
// popover, the sheet stays open and the focus goes back to the button.
describe('the Notes button of a game in the picker (#436)', () => {
  const poolWithNotes: PoolGame = { ...halo, notes: notesFromLines(['Settings: 3 Runden', 'Warmup: Lobby']) }
  const poolWithout: PoolGame = { ...halo, id: 'g-pong', name: 'Pong', notes: null }
  const poolList = () => dialog()!.querySelector<HTMLElement>('ul[aria-label="Spiele, die im Pool noch übrig sind"]')!
  const libraryList = () => dialog()!.querySelector<HTMLElement>('ul[aria-label="Bibliothek"]')!
  const notesButtons = (root: ParentNode) => root.querySelectorAll<HTMLButtonElement>('button[aria-label^="Notizen zu "]')
  const rowOf = (list: HTMLElement, name: string) => [...list.querySelectorAll<HTMLElement>('li')].find(row => row.querySelector('b')?.textContent?.trim() === name)!
  const popover = () => document.querySelector<HTMLElement>('[role="dialog"]:not([data-sheet])')
  const sheet = () => document.querySelector('[data-sheet="panel"]')

  beforeEach(async () => {
    stubScreen(true)
    signInAs({ ...kitty, canHost: true })
    await clearNuxtData('games')
    useState('game-library').value = null
    libraryGames = [libraryGame(1, 'Retro Kart', { notes: notesFromLines(['Setup: Tisch']) }), libraryGame(2, 'Schach')]
    libraryTags = []
  })

  afterEach(() => restoreScreen())

  it('shows it on the pool game with Notes next to its ✓, and on none of the others', async () => {
    await mount({ pool: [poolWithNotes, poolWithout] })

    expect(notesButtons(rowOf(poolList(), 'Halo'))).toHaveLength(1)
    expect(rowOf(poolList(), 'Halo').querySelector('button[aria-label="Halo auswählen"]')).not.toBeNull()
    expect(notesButtons(rowOf(poolList(), 'Pong'))).toHaveLength(0)
  })

  it('shows it on the library game with Notes in the browser only', async () => {
    await mount({ pool: [poolWithout] })
    await vi.waitFor(() => expect(libraryList().querySelectorAll('li')).toHaveLength(2))

    expect(notesButtons(rowOf(libraryList(), 'Retro Kart'))).toHaveLength(1)
    expect(notesButtons(rowOf(libraryList(), 'Schach'))).toHaveLength(0)
    expect(notesButtons(poolList())).toHaveLength(0)
  })

  it('shows it on a pool game that has only Event notes, next to its ✓, and not on one without a key (#732)', async () => {
    await mount({ pool: [poolWithout, { ...halo, notes: null }], eventNotes: { 'g-halo': notesFromLines(['Heute nur Bo1'])! } })

    expect(notesButtons(rowOf(poolList(), 'Halo'))).toHaveLength(1)
    expect(rowOf(poolList(), 'Halo').querySelector('button[aria-label="Halo auswählen"]')).not.toBeNull()
    expect(notesButtons(rowOf(poolList(), 'Pong'))).toHaveLength(0)

    notesButtons(poolList())[0]!.click()
    await flushPromises()
    expect([...popover()!.querySelectorAll('h3')].map(h => h.textContent)).toEqual(['Notizen für dieses Event'])
    expect(popover()!.textContent).toContain('Heute nur Bo1')
  })

  it('shows the Event notes above the Game notes in a pool game\'s popover (#732)', async () => {
    await mount({ pool: [poolWithNotes], eventNotes: { 'g-halo': notesFromLines(['Heute nur Bo1'])! } })

    notesButtons(poolList())[0]!.click()
    await flushPromises()

    const text = popover()!.textContent!
    expect(text.indexOf('Heute nur Bo1')).toBeGreaterThan(-1)
    expect(text.indexOf('Heute nur Bo1')).toBeLessThan(text.indexOf('Settings: 3 Runden'))
  })

  it('names the Event under its notes block in the popover where both blocks show, and not where only the Event notes do (#821, review 0.16 N2)', async () => {
    await mount({ pool: [poolWithNotes, poolWithout], eventNotes: { 'g-halo': notesFromLines(['Heute nur Bo1'])!, 'g-pong': notesFromLines(['Heute Bo3'])! }, eventName: 'Spieleabend bei Sanne' })

    notesButtons(rowOf(poolList(), 'Halo'))[0]!.click()
    await flushPromises()
    expect(popover()!.textContent).toContain('Spieleabend bei Sanne')
    expect(popover()!.textContent).toContain('aus deiner Bibliothek')
    notesButtons(rowOf(poolList(), 'Halo'))[0]!.click()
    await flushPromises()

    notesButtons(rowOf(poolList(), 'Pong'))[0]!.click()
    await flushPromises()
    expect(popover()!.textContent).toContain('Heute Bo3')
    expect(popover()!.textContent).not.toContain('Spieleabend bei Sanne')
  })

  it('names the Event under its notes block in the sheet where both blocks show (#821, review 0.16 N2)', async () => {
    stubScreen(false)
    await mount({ pool: [poolWithNotes], eventNotes: { 'g-halo': notesFromLines(['Heute nur Bo1'])! }, eventName: 'Spieleabend bei Sanne' })

    notesButtons(poolList())[0]!.click()
    await flushPromises()

    expect(popover()).toBeNull()
    const text = document.querySelectorAll('[data-sheet="panel"]')[1]!.textContent!
    expect(text).toContain('Heute nur Bo1')
    expect(text).toContain('Spieleabend bei Sanne')
    expect(text).toContain('aus deiner Bibliothek')
  })

  it('follows the same map on the library cards (#732)', async () => {
    const schach = '00000000-0000-4000-8000-000000000002'
    await mount({ pool: [poolWithout], eventNotes: { [schach]: notesFromLines(['Heute nur Bo1'])! } })
    await vi.waitFor(() => expect(libraryList().querySelectorAll('li')).toHaveLength(2))

    expect(notesButtons(rowOf(libraryList(), 'Schach'))).toHaveLength(1)
    expect(notesButtons(rowOf(libraryList(), 'Retro Kart'))).toHaveLength(1)
    notesButtons(rowOf(libraryList(), 'Schach'))[0]!.click()
    await flushPromises()
    expect(popover()!.textContent).toContain('Notizen für dieses Event')
    expect(popover()!.textContent).toContain('Heute nur Bo1')
  })

  it('shows the formatted notes of a pool game in the popover (#728)', async () => {
    await mount({ pool: [{ ...halo, notes: FORMATTED_NOTES }] })

    notesButtons(poolList())[0]!.click()
    await flushPromises()

    expect(readFormatted(popover()!)).toMatchObject({ bold: 'Wichtig', items: ['Erstens', 'Zweitens'] })
  })

  it('closes its popover on Escape, keeps the picker sheet open and gives the focus back to the button', async () => {
    await mount({ pool: [poolWithNotes] })
    const trigger = notesButtons(poolList())[0]!
    trigger.click()
    await flushPromises()
    expect(popover()).not.toBeNull()

    popover()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(popover()).toBeNull()
    expect(sheet()).not.toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  // The button is the card's own, in the card's place (#859): not beside the ✓ or the ＋, and no footer „Bearbeiten“ (the Host is mid-choice here).
  describe('in the card’s place, with no footer (#859)', () => {
    it('is not beside the ✓ of a pool game', async () => {
      await mount({ pool: [poolWithNotes] })

      const trigger = notesButtons(poolList())[0]!
      expect(trigger.parentElement!.querySelector('button[aria-label="Halo auswählen"]')).toBeNull()
      expect(rowOf(poolList(), 'Halo').querySelector('button[aria-label="Halo auswählen"]')).not.toBeNull()
    })

    it('is not beside the ＋ of a library game', async () => {
      await mount({ pool: [poolWithout] })
      await vi.waitFor(() => expect(libraryList().querySelectorAll('li')).toHaveLength(2))

      const trigger = notesButtons(rowOf(libraryList(), 'Retro Kart'))[0]!
      expect(trigger.parentElement!.querySelector('button[aria-label="Retro Kart auswählen"]')).toBeNull()
    })

    it('has no „Bearbeiten“ footer in the popover of a pool game', async () => {
      await mount({ pool: [poolWithNotes] })

      notesButtons(poolList())[0]!.click()
      await flushPromises()

      expect(popover()!.textContent).not.toContain('Bearbeiten')
      expect(popover()!.querySelector('a[href*="/bearbeiten"]')).toBeNull()
    })

    it('has no „Bearbeiten“ footer in the sheet below 980 px either', async () => {
      restoreScreen()
      stubScreen(false)
      await mount({ pool: [poolWithNotes] })

      notesButtons(poolList())[0]!.click()
      await flushPromises()

      // The picker's own sheet is the first one in the document; the notes' sheet is drawn after it.
      const notesSheet = [...document.querySelectorAll<HTMLElement>('[data-sheet="panel"]')].at(-1)!
      expect(notesSheet.textContent).toContain('Settings: 3 Runden')
      expect(notesSheet.textContent).not.toContain('Bearbeiten')
    })
  })
})

// A game a ban took out of the Event (#1063, decision 26, Loser's Advantage): the library lists it, but the picker offers no way to set it, as the server refuses it.
describe('a banned game in the library list (#1063)', () => {
  const kart = libraryGame(1, 'Kart')
  const chess = libraryGame(2, 'Schach')

  beforeEach(async () => {
    signInAs({ ...kitty, canHost: true })
    await clearNuxtData('games')
    useState('game-library').value = null
    libraryGames = [kart, chess]
    libraryTags = []
  })

  it('has no select button and says „Gebannt“ instead, and the other games keep theirs', async () => {
    const { global } = eventNotesContext({ notes: null })
    page = await mountSuspended(NextGamePicker, { props: { open: true, pool: [halo], busy: false, banned: [kart.id] }, global })
    await vi.waitFor(() => expect(dialog()!.querySelectorAll('ul[aria-label="Bibliothek"] li')).toHaveLength(2))

    expect(dialog()!.querySelector('button[aria-label="Kart auswählen"]')).toBeNull()
    expect(dialog()!.querySelector('button[aria-label="Schach auswählen"]')).not.toBeNull()
    const card = [...dialog()!.querySelectorAll('ul[aria-label="Bibliothek"] li')].find(item => item.textContent!.includes('Kart'))!
    expect(card.textContent).toContain('Gebannt')
  })
})
