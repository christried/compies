import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { createError } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DetailPage from '~/pages/bibliothek/[id]/index.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import EditPage from '~/pages/bibliothek/[id]/bearbeiten.vue'
import LibraryPage from '~/pages/bibliothek/index.vue'
import NewGamePage from '~/pages/bibliothek/neu.vue'
import SettingsPage from '~/pages/e/[slug]/einstellungen.vue'
import CreateEventPage from '~/pages/neu.vue'
import NeuigkeitenPage from '~/pages/neuigkeiten.vue'
import ImpressumPage from '~/pages/impressum.vue'
import DatenschutzPage from '~/pages/datenschutz.vue'
import { defaultSettings } from '~~/shared/settings'
import { kitty, signInAs } from './auth'
import { restoreScreen, serve, stubScreen, view } from './event-page'
import { game, host, settle } from './helpers/library'

// The breadcrumb on the pages below another page (#815, 22-breadcrumbs § Trails): a game's page, its form, „Neues Spiel“ and an Event's
// settings, each in place of its back link, and a finished Event for who came from the Archive (#1106). The other pages keep theirs (or have none). A game that is still loading or failed to load leaves its
// name out of the trail, so no crumb is ever empty or links nowhere.

const kart = game({ id: '00000000-0000-4000-8000-0000000000b1', name: 'Mario Kart' })
const LOADING = '00000000-0000-4000-8000-0000000000b2'
const FAILING = '00000000-0000-4000-8000-0000000000b3'
const MISSING = '00000000-0000-4000-8000-0000000000b4'

// The library page lists the Host's Game shares (#715); none here.
registerEndpoint('/api/game-shares', { method: 'GET', handler: () => [] })
registerEndpoint('/api/games', { method: 'GET', handler: () => ({ games: [kart], tagsInUse: [], eventCounts: {}, lastPlayed: {} }) })
registerEndpoint('/api/games/tags', { method: 'GET', handler: () => [] })
registerEndpoint(`/api/games/${kart.id}`, { method: 'GET', handler: () => kart })
registerEndpoint(`/api/games/${kart.id}/events`, { method: 'GET', handler: () => ({ events: [] }) })
registerEndpoint(`/api/games/${LOADING}`, { method: 'GET', handler: () => new Promise(() => {}) })
registerEndpoint(`/api/games/${LOADING}/events`, { method: 'GET', handler: () => new Promise(() => {}) })
const refuse = (statusCode: number, statusMessage: string) => () => {
  throw createError({ statusCode, statusMessage })
}
registerEndpoint(`/api/games/${FAILING}`, { method: 'GET', handler: refuse(500, 'boom') })
registerEndpoint(`/api/games/${FAILING}/events`, { method: 'GET', handler: () => ({ events: [] }) })
registerEndpoint(`/api/games/${MISSING}`, { method: 'GET', handler: refuse(404, 'Not Found') })

type Page = VueWrapper
const mounted: Page[] = []
afterEach(() => {
  mounted.splice(0).forEach(page => page.unmount())
})

async function open(component: Parameters<typeof mountSuspended>[0], route: string): Promise<Page> {
  const page = await mountSuspended(component, { route, attachTo: document.body })
  mounted.push(page)
  return page
}

const TRAIL = 'nav[aria-label="Du bist hier"]'
const BACK = 'nav[aria-label="Zurück"]'

/** The trail as [label, address or „current“]. */
function trailOf(page: Page) {
  return page.get(TRAIL).findAll('li').map((item) => {
    const link = item.find('a')
    return [item.text(), link.exists() ? link.attributes('href') : item.find('[aria-current="page"]').exists() ? 'current' : 'none']
  })
}
const backOf = (page: Page) => {
  const link = page.get(BACK).get('a')
  return [link.text(), link.attributes('href')]
}
/** BackLink's look: the underlined 14 / 800 link (the breadcrumb's links are not underlined). */
const hasBackLink = (page: Page) => page.findAll('a').some(link => link.classes().includes('underline') && link.classes().includes('min-h-11'))

