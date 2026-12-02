import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DemoEventPage from '~/components/tour/DemoEventPage.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import ProberundePage from '~/pages/proberunde.vue'
import type { RoomSocketOptions } from '~/utils/event/room-socket'
import { defaultSettings } from '~~/shared/settings'
import { DEMO_TOUR } from '~~/shared/tour'
import { kitty } from './auth'
import { cueLog, serveCueFiles, setUpCuePage, tearDownCuePage } from './cue-harness'
import { restoreScreen, serve, stubScreen, viewWithSessions } from './event-page'
import { members, team } from './event-page-states'

// The demo sends nothing (spec #1095 story 13, „a test that the demo sends nothing: no request and no room message during a whole run“): the whole
// chapter, run through its real controls (Weiter, the Seat and the Veto taken with the page's own gestures or done by „Überspringen“, an Emote, the
// cues playing), on both ways in. Every way a request can leave is recorded: the `$fetch` the app imports, the global `$fetch` that `useFetch` calls,
// and `fetch` itself; and every socket with what is said on it. On `/e/<slug>?demo=1` the real Event is only followed (its read and its room's ticket,
// story 16) and nothing is written; on `/proberunde` nothing is asked at all. The only exception on both: the app's own sound files, which the cues
// play (static files, the same for everyone; `serveCueFiles`). „Fertig“ then stores the demo as seen, the one write a run ends with.

const { sockets, createRoomSocket } = vi.hoisted(() => {
  const sockets: { options: RoomSocketOptions, send: ReturnType<typeof vi.fn> }[] = []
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

/** Every request, by the way it left: the imported `$fetch`, the global `$fetch` (`useFetch`) and `fetch`. One request can pass two of them. */
const requests = vi.hoisted(() => [] as { url: string, method: string }[])
const record = (input: unknown, method: string | undefined) => {
  const url = input instanceof Request ? input.url : String(input)
  requests.push({ url: url.replace(/^https?:\/\/[^/]+/, ''), method: (method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase() })
}
mockNuxtImport('$fetch', (original) => {
  const recorded = (url: string, options: { method?: string } = {}) => {
    record(url, options.method)
    return (original as (...args: unknown[]) => Promise<unknown>)(url, options)
  }
  return Object.assign(recorded, original)
})

serveCueFiles()
registerEndpoint('/api/me/tour-seen', { method: 'POST', handler: () => ({ tourSeen: 1, hostTourSeen: 0, demoSeen: 1 }) })

const ownFetch = globalThis.fetch
const ownGlobal$fetch = globalThis.$fetch
const ownAnimate = Element.prototype.animate

/** The requests of the run, each once, the app's own sound files left out. */
const sent = () => [...new Map(requests.filter(request => !request.url.startsWith('/sounds/cues/')).map(request => [`${request.method} ${request.url}`, request])).values()]
const roomMessages = () => sockets.flatMap(socket => socket.send.mock.calls)

const FIRST = new Date(Date.now() + 2 * 86_400_000).toISOString()

function serveReal() {
  const served = serve(slug => viewWithSessions(slug, [{ number: null, startsAt: FIRST }], 0, {
    event: { phase: 'date_set' }, settings: defaultSettings(), teams: [team(1), team(2)], teamChoiceOpen: true, members: members(),
  }))
  registerEndpoint(`/api/e/${served.slug}/room`, { method: 'POST', handler: () => ({ url: 'https://rt.test', room: `room-${served.slug}`, token: 't' }) })
  return served
}

const bubble = () => document.querySelector<HTMLElement>('[data-tour-layer] [role="dialog"]')
const title = () => bubble()?.querySelector('h2')?.textContent?.trim()
const button = (label: string) => [...(bubble()?.querySelectorAll('button') ?? [])].find(element => element.textContent?.trim() === label)
const menuItem = (text: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.includes(text))
const tr = (key: string) => useNuxtApp().$i18n.t(key)

async function showsStep(id: string) {
  await vi.waitFor(() => expect([tr(`tour.${id}.title`), tr(`tour.${id}.doneTitle`)]).toContain(title()), { timeout: 3000 })
}

async function next() {
  const before = title()
  button('Weiter')!.click()
  await flushPromises()
  await vi.waitFor(() => expect(title()).not.toBe(before), { timeout: 3000 })
}

/** The Seat by the board's own gesture: tap oneself on the Stands, then „Nach Nudel“. */
async function takeSeat() {
  await vi.waitFor(() => expect(document.querySelector('main')?.closest('[inert]')).toBeNull())
  document.querySelector<HTMLElement>('[data-tour="board"] [data-tour-anchor="me"]')!.click()
  await vi.waitFor(() => expect(menuItem('Nudel')).toBeTruthy())
  menuItem('Nudel')!.click()
  await flushPromises()
  await vi.waitFor(() => expect(title()).toBe(tr('tour.demoSeat.doneTitle')))
}

/** An Emote from the board's bar, which the demo's room passes back to this page alone. */
async function sendEmote() {
  const emote = document.querySelector<HTMLElement>('[role="toolbar"][aria-label="Emotes"] button')
  expect(emote).not.toBeNull()
  emote!.click()
  await flushPromises()
  await vi.waitFor(() => expect(document.querySelector('.layer-emote [data-emote]')).not.toBeNull())
}

/** The Veto by the Veto bar's hold: one second held with Enter. */
async function holdVeto() {
  const target = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>('[data-tour="veto-bar"] [data-tour-anchor="veto-hold"] button, [data-tour="veto-bar"] button[data-tour-anchor="veto-hold"]')
    expect(found).not.toBeNull()
    return found!
  })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  vi.advanceTimersByTime(1000)
  target.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }))
  vi.useRealTimers()
  await new Promise(resolve => setTimeout(resolve, 100))
  await flushPromises()
  await vi.waitFor(() => expect(title()).toBe(tr('tour.demoVeto.doneTitle')))
}

