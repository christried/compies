import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DemoEventPage from '~/components/tour/DemoEventPage.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { DemoEvent } from '~/composables/tour/useDemoEvent'
import type { RoomSocketOptions } from '~/utils/event/room-socket'
import { DEMO_STATES, type DemoState } from '~/utils/tour/demo-round'
import { eventDataKey } from '~/utils/event/event-data'
import { defaultSettings } from '~~/shared/settings'
import { kitty, signInAs } from './auth'
import { restoreScreen, serve, stubScreen, viewWithSessions } from './event-page'
import { members, team } from './event-page-states'

// The demo Event of the Tour's second chapter on the Event page (#624, spec #1095 § The demo Event): `/e/<slug>?demo=1` remounts the page on the demo's
// source; each state renders the real stage from the demo's read; a whole run sends no request and no room message, the page's writes (a Seat, a Veto,
// an Emote) are taken on the device; and a real Session that starts ends the demo.

// Every socket the page opens, and what it says on it: the real Event's room is still followed (story 16), and must hear nothing from the demo.
const { sockets, createRoomSocket } = vi.hoisted(() => {
  const sockets: { options: RoomSocketOptions, close: ReturnType<typeof vi.fn>, reconnect: ReturnType<typeof vi.fn>, send: ReturnType<typeof vi.fn> }[] = []
  return {
    sockets,
    createRoomSocket: vi.fn((options: RoomSocketOptions) => {
      const socket = { options, close: vi.fn(), reconnect: vi.fn(), send: vi.fn() }
      sockets.push(socket)
      return socket
    }),
  }
})
mockNuxtImport('createRoomSocket', () => createRoomSocket)

// Every request the app makes through `$fetch`, with its method.
const requests = vi.hoisted(() => [] as { url: string, method: string }[])
mockNuxtImport('$fetch', (original) => {
  const recorded = (url: string, options: { method?: string } = {}) => {
    requests.push({ url: String(url), method: (options.method ?? 'GET').toUpperCase() })
    return (original as (...args: unknown[]) => Promise<unknown>)(url, options)
  }
  return Object.assign(recorded, original)
})

const FIRST = new Date(Date.now() + 2 * 86_400_000).toISOString()

/** The real Event: dated, Team choice open, no Session running. Its read can be switched to a running Session. */
function serveReal() {
  const served = serve(slug => viewWithSessions(slug, [{ number: null, startsAt: FIRST }], 0, {
    event: { phase: 'date_set' }, settings: defaultSettings(), teams: [team(1), team(2)], teamChoiceOpen: true, members: members(),
  }))
  registerEndpoint(`/api/e/${served.slug}/room`, { method: 'POST', handler: () => ({ url: 'https://rt.test', room: `room-${served.slug}`, token: 't' }) })
  return served
}

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mountDemo(slug: string) {
  page = await mountSuspended(EventPage, { route: `/e/${slug}?demo=1`, global: { stubs: { TransitionGroup: false } } })
  await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(true))
  await flushPromises()
  return page.findComponent(DemoEventPage).vm.demo as DemoEvent
}

async function moveTo(demo: DemoEvent, state: DemoState) {
  demo.moveTo(state)
  await flushPromises()
  await new Promise(resolve => setTimeout(resolve))
}

const text = () => page!.element.textContent ?? ''
/** An element of the page, its fixed layers included: the page is not attached to the document. */
const find = (selector: string) => (page!.element as Element).querySelector<HTMLElement>(selector)
const writes = () => requests.filter(request => request.method !== 'GET')
const sentOnSockets = () => sockets.flatMap(socket => socket.send.mock.calls)
const menuItem = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')].find(item => item.textContent?.includes(label))

beforeEach(() => {
  signInAs(kitty)
  useRuntimeConfig().public.realtimeUrl = 'https://rt.test'
  stubScreen(true)
  requests.length = 0
  sockets.length = 0
  document.body.innerHTML = ''
})

afterEach(() => {
  page?.unmount()
  page = undefined
  useRuntimeConfig().public.realtimeUrl = ''
  restoreScreen()
})

