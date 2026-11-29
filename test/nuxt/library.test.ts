import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import type { DOMWrapper, VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DetailPage from '~/pages/bibliothek/[id]/index.vue'
import EditPage from '~/pages/bibliothek/[id]/bearbeiten.vue'
import LibraryPage from '~/pages/bibliothek/index.vue'
import NewGamePage from '~/pages/bibliothek/neu.vue'
import { GAME_NAME_MAX, type GameTag, type GameView } from '~~/shared/game'
import type { GameShareSummary } from '~~/shared/game-share'
import { notesFromLines } from '~~/shared/notes-doc'
import { kitty, signInAs } from './auth'
import { restoreScreen, stubScreen } from './event-page'
import { BLANK_NOTES, FORMATTED_HREF, FORMATTED_NOTES, readFormatted } from './helpers/formatted-notes'
import { game, host, settle } from './helpers/library'

const withClip = game({ id: '00000000-0000-4000-8000-0000000000a2', name: 'Counter-Strike 2', youtubeId: 'dQw4w9WgXcQ', clipStart: 72, clipLength: 30 })
const withoutClip = game({ id: '00000000-0000-4000-8000-0000000000a3', name: 'Brettspiel' })

// One endpoint per path for the file (a second registration is not replaced); each test sets what it returns.
// The list is every game; the browser filters it (#173), so the tests look at the rendered cards.
let list: { games: GameView[], tagsInUse?: GameTag[], eventCounts?: Record<string, number>, lastPlayed?: Record<string, string> } = { games: [] }
let listMode: 'ok' | 'hang' = 'ok'
let detail: GameView | null = withClip
const patched = vi.fn()
// The Host's running Game shares (#715), listed above the games.
let shareList: GameShareSummary[] = []

registerEndpoint('/api/game-shares', { method: 'GET', handler: () => shareList })

registerEndpoint('/api/games', {
  method: 'GET',
  handler: () => {
    if (listMode === 'hang') return new Promise(() => {})
    return { games: list.games, tagsInUse: list.tagsInUse ?? [], eventCounts: list.eventCounts ?? {}, lastPlayed: list.lastPlayed ?? {} }
  },
})
registerEndpoint(`/api/games/${withClip.id}`, {
  method: 'PATCH',
  handler: async (event) => {
    const body = await readBody(event)
    patched(body)
    return { ...withClip, name: body.name }
  },
})
registerEndpoint(`/api/games/${withClip.id}`, {
  method: 'GET',
  handler: () => {
    if (!detail) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
    return detail
  },
})
registerEndpoint('/api/games/00000000-0000-4000-8000-0000000000ff', {
  method: 'GET',
  handler: () => {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  },
})

describe('the library page', () => {
  beforeEach(async () => {
    signInAs(host)
    list = { games: [] }
    listMode = 'ok'
    detail = withClip
    shareList = []
    await clearNuxtData('games')
    await clearNuxtData('game-shares')
    useState('game-library').value = null
    await clearNuxtData(`game-${withClip.id}`)
  })

  it('shows a Member without the Host permission the generic Construction page and asks for nothing', async () => {
    signInAs(kitty)
    list = { games: [withClip] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })

    expect(page.get('h1').text()).toBe('Hier wird noch gebaut.')
    expect(page.text()).not.toContain('Counter-Strike 2')
  })

  it('lists the Host\'s Game shares above the games and opens the picker from „Spiele teilen“ (#715)', async () => {
    list = { games: [withClip] }
    shareList = [{ id: '00000000-0000-4000-8000-0000000000c1', token: 'AbCdEfGhIjKlMnOp', url: 'http://localhost/bibliothek/teilen/AbCdEfGhIjKlMnOp', count: 3, createdAt: '2026-11-20T18:00:00.000Z' }]

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)
    await vi.waitFor(() => expect(page.text()).toContain('Geteilte Spiele'))

    expect(page.get('section').text()).toContain('3 Spiele')
    const open = page.findAll('button').find(button => button.text() === 'Spiele teilen')!
    await open.trigger('click')
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Alle auswählen'))
  })

  it('shows the Platform admin the library', async () => {
    signInAs({ ...kitty, canHost: true, isAdmin: true })

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(page.get('h1').text()).toBe('Bibliothek')
  })

  it('shows the Host the cards, linked to the game, with the YouTube thumbnail or the placeholder', async () => {
    list = { games: [withoutClip, withClip] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(page.get('h1').text()).toBe('Bibliothek')
    // No line above the title (#804): the title says where the User is.
    expect(page.get('h1').element.previousElementSibling).toBeNull()
    expect(page.text()).not.toContain('Deine Spiele')
    const cards = page.findAll('main li')
    expect(cards.map(card => card.text())).toEqual(['Brettspiel', 'Counter-Strike 2'])
    expect(cards[1]!.get('a').attributes('href')).toBe(`/bibliothek/${withClip.id}`)
    expect(cards[1]!.get('img').attributes('src')).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')
    expect(cards[0]!.find('img').exists()).toBe(false)
    expect(cards[0]!.find('[data-cover="placeholder"]').exists()).toBe(true)
    // The card can be clicked, so it lifts on hover (#608); the card's root, not the buttons inside it.
    expect(cards.map(card => card.element.firstElementChild!.classList.contains('lift'))).toEqual([true, true])
  })

  describe('the „in N Events“ marker (#733)', () => {
    async function openLibrary() {
      const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
      await settle(page)
      return page
    }

    it('shows no marker on a card whose game has no count, and none when the list carries no counts', async () => {
      list = { games: [withClip] }

      const page = await openLibrary()

      expect(page.get('main li').text()).toBe('Counter-Strike 2')
    })

    it('shows „in 1 Event“ and „in 2 Events“ on the card of a game with that count', async () => {
      for (const [count, text] of [[1, 'in 1 Event'], [2, 'in 2 Events']] as const) {
        list = { games: [withClip], eventCounts: { [withClip.id]: count } }
        await clearNuxtData('games')
        useState('game-library').value = null

        const page = await openLibrary()

        expect(page.get('main li').text()).toBe(`Counter-Strike 2${text}`)
        page.unmount()
      }
    })

    it('marks only the card of the game that has a count', async () => {
      list = { games: [withoutClip, withClip], eventCounts: { [withClip.id]: 2 } }

      const page = await openLibrary()

      expect(page.findAll('main li').map(card => card.text())).toEqual(['Brettspiel', 'Counter-Strike 2in 2 Events'])
    })
  })

  describe('the „zuletzt am“ pill (#900)', () => {
    const PLAYED = '2026-11-02T23:30:00.000Z'

    async function openLibrary() {
      const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
      await settle(page)
      return page
    }

    it('shows the Berlin day on the card of a played game, with and without a count', async () => {
      list = { games: [withClip], lastPlayed: { [withClip.id]: PLAYED } }
      const alone = await openLibrary()
      expect(alone.get('main li').text()).toBe('Counter-Strike 2zuletzt am 3. Nov. 2026')
      alone.unmount()

      list = { games: [withClip], eventCounts: { [withClip.id]: 2 }, lastPlayed: { [withClip.id]: PLAYED } }
      await clearNuxtData('games')
      useState('game-library').value = null
      const both = await openLibrary()
      expect(both.get('main li').text()).toBe('Counter-Strike 2in 2 Eventszuletzt am 3. Nov. 2026')
    })

    it('shows neither pill on a game without a key, and marks only the played game', async () => {
      list = { games: [withoutClip, withClip], lastPlayed: { [withClip.id]: PLAYED } }

      const page = await openLibrary()

      expect(page.findAll('main li').map(card => card.text())).toEqual(['Brettspiel', 'Counter-Strike 2zuletzt am 3. Nov. 2026'])
    })
  })

  it('shows the uploaded image on the card, over the YouTube thumbnail (#143)', async () => {
    list = { games: [{ ...withClip, imageUrl: '/api/images/a2-abc.webp' }] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(page.get('main li img').attributes('src')).toBe('/api/images/a2-abc.webp')
  })

  it('leads to the form with „Spiel anlegen“', async () => {
    list = { games: [withClip] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    const cta = page.findAll('main a').find(link => link.text().includes('Spiel anlegen'))
    expect(cta?.attributes('href')).toBe('/bibliothek/neu')
  })

  it('shows skeleton cards on a busy grid while the list loads', async () => {
    listMode = 'hang'

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })

    const busy = page.get('[aria-busy="true"]')
    expect(busy.attributes('aria-label')).toBe('Bibliothek lädt')
    expect(busy.findAll('[aria-hidden="true"]').length).toBeGreaterThanOrEqual(6)
  })

  it('shows the empty state with the way to the first game', async () => {
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(page.text()).toContain('Die Bibliothek ist leer.')
    const cta = page.findAll('main a').filter(link => link.text().includes('Spiel anlegen'))
    expect(cta.length).toBeGreaterThan(0)
    expect(cta.every(link => link.attributes('href') === '/bibliothek/neu')).toBe(true)
  })

  // The aura marks the one button of the page's head that starts something new (#471, spec #621): never two on a page.
  it('puts the aura on the head button alone, the page has exactly one', async () => {
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    const head = page.findAll('header').find(element => element.find('h1').exists())!
    const auras = page.findAll('.aura')
    expect(auras.length).toBe(1)
    expect(auras[0]!.attributes('href')).toBe('/bibliothek/neu')
    expect(auras[0]!.element.closest('header')).toBe(head.element)
  })

  // The empty state's „Spiel anlegen“ is a plain button, so the page never shows two auras (#471).
  it('gives the empty state’s create button no aura', async () => {
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    const emptyAction = page.findAll('a').filter(link => link.text().includes('Spiel anlegen') && link.element.closest('header') === null)
    expect(emptyAction.length).toBeGreaterThan(0)
    expect(emptyAction.every(link => !link.classes().includes('aura'))).toBe(true)
  })

  it('keeps the aura on the head button once the library has a game, and the page still has exactly one', async () => {
    list = { games: [withClip] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    const head = page.findAll('header').find(element => element.find('h1').exists())!
    expect(page.findAll('.aura').length).toBe(1)
    expect(head.get('a[href="/bibliothek/neu"]').classes()).toContain('aura')
  })
})

describe('the game page', () => {
  beforeEach(async () => {
    signInAs(host)
    detail = withClip
    await clearNuxtData(`game-${withClip.id}`)
  })

  it('shows the name, the clip length and the excerpt of the clip, and no creator line (#724)', async () => {
    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.get('h1').text()).toBe('Counter-Strike 2')
    expect(page.text()).toContain('Clip 30 s')
    expect(page.text()).not.toContain('Angelegt von')
    expect(page.text()).toContain('Zuletzt aktualisiert: Januar 2026')
    expect(page.text()).toContain('Ausschnitt 1:12 – 1:42')
    expect(page.get('a[href="/bibliothek"]').text()).toContain('Bibliothek')
  })

  it('shows the month of the last change in Berlin time as one line without a name (#805)', async () => {
    // 23:30 UTC on 31 Oct is already 1 Nov in Berlin.
    detail = { ...withClip, updatedAt: '2026-10-31T23:30:00.000Z' }
    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    const line = page.findAll('p').find(element => element.text().startsWith('Zuletzt aktualisiert'))
    expect(line?.text()).toBe('Zuletzt aktualisiert: November 2026')
    expect(page.text()).not.toContain('Angelegt von')
  })

  // The longest name allowed, without a space, made the heading wider than the page at 390 px (b337, #332): the heading breaks inside the word.
  it('lets the heading break a longest-allowed name without spaces', async () => {
    detail = { ...withClip, name: 'W'.repeat(GAME_NAME_MAX) }
    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.get('h1').text()).toBe('W'.repeat(GAME_NAME_MAX))
    expect(page.get('h1').classes()).toContain('[overflow-wrap:anywhere]')
  })

  it('shows a game without a clip with the placeholder and no preview', async () => {
    detail = { ...withClip, youtubeId: null, clipStart: 0 }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.text()).not.toContain('Ausschnitt')
    expect(page.text()).not.toContain('Clip 30 s')
    expect(page.find('[data-cover="placeholder"]').exists()).toBe(true)
  })

  it('shows the uploaded image next to the clip (#143)', async () => {
    detail = { ...withClip, imageUrl: '/api/images/a2-abc.webp' }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.find('img[src="/api/images/a2-abc.webp"]').exists()).toBe(true)
    expect(page.text()).toContain('Ausschnitt 1:12 – 1:42')
  })

  it('shows the uploaded image of a game without a clip instead of the placeholder (#143)', async () => {
    detail = { ...withClip, youtubeId: null, clipStart: 0, imageUrl: '/api/images/a2-abc.webp' }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.find('img[src="/api/images/a2-abc.webp"]').exists()).toBe(true)
    expect(page.find('[data-cover="placeholder"]').exists()).toBe(false)
  })

  it('shows the notes under „Notizen“ with their line breaks, as the Host wrote them (#223)', async () => {
    detail = { ...withClip, notes: notesFromLines(['Settings: 3 Runden', 'Warmup: Lobby', '', 'Win: meiste Punkte']) }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    const heading = page.findAll('h2').find(el => el.text() === 'Notizen')
    expect(heading).toBeDefined()
    const section = page.findAll('section').find(el => el.text().includes('Settings'))!
    expect(section.findAll('p').map(el => el.element.textContent)).toEqual(['Settings: 3 Runden', 'Warmup: Lobby', '', 'Win: meiste Punkte'])
  })

  it('shows formatted notes: an h3 under the h2 „Notizen“, the list, the bold text and a link that opens a new tab (#728)', async () => {
    detail = { ...withClip, notes: FORMATTED_NOTES }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    const section = page.findAll('section').find(el => el.text().includes('Vorab'))!
    expect(section.get('h2').text()).toBe('Notizen')
    expect(readFormatted(section.element)).toEqual({
      heading: 'h3',
      headingText: 'Regeln',
      items: ['Erstens', 'Zweitens'],
      bold: 'Wichtig',
      link: { text: 'nachlesen', href: FORMATTED_HREF, target: '_blank', rel: 'noopener noreferrer' },
    })
  })

  it('draws the notes section in the designed look: a Lilita 26 h2, „Nur du siehst das“, a paper-2 panel, the notes at md below 980 (#729)', async () => {
    stubScreen(false)
    try {
      detail = { ...withClip, notes: FORMATTED_NOTES }

      const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
      await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

      const section = page.findAll('section').find(el => el.text().includes('Vorab'))!
      expect(section.get('h2').classes()).toEqual(expect.arrayContaining(['font-display', 'text-[26px]']))
      expect(section.text()).toContain('Nur du siehst das')
      const panel = section.get('.cp-note').element.parentElement!
      expect(panel.classList).toContain('bg-paper-2')
      expect(panel.classList).toContain('rounded-[12px]')
      expect(panel.className).toContain('px-[18px]')
      expect(section.get('.cp-note').classes()).toContain('cp-note--md')
      expect(section.get('.cp-note').classes()).not.toContain('cp-note--lg')
    }
    finally {
      restoreScreen()
    }
  })

  it('shows the notes at lg from 980 up (#729)', async () => {
    const setWide = stubScreen(true)
    try {
      detail = { ...withClip, notes: FORMATTED_NOTES }

      const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
      await vi.waitFor(() => expect(page.find('.cp-note--lg').exists()).toBe(true))

      expect(page.findAll('.cp-note--lg')).toHaveLength(1)
      expect(page.find('.cp-note--md').exists()).toBe(false)
      setWide(false)
      await vi.waitFor(() => expect(page.find('.cp-note--md').exists()).toBe(true))
    }
    finally {
      restoreScreen()
    }
  })

  it.each(BLANK_NOTES)('shows no „Notizen“ section for notes without a visible character (#728)', async (blank) => {
    detail = { ...withClip, notes: blank }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.findAll('h2').some(el => el.text() === 'Notizen')).toBe(false)
  })

  it('shows notes as plain text: no formatting and no links', async () => {
    detail = { ...withClip, notes: notesFromLines(['Hausregel: <b>nur Teams</b> und https://example.com']) }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.text()).toContain('Hausregel: <b>nur Teams</b> und https://example.com')
    // The switch „Archiviert“ (#467) has a `<b>` label of its own: only a bold „nur Teams“ would be the notes' markup.
    expect(page.findAll('b').some(bold => bold.text() === 'nur Teams')).toBe(false)
    expect(page.find('a[href="https://example.com"]').exists()).toBe(false)
  })

  it('shows no „Notizen“ section for a game without notes', async () => {
    detail = { ...withClip, notes: null }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.findAll('h2').some(el => el.text() === 'Notizen')).toBe(false)
  })

  it('looks like any missing page when the game does not exist', async () => {
    const page = await mountSuspended(DetailPage, { route: '/bibliothek/00000000-0000-4000-8000-0000000000ff' })

    await vi.waitFor(() => expect(page.get('h1').text()).toBe('Hier wird noch gebaut.'))
  })

  it('shows a Member without the Host permission the generic Construction page', async () => {
    signInAs(kitty)

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })

    expect(page.get('h1').text()).toBe('Hier wird noch gebaut.')
  })
})

