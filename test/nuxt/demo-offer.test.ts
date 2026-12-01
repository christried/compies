import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DemoEventPage from '~/components/tour/DemoEventPage.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import ProberundePage from '~/pages/proberunde.vue'
import { eventDataKey } from '~/utils/event/event-data'
import { defaultSettings } from '~~/shared/settings'
import { DEMO_TOUR_VERSION, HOST_TOUR_VERSION, TOUR_CALM_MS, TOUR_VERSION } from '~~/shared/tour'
import { kitty, signInAs } from './auth'
import { restoreScreen, serve, shownToasts, stubScreen, viewWithSessions } from './event-page'
import { members, team } from './event-page-states'

// The demo's offer (#1098, spec #1095 § The offer): the card „Erster Spieleabend? Kurz erklärt“ on the real Event page for a Member who has not seen the
// demo. Its button opens the demo on this page; finishing or leaving the demo, and dismissing the card, store the chapter's „seen“ (decision 3). A real
// Session that interrupts the demo does not: the User did not choose it. From Profil the demo runs on `/proberunde` and leaving goes back to Profil.

mockNuxtImport('createRoomSocket', () => () => ({ close: () => {}, reconnect: () => {}, send: () => {} }))

/** What `POST /api/me/tour-seen` received; one endpoint for the file, because the first handler registered for a path stays. */
const saves: { version: number, tour?: string }[] = []
registerEndpoint('/api/me/tour-seen', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    saves.push(body)
    return { tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION, demoSeen: body.tour === 'demo' ? body.version : 0 }
  },
})

const FIRST = new Date(Date.now() + 2 * 86_400_000).toISOString()

function serveDated(isHost = false) {
  const served = serve(slug => viewWithSessions(slug, [{ number: null, startsAt: FIRST }], 0, {
    event: { phase: 'date_set', isHost }, settings: defaultSettings(), teams: [team(1), team(2)], teamChoiceOpen: true, members: members(),
  }))
  registerEndpoint(`/api/e/${served.slug}/room`, { method: 'POST', handler: () => ({ url: 'https://rt.test', room: `room-${served.slug}`, token: 't' }) })
  registerEndpoint(`/api/e/${served.slug}/activity`, { method: 'GET', handler: () => ({ entries: [], next: null }) })
  registerEndpoint(`/api/e/${served.slug}/messages`, { method: 'GET', handler: () => ({ messages: [], next: null }) })
  return served
}

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mountEvent(slug: string) {
  page = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body })
  await flushPromises()
  return page
}

const card = () => document.querySelector<HTMLElement>('[data-testid="demo-offer"]')
const cardButton = (label: string) => [...(card()?.querySelectorAll<HTMLElement>('a, button') ?? [])].find(element => element.textContent?.trim() === label || element.getAttribute('aria-label') === label)
const exit = () => document.querySelector<HTMLButtonElement>('header[data-demo-mark] button[aria-label="Demo beenden"]')
const demoSeen = () => useAuthUser().value?.demoSeen
const tourBox = () => document.querySelector<HTMLElement>('[data-tour-layer] [role="dialog"]')

const ownAnimate = Element.prototype.animate

beforeEach(() => {
  signInAs({ ...kitty, demoSeen: 0 })
  useState('toasts').value = []
  saves.length = 0
  useRuntimeConfig().public.realtimeUrl = 'https://rt.test'
  stubScreen(true)
  document.body.innerHTML = ''
  Reflect.deleteProperty(Element.prototype, 'animate')
})

afterEach(() => {
  page?.unmount()
  page = undefined
  useRuntimeConfig().public.realtimeUrl = ''
  restoreScreen()
  Element.prototype.animate = ownAnimate
})

