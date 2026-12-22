import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, h, Suspense } from 'vue'
import { renderToString } from 'vue/server-renderer'
import ClipOverlay from '~/components/rounds/ClipOverlay.vue'
import HostDock from '~/components/event/HostDock.vue'
import VetoBar from '~/components/rounds/VetoBar.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import { CLIP_VOLUME, DUCK_VOLUME } from '~/utils/sound/clip-duck'
import type { RoomSocketOptions } from '~/utils/event/room-socket'
import type { ClipView, WheelView } from '~~/shared/stage'
import type { RoundGame } from '~~/shared/game'
import { envelope, type RoomMessage } from '~~/shared/realtime'
import { defaultSettings } from '~~/shared/settings'
import { kitty, signInAs } from './auth'
import { filesReady, quiet, serveCueFiles, setLevel, setUpCuePage, tearDownCuePage } from './cue-harness'
import { LARSI, restoreScreen, serve, stubScreen, viewWithSessions } from './event-page'
import { members, SESSION, team } from './event-page-states'

// The room is the fake socket of test/nuxt/event-emote-cues.test.ts: the Emote case below needs an `emote.sent` that reaches the page.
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

serveCueFiles()

// The synced clip on the Event page (#230): the overlay is mounted when the Event read carries a clip, with the Host's
// „Clip überspringen“ for the Host only, which POSTs the skip. The overlay's own behaviour is in clip-overlay.test.ts.

const FIRST = '2026-10-30T19:00:00.000Z'
const STARTED = '2026-10-30T19:30:00.000Z'

const kart: RoundGame = { id: 'g-kart', name: 'Kart', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }

/** A clip that is running now by the page's own clock (it is not synced in a test): started a second ago, 30 s long. */
function runningClip(): ClipView {
  const now = Date.now()
  return { drawId: 'd1', startAt: new Date(now - 1000).toISOString(), endsAt: new Date(now + 29_000).toISOString(), game: kart }
}

/** The Veto bar's wheel with no window and no own part: the bar is mounted, and it does not show itself (#584). */
const idleWheel: WheelView = { count: 2, slices: null, spin: null, vetoes: { left: [0, 0], own: null, revealed: null, draw: null } }

function serveRunning({ host, clip, wheel = null }: { host: boolean, clip: ClipView | null, wheel?: WheelView | null }) {
  return serve(slug => viewWithSessions(slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
    event: { isHost: host, phase: 'running' },
    settings: defaultSettings(),
    runningSessionId: `session-${slug}-0`,
    clip,
    wheel,
  }))
}

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

beforeEach(() => {
  signInAs(kitty)
  document.body.innerHTML = ''
})

afterEach(() => {
  page?.unmount()
  page = undefined
})