describe('the new game page', () => {
  it('shows a Member without the Host permission the generic Construction page', async () => {
    signInAs(kitty)

    const page = await mountSuspended(NewGamePage, { route: '/bibliothek/neu' })

    expect(page.get('h1').text()).toBe('Hier wird noch gebaut.')
    expect(page.find('input').exists()).toBe(false)
  })

  it('says the game is in the library and opens it after saving', async () => {
    signInAs(host)
    registerEndpoint('/api/games', { method: 'POST', handler: () => withClip })
    useState('toasts').value = []
    const page = await mountSuspended(NewGamePage, { route: '/bibliothek/neu' })
    const name = page.findAll('label').find(label => label.text() === 'Titel')!
    await page.get(`[id="${name.attributes('for')}"]`).setValue('Counter-Strike 2')

    await page.get('form').trigger('submit')

    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe(`/bibliothek/${withClip.id}`))
    expect(useState<{ text: string }[]>('toasts').value.map(toast => toast.text)).toEqual(['Counter-Strike 2 ist in der Bibliothek.'])
  })

  it('shows the Host the form under „Spiel anlegen“', async () => {
    signInAs(host)

    const page = await mountSuspended(NewGamePage, { route: '/bibliothek/neu' })

    expect(page.get('h1').text()).toBe('Spiel anlegen')
    expect(page.get('h1').element.parentElement!.children).toHaveLength(1)
    expect(page.text()).toContain('Bibliothek')
    expect(page.find('input').exists()).toBe(true)
  })
})