describe('the breadcrumb on the four pages', () => {
  beforeEach(async () => {
    signInAs(host)
    await clearNuxtData()
  })

  it('shows „Bibliothek › {game}“ on a game\'s page, „‹ Bibliothek“ below md, and no back link', async () => {
    const page = await open(DetailPage, `/bibliothek/${kart.id}`)
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(trailOf(page)).toEqual([['Bibliothek', '/bibliothek'], ['Mario Kart', 'current']])
    expect(backOf(page)).toEqual(['Bibliothek', '/bibliothek'])
    expect(page.get('h1').text()).toBe('Mario Kart')
    expect(hasBackLink(page)).toBe(false)
  })

  it('shows „Bibliothek › {game} › Bearbeiten“ on its form, „‹ {game}“ below md, and the h1 „Spiel bearbeiten“', async () => {
    const page = await open(EditPage, `/bibliothek/${kart.id}/bearbeiten`)
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    expect(trailOf(page)).toEqual([['Bibliothek', '/bibliothek'], ['Mario Kart', `/bibliothek/${kart.id}`], ['Bearbeiten', 'current']])
    expect(backOf(page)).toEqual(['Mario Kart', `/bibliothek/${kart.id}`])
    expect(page.get('h1').text()).toBe('Spiel bearbeiten')
    expect(page.findAll('h1')).toHaveLength(1)
    expect(hasBackLink(page)).toBe(false)
  })

  it('shows „Bibliothek › Neues Spiel“ for a new game, with the h1 „Spiel anlegen“ and no kicker', async () => {
    const page = await open(NewGamePage, '/bibliothek/neu')

    expect(trailOf(page)).toEqual([['Bibliothek', '/bibliothek'], ['Neues Spiel', 'current']])
    expect(backOf(page)).toEqual(['Bibliothek', '/bibliothek'])
    expect(page.get('h1').text()).toBe('Spiel anlegen')
    expect(page.get('h1').element.parentElement!.children).toHaveLength(1)
    expect(hasBackLink(page)).toBe(false)
  })

  it('shows „{Event} › Einstellungen“ on an Event\'s settings and „‹ {Event}“ below md', async () => {
    const { slug } = serve(s => view(s, [], { event: { isHost: true, phase: 'poll' }, settings: defaultSettings(), pool: [] }))
    signInAs({ ...kitty, canHost: true })

    const page = await open(SettingsPage, `/e/${slug}/einstellungen`)

    expect(trailOf(page)).toEqual([['Freitags-Zocken', `/e/${slug}`], ['Einstellungen', 'current']])
    expect(backOf(page)).toEqual(['Freitags-Zocken', `/e/${slug}`])
    expect(page.get(TRAIL).find('li a .truncate').exists()).toBe(true)
    expect(hasBackLink(page)).toBe(false)
  })

  it('names an Event\'s settings in its one h1 „Einstellungen“, with the step\'s title as the heading below it', async () => {
    const { slug } = serve(s => view(s, [], { event: { isHost: true, phase: 'poll' }, settings: defaultSettings(), pool: [] }))
    signInAs({ ...kitty, canHost: true })

    const page = await open(SettingsPage, `/e/${slug}/einstellungen`)

    expect(page.findAll('h1')).toHaveLength(1)
    expect(page.get('h1').text()).toBe('Einstellungen')
    expect(page.get('form h2').text()).toBe('Wer gegen wen und wie?')
  })

  it('marks the game and the Event as the crumbs that may be cut', async () => {
    const page = await open(EditPage, `/bibliothek/${kart.id}/bearbeiten`)
    await vi.waitFor(() => expect(page.find('h1').exists()).toBe(true))

    const [library, name, edit] = page.get(TRAIL).findAll('li')
    expect(name!.classes()).toContain('min-w-0')
    expect(library!.classes()).toContain('flex-none')
    expect(edit!.classes()).toContain('flex-none')
  })
})

describe('the trail while the game is not there', () => {
  beforeEach(async () => {
    signInAs(host)
    await clearNuxtData()
  })

  it('leaves the game out while it loads, on its page and on its form', async () => {
    const detail = await open(DetailPage, `/bibliothek/${LOADING}`)
    expect(detail.find('[aria-busy="true"]').exists()).toBe(true)
    expect(trailOf(detail)).toEqual([['Bibliothek', '/bibliothek']])
    expect(backOf(detail)).toEqual(['Bibliothek', '/bibliothek'])

    const form = await open(EditPage, `/bibliothek/${LOADING}/bearbeiten`)
    expect(form.find('[aria-busy="true"]').exists()).toBe(true)
    expect(trailOf(form)).toEqual([['Bibliothek', '/bibliothek'], ['Bearbeiten', 'current']])
    expect(backOf(form)).toEqual(['Bibliothek', '/bibliothek'])
  })

  it('leaves the game out when its read fails, and keeps the way back', async () => {
    const detail = await open(DetailPage, `/bibliothek/${FAILING}`)
    await vi.waitFor(() => expect(detail.text()).toContain('Nochmal'))
    expect(trailOf(detail)).toEqual([['Bibliothek', '/bibliothek']])

    const form = await open(EditPage, `/bibliothek/${FAILING}/bearbeiten`)
    await vi.waitFor(() => expect(form.find('[aria-busy="true"]').exists()).toBe(false))
    expect(trailOf(form)).toEqual([['Bibliothek', '/bibliothek'], ['Bearbeiten', 'current']])
  })

  it('shows a game that does not exist as any missing page, with no crumb at all', async () => {
    const page = await open(DetailPage, `/bibliothek/${MISSING}`)

    await vi.waitFor(() => expect(page.get('h1').text()).toBe('Hier wird noch gebaut.'))
    expect(page.find(TRAIL).exists()).toBe(false)
    expect(page.find(BACK).exists()).toBe(false)
  })
})

