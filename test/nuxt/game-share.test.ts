import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GameShareList from '~/components/library/GameShareList.vue'
import GameSharePicker from '~/components/library/GameSharePicker.vue'
import GameShareSheet from '~/components/library/GameShareSheet.vue'
import { useToast } from '~/composables/shell/useToast'
import { GAME_NAME_MAX, type GameView } from '~~/shared/game'
import type { GameShareSummary } from '~~/shared/game-share'
import { signInAs } from './auth'
import { game, host, settle } from './helpers/library'

// The owner's side of a Game share (#715, spec #1042 stories 14 to 19): the picker with „Alle auswählen“, the sheet with the link and its copy button, and the list of
// running shares with their counts and „Beenden“ behind a confirmation. Sheets and dialogs are teleported, so the sheet and the list tests query the document.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const kart = game({ id: id(1), name: 'Mario Kart', tags: [{ key: 'party', label: 'Party' }] })
const tetris = game({ id: id(2), name: 'Tetris' })
const long = game({ id: id(3), name: 'L'.repeat(GAME_NAME_MAX) })
const archived = game({ id: id(4), name: 'Altes Spiel', archived: true })

const share = (n: number, count: number): GameShareSummary => ({
  id: id(100 + n),
  token: `Token${String(n).padStart(11, '0')}`,
  url: `http://localhost/bibliothek/teilen/Token${String(n).padStart(11, '0')}`,
  count,
  createdAt: '2026-11-20T18:00:00.000Z',
})

// One endpoint per path for the file; each test sets what it answers.
let library: GameView[] = []
let shares: GameShareSummary[] = []
let refuse = false
const posted = vi.fn()
const ended = vi.fn()

registerEndpoint('/api/games', { method: 'GET', handler: () => ({ games: library, tagsInUse: [{ key: 'party', label: 'Party' }], eventCounts: {}, lastPlayed: {} }) })
registerEndpoint('/api/game-shares', { method: 'GET', handler: () => shares })
registerEndpoint('/api/game-shares', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event) as { gameIds: string[] }
    posted(body)
    if (refuse) throw createError({ statusCode: 400, statusMessage: 'invalid_share_games' })
    const made = { ...share(9, body.gameIds.length) }
    shares = [...shares, made]
    return made
  },
})
// One DELETE endpoint per token the list tests show (a pattern route is not matched).
for (const n of [1, 2]) {
  const { token } = share(n, 0)
  registerEndpoint(`/api/game-shares/${token}`, {
    method: 'DELETE',
    handler: () => {
      ended(token)
      shares = shares.filter(each => each.token !== token)
      return null
    },
  })
}

const buttonNamed = (root: ParentNode, name: string) =>
  [...root.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === name) as HTMLButtonElement | undefined

beforeEach(async () => {
  document.body.innerHTML = ''
  signInAs(host)
  library = []
  shares = []
  refuse = false
  posted.mockReset()
  ended.mockReset()
  useState('toasts').value = []
  await refreshGameLibrary()
})

describe('the picker (GameSharePicker)', () => {
  async function picker() {
    const page = await mountSuspended(GameSharePicker)
    await settle(page)
    await flushPromises()
    return page
  }
  const status = (page: VueWrapper) => page.get('[role="status"]').text()
  const make = (page: VueWrapper) => page.findAll('button').find(button => button.text() === 'Link erstellen')!

  it('offers nothing to pick in an empty library: „Alle auswählen“ and „Link erstellen“ wait', async () => {
    const page = await picker()

    expect(buttonNamed(page.element, 'Alle auswählen')?.disabled).toBe(true)
    expect(status(page)).toBe('0 Spiele ausgewählt')
    expect(make(page).attributes('disabled')).toBeDefined()
  })

  it('ticks one game, says so in the singular, and hands its id on', async () => {
    library = [kart]
    await refreshGameLibrary()
    const page = await picker()

    buttonNamed(page.element, 'Mario Kart auswählen')!.click()
    await flushPromises()

    expect(status(page)).toBe('1 Spiel ausgewählt')
    expect(buttonNamed(page.element, 'Mario Kart abwählen')).toBeDefined()
    await make(page).trigger('click')
    expect(page.emitted('confirm')).toEqual([[[kart.id]]])
  })

  it('unticks a ticked game', async () => {
    library = [kart, tetris]
    await refreshGameLibrary()
    const page = await picker()

    buttonNamed(page.element, 'Tetris auswählen')!.click()
    await flushPromises()
    buttonNamed(page.element, 'Tetris abwählen')!.click()
    await flushPromises()

    expect(status(page)).toBe('0 Spiele ausgewählt')
  })

  it('ticks every game that is not Archived with „Alle auswählen“, the longest name too', async () => {
    library = [kart, tetris, long, archived]
    await refreshGameLibrary()
    const page = await picker()

    expect(page.text()).not.toContain('Altes Spiel')
    buttonNamed(page.element, 'Alle auswählen')!.click()
    await flushPromises()

    expect(status(page)).toBe('3 Spiele ausgewählt')
    await make(page).trigger('click')
    expect(page.emitted('confirm')![0]![0]).toEqual(expect.arrayContaining([kart.id, tetris.id, long.id]))
    expect(page.emitted('confirm')![0]![0]).toHaveLength(3)
  })

  it('ticks only the games the search leaves on the list, and keeps what was ticked before', async () => {
    library = [kart, tetris, long]
    await refreshGameLibrary()
    const page = await picker()

    buttonNamed(page.element, `${long.name} auswählen`)!.click()
    await page.get('input[type="search"]').setValue('tet')
    await flushPromises()
    buttonNamed(page.element, 'Alle auswählen')!.click()
    await flushPromises()

    expect(status(page)).toBe('2 Spiele ausgewählt')
    await make(page).trigger('click')
    expect([...page.emitted('confirm')![0]![0] as string[]].sort()).toEqual([tetris.id, long.id].sort())
  })

  it('keeps the browser\'s own „Alle“, which clears the filters, apart from „Alle auswählen“', async () => {
    library = [kart, tetris]
    await refreshGameLibrary()
    const page = await picker()

    await page.get('input[type="search"]').setValue('tet')
    buttonNamed(page.element, 'Alle')!.click()
    await flushPromises()

    expect(status(page)).toBe('0 Spiele ausgewählt')
    expect(page.text()).toContain('Mario Kart')
  })
})