describe('the clip on the Event page', () => {
  it('shows the overlay to a Member while the Event read carries a clip, without the Host\'s skip', async () => {
    const { slug } = serveRunning({ host: false, clip: runningClip() })

    page = await mountSuspended(EventPage, { route: `/e/${slug}` })

    const overlay = page.get('section[aria-label="Clip: Kart"]')
    expect(overlay.text()).toContain('Kart')
    expect(overlay.text()).not.toContain('Clip überspringen')
  })

  it('shows no overlay without a clip', async () => {
    const { slug } = serveRunning({ host: false, clip: null })

    page = await mountSuspended(EventPage, { route: `/e/${slug}` })

    expect(page.find('section[aria-label^="Clip"]').exists()).toBe(false)
  })

  it('sends the Host\'s skip to the clip route, and the Event is read again', async () => {
    const skips: string[] = []
    const served = serveRunning({ host: true, clip: runningClip() })
    registerEndpoint(`/api/e/${served.slug}/clip/skip`, { method: 'POST', handler: () => {
      skips.push('skip')
      served.set(viewWithSessions(served.slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
        event: { isHost: true, phase: 'running' }, settings: defaultSettings(), runningSessionId: `session-${served.slug}-0`, clip: null,
      }))
      return { drawId: 'd1' }
    } })
    page = await mountSuspended(EventPage, { route: `/e/${served.slug}` })

    const skip = [...page.element.querySelectorAll('section[aria-label="Clip: Kart"] button')].find((button: Element) => button.textContent?.trim() === 'Clip überspringen')
    expect(skip).toBeDefined()
    skip!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() => expect(skips).toEqual(['skip']))
    await flushPromises()

    await vi.waitFor(() => expect(page!.find('section[aria-label^="Clip"]').exists()).toBe(false))
  })

  // #261 (#230): the skip removes the whole overlay, so its own leave never runs; the Transition around it on the page runs it, on
  // every page. The Transition is stubbed in this environment, so the removal is instant here and the fade is the browser check's.
  it('wraps the overlay in a Transition with the closing fade, so a skip fades it out on every page', async () => {
    const served = serveRunning({ host: true, clip: runningClip() })
    registerEndpoint(`/api/e/${served.slug}/clip/skip`, { method: 'POST', handler: () => {
      served.set(viewWithSessions(served.slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
        event: { isHost: true, phase: 'running' }, settings: defaultSettings(), runningSessionId: `session-${served.slug}-0`, clip: null,
      }))
      return { drawId: 'd1' }
    } })
    page = await mountSuspended(EventPage, { route: `/e/${served.slug}` })

    const transitions: VueWrapper[] = page.findAllComponents({ name: 'Transition' })
    const fade = transitions.find(transition => transition.findComponent(ClipOverlay).exists())
    expect(fade?.props()).toMatchObject({ leaveActiveClass: 'transition-opacity dur-base ease-in', leaveToClass: 'opacity-0' })

    const skip = [...page.element.querySelectorAll('section[aria-label="Clip: Kart"] button')].find((button: Element) => button.textContent?.trim() === 'Clip überspringen')
    skip!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() => expect(page!.find('section[aria-label^="Clip"]').exists()).toBe(false))
  })

  // #584: the Clip takes the left column (sideways) only while the Veto bar says it shows; the page passes that on as the flag.
  it('takes the left column beside the Veto bar only while the bar says it shows (#584)', async () => {
    const { slug } = serveRunning({ host: false, clip: runningClip(), wheel: idleWheel })
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    const overlay = () => page!.element.querySelector('section[aria-label="Clip: Kart"]') as HTMLElement

    expect(page.findComponent(VetoBar).exists()).toBe(true)
    expect(overlay().classList.contains('sideways:left-2.5')).toBe(false)

    page.findComponent(VetoBar).vm.$emit('shown', true)
    await flushPromises()
    expect(overlay().classList.contains('sideways:left-2.5')).toBe(true)

    page.findComponent(VetoBar).vm.$emit('shown', false)
    await flushPromises()
    expect(overlay().classList.contains('sideways:left-2.5')).toBe(false)
  })
})

