import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { RoomSocketOptions } from '~/utils/event/room-socket'
import type { CeremonyView, ResultView } from '~~/shared/stage'
import { kitty, signInAs } from './auth'
import { dialog, restoreScreen, stubScreen, type EventOverrides } from './event-page'
import { ENDED, FIRST, halo, members, type Seat, serveState, SESSION, STARTED, team } from './event-page-states'
import { motion } from './motion'

// „Replay ansehen“ (#1076, spec #1073 stories 1 to 3, 8, 12, 13): the way into the Battle replay from the finished stage's row. It is there once the Event has a
// Result and the viewer does not wait for the Award ceremony, for every Member; it opens the replay as a layer over the page for this Member alone, which Esc,
// the close button and the back gesture close, with the focus back on the button. Reduced motion keeps GSAP out: the calm replay is still frames.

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

const resultOf = (number: number, winner: number): ResultView => ({
  roundId: `r${number}`,
  number,
  game: { ...halo, id: `g-${number}`, name: `Spiel ${number}` },
  places: [1, 2].sort((a, b) => (a === winner ? -1 : b === winner ? 1 : a - b)).map((position, index) => ({ team: position, place: index + 1, points: index === 0 ? 3 : 0, score: null })),
  corrected: false,
  correctedAt: null,
  resultAt: STARTED,
})
const ENDED_ONE = SESSION(1, FIRST, { startedAt: STARTED, endedAt: ENDED })
/** The Award ceremony's run, over a minute ago. */
const over = (): CeremonyView => ({ startsAt: new Date(Date.now() - 120_000).toISOString(), endsAt: new Date(Date.now() - 60_000).toISOString(), gag: 'trip' })
/** A finished Event that Wilde Gurken won, two games to one, its ceremony seen. */
const finishedRead = (overrides: EventOverrides = {}): EventOverrides => ({
  teams: [team(1, 'Wilde Gurken'), team(2, 'Nacht Eulen')],
  results: [resultOf(1, 1), resultOf(2, 2), resultOf(3, 1)],
  standings: [{ team: 1, rank: 1, points: 6 }, { team: 2, rank: 2, points: 3 }],
  end: { played: 3, gameCount: 3, complete: true, tie: null, decided: true, finish: null, lastGame: null },
  ceremony: over(),
  ...overrides,
})

let mounted: VueWrapper | undefined
/** The Event page, in the document: the focus moves between its button and the layer. */
async function mount(slug: string) {
  mounted?.unmount()
  mounted = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body, global: { stubs: { TransitionGroup: false } } })
  return mounted
}

const replayButton = (page: VueWrapper) => page.findAll('main button').find(button => button.text() === 'Replay ansehen')
const mainButtons = (page: VueWrapper) => page.findAll('main button').map(button => button.text())
/** Under an `inert` element: the page behind a layer. */
const inert = (wrapper: { element: Element }) => wrapper.element.closest('[inert]') !== null
const replayLayer = () => document.querySelector<HTMLElement>('[data-replay-layer]')

async function open(page: VueWrapper) {
  (replayButton(page)!.element as HTMLElement).focus()
  await replayButton(page)!.trigger('click')
  await vi.waitFor(() => expect(replayLayer()).not.toBeNull())
  await flushPromises()
}

beforeEach(() => {
  signInAs(kitty)
  stubScreen(true)
  motion('reduced')
  sockets.length = 0
})

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  restoreScreen()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('the finished stage\'s „Replay ansehen“', () => {
  const SEATS: [string, boolean, Seat][] = [
    ['the Host', true, { zone: 'team', team: 1 }],
    ['a Player', false, { zone: 'team', team: 2 }],
    ['a Member on the Tribüne', false, { zone: 'stands' }],
  ]
  for (const [who, host, seat] of SEATS) {
    it(`is in the row after „Bild teilen“ and „Siegerehrung ansehen“ for ${who}, with nothing open`, async () => {
      const { slug } = serveState({ sessions: [ENDED_ONE], missing: 0, phase: 'finished', host, overrides: finishedRead({ members: members({ kitty: seat }) }) })

      const page = await mount(slug)

      const buttons = mainButtons(page)
      expect(buttons).toContain('Replay ansehen')
      expect(buttons.indexOf('Bild teilen')).toBeLessThan(buttons.indexOf('Replay ansehen'))
      expect(buttons.indexOf('Siegerehrung ansehen')).toBeLessThan(buttons.indexOf('Replay ansehen'))
      expect(replayLayer()).toBeNull()
    })
  }

  it('is there for a finished Event whose ceremony was shown through an older deployment, with no run stored', async () => {
    const { slug } = serveState({ sessions: [ENDED_ONE], missing: 0, phase: 'finished', overrides: finishedRead({ ceremony: null }) })

    expect(replayButton(await mount(slug))).toBeDefined()
  })

  it('is not there while the viewer waits for the Award ceremony', async () => {
    const { slug } = serveState({ sessions: [ENDED_ONE], missing: 0, phase: 'finished', overrides: finishedRead({ ceremonyShown: false, ceremony: null }) })

    const page = await mount(slug)

    expect(page.get('main').text()).toContain('Die Siegerehrung steht noch aus.')
    expect(replayButton(page)).toBeUndefined()
  })

  it('is not there on a running Event, also with Results', async () => {
    const { slug } = serveState({ sessions: [SESSION(1, FIRST, { startedAt: STARTED })], missing: 0, phase: 'running', running: 1, overrides: finishedRead({ end: { played: 3, gameCount: 5, complete: false, tie: null, decided: false, finish: null, lastGame: null }, ceremony: null }) })

    expect(replayButton(await mount(slug))).toBeUndefined()
  })

  it('is not there on a finished Event without a Result', async () => {
    const { slug } = serveState({ sessions: [ENDED_ONE], missing: 0, phase: 'finished', overrides: finishedRead({ results: [], standings: null, end: null, ceremony: null }) })

    expect(replayButton(await mount(slug))).toBeUndefined()
  })
})