const tagged = (n: number) => Array.from({ length: n }, (_, index) => ({ key: `tag ${index + 1}`, label: `Tag ${index + 1}` }))

const withPlayers = game({ id: '00000000-0000-4000-8000-0000000000a4', name: 'Halo', playersMin: 2, playersMax: 10, suitabilities: ['teams', 'ffa'] })

describe('the library cards and filters (#142, #173)', () => {
  beforeEach(async () => {
    signInAs(host)
    // The test before may have navigated away (to a game); each filter test starts on the library page.
    await useRouter().push('/bibliothek')
    list = { games: [withClip] }
    listMode = 'ok'
    await clearNuxtData('games')
    useState('game-library').value = null
  })

  const names = (page: VueWrapper) => page.findAll('main ul li').map(card => card.get('b, a').text())
  const chip = (page: VueWrapper, text: string) => page.findAll('main button').find(button => button.text() === text)!
  const query = () => useRouter().currentRoute.value.query

  it('shows the card name as plain text: a link without the pill border, with a visible focus ring', async () => {
    list = { games: [withClip] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    const name = page.get('main li a')
    expect(name.text()).toBe('Counter-Strike 2')
    expect(name.attributes('href')).toBe(`/bibliothek/${withClip.id}`)
    expect(name.classes()).not.toContain('outline-memphis')
    expect(name.classes()).toContain('focus-visible:focus-ring')
  })

  it('gives every select of the filter bar room between the chevron and the border', async () => {
    list = { games: [withClip, withPlayers] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    for (const label of ['Spielerzahl', 'Passt zu', 'Tag']) {
      expect(page.get(`select[aria-label="${label}"]`).classes()).toContain('pr-9')
    }
  })

  it('shows the player count and the Suitabilities on the card, as a list in order', async () => {
    list = { games: [withPlayers, withClip] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    const [halo, cs] = page.findAll('main li')
    expect(halo!.text()).toContain('bis 10')
    expect(halo!.text()).toContain('Teams, FFA')
    expect(cs!.text()).not.toContain('Teams')
  })

  it('counts a library of one game in the singular in the search (#268)', async () => {
    list = { games: [withClip] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(page.get('input[type="search"]').attributes('placeholder')).toBe('1 Spiel durchsuchen')
  })

  it('shows the search with the number of games in the library, and the filter chips', async () => {
    list = { games: [withClip, withoutClip, withPlayers] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(page.get('input[type="search"]').attributes('placeholder')).toBe('3 Spiele durchsuchen')
    const chips = page.findAll('main button, main select').map(item => item.text())
    expect(chips).toEqual(expect.arrayContaining(['Alle']))
    expect(chips).not.toContain('Von mir')
    expect(page.find('select[aria-label="Spielerzahl"]').exists()).toBe(true)
    expect(page.find('select[aria-label="Passt zu"]').exists()).toBe(true)
    expect(page.find('select[aria-label="Tag"]').exists()).toBe(true)
  })

  it('filters the cards on every keystroke and writes the search to the address after a short pause', async () => {
    list = { games: [withClip, withoutClip, withPlayers] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    await page.get('input[type="search"]').setValue('counter')

    expect(names(page)).toEqual(['Counter-Strike 2'])
    expect(query().q).toBeUndefined()
    await vi.waitFor(() => expect(query().q).toBe('counter'), { timeout: 5000 })
  })

  it('has no „Von mir“ chip: every game in the library is the viewer’s own (#724)', async () => {
    list = { games: [withClip, withPlayers] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(page.findAll('main button').map(item => item.text())).not.toContain('Von mir')
    expect(names(page)).toEqual(['Counter-Strike 2', 'Halo'])
  })

  it('keeps the games of the Passt zu picked in its menu', async () => {
    list = { games: [withClip, withPlayers] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    await page.get('select[aria-label="Passt zu"]').setValue('ffa')

    expect(names(page)).toEqual(['Halo'])
    await vi.waitFor(() => expect(query().suitability).toBe('ffa'))
  })

  it('keeps the games whose range covers the player count picked in its menu, and shows it on the chip', async () => {
    list = { games: [withClip, withPlayers, withoutClip] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    await page.get('select[aria-label="Spielerzahl"]').setValue('3')

    expect(names(page)).toEqual(['Halo'])
    expect(page.get('select[aria-label="Spielerzahl"]').text()).toContain('3 Spielende')
    await vi.waitFor(() => expect(query().players).toBe('3'))
  })

  it('takes the filters from the address, so reload and back keep them, and ignores a mine=1 from an old address (#724)', async () => {
    list = { games: [withClip, withPlayers, withoutClip] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek?q=halo&players=3&suitability=ffa&mine=1' })
    await settle(page)

    expect(names(page)).toEqual(['Halo'])
    expect((page.get('input[type="search"]').element as HTMLInputElement).value).toBe('halo')
    expect((page.get('select[aria-label="Passt zu"]').element as HTMLSelectElement).value).toBe('ffa')
    expect(page.findAll('main button').map(item => item.text())).not.toContain('Von mir')
    expect(query().mine).toBe('1')
  })

  it('follows the address when back changes the search', async () => {
    list = { games: [withClip, withPlayers] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek?q=halo' })
    await settle(page)
    expect(names(page)).toEqual(['Halo'])

    await useRouter().push('/bibliothek?q=counter')

    await vi.waitFor(() => expect(names(page)).toEqual(['Counter-Strike 2']))
    expect((page.get('input[type="search"]').element as HTMLInputElement).value).toBe('counter')
  })

  it('„Alle“ clears the search and every filter', async () => {
    list = { games: [withClip, withPlayers] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek?q=halo&suitability=ffa' })
    await settle(page)

    await chip(page, 'Alle').trigger('click')

    expect(names(page)).toEqual(['Counter-Strike 2', 'Halo'])
    await vi.waitFor(() => expect(query()).toEqual({}))
  })

  it('shows „Keine Treffer“ with the search text when nothing matches it', async () => {
    list = { games: [withClip, withoutClip] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek?q=Stardew%20Valley' })
    await settle(page)

    expect(page.findAll('h2').map(heading => heading.text())).toContain('„Stardew Valley“ kennen wir noch nicht.')
    expect(page.text()).toContain('Anders schreiben oder das Spiel neu anlegen.')
    expect(page.findAll('main a').some(link => link.text().includes('Spiel anlegen'))).toBe(true)
  })

  it('shows „Nix gefunden.“ when only a filter keeps every game out', async () => {
    list = { games: [withClip, withoutClip] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek?suitability=ffa' })
    await settle(page)

    expect(page.findAll('h2').map(heading => heading.text())).toContain('Nix gefunden.')
    expect(page.text()).not.toContain('Die Bibliothek ist leer.')
  })

  it('shows the empty library state, not „Keine Treffer“, when the library has no games', async () => {
    list = { games: [] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(page.findAll('h2').map(heading => heading.text())).toContain('Die Bibliothek ist leer.')
    expect(page.text()).not.toContain('Nix gefunden.')
  })
})

describe('the Tag filter (#336)', () => {
  beforeEach(async () => {
    signInAs(host)
    await useRouter().push('/bibliothek')
    listMode = 'ok'
    list = { games: [] }
    await clearNuxtData('games')
    useState('game-library').value = null
  })

  const names = (page: VueWrapper) => page.findAll('main ul li').map(card => card.get('b, a').text())
  const chip = (page: VueWrapper, text: string) => page.findAll('main button').find(button => button.text() === text)!
  const query = () => useRouter().currentRoute.value.query
  const tagSelect = (page: VueWrapper) => page.get('select[aria-label="Tag"]')
  const options = (page: VueWrapper) => page.findAll('select[aria-label="Tag"] option')

  const tag = (key: string, label: string): GameTag => ({ key, label })
  const retro = tag('retro', 'Retro')
  const coopTag = tag('co-op', 'Co-op')
  const angerTag = tag('ärger', 'Ärger')
  const pandemie = game({ id: '00000000-0000-4000-8000-0000000000b1', name: 'Pandemie', tags: [coopTag] })
  const kart = game({ id: '00000000-0000-4000-8000-0000000000b2', name: 'Retro Kart', tags: [retro] })
  const brettspiel = game({ id: '00000000-0000-4000-8000-0000000000b3', name: 'Brettspiel', tags: [tag('kurz', 'Zeitsparend')] })

  it('offers the Tags in use by label in German order, the keys as values, behind a placeholder', async () => {
    list = { games: [pandemie, kart], tagsInUse: [retro, coopTag, angerTag] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(options(page).map(option => option.text())).toEqual(['Tag', 'Ärger', 'Co-op', 'Retro'])
    expect(options(page).map(option => (option.element as HTMLOptionElement).value)).toEqual(['', 'ärger', 'co-op', 'retro'])
  })

  it('keeps the select with only the placeholder when no Tag is in use', async () => {
    list = { games: [withClip], tagsInUse: [] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(options(page).map(option => option.text())).toEqual(['Tag'])
  })

  it('keeps the games carrying the Tag picked in the select, shows the chip on, and puts the key in the address', async () => {
    list = { games: [pandemie, kart, withClip], tagsInUse: [coopTag, retro] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    await tagSelect(page).setValue('co-op')

    expect(names(page)).toEqual(['Pandemie'])
    expect(tagSelect(page).classes()).toContain('bg-ink')
    await vi.waitFor(() => expect(query().tag).toBe('co-op'))
  })

  it('finds a game by a Tag label typed in the search, and not by the Tag key', async () => {
    list = { games: [brettspiel, kart], tagsInUse: [tag('kurz', 'Zeitsparend'), retro] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    await page.get('input[type="search"]').setValue('zeitspar')

    expect(names(page)).toEqual(['Brettspiel'])
  })

  it('does not find a game by a Tag key that no label spells', async () => {
    list = { games: [brettspiel, kart], tagsInUse: [tag('kurz', 'Zeitsparend'), retro] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    await page.get('input[type="search"]').setValue('kurz')

    expect(names(page)).toEqual([])
  })

  it('takes the Tag from the address on reload, normalised to its key, and ignores an empty one', async () => {
    list = { games: [pandemie, kart], tagsInUse: [coopTag, retro] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek?tag=co-op' })
    await settle(page)
    expect(names(page)).toEqual(['Pandemie'])
    expect((tagSelect(page).element as HTMLSelectElement).value).toBe('co-op')

    const typed = await mountSuspended(LibraryPage, { route: '/bibliothek?tag=Co-op' })
    await settle(typed)
    expect(names(typed)).toEqual(['Pandemie'])
    expect((tagSelect(typed).element as HTMLSelectElement).value).toBe('co-op')

    for (const route of ['/bibliothek?tag=%20', '/bibliothek?tag=']) {
      const blank = await mountSuspended(LibraryPage, { route })
      await settle(blank)
      expect(names(blank)).toEqual(['Pandemie', 'Retro Kart'])
    }
  })

  it('follows back and forward through the address without a reload', async () => {
    list = { games: [pandemie, kart], tagsInUse: [coopTag, retro] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek?tag=co-op' })
    await settle(page)

    await useRouter().push('/bibliothek?tag=retro')

    await vi.waitFor(() => expect(names(page)).toEqual(['Retro Kart']))
    expect((tagSelect(page).element as HTMLSelectElement).value).toBe('retro')
  })

  it('„Alle“ clears the Tag with the other filters and takes it out of the address', async () => {
    list = { games: [pandemie, kart, withPlayers], tagsInUse: [coopTag, retro] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek?tag=co-op&q=halo' })
    await settle(page)
    expect(names(page)).toEqual([])

    await chip(page, 'Alle').trigger('click')

    expect(names(page)).toEqual(['Pandemie', 'Retro Kart', 'Halo'])
    await vi.waitFor(() => expect(query()).toEqual({}))
  })

  it('keeps the Tag of the address and reads no mine=1 in it (#724)', async () => {
    list = { games: [pandemie, kart], tagsInUse: [coopTag, retro] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek?tag=co-op&mine=1' })
    await settle(page)

    expect(names(page)).toEqual(['Pandemie'])
  })

  it('keeps a Tag no game carries as the select value, shows „Nix gefunden.“, offers it last, and „Alle“ clears it', async () => {
    list = { games: [pandemie, kart], tagsInUse: [coopTag, retro] }
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek?tag=weg' })
    await settle(page)

    expect(page.findAll('h2').map(heading => heading.text())).toContain('Nix gefunden.')
    expect((tagSelect(page).element as HTMLSelectElement).value).toBe('weg')
    expect(tagSelect(page).classes()).toContain('bg-ink')
    expect(options(page).map(option => option.text())).toEqual(['Tag', 'Co-op', 'Retro', 'weg'])

    await chip(page, 'Alle').trigger('click')

    expect(names(page)).toEqual(['Pandemie', 'Retro Kart'])
    await vi.waitFor(() => expect(query()).toEqual({}))
  })

  it('no longer offers a Tag once its last game lost it', async () => {
    list = { games: [pandemie, kart], tagsInUse: [coopTag, retro] }
    const first = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(first)
    expect(options(first).map(option => option.text())).toContain('Co-op')

    await clearNuxtData('games')
    useState('game-library').value = null
    list = { games: [kart], tagsInUse: [retro] }
    const second = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(second)

    expect(options(second).map(option => option.text())).toEqual(['Tag', 'Retro'])
  })

  it('shows the longest Tag in full to the assistive technology and keeps the select inside the row', async () => {
    const longest = 'a'.repeat(20)
    list = { games: [kart], tagsInUse: [tag(longest, longest)] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(options(page).map(option => option.text())).toEqual(['Tag', longest])
    expect(tagSelect(page).classes()).toContain('max-w-full')
  })
})

describe('Tags on the card and the game page (#335)', () => {
  beforeEach(async () => {
    signInAs(host)
    await useRouter().push('/bibliothek')
    listMode = 'ok'
    await clearNuxtData('games')
    useState('game-library').value = null
    await clearNuxtData(`game-${withClip.id}`)
  })

  const group = (card: { find: (selector: string) => DOMWrapper<Element> }) => card.find('[role="group"][aria-label="Tags"]')

  // The fit by width is the card's (game-card.test.ts, with a layout of its own); happy-dom has none, so the page shows every Tag and keeps no fixed three (#711).
  it('shows every Tag of a game, however many, and no „+N“ where the page has no layout', async () => {
    list = { games: [game({ id: withClip.id, name: 'Fünf', tags: tagged(5) })] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    const card = page.get('main li')
    expect([...group(card).element.children].map(child => child.textContent?.trim())).toEqual(['Tag 1', 'Tag 2', 'Tag 3', 'Tag 4', 'Tag 5'])
    expect(group(card).find('button').exists()).toBe(false)
    expect(page.findAll('main li')).toHaveLength(1)
  })

  it('shows the Tags of three and four games alike, and none for a game without Tags', async () => {
    list = {
      games: [
        game({ id: withClip.id, name: 'Drei', tags: tagged(3) }),
        game({ id: withoutClip.id, name: 'Vier', tags: tagged(4) }),
        game({ id: withPlayers.id, name: 'Keins' }),
      ],
    }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    const [three, four, none] = page.findAll('main li')
    expect(group(three!).text()).toBe('Tag 1Tag 2Tag 3')
    expect(group(four!).text()).toBe('Tag 1Tag 2Tag 3Tag 4')
    expect(group(none!).exists()).toBe(false)
  })

  it('lists every Tag on the game page under the list named „Tags“, and nothing for a game without Tags', async () => {
    detail = { ...withClip, tags: tagged(5) }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.get('ul[aria-label="Tags"]').findAll('li').map(item => item.text())).toEqual(['Tag 1', 'Tag 2', 'Tag 3', 'Tag 4', 'Tag 5'])

    await clearNuxtData(`game-${withClip.id}`)
    detail = withClip
    const plain = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(plain.find('h1').exists()).toBe(true))
    expect(plain.find('ul[aria-label="Tags"]').exists()).toBe(false)
  })
})

// Every card of the list keeps the room of two Tag lines once some game of the list has Tags, so the cards of the grid are as high and the Tag lines line up (#711).
describe('the room of the Tag lines on the library cards (#711)', () => {
  beforeEach(async () => {
    signInAs(host)
    await useRouter().push('/bibliothek')
    listMode = 'ok'
    await clearNuxtData('games')
    useState('game-library').value = null
  })

  const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
  const room = (card: { element: Element }) => card.element.querySelectorAll('[aria-hidden="true"][class*="h-[52px]"]').length
  const mountLibrary = async () => {
    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)
    return page
  }

  it('gives a card without Tags the room when another card of the list has Tags, and the card with Tags none of its own', async () => {
    list = { games: [game({ id: id(1), name: 'Mit', tags: tagged(2) }), game({ id: id(2), name: 'Ohne' })] }

    const page = await mountLibrary()

    const [withTags, without] = page.findAll('main li')
    expect(room(without!)).toBe(1)
    expect(room(withTags!)).toBe(0)
    expect(withTags!.find('[role="group"]').exists()).toBe(true)
  })

  it('keeps no room in a list without Tags', async () => {
    list = { games: [game({ id: id(1), name: 'Eins' }), game({ id: id(2), name: 'Zwei' })] }

    const page = await mountLibrary()

    expect(page.findAll('main li').map(room)).toEqual([0, 0])
  })

  it('keeps the room on page 1 when the only game with Tags is on page 2', async () => {
    // 41 games, PAGE_SIZE 40: the one with Tags is the 41st, not drawn yet. The cards of page 1 must not change when it loads.
    list = { games: Array.from({ length: 41 }, (_, i) => game({ id: id(i + 1), name: 'Spiel ' + String(i + 1).padStart(2, '0'), tags: i === 40 ? tagged(1) : [] })) }

    const page = await mountLibrary()

    expect(page.findAll('main li')).toHaveLength(40)
    expect(page.findAll('main li').map(room)).toEqual(Array.from({ length: 40 }, () => 1))
  })

  it('drops the room when a search leaves only games without Tags, and brings it back with the search cleared', async () => {
    list = { games: [game({ id: id(1), name: 'Alpha', tags: tagged(1) }), game({ id: id(2), name: 'Beta' }), game({ id: id(3), name: 'Bravo' })] }

    const page = await mountLibrary()
    expect(room(page.findAll('main li')[1]!)).toBe(1)

    await page.get('input[type="search"]').setValue('b')
    expect(page.findAll('main li').map(card => room(card))).toEqual([0, 0])

    await page.get('input[type="search"]').setValue('')
    expect(page.findAll('main li').map(room)).toEqual([0, 1, 1])
  })
})

describe('Price (#337)', () => {
  beforeEach(async () => {
    // The day is pinned: „Stand 3. Nov.“ carries the year only when the checked day is not this year (#337).
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-09T12:00:00.000Z'))
    signInAs(host)
    await useRouter().push('/bibliothek')
    listMode = 'ok'
    list = { games: [] }
    detail = withClip
    await clearNuxtData('games')
    useState('game-library').value = null
    await clearNuxtData(`game-${withClip.id}`)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const checked = '2026-11-03T10:00:00.000Z'
  const steam = { cents: 1999, source: 'steam' as const, checkedAt: checked }

  it('shows the Price line under the name of a card, in the German line', async () => {
    list = { games: [game({ id: withClip.id, name: 'Counter-Strike 2', price: steam })] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    const card = page.get('main li')
    expect(card.text()).toContain('19,99 € bei Steam · Stand 3. Nov.')
    expect(card.text().indexOf('19,99 € bei Steam')).toBeGreaterThan(card.text().indexOf('Counter-Strike 2'))
    expect(page.findAll('main li')).toHaveLength(1)
  })

  it('shows no Price line on a card of a game without a Price', async () => {
    list = { games: [game({ id: withoutClip.id, name: 'Brettspiel' })] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(page.get('main li').text()).not.toContain('· Stand')
  })

  it('shows „Free-to-play“ and „Abo“ without an amount, with their day', async () => {
    list = {
      games: [
        game({ id: withClip.id, name: 'Kostenlos', price: { cents: null, source: 'free_to_play', checkedAt: checked } }),
        game({ id: withoutClip.id, name: 'Abo', price: { cents: null, source: 'subscription', checkedAt: checked } }),
      ],
    }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    const [free, subscription] = page.findAll('main li')
    expect(free!.text()).toContain('Free-to-play · Stand 3. Nov.')
    expect(subscription!.text()).toContain('Abo · Stand 3. Nov.')
  })

  it('shows the year of a day checked in an earlier year', async () => {
    list = { games: [game({ id: withClip.id, name: 'Alt', price: { ...steam, checkedAt: '2025-11-03T10:00:00.000Z' } })] }

    const page = await mountSuspended(LibraryPage, { route: '/bibliothek' })
    await settle(page)

    expect(page.get('main li').text()).toContain('19,99 € bei Steam · Stand 3. Nov. 2025')
  })

  it('shows the Price as a fact on the game page, and none for a game without a Price', async () => {
    detail = { ...withClip, price: { cents: 1999, source: 'epic', checkedAt: checked } }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.get('h1').text()).toBe('Counter-Strike 2')
    expect(page.text()).toContain('19,99 € bei Epic Games Store · Stand 3. Nov.')

    await clearNuxtData(`game-${withClip.id}`)
    detail = withClip
    const plain = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(plain.find('h1').exists()).toBe(true))
    expect(plain.text()).not.toContain('· Stand')
  })
})

// „Zum Shop“ on the game's page (#1025): beside the Price, with or without one, opening in a new tab.
describe('Store link (#1025)', () => {
  const HADES = 'https://store.steampowered.com/app/1145360/Hades/'

  beforeEach(async () => {
    signInAs(host)
    await clearNuxtData(`game-${withClip.id}`)
  })

  async function detailPage() {
    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))
    return page
  }

  function shopLink(page: VueWrapper) {
    return page.findAll('a').find(link => link.text().startsWith('Zum Shop'))
  }

  it('shows „Zum Shop“ after the Price, opening the Store link in a new tab without the opener or referrer', async () => {
    detail = { ...withClip, price: { cents: 2499, source: 'steam', checkedAt: '2026-11-03T10:00:00.000Z' }, storeUrl: HADES }
    const page = await detailPage()

    const link = shopLink(page)!
    expect(link.attributes('href')).toBe(HADES)
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('noopener noreferrer')
    expect(link.text()).toContain('(öffnet in neuem Tab)')
    // The app's one external link (#1025): the look and the arrow of a link in the notes.
    expect(link.classes()).toContain('cp-link')
    expect(link.get('svg').classes()).toContain('cp-note-arrow')
    const price = page.findAll('li').find(item => item.text().includes('24,99 € bei Steam'))!
    expect(price.element.compareDocumentPosition(link.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows „Zum Shop“ for a game without a Price', async () => {
    detail = { ...withClip, playersMin: null, playersMax: null, suitabilities: [], price: null, storeUrl: HADES }
    const page = await detailPage()

    expect(shopLink(page)?.attributes('href')).toBe(HADES)
  })

  it('shows no „Zum Shop“ for a game without a Store link', async () => {
    detail = { ...withClip, price: { cents: 2499, source: 'steam', checkedAt: '2026-11-03T10:00:00.000Z' }, storeUrl: null }
    const page = await detailPage()

    expect(shopLink(page)).toBeUndefined()
    expect(page.text()).not.toContain('Zum Shop')
  })
})

describe('the game page for its editors (#142)', () => {
  beforeEach(async () => {
    signInAs(host)
    detail = withClip
    await clearNuxtData(`game-${withClip.id}`)
  })

  it('shows the Host the „Bearbeiten“ button of their own game, to the edit page (#724)', async () => {
    detail = withClip

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    await vi.waitFor(() => expect(page.find(`a[href="/bibliothek/${withClip.id}/bearbeiten"]`).exists()).toBe(true))
    expect(page.get(`a[href="/bibliothek/${withClip.id}/bearbeiten"]`).text()).toContain('Bearbeiten')
  })

  it('shows the player count and the Suitabilities as facts', async () => {
    detail = { ...withPlayers, id: withClip.id }

    const page = await mountSuspended(DetailPage, { route: `/bibliothek/${withClip.id}` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(page.text()).toContain('bis 10')
    expect(page.text()).not.toContain('2 bis')
    expect(page.text()).toContain('Teams, FFA')
  })
})

describe('the edit page (#142)', () => {
  beforeEach(async () => {
    signInAs(host)
    detail = withClip
    patched.mockClear()
    await clearNuxtData(`game-${withClip.id}`)
    await clearNuxtData('games')
    useState('game-library').value = null
  })

  function field(page: VueWrapper, label: string) {
    const labelEl = page.findAll('label').find(el => el.text() === label)
    if (!labelEl) throw new Error(`no field "${label}"`)
    return page.get(`[id="${labelEl.attributes('for')}"]`)
  }

  it('opens the form under „Bearbeiten“ for the viewer’s own game, prefilled with the game (#724)', async () => {
    const page = await mountSuspended(EditPage, { route: `/bibliothek/${withClip.id}/bearbeiten` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    // The game's name is in the breadcrumb (#815), so the h1 names the page and no kicker stands above it.
    expect(page.get('h1').text()).toBe('Spiel bearbeiten')
    expect(page.get('h1').element.previousElementSibling!.matches('nav[aria-label="Zurück"]')).toBe(true)
    expect(page.get('nav[aria-label="Du bist hier"]').text()).toContain('Counter-Strike 2')
    expect((field(page, 'Titel').element as HTMLInputElement).value).toBe('Counter-Strike 2')
    expect(page.get('button[type="submit"]').text()).toContain('Speichern')
  })

  it('saves the changes, says so and goes back to the game', async () => {
    useState('toasts').value = []
    const page = await mountSuspended(EditPage, { route: `/bibliothek/${withClip.id}/bearbeiten` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))
    await field(page, 'Titel').setValue('Counter-Strike 2 HD')

    await page.get('form').trigger('submit')

    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe(`/bibliothek/${withClip.id}`))
    expect(patched).toHaveBeenCalledWith(expect.objectContaining({ name: 'Counter-Strike 2 HD' }))
    expect(useState<{ text: string }[]>('toasts').value.map(toast => toast.text)).toEqual(['Gespeichert.'])
    // #806: the edit page's toast offers no action.
    expect(useState<{ action?: unknown }[]>('toasts').value[0]?.action).toBeUndefined()
  })

  it('Strg + Enter in the name saves the changes too and goes back to the game (#465)', async () => {
    const page = await mountSuspended(EditPage, { route: `/bibliothek/${withClip.id}/bearbeiten` })
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))
    await field(page, 'Titel').setValue('Counter-Strike 2 HD')

    field(page, 'Titel').element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))

    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe(`/bibliothek/${withClip.id}`))
    expect(patched).toHaveBeenCalledWith(expect.objectContaining({ name: 'Counter-Strike 2 HD' }))
  })
})