describe('the sheet (GameShareSheet)', () => {
  async function sheet() {
    const page = await mountSuspended(GameShareSheet, { props: { open: true } })
    await vi.waitFor(() => expect(document.querySelector('[aria-busy="true"]')).toBeNull())
    await flushPromises()
    return page
  }
  const dialog = () => document.querySelector('[role="dialog"]')!

  it('makes the share from the picked games and shows its link with a copy button', async () => {
    library = [kart, tetris]
    await refreshGameLibrary()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await sheet()

    buttonNamed(dialog(), 'Alle auswählen')!.click()
    await flushPromises()
    buttonNamed(dialog(), 'Link erstellen')!.click()
    await vi.waitFor(() => expect(dialog().querySelector('input[readonly]')).not.toBeNull())

    expect(posted).toHaveBeenCalledWith({ gameIds: [kart.id, tetris.id] })
    const field = dialog().querySelector('input[readonly]') as HTMLInputElement
    expect(field.value).toBe(share(9, 2).url)
    expect(field.getAttribute('aria-label')).toBe('Link zu deinen Spielen')
    expect(dialog().textContent).toContain('Er bietet 2 Spiele an, bis du ihn beendest.')

    buttonNamed(dialog(), 'Link kopieren')!.click()
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(share(9, 2).url)
    expect(useToast().toasts.value.at(-1)?.text).toBe('Link kopiert')
  })

  it('says one game in the singular', async () => {
    library = [kart]
    await refreshGameLibrary()
    await sheet()

    buttonNamed(dialog(), 'Mario Kart auswählen')!.click()
    await flushPromises()
    buttonNamed(dialog(), 'Link erstellen')!.click()
    await vi.waitFor(() => expect(dialog().textContent).toContain('Er bietet 1 Spiel an'))
  })

  it('keeps the picker and says why when the share is refused', async () => {
    library = [kart]
    await refreshGameLibrary()
    refuse = true
    await sheet()

    buttonNamed(dialog(), 'Mario Kart auswählen')!.click()
    await flushPromises()
    buttonNamed(dialog(), 'Link erstellen')!.click()
    await vi.waitFor(() => expect(dialog().textContent).toContain('Ein Spiel deiner Auswahl ist nicht mehr in der Bibliothek.'))

    expect(dialog().querySelector('input[readonly]')).toBeNull()
    expect(buttonNamed(dialog(), 'Link erstellen')).toBeDefined()
  })
})

describe('the list (GameShareList)', () => {
  async function list() {
    const page = await mountSuspended(GameShareList)
    await flushPromises()
    return page
  }
  const confirmDialog = () => document.querySelector('[role="dialog"]')

  it('shows nothing without a share', async () => {
    const page = await list()

    expect(page.text()).toBe('')
  })

  it('shows each share with the number of games it offers and its link', async () => {
    shares = [share(1, 1), share(2, 2)]
    const page = await list()

    const items = page.findAll('li')
    expect(items).toHaveLength(2)
    expect(items[0]!.text()).toContain('1 Spiel')
    expect(items[0]!.text()).toContain('seit 20. Nov. 2026')
    expect(items[1]!.text()).toContain('2 Spiele')
    expect((items[1]!.get('input').element as HTMLInputElement).value).toBe(share(2, 2).url)
    expect(items[1]!.findAll('button').some(button => button.text() === 'Link kopieren')).toBe(true)
  })

  it('ends a share only after the confirmation, and the list loses it', async () => {
    shares = [share(1, 1), share(2, 2)]
    const page = await list()

    await page.get('button[aria-label="Link mit 2 Spielen beenden"]').trigger('click')
    await flushPromises()
    expect(ended).not.toHaveBeenCalled()
    expect(confirmDialog()?.textContent).toContain('Link beenden?')

    buttonNamed(confirmDialog()!, 'Beenden')!.click()
    await vi.waitFor(() => expect(page.findAll('li')).toHaveLength(1))

    expect(ended).toHaveBeenCalledWith(share(2, 2).token)
    expect(useToast().toasts.value.at(-1)?.text).toBe('Beendet.')
  })

  it('keeps the share when the confirmation is cancelled', async () => {
    shares = [share(1, 1)]
    const page = await list()

    await page.get('button[aria-label="Link mit 1 Spiel beenden"]').trigger('click')
    await flushPromises()
    buttonNamed(confirmDialog()!, 'Abbrechen')!.click()
    await flushPromises()

    expect(confirmDialog()).toBeNull()
    expect(ended).not.toHaveBeenCalled()
    expect(page.findAll('li')).toHaveLength(1)
  })
})
