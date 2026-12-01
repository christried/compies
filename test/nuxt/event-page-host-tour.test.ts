import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsCard from '~/components/profile/SettingsCard.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import { defaultSettings } from '~~/shared/settings'
import { HOST_TOUR_VERSION, TOUR_CALM_MS, TOUR_VERSION } from '~~/shared/tour'
import { kitty, signInAs } from './auth'
import { restoreScreen, stubScreen, view, viewWithSessions } from './event-page'
import { members, team } from './event-page-states'

// The Host tour on the Event page (#462, spec #1092 § The Host tour): the Tour's mechanism with the Host's list. It starts for a Host who has not seen it,
// on an Event they host once it is set up, after the calm second; it points at the dock, „Einladen“, the Sessions, the Date poll and „Einstellungen“
// and asks for nothing. Leaving it at any step counts as seen, saved as the Host tour's own number; the Members' Tour's number stays as it was.

const FIRST = '2026-10-30T19:00:00.000Z'
const STARTED = '2026-10-30T19:34:00.000Z'

/** What `POST /api/me/tour-seen` received; one endpoint for the file, because the first handler registered for a path stays. */
const saves = { posts: [] as unknown[] }
registerEndpoint('/api/me/tour-seen', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    saves.posts.push(body)
    return { tourSeen: 0, hostTourSeen: body.version }
  },
})

type Read = ReturnType<typeof view>
/** The Host's own Event in the poll Phase, set up unless `setUp` is false. */
const hosted = (slug: string, setUp = true, isHost = true): Read => view(slug, [], {
  event: { phase: 'poll', isHost },
  settings: setUp ? defaultSettings() : null,
  inviteUrl: `https://compies.test/join/${slug}`,
})
const running = (slug: string): Read => viewWithSessions(slug, [{ number: 1, startsAt: FIRST, startedAt: STARTED }], 0, {
  event: { phase: 'running', isHost: true },
  settings: defaultSettings(),
  teams: [team(1), team(2)],
  members: members(),
  runningSessionId: `session-${slug}-0`,
})

let testNumber = 0
function serveEvent(build: (slug: string) => Read = slug => hosted(slug)) {
  testNumber += 1
  const slug = `host-rundgang-${testNumber}`
  registerEndpoint(`/api/e/${slug}`, { method: 'GET', handler: () => build(slug) })
  registerEndpoint(`/api/e/${slug}/activity`, { method: 'GET', handler: () => ({ entries: [], next: null }) })
  registerEndpoint(`/api/e/${slug}/messages`, { method: 'GET', handler: () => ({ messages: [], next: null }) })
  return slug
}

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined
async function mount(slug: string) {
  page = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body })
  await flushPromises()
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const tour = () => document.querySelector<HTMLElement>('[data-tour-layer] [role="dialog"]')
const tourTitle = () => tour()?.querySelector('h2')?.textContent?.trim()
const button = (label: string) => [...(tour()?.querySelectorAll('button') ?? [])].find(element => element.textContent?.trim() === label)
async function click(label: string) {
  button(label)!.click()
  await flushPromises()
}
async function shown() {
  await vi.waitFor(() => expect(tour()).not.toBeNull(), { timeout: 4000, interval: 50 })
}
async function past() {
  await sleep(TOUR_CALM_MS + 400)
  await flushPromises()
}
/** The titles of the whole run, walked with „Weiter“. */
async function titles() {
  const seen = [tourTitle()]
  while (button('Weiter')) {
    await click('Weiter')
    seen.push(tourTitle())
  }
  return seen
}
const user = () => useAuthUser().value!

const realWidth = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth')
const ownAnimate = Element.prototype.animate

beforeEach(() => {
  signInAs({ ...kitty, canHost: true, tourSeen: TOUR_VERSION, hostTourSeen: 0 })
  stubScreen(true)
  saves.posts = []
  useState('open-layers').value = 0
  // As event-page-tour.test.ts: without `Element.animate` a step changes at once; happy-dom has no layout, so the window is 1024 px wide.
  Reflect.deleteProperty(Element.prototype, 'animate')
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, get: () => 1024 })
})

afterEach(() => {
  Element.prototype.animate = ownAnimate
  if (realWidth) Object.defineProperty(document.documentElement, 'clientWidth', realWidth)
  else Reflect.deleteProperty(document.documentElement, 'clientWidth')
  page?.unmount()
  page = undefined
  restoreScreen()
  document.body.innerHTML = ''
})