describe('the Battle replay\'s layer on the Event page', () => {
  async function finishedPage() {
    const { slug } = serveState({ sessions: [ENDED_ONE], missing: 0, phase: 'finished', overrides: finishedRead() })
    return mount(slug)
  }

  it('opens over the page as a modal dialog, with the page behind inert', async () => {
    const page = await finishedPage()
    expect(inert(page.get('main'))).toBe(false)

    await open(page)

    expect(dialog()).toBe(replayLayer())
    expect(replayLayer()!.getAttribute('aria-modal')).toBe('true')
    expect(replayLayer()!.querySelector('h2')!.textContent!.trim()).toBe('Replay')
    expect(inert(page.get('main'))).toBe(true)
    expect(inert(page.get('header'))).toBe(true)
  })

  const CLOSES: [string, () => void | Promise<void>][] = [
    ['the close button', () => replayLayer()!.querySelector<HTMLButtonElement>('button[aria-label="Schließen"]')!.click()],
    ['Esc inside the dialog', () => {
      replayLayer()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    }],
    ['Esc with the focus outside the dialog', () => {
      (document.activeElement as HTMLElement | null)?.blur()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    }],
    ['the back gesture', () => history.back()],
  ]
  for (const [way, close] of CLOSES) {
    it(`closes with ${way}, gives the focus back to the button and the page back its life`, async () => {
      const page = await finishedPage()
      await open(page)

      await close()

      await vi.waitFor(() => expect(replayLayer()).toBeNull())
      await flushPromises()
      expect(document.activeElement).toBe(replayButton(page)!.element)
      expect(inert(page.get('main'))).toBe(false)
    })
  }

  it('takes the entry it put on the history off again when it is closed another way, so the back gesture leaves the page as before', async () => {
    const page = await finishedPage()
    const back = vi.spyOn(history, 'back')
    const before = history.length

    await open(page)
    expect(history.length).toBe(before + 1)
    replayLayer()!.querySelector<HTMLButtonElement>('button[aria-label="Schließen"]')!.click()
    await vi.waitFor(() => expect(replayLayer()).toBeNull())

    expect(back).toHaveBeenCalledTimes(1)
  })

  it('does not go back a second time when the back gesture closed it', async () => {
    const page = await finishedPage()
    await open(page)
    const back = vi.spyOn(history, 'back')

    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
    await vi.waitFor(() => expect(replayLayer()).toBeNull())
    await flushPromises()

    expect(back).not.toHaveBeenCalled()
  })

  it('starts from its beginning each time it opens', async () => {
    const page = await finishedPage()
    await open(page)
    const stepButton = () => replayLayer()!.querySelector<HTMLButtonElement>('[data-step]')!
    expect(stepButton().textContent?.trim()).toBe('Start')
    stepButton().click()
    await flushPromises()
    expect(stepButton().textContent?.trim()).toBe('Weiter')

    replayLayer()!.querySelector<HTMLButtonElement>('button[aria-label="Schließen"]')!.click()
    await vi.waitFor(() => expect(replayLayer()).toBeNull())
    await open(page)

    expect(stepButton().textContent?.trim()).toBe('Start')
  })

  it('sends nothing to the server or the room, opened, played and closed', async () => {
    const page = await finishedPage()
    await flushPromises()
    const fetches = vi.spyOn(globalThis, '$fetch')
    const raw = vi.spyOn(globalThis, 'fetch')

    await open(page)
    replayLayer()!.querySelector<HTMLButtonElement>('[data-step]')!.click()
    await flushPromises()
    replayLayer()!.querySelector<HTMLButtonElement>('button[aria-label="Schließen"]')!.click()
    await vi.waitFor(() => expect(replayLayer()).toBeNull())
    await flushPromises()

    expect(sockets.flatMap(socket => socket.send.mock.calls)).toEqual([])
    expect(fetches).not.toHaveBeenCalled()
    expect(raw).not.toHaveBeenCalled()
  })
})