// #587: while a Clip shows on this device, the rest of the page is dark and takes no input. The seams are what happy-dom can observe: the
// backdrop's presence, what is `inert` (no click, tap, key or focus), and which elements stay outside it.
describe('the backdrop behind the clip (#587)', () => {
  const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]'
  const backdrop = () => page!.element.querySelector('[data-testid="clip-backdrop"]')
  const html = () => document.documentElement.classList
  const covered = (element: Element | null) => element !== null && element.closest('[inert]') !== null
  const lit = () => [...page!.element.querySelectorAll(FOCUSABLE)].filter(element => element.closest('[inert]') === null)
  const header = () => page!.element.querySelector('header')
  const clipSection = () => page!.element.querySelector('section[aria-label="Clip: Kart"]')
  const veto = () => page!.element.querySelector('[data-testid="veto-bar"]')
  const dock = () => page!.findComponent(HostDock).element
  const buttonNamed = (root: Element | null, name: string) => [...(root?.querySelectorAll('button') ?? [])].find(button => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === name)
  /** A Player of a Party with an open Veto window (as veto-bar.test.ts builds one). */
  const openWindow = (): WheelView => {
    const now = Date.now()
    const halo = { ...kart, id: 'g1', name: 'Halo' }
    return {
      count: 3,
      slices: null,
      spin: null,
      vetoes: {
        left: [1, 1],
        own: { team: 1, cast: false, rejection: null },
        revealed: null,
        draw: { drawId: 'd1', kind: 'spin', team: null, stopAt: new Date(now - 1000).toISOString(), vetoEndsAt: new Date(now + 60_000).toISOString(), game: halo },
      },
    }
  }
  const serveWithSkip = (clip: ClipView) => {
    const served = serveRunning({ host: true, clip })
    registerEndpoint(`/api/e/${served.slug}/clip/skip`, { method: 'POST', handler: () => {
      served.set(viewWithSessions(served.slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
        event: { isHost: true, phase: 'running' }, settings: defaultSettings(), runningSessionId: `session-${served.slug}-0`, clip: null,
      }))
      return { drawId: 'd1' }
    } })
    return served
  }

  afterEach(() => {
    html().remove('overflow-hidden')
  })

  it('darkens the page for the Host and leaves the clip, its buttons and the dock usable', async () => {
    const { slug } = serveRunning({ host: true, clip: runningClip() })
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })

    expect(backdrop()).not.toBeNull()
    expect(html().contains('overflow-hidden')).toBe(true)
    for (const region of ['header', 'main', 'aside', 'nav[aria-label="Event"]', 'a[href="#stage"]']) {
      const element = page.element.querySelector(region)
      expect(element, region).not.toBeNull()
      expect(covered(element), region).toBe(true)
    }
    // The connection banner's wrapper sits right under the header and is covered too.
    expect(covered(header()!.nextElementSibling)).toBe(true)
    expect(covered(clipSection())).toBe(false)
    expect(covered(buttonNamed(clipSection(), 'Clip überspringen') ?? null)).toBe(false)
    expect(buttonNamed(clipSection(), 'Clip überspringen')).toBeDefined()
    expect(buttonNamed(clipSection(), 'Für mich schließen')).toBeDefined()
    expect(dock().querySelector('button')).not.toBeNull()
    expect(covered(dock())).toBe(false)

    const inside = lit()
    expect(inside.length).toBeGreaterThan(0)
    for (const element of inside) expect(clipSection()!.contains(element) || veto()?.contains(element) || dock().contains(element), element.outerHTML.slice(0, 80)).toBe(true)
    expect(inside).toContain(buttonNamed(clipSection(), 'Clip überspringen'))
    expect(inside).toContain(buttonNamed(clipSection(), 'Für mich schließen'))
    expect(inside.some(element => dock().contains(element) && element.tagName === 'BUTTON')).toBe(true)
  })

  // Two bars in one place (#1111): in the Host's own Veto window the dock gives way, and the Veto bar's „Mehr“ holds what the server takes then.
  it('gives a Host who plays the Veto bar in the dock\'s place, with „Mehr“ for what still applies, also under a Clip', async () => {
    const { slug } = serveRunning({ host: true, clip: runningClip(), wheel: openWindow() })
    page = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body })
    await vi.waitFor(() => expect(veto()).not.toBeNull())
    await vi.waitFor(() => expect(page!.findComponent(HostDock).exists()).toBe(false))

    const more = buttonNamed(veto(), 'Mehr')!
    expect(covered(more)).toBe(false)
    more.click()
    await flushPromises()

    const items = [...document.querySelectorAll('[role="menuitem"], [role="dialog"][aria-modal="true"] [role="group"] button')].map(item => item.textContent!.trim())
    expect(items).toContain('Clip überspringen')
    expect(items).toContain('Münzwurf')
    expect(items).toContain('Einstellungen')
    for (const gone of ['Rad drehen', 'Nächstes Spiel setzen', 'Event löschen']) expect(items).not.toContain(gone)
    expect(items.some(item => item.includes('beenden'))).toBe(false)
  })

  it('leaves a Player of a Party the Veto bar and its hold button, and has no skip and no dock', async () => {
    const { slug } = serveRunning({ host: false, clip: runningClip(), wheel: openWindow() })
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    await flushPromises()

    expect(backdrop()).not.toBeNull()
    expect(veto()).not.toBeNull()
    expect(covered(veto())).toBe(false)
    const hold = veto()!.querySelector('[data-testid="veto-hold"]')
    expect(hold).not.toBeNull()
    expect(lit().some(element => hold!.contains(element) && element.tagName === 'BUTTON')).toBe(true)
    expect(covered(header())).toBe(true)
    expect(buttonNamed(clipSection(), 'Clip überspringen')).toBeUndefined()
    expect(page.findComponent(HostDock).exists()).toBe(false)
    for (const element of lit()) expect(clipSection()!.contains(element) || veto()!.contains(element), element.outerHTML.slice(0, 80)).toBe(true)
  })

  it('leaves a Member on the Stands, who has no Veto bar, only the clip\'s own buttons: its Emotes (#1034) and close', async () => {
    const { slug } = serveRunning({ host: false, clip: runningClip(), wheel: idleWheel })
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })

    expect(backdrop()).not.toBeNull()
    expect(veto()).toBeNull()
    expect(covered(header())).toBe(true)
    expect(lit().map(element => element.getAttribute('aria-label') ?? element.textContent?.trim())).toEqual(['Emote senden: Klatschen', 'Emote senden: Freudentränen', 'Emote senden: Wütend', 'Emote senden: Brüller', 'Emotes', 'Für mich schließen'])
  })

  it('shows nothing of it without a clip: no backdrop, no scroll lock, nothing inert', async () => {
    const { slug } = serveRunning({ host: true, clip: null })
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })

    expect(backdrop()).toBeNull()
    expect(html().contains('overflow-hidden')).toBe(false)
    expect(page.element.querySelectorAll('[inert]')).toHaveLength(0)
  })

  it('shows for a late joiner on the first read, with no further one', async () => {
    const now = Date.now()
    const clip: ClipView = { drawId: 'd1', startAt: new Date(now - 20_000).toISOString(), endsAt: new Date(now + 10_000).toISOString(), game: kart }
    const { slug } = serveRunning({ host: false, clip })
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    await flushPromises()

    expect(backdrop()).not.toBeNull()
    expect(covered(header())).toBe(true)
  })

  it('goes at once when this device closes the clip', async () => {
    const { slug } = serveRunning({ host: false, clip: runningClip() })
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    expect(backdrop()).not.toBeNull()

    buttonNamed(clipSection(), 'Für mich schließen')!.click()
    await flushPromises()

    expect(backdrop()).toBeNull()
    expect(covered(header())).toBe(false)
    expect(html().contains('overflow-hidden')).toBe(false)
    expect(clipSection()).toBeNull()
  })

  // #959: the read carries a spin's Clip from the stop on, and the Clip starts 1.5 s later; the page stays as it is until then.
  it('waits for the clip\'s start: no overlay, no backdrop and nothing inert before it, then both at the start by the clock', async () => {
    const now = Date.now()
    const clip: ClipView = { drawId: 'd1', startAt: new Date(now + 700).toISOString(), endsAt: new Date(now + 30_700).toISOString(), game: kart }
    const { slug } = serveRunning({ host: false, clip })
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    await flushPromises()

    expect(clipSection()).toBeNull()
    expect(backdrop()).toBeNull()
    expect(covered(header())).toBe(false)
    expect(html().contains('overflow-hidden')).toBe(false)

    await vi.waitFor(() => expect(backdrop()).not.toBeNull(), { timeout: 3000 })
    expect(clipSection()).not.toBeNull()
    expect(covered(header())).toBe(true)
  })

  it('goes with the clip\'s end by its own ticker', async () => {
    const now = Date.now()
    const clip: ClipView = { drawId: 'd1', startAt: new Date(now - 29_300).toISOString(), endsAt: new Date(now + 700).toISOString(), game: kart }
    const { slug } = serveRunning({ host: false, clip })
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    expect(backdrop()).not.toBeNull()

    await vi.waitFor(() => expect(backdrop()).toBeNull(), { timeout: 3000 })
    expect(covered(header())).toBe(false)
  })

  it('goes with the Host\'s skip once the read after it carries no clip', async () => {
    const served = serveWithSkip(runningClip())
    page = await mountSuspended(EventPage, { route: `/e/${served.slug}` })
    expect(backdrop()).not.toBeNull()

    buttonNamed(clipSection(), 'Clip überspringen')!.click()
    await vi.waitFor(() => expect(backdrop()).toBeNull())
    await flushPromises()

    expect(covered(header())).toBe(false)
    expect(html().contains('overflow-hidden')).toBe(false)
  })

  it('does not come back for the same draw after a close on this device, and is the same page again for the next draw\'s clip', async () => {
    const served = serveRunning({ host: false, clip: runningClip() })
    page = await mountSuspended(EventPage, { route: `/e/${served.slug}` })
    buttonNamed(clipSection(), 'Für mich schließen')!.click()
    await flushPromises()
    expect(backdrop()).toBeNull()

    const now = Date.now()
    const next: ClipView = { drawId: 'd2', startAt: new Date(now - 1000).toISOString(), endsAt: new Date(now + 29_000).toISOString(), game: kart }
    served.set(viewWithSessions(served.slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
      event: { isHost: false, phase: 'running' }, settings: defaultSettings(), runningSessionId: `session-${served.slug}-0`, clip: next,
    }))
    await refreshNuxtData()
    await flushPromises()

    await vi.waitFor(() => expect(backdrop()).not.toBeNull())
    expect(covered(header())).toBe(true)
  })

  // #956: „Für mich schließen“ stays this device's, and „Zum Video“ brings the Clip back while it runs: in the Veto bar for a Player who has it,
  // on the wheel's result card for every viewer.
  describe('„Zum Video“ (#956)', () => {
    const reopenIn = (root: Element | null) => buttonNamed(root, 'Zum Video')
    const wheelCard = () => page!.element.querySelector('[data-testid="wheel-card"]')
    /** A spin that stopped 3 s ago, still the Event's latest draw: its result card shows. */
    const stoppedWheel = (): WheelView => {
      const now = Date.now()
      const halo = { ...kart, id: 'g1', name: 'Halo' }
      return { ...idleWheel, spin: { roundId: 'r1', drawId: 'd1', spinStartAt: new Date(now - 9000).toISOString(), stopAt: new Date(now - 3000).toISOString(), slices: 3, resultIndex: 0, resultOffset: 0.5, labels: null, game: halo, current: true } }
    }

    it('brings the Clip back from the Veto bar of a Player who closed it, and is gone again once it shows', async () => {
      const { slug } = serveRunning({ host: false, clip: runningClip(), wheel: openWindow() })
      page = await mountSuspended(EventPage, { route: `/e/${slug}` })
      await flushPromises()
      expect(reopenIn(veto())).toBeUndefined()

      buttonNamed(clipSection(), 'Für mich schließen')!.click()
      await flushPromises()
      expect(clipSection()).toBeNull()
      expect(backdrop()).toBeNull()
      await vi.waitFor(() => expect(reopenIn(veto())).toBeDefined())

      reopenIn(veto())!.click()
      await flushPromises()

      await vi.waitFor(() => expect(clipSection()).not.toBeNull())
      expect(backdrop()).not.toBeNull()
      expect(reopenIn(veto())).toBeUndefined()
    })

    it('brings it back from the wheel\'s result card for a Member on the Stands, who has no Veto bar', async () => {
      const { slug } = serveRunning({ host: false, clip: runningClip(), wheel: stoppedWheel() })
      page = await mountSuspended(EventPage, { route: `/e/${slug}` })
      await flushPromises()
      expect(veto()).toBeNull()
      await vi.waitFor(() => expect(wheelCard()).not.toBeNull())
      expect(reopenIn(wheelCard())).toBeUndefined()

      buttonNamed(clipSection(), 'Für mich schließen')!.click()
      await flushPromises()
      await vi.waitFor(() => expect(reopenIn(wheelCard())).toBeDefined())

      reopenIn(wheelCard())!.click()
      await flushPromises()

      await vi.waitFor(() => expect(clipSection()).not.toBeNull())
      expect(reopenIn(wheelCard())).toBeUndefined()
    })

    it('is gone with the Host\'s skip: the read after it carries no Clip', async () => {
      const served = serveRunning({ host: false, clip: runningClip(), wheel: stoppedWheel() })
      page = await mountSuspended(EventPage, { route: `/e/${served.slug}` })
      await flushPromises()
      buttonNamed(clipSection(), 'Für mich schließen')!.click()
      await flushPromises()
      await vi.waitFor(() => expect(reopenIn(wheelCard())).toBeDefined())

      served.set(viewWithSessions(served.slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
        event: { isHost: false, phase: 'running' }, settings: defaultSettings(), runningSessionId: `session-${served.slug}-0`, clip: null, wheel: stoppedWheel(),
      }))
      await refreshNuxtData()
      await flushPromises()

      await vi.waitFor(() => expect(reopenIn(wheelCard())).toBeUndefined())
      expect(wheelCard()).not.toBeNull()
    })

    it('is gone at the Clip\'s end, by the overlay\'s own clock', async () => {
      const now = Date.now()
      const clip: ClipView = { drawId: 'd1', startAt: new Date(now - 29_000).toISOString(), endsAt: new Date(now + 800).toISOString(), game: kart }
      const { slug } = serveRunning({ host: false, clip, wheel: stoppedWheel() })
      page = await mountSuspended(EventPage, { route: `/e/${slug}` })
      await flushPromises()
      buttonNamed(clipSection(), 'Für mich schließen')!.click()
      await flushPromises()
      await vi.waitFor(() => expect(reopenIn(wheelCard())).toBeDefined())

      await vi.waitFor(() => expect(reopenIn(wheelCard())).toBeUndefined(), { timeout: 3000 })
    })
  })

  // #699: a hard load paints the server's HTML. The tests above look at the page after the overlay has said it shows (its `shown` emit lands
  // after the first render), so they stayed green while the HTML had the Clip and neither the backdrop nor an `inert`. These render the page
  // to a string, as the server does (`renderToString` on an SSR app that carries the Nuxt test app's providers), and read that string.
  describe('on the first render, which is the server render (#699)', () => {
    async function renderOnServer(slug: string): Promise<HTMLElement> {
      const nuxtApp = useNuxtApp()
      const app = createSSRApp({ render: () => h(Suspense, null, { default: () => h(EventPage, { slug }) }) })
      const context = nuxtApp.vueApp
      Object.assign(app._context.provides, context._context.provides)
      Object.assign(app._context.components, context._context.components)
      Object.assign(app._context.directives, context._context.directives)
      app.config.globalProperties = context.config.globalProperties
      // The i18n plugin and the Nuxt app find themselves by properties of the app, which a new app does not have.
      for (const key of [...Object.getOwnPropertyNames(context), ...Object.getOwnPropertySymbols(context)]) {
        if (typeof key === 'symbol' || key.startsWith('__VUE_I18N') || key === '$nuxt') Object.assign(app, { [key]: (context as unknown as Record<string | symbol, unknown>)[key] })
      }
      const root = document.createElement('div')
      root.innerHTML = await renderToString(app)
      return root
    }
    const covers = (root: Element, selector: string) => {
      const element = root.querySelector(selector)
      expect(element, selector).not.toBeNull()
      return element!.closest('[inert]') !== null
    }
    const labelled = (element: Element) => element.getAttribute('aria-label') ?? element.textContent?.trim()
    const litIn = (root: Element) => [...root.querySelectorAll(FOCUSABLE)].filter(element => element.closest('[inert]') === null)

    /** The regions the backdrop covers (AppShell's `covered`), the banner's wrapper under the header included. */
    function expectCovered(root: HTMLElement) {
      expect(root.querySelectorAll('[data-testid="clip-backdrop"]')).toHaveLength(1)
      for (const region of ['a[href="#stage"]', 'header', 'main', 'aside', 'nav[aria-label="Event"]']) expect(covers(root, region), region).toBe(true)
      expect(root.querySelector('header')!.nextElementSibling!.closest('[inert]')).not.toBeNull()
    }

    it('has the backdrop and the covered regions inert for the Host, with the clip, its buttons and the dock lit', async () => {
      const { slug } = serveRunning({ host: true, clip: runningClip() })
      const root = await renderOnServer(slug)

      expectCovered(root)
      const section = root.querySelector('section[aria-label="Clip: Kart"]')
      expect(section).not.toBeNull()
      expect(section!.closest('[inert]')).toBeNull()
      const lit = litIn(root).map(labelled)
      expect(lit).toContain('Clip überspringen')
      expect(lit).toContain('Für mich schließen')
      const dock = root.querySelector('[role="toolbar"][aria-label="Host-Steuerung"]')
      expect(dock).not.toBeNull()
      expect(dock!.closest('[inert]')).toBeNull()
    })

    it('has the same for a Player of a Party, with no skip and no dock', async () => {
      const { slug } = serveRunning({ host: false, clip: runningClip(), wheel: openWindow() })
      const root = await renderOnServer(slug)

      expectCovered(root)
      expect(root.querySelector('section[aria-label="Clip: Kart"]')!.closest('[inert]')).toBeNull()
      // The Veto bar opens with the page's server clock, which the server's HTML does not have (useVetoClock): it comes in after the
      // first render, outside the covered regions (the Player's test above, on the mounted page). Whatever the HTML lights is the clip's.
      const lit = litIn(root).map(labelled)
      expect(lit).toContain('Für mich schließen')
      expect(lit).not.toContain('Clip überspringen')
      expect(root.querySelector('[role="toolbar"][aria-label="Host-Steuerung"]')).toBeNull()
    })

    it('has the same for a Member on the Stands, with only the clip\'s own buttons lit', async () => {
      const { slug } = serveRunning({ host: false, clip: runningClip(), wheel: idleWheel })
      const root = await renderOnServer(slug)

      expectCovered(root)
      expect(root.querySelector('[data-testid="veto-bar"]')).toBeNull()
      expect(litIn(root).map(labelled)).toEqual(['Emote senden: Klatschen', 'Emote senden: Freudentränen', 'Emote senden: Wütend', 'Emote senden: Brüller', 'Emotes', 'Für mich schließen'])
    })

    it('has no backdrop and nothing inert without a clip', async () => {
      for (const host of [true, false]) {
        const { slug } = serveRunning({ host, clip: null })
        const root = await renderOnServer(slug)

        expect(root.querySelector('[data-testid="clip-backdrop"]')).toBeNull()
        expect(root.querySelectorAll('[inert]')).toHaveLength(0)
      }
    })

    it('has the backdrop for a clip whose end has passed since the read, and the page lets it go at its first sample', async () => {
      const now = Date.now()
      const clip: ClipView = { drawId: 'd1', startAt: new Date(now - 30_000).toISOString(), endsAt: new Date(now - 200).toISOString(), game: kart }
      const { slug } = serveRunning({ host: false, clip })

      // The server never ends a clip by itself (ADR 0013): this read still carries it, so the HTML shows it with its backdrop.
      const root = await renderOnServer(slug)
      expectCovered(root)

      // The device that takes this HTML starts the same way and drops the backdrop with the clip, at the ticker's first sample.
      page = await mountSuspended(EventPage, { route: `/e/${slug}` })
      await vi.waitFor(() => expect(backdrop()).toBeNull(), { timeout: 3000 })
      expect(covered(header())).toBe(false)
    })
  })
})