describe('the Host tour on the Host\'s own Event', () => {
  it('starts after the calm second and walks a wide window through every step', async () => {
    await mount(serveEvent())
    expect(tour()).toBeNull()

    await shown()

    expect(await titles()).toEqual(['Dein Event', 'Host-Steuerung', 'Einladen', 'Sessions', 'Terminumfrage', 'Einstellungen', 'Das war’s'])
  })

  it('walks a narrow window through the crown in place of the pill, „Einladen“ and „Mehr“', async () => {
    stubScreen(false)
    await mount(serveEvent())
    await shown()

    expect(await titles()).toEqual(['Dein Event', 'Host-Steuerung', 'Sessions', 'Terminumfrage', 'Das war’s'])
  })

  it('is over with „Fertig“: the Host tour is seen at once and saved as its own, the Members\' Tour\'s number stays', async () => {
    signInAs({ ...kitty, canHost: true, tourSeen: 0, hostTourSeen: 0 })
    await mount(serveEvent())
    await shown()
    await titles()

    await click('Fertig')

    expect(tour()).toBeNull()
    expect(user()).toMatchObject({ tourSeen: 0, hostTourSeen: HOST_TOUR_VERSION })
    await vi.waitFor(() => expect(saves.posts).toEqual([{ version: HOST_TOUR_VERSION, tour: 'host' }]))
  })

  it('can be left at any step, and leaving counts as seen', async () => {
    await mount(serveEvent())
    await shown()
    await click('Weiter')
    await click('Weiter')

    await click('Überspringen')

    expect(tour()).toBeNull()
    expect(user().hostTourSeen).toBe(HOST_TOUR_VERSION)
    await vi.waitFor(() => expect(saves.posts).toEqual([{ version: HOST_TOUR_VERSION, tour: 'host' }]))
    await past()
    expect(tour()).toBeNull()
  })

  it('makes the dock inert while it shows, so its shortcut H moves no focus there, and gives it back after', async () => {
    await mount(serveEvent())
    await shown()
    const dock = document.querySelector<HTMLElement>('[data-tour="dock"]')!
    expect(dock.closest('[inert]')).not.toBeNull()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
    expect(dock.contains(document.activeElement)).toBe(false)

    await click('Überspringen')
    expect(dock.closest('[inert]')).toBeNull()
  })
})

describe('when the Host tour does not start', () => {
  it('waits for the Event\'s setup', async () => {
    await mount(serveEvent(slug => hosted(slug, false)))

    await past()

    expect(tour()).toBeNull()
  })

  it('does not show while a Session runs', async () => {
    await mount(serveEvent(running))

    await past()

    expect(tour()).toBeNull()
  })

  it('never shows for a Host who has seen it, and the Members\' Tour does not take its place', async () => {
    signInAs({ ...kitty, canHost: true, tourSeen: 0, hostTourSeen: HOST_TOUR_VERSION })
    await mount(serveEvent())

    await past()

    expect(tour()).toBeNull()
  })

  it('is not shown on somebody else\'s Event: a Host who is a Member there gets the Members\' Tour, once', async () => {
    signInAs({ ...kitty, canHost: true, tourSeen: 0, hostTourSeen: 0 })
    await mount(serveEvent(slug => hosted(slug, true, false)))
    await shown()

    expect(tourTitle()).toBe('Willkommen!')
    await click('Überspringen')
    expect(user()).toMatchObject({ tourSeen: TOUR_VERSION, hostTourSeen: 0 })
    await vi.waitFor(() => expect(saves.posts).toEqual([{ version: TOUR_VERSION, tour: 'member' }]))
  })

  it('shows nothing on somebody else\'s Event to a Host who has seen the Members\' Tour only', async () => {
    await mount(serveEvent(slug => hosted(slug, true, false)))

    await past()

    expect(tour()).toBeNull()
  })
})

// „Rundgang“ on the Profil (#1093): a Host who asks for the Host tour again gets it on the next Event they host, not on one they are only a Member of.
describe('the Host tour asked for again on the Profil', () => {
  async function askAgain() {
    registerEndpoint('/api/me/tour-reset', { method: 'POST', handler: () => ({ tourSeen: TOUR_VERSION, hostTourSeen: 0 }) })
    const card = await mountSuspended(SettingsCard)
    await card.findAll('button').find(element => element.text() === 'Bei deinen Events')!.trigger('click')
    await vi.waitFor(() => expect(user().hostTourSeen).toBe(0))
    card.unmount()
  }

  beforeEach(() => {
    signInAs({ ...kitty, canHost: true, tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION })
  })

  it('shows on the next Event the Host hosts', async () => {
    await askAgain()
    await mount(serveEvent())

    await shown()

    expect(tourTitle()).toBe('Dein Event')
  })

  it('does not show on an Event the Host does not host', async () => {
    await askAgain()
    await mount(serveEvent(slug => hosted(slug, true, false)))

    await past()

    expect(tour()).toBeNull()
  })
})
