import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { RoomSocketOptions } from '~/utils/event/room-socket'
import type { CeremonyView, ResultView } from '~~/shared/stage'
import { kitty, signInAs } from './auth'
import { restoreScreen, stubScreen, type EventOverrides } from './event-page'
import { ENDED, FIRST, halo, serveState, SESSION, STARTED, team } from './event-page-states'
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
  it('is not there while the viewer waits for the Award ceremony', async () => {
    const { slug } = serveState({ sessions: [ENDED_ONE], missing: 0, phase: 'finished', overrides: finishedRead({ ceremonyShown: false, ceremony: null }) })

    const page = await mount(slug)

    expect(page.get('main').text()).toContain('Die Siegerehrung steht noch aus.')
    expect(replayButton(page)).toBeUndefined()
  })
})

describe('the Battle replay\'s layer on the Event page', () => {
  async function finishedPage() {
    const { slug } = serveState({ sessions: [ENDED_ONE], missing: 0, phase: 'finished', overrides: finishedRead() })
    return mount(slug)
  }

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