describe('the Event page on the demo Event', () => {
  it('shows the demo\'s Event, not the real one: its name, its invented cast and the User as themselves, the Standings and no Chat or Activity', async () => {
    const { slug } = serveReal()
    await mountDemo(slug)

    expect(text()).toContain('Probe-Abend')
    expect(text()).not.toContain('Freitags-Zocken')
    expect(text()).toContain('Pit')
    // The User sits on the Tribüne as themselves, „Du“ on the board.
    expect(find(`[data-user-id="${kitty.id}"]`)).not.toBeNull()
    const tabs = [...page!.element.querySelectorAll('aside [role="tab"]')].map(tab => tab.textContent?.trim())
    expect(tabs).toEqual(['Tabelle'])
  })

  it('renders the stage from the demo\'s read in each state of the Round', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)

    expect(page!.find('[data-tour="board"]').exists()).toBe(true)

    await moveTo(demo, 'spin')
    expect(demo.state.value).toBe('spin')
    expect(page!.find('[data-tour="board"]').exists()).toBe(true)
    expect(text()).toContain('Socken Golf')

    await moveTo(demo, 'clip')
    expect(find('section[aria-label="Clip: Socken Golf"]')).not.toBeNull()

    await moveTo(demo, 'veto')
    expect(find('section[aria-label^="Clip"]')).toBeNull()
    expect(find('[data-testid="veto-hold"]')).not.toBeNull()

    // The reveal runs on the demo's clock from a second before the window's end: the hold goes with the end, the other team's Veto shows.
    await moveTo(demo, 'reveal')
    await vi.waitFor(() => expect(find('[data-testid="veto-hold"]')).toBeNull(), { timeout: 3000 })
    await vi.waitFor(() => expect(demo.source.data.value?.vetoes?.revealed).toEqual([{ team: 2 }]), { timeout: 3000 })

    await moveTo(demo, 'play')
    expect(text()).toContain('Kartoffel Kart')

    await moveTo(demo, 'result')
    const table = page!.find('table')
    expect(table.exists()).toBe(true)
    expect(table.text()).toContain('Nudel')
    expect(table.text()).toContain('Socken Sturm')
  })

  it('goes back to an earlier state as it was: the window ended in the reveal is open again in the Veto window', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)
    await moveTo(demo, 'veto')
    await moveTo(demo, 'reveal')
    await vi.waitFor(() => expect(find('[data-testid="veto-hold"]')).toBeNull(), { timeout: 3000 })

    await moveTo(demo, 'veto')

    await vi.waitFor(() => expect(find('[data-testid="veto-hold"]')).not.toBeNull())
    expect(find('[role="timer"]')?.textContent).toContain('0:23')
  })

  it('takes a whole run, a Seat, a Veto and an Emote included, without a request or a room message', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)

    // The Seat, by the board's own gesture: tap the own avatar, then the team in the menu.
    await page!.get(`[data-user-id="${kitty.id}"]`).trigger('click')
    await flushPromises()
    menuItem('Nudel')!.click()
    await vi.waitFor(() => expect(demo.facts.value.place).toEqual({ zone: 'team', team: 1 }))

    await moveTo(demo, 'spin')
    // The Emote: the board's bar, passed back by the demo's room to this page alone.
    const emote = page!.find('[role="toolbar"][aria-label="Emotes"] button')
    expect(emote.exists()).toBe(true)
    await emote.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(find('.layer-emote [data-emote]')).not.toBeNull())

    await moveTo(demo, 'clip')
    await moveTo(demo, 'veto')
    // The Veto, by the Veto bar's hold: one second held.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] })
    try {
      find('[data-testid="veto-hold"] button')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(1100)
    }
    finally {
      vi.useRealTimers()
    }
    await vi.waitFor(() => expect(demo.facts.value.vetoCast).toBe(true))

    for (const state of DEMO_STATES.slice(DEMO_STATES.indexOf('reveal'))) await moveTo(demo, state)
    await flushPromises()

    // Only the real Event is read (its read and its room's ticket, for story 16): nothing of the demo leaves the device.
    expect(requests.filter(request => request.url.includes('probe-abend'))).toEqual([])
    expect(requests.some(request => /\/(messages|activity)/.test(request.url))).toBe(false)
    expect(writes()).toEqual([{ url: `/api/e/${slug}/room`, method: 'POST' }])
    expect(sentOnSockets()).toEqual([])
  })

  it('leaves the demo when a Session of the real Event starts, and the real page shows', async () => {
    const served = serveReal()
    await mountDemo(served.slug)

    served.set(viewWithSessions(served.slug, [{ number: null, startsAt: FIRST, startedAt: new Date().toISOString() }], 0, {
      event: { phase: 'running' }, settings: defaultSettings(), teams: [team(1), team(2)], members: members(), runningSessionId: `session-${served.slug}-0`,
    }))
    await refreshNuxtData(eventDataKey(served.slug))

    await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(false))
    expect(useRoute().query.demo).toBeUndefined()
    await vi.waitFor(() => expect(text()).toContain('Freitags-Zocken'))
  })
})