// The Clip gets quieter under another Member's Emote (#670, spec #927): the page's cue player tells the page's duck, the duck sets the YouTube player's
// volume. The room is the fake socket above, the audio the fake context of test/fake-audio.ts, the YouTube player a stub that records its volume.
describe('the Clip under an Emote (#670)', () => {
  const halo: RoundGame = { ...kart, id: 'g-halo', name: 'Halo', youtubeId: 'aaaaaaaaaaa' }
  const volumes: number[][] = []
  let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined
  let testNumber = 0
  let playerOptions: { events: { onReady?: () => void } } | undefined
  const settle = () => new Promise(resolve => setTimeout(resolve))
  const lastSocket = () => sockets[sockets.length - 1]!

  /** The page's Event: set up, with Larsi in a team and a Clip with a video running. */
  async function mountWithClip() {
    testNumber += 1
    const slug = `clip-duck-${testNumber}`
    const clip: ClipView = { ...runningClip(), game: halo }
    registerEndpoint(`/api/e/${slug}`, {
      method: 'GET',
      handler: () => viewWithSessions(slug, [SESSION(1, FIRST, { startedAt: STARTED })], 0, {
        event: { phase: 'running', isHost: false },
        settings: defaultSettings(),
        runningSessionId: `session-${slug}-0`,
        teams: [team(1), team(2)],
        members: members({ larsi: { zone: 'team', team: 1 } }),
        standings: [{ team: 1, rank: 1, points: 0 }, { team: 2, rank: 1, points: 0 }],
        clip,
      }),
    })
    registerEndpoint(`/api/e/${slug}/activity`, { method: 'GET', handler: () => ({ entries: [], next: null }) })
    registerEndpoint(`/api/e/${slug}/room`, { method: 'POST', handler: () => ({ url: 'https://rt.test', room: `event-id-${slug}`, token: 'token' }) })
    mounted = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body })
    await vi.waitFor(() => expect(sockets.length).toBeGreaterThan(0))
    // The room opens and answers the clock's first probe: the page's clock is ready and the player exists.
    lastSocket().options.onOpen()
    await vi.waitFor(() => expect(lastSocket().send.mock.calls.some(([text]) => String(text).includes('clock.ping'))).toBe(true))
    const ping = lastSocket().send.mock.calls.map(([text]) => JSON.parse(String(text)) as { type: string, t0: number }).find(message => message.type === 'clock.ping')!
    lastSocket().options.onMessage(JSON.stringify(envelope({ type: 'clock.pong', t0: ping.t0 } as RoomMessage, Date.now())))
    await settle()
    // With Ton off no file is asked for.
    if (localStorage.getItem('compies-sound') !== 'off') await filesReady('emote')
    // The YouTube player of the Clip is ready.
    await vi.waitFor(() => expect(playerOptions).toBeDefined())
    playerOptions!.events.onReady?.()
    await settle()
  }

  const say = (emote: 'clap' | 'tears' | 'angry' | 'roar') =>
    lastSocket().options.onMessage(JSON.stringify(envelope({ type: 'emote.sent', userId: LARSI, emote, sound: true } as RoomMessage, Date.now())))

  beforeEach(() => {
    setUpCuePage({ staging: true })
    stubScreen(true)
    sockets.length = 0
    volumes.length = 0
    playerOptions = undefined
    useRuntimeConfig().public.realtimeUrl = 'https://rt.test'
    class Player {
      constructor(_element: HTMLElement, options: NonNullable<typeof playerOptions>) {
        playerOptions = options
      }

      setVolume = (volume: number) => void volumes.push([volume])
      mute = vi.fn()
      unMute = vi.fn()
      loadVideoById = vi.fn()
      seekTo = vi.fn()
      playVideo = vi.fn()
      destroy = vi.fn()
      getCurrentTime = () => 0
      getPlayerState = () => 2
    }
    window.YT = { Player, PlayerState: { PLAYING: 1, PAUSED: 2 } } as unknown as typeof window.YT
  })

  afterEach(() => {
    mounted?.unmount()
    mounted = undefined
    delete window.YT
    useRuntimeConfig().public.realtimeUrl = ''
    restoreScreen()
    document.body.innerHTML = ''
    tearDownCuePage()
  })

  it('lowers the volume of the Clip while another Member\'s Emote sounds, and brings it back', async () => {
    await mountWithClip()
    expect(volumes.at(-1)).toEqual([CLIP_VOLUME])

    say('clap')

    await vi.waitFor(() => expect(volumes.at(-1)).toEqual([DUCK_VOLUME]))
    await vi.waitFor(() => expect(volumes.at(-1)).toEqual([CLIP_VOLUME]), { timeout: 3000 })
  })

  it('leaves the Clip\'s volume alone while Ton is off', async () => {
    localStorage.setItem('compies-sound', 'off')
    await mountWithClip()
    const before = volumes.length

    say('clap')
    await settle()
    await quiet(300)

    expect(volumes).toHaveLength(before)
    expect(volumes.every(([volume]) => volume === CLIP_VOLUME)).toBe(true)
  })

  it('plays the Clip at general × Clip and ducks to half of it (#1024)', async () => {
    localStorage.setItem('compies-volume-general', '50')
    localStorage.setItem('compies-volume-clip', '80')
    await mountWithClip()
    expect(volumes.at(-1)).toEqual([40])

    say('clap')

    await vi.waitFor(() => expect(volumes.at(-1)).toEqual([20]))
    await vi.waitFor(() => expect(volumes.at(-1)).toEqual([40]), { timeout: 3000 })
    expect(volumes.every(([volume]) => volume! <= 40)).toBe(true)
  })

  it('gives a playing Clip a changed level at once (#1024)', async () => {
    await mountWithClip()
    expect(volumes.at(-1)).toEqual([CLIP_VOLUME])

    await setLevel('clip', 30)
    expect(volumes.at(-1)).toEqual([30])

    await setLevel('general', 50)
    expect(volumes.at(-1)).toEqual([15])
  })
})