describe('the demo\'s offer on the Event page', () => {
  it('shows the card under the Head for a Member who has not seen the demo, with its title, text and two buttons', async () => {
    const { slug } = serveDated()
    await mountEvent(slug)

    await vi.waitFor(() => expect(card()).not.toBeNull())
    const heading = card()!.querySelector('h2')!
    expect(heading.textContent?.trim()).toBe('Erster Spieleabend? Kurz erklärt')
    expect(card()!.getAttribute('aria-labelledby')).toBe(heading.id)
    expect(card()!.textContent).toContain('Spiel eine Proberunde mit erfundenen Leuten: ins Team setzen, Glücksrad, Veto. Dauert etwa zwei Minuten.')
    expect(cardButton('Proberunde starten')).toBeTruthy()
    expect(cardButton('Ausblenden')).toBeTruthy()
    const blocks = [...document.querySelectorAll<HTMLElement>('[data-block]')].map(block => block.dataset.block)
    expect(blocks.slice(0, 2)).toEqual(['head', 'offer'])
  })

  it('shows no card once the demo is seen, nor for the Host', async () => {
    signInAs({ ...kitty, demoSeen: DEMO_TOUR_VERSION })
    await mountEvent(serveDated().slug)
    expect(document.querySelector('[data-block="head"]')).not.toBeNull()
    expect(card()).toBeNull()
    page!.unmount()

    signInAs({ ...kitty, canHost: true, demoSeen: 0 })
    await mountEvent(serveDated(true).slug)
    expect(document.querySelector('[data-block="head"]')).not.toBeNull()
    expect(card()).toBeNull()
  })

  it('hides the card on „Ausblenden“, stores the demo as seen and says where it is found again', async () => {
    await mountEvent(serveDated().slug)
    await vi.waitFor(() => expect(card()).not.toBeNull())

    cardButton('Ausblenden')!.click()
    await flushPromises()

    expect(demoSeen()).toBe(DEMO_TOUR_VERSION)
    await vi.waitFor(() => expect(saves).toEqual([{ version: DEMO_TOUR_VERSION, tour: 'demo' }]))
    await vi.waitFor(() => expect(card()).toBeNull())
    expect(shownToasts()).toMatchObject([{ tone: 'info', text: 'Ausgeblendet. Die Proberunde findest du in deinem Profil.' }])
    expect(useAuthUser().value?.tourSeen).toBe(TOUR_VERSION)
  })

  it('opens the demo on this page with „Proberunde starten“, and leaving it stores the demo as seen', async () => {
    const { slug } = serveDated()
    await mountEvent(slug)
    await vi.waitFor(() => expect(card()).not.toBeNull())
    expect(cardButton('Proberunde starten')!.getAttribute('href')).toBe(`/e/${slug}?demo=1`)

    await navigateTo(`/e/${slug}?demo=1`)
    await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(true))
    await vi.waitFor(() => expect(exit()).not.toBeNull())
    expect(demoSeen()).toBe(0)

    exit()!.click()
    await flushPromises()

    await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(false))
    expect(demoSeen()).toBe(DEMO_TOUR_VERSION)
    await vi.waitFor(() => expect(saves).toEqual([{ version: DEMO_TOUR_VERSION, tour: 'demo' }]))
    await vi.waitFor(() => expect(document.querySelector('[data-block="head"]')).not.toBeNull())
    expect(card()).toBeNull()
  })

  it('keeps the offer when a real Session interrupts the demo: the User did not choose to end it', async () => {
    const served = serveDated()
    page = await mountSuspended(EventPage, { route: `/e/${served.slug}?demo=1`, attachTo: document.body })
    await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(true))
    await flushPromises()

    served.set(viewWithSessions(served.slug, [{ number: null, startsAt: FIRST, startedAt: new Date().toISOString() }], 0, {
      event: { phase: 'running' }, settings: defaultSettings(), teams: [team(1), team(2)], members: members(), runningSessionId: `session-${served.slug}-0`,
    }))
    await refreshNuxtData(eventDataKey(served.slug))

    await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(false))
    expect(demoSeen()).toBe(0)
    expect(saves).toEqual([])
  })

  it('never shows in the visit that showed the first chapter (decision 7)', async () => {
    signInAs({ ...kitty, tourSeen: 0, demoSeen: 0 })
    await mountEvent(serveDated().slug)
    expect(card()).toBeNull()
    await vi.waitFor(() => expect(tourBox()).not.toBeNull(), { timeout: TOUR_CALM_MS + 3000, interval: 50 })

    const skip = [...tourBox()!.querySelectorAll('button')].find(element => element.textContent?.trim() === 'Überspringen')!
    skip.click()
    await flushPromises()

    await vi.waitFor(() => expect(useAuthUser().value?.tourSeen).toBe(TOUR_VERSION))
    expect(card()).toBeNull()
  })
})

describe('the demo from Profil', () => {
  it('runs the demo on its own page, and leaving it goes back to Profil and stores the demo as seen', async () => {
    page = await mountSuspended(ProberundePage, { route: '/proberunde', attachTo: document.body })
    await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(true))
    await vi.waitFor(() => expect(exit()).not.toBeNull())

    exit()!.click()
    await flushPromises()

    await vi.waitFor(() => expect(useRoute().path).toBe('/profil'))
    expect(demoSeen()).toBe(DEMO_TOUR_VERSION)
    await vi.waitFor(() => expect(saves).toEqual([{ version: DEMO_TOUR_VERSION, tour: 'demo' }]))
  })
})