/** „Überspringen“ on an acting step: the demo does it, and the step confirms. */
async function skipAct(id: string) {
  button('Überspringen')!.click()
  await flushPromises()
  await vi.waitFor(() => expect(title()).toBe(tr(`tour.${id}.doneTitle`)), { timeout: 3000 })
}

/** The whole chapter to its last step: each acting step by the gesture or by „Überspringen“, „Weiter“ everywhere else, an Emote on the way. */
async function runChapter(acts: { seat: 'gesture' | 'skip', veto: 'gesture' | 'skip' }) {
  for (const [index, step] of DEMO_TOUR.entries()) {
    await showsStep(step.id)
    if (step.act === 'seat') {
      await sendEmote()
      if (acts.seat === 'gesture') await takeSeat()
      else await skipAct(step.id)
    }
    if (step.act === 'veto') {
      if (acts.veto === 'gesture') await holdVeto()
      else await skipAct(step.id)
    }
    if (index < DEMO_TOUR.length - 1) await next()
  }
  expect(button('Fertig')).toBeTruthy()
}

beforeEach(() => {
  setUpCuePage({ user: kitty, staging: true })
  useRuntimeConfig().public.realtimeUrl = 'https://rt.test'
  stubScreen(true)
  // The motion is pinned in tour-layer.test.ts: without `Element.animate` a step changes at once.
  Reflect.deleteProperty(Element.prototype, 'animate')
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    record(input, init?.method)
    return ownFetch(input, init)
  }
  globalThis.$fetch = Object.assign((url: string, options: { method?: string } = {}) => {
    record(url, options.method)
    return (ownGlobal$fetch as (...args: unknown[]) => Promise<unknown>)(url, options)
  }, ownGlobal$fetch) as typeof globalThis.$fetch
  requests.length = 0
  sockets.length = 0
})

afterEach(() => {
  globalThis.fetch = ownFetch
  globalThis.$fetch = ownGlobal$fetch
  Element.prototype.animate = ownAnimate
  useRuntimeConfig().public.realtimeUrl = ''
  restoreScreen()
  tearDownCuePage()
})

describe('a whole run of the demo sends nothing', () => {
  it('on the Event page (`?demo=1`): the real Event is only read and its room followed, nothing is written or said', async () => {
    const { slug } = serveReal()
    const page = await mountSuspended(EventPage, { route: `/e/${slug}?demo=1`, attachTo: document.body })
    await vi.waitFor(() => expect(page.findComponent(DemoEventPage).exists()).toBe(true))
    const demoEvents = page.findComponent(DemoEventPage)

    await runChapter({ seat: 'gesture', veto: 'skip' })

    // The cues played through the run: the greeting's chirp, the wheel's spin.
    expect(cueLog().some(entry => entry.id === 'cb-hi' && entry.outcome === 'scheduled')).toBe(true)
    expect(cueLog().some(entry => entry.id.startsWith('wheel-'))).toBe(true)
    expect(sent()).toEqual([
      { url: `/api/e/${slug}`, method: 'GET' },
      { url: `/api/e/${slug}/room`, method: 'POST' },
    ])
    expect(sockets).toHaveLength(1)
    expect(roomMessages()).toEqual([])

    requests.length = 0
    button('Fertig')!.click()
    await vi.waitFor(() => expect(demoEvents.emitted('ended')).toEqual([['finished']]))
    expect(sent().filter(request => request.method !== 'GET')).toEqual([{ url: '/api/me/tour-seen', method: 'POST' }])
    expect(roomMessages()).toEqual([])
    page.unmount()
  })

  it('on its own page from Profil (`/proberunde`): no request and no socket at all', async () => {
    const page = await mountSuspended(ProberundePage, { route: '/proberunde', attachTo: document.body })
    await vi.waitFor(() => expect(page.findComponent(DemoEventPage).exists()).toBe(true))
    const demoEvents = page.findComponent(DemoEventPage)

    await runChapter({ seat: 'skip', veto: 'gesture' })

    expect(cueLog().some(entry => entry.id === 'cb-hi' && entry.outcome === 'scheduled')).toBe(true)
    expect(sent()).toEqual([])
    expect(sockets).toEqual([])

    button('Fertig')!.click()
    await vi.waitFor(() => expect(demoEvents.emitted('ended')).toEqual([['finished']]))
    expect(sent()).toEqual([{ url: '/api/me/tour-seen', method: 'POST' }])
    page.unmount()
  })
})