// #1106: an Event is reached from anywhere, so a finished one says „Archiv › {Event}“ to who came from the Archive, and nothing to anybody else.
describe('a finished Event opened from the Archive', () => {
  const finished = () => serve(s => view(s, [], { event: { phase: 'finished' }, settings: defaultSettings(), pool: [], teams: [{ position: 1, name: null }, { position: 2, name: null }], standings: [], end: null }))

  /** The page as reached from `from`: a navigation in the app, so vue-router keeps the address before it. */
  async function comeFrom(from: string, slug: string) {
    const router = useRouter()
    await router.push(from)
    await router.push(`/e/${slug}`)
    return open(EventPage, `/e/${slug}`)
  }
  const trails = (page: Page) => page.findAll(`${TRAIL}, ${BACK}`).length

  beforeEach(async () => {
    signInAs(kitty)
    stubScreen(true)
    await clearNuxtData()
  })
  afterEach(async () => {
    restoreScreen()
    await useRouter().push('/')
  })

  it('shows „Archiv › {Event}“, and „‹ Archiv“ below md', async () => {
    const page = await comeFrom('/archiv', finished().slug)

    expect(trailOf(page)).toEqual([['Archiv', '/archiv'], ['Freitags-Zocken', 'current']])
    expect(backOf(page)).toEqual(['Archiv', '/archiv'])
    expect(page.findAll('h1')).toHaveLength(1)
  })

  it('leads back to the list as it was, with its chip and search', async () => {
    const page = await comeFrom('/archiv?filter=won&q=lan', finished().slug)

    expect(trailOf(page)[0]).toEqual(['Archiv', '/archiv?filter=won&q=lan'])
  })

  it.each(['/', '/neuigkeiten', '/archive'])('shows no trail to who came from %s', async (from) => {
    expect(trails(await comeFrom(from, finished().slug))).toBe(0)
  })

  // The server cannot know the way, so the page starts without the trail and has it once it is mounted.
  it('keeps it through a reload', async () => {
    const { slug } = finished()
    await comeFrom('/archiv', slug)
    mounted.splice(0).forEach(page => page.unmount())
    const app = useNuxtApp()
    app.isHydrating = true

    const page = await open(EventPage, `/e/${slug}`)
    app.isHydrating = false

    await vi.waitFor(() => expect(trailOf(page)).toEqual([['Archiv', '/archiv'], ['Freitags-Zocken', 'current']]))
  })

  it('shows no trail for an Event that is not finished, so not in the Archive', async () => {
    const { slug } = serve(s => view(s, [], { event: { phase: 'poll' }, settings: defaultSettings(), pool: [] }))

    expect(trails(await comeFrom('/archiv', slug))).toBe(0)
  })
})

describe('the pages without a breadcrumb', () => {
  it('keeps the back link on „Neues Event“, Neuigkeiten, the Datenschutzerklärung and the Impressum', async () => {
    signInAs(host)
    for (const [component, route] of [[CreateEventPage, '/neu'], [NeuigkeitenPage, '/neuigkeiten'], [DatenschutzPage, '/datenschutz'], [ImpressumPage, '/impressum']] as const) {
      const page = await open(component, route)
      expect(page.find(TRAIL).exists(), route).toBe(false)
      expect(hasBackLink(page), route).toBe(true)
    }
  })

  it('gives the Bibliothek\'s list no breadcrumb', async () => {
    signInAs(host)

    const page = await open(LibraryPage, '/bibliothek')
    await settle(page)

    expect(page.find(TRAIL).exists()).toBe(false)
    expect(page.find(BACK).exists()).toBe(false)
  })
})
