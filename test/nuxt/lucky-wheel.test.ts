import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import type { DOMWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LuckyWheel from '~/components/rounds/LuckyWheel.vue'
import type { HostGameFacts, RoundGame } from '~~/shared/game'
import type { SpinView, WheelView } from '~~/shared/stage'
import { stubInView } from './in-view'

// The Lucky Wheel (#229, 02-components § LuckyWheel, 04-motion § Lucky Wheel): its rotation toward a fixed stop instant at a given
// server time, the result card that comes with the Clip, 1.5 s after the stop (#959), and not before, and the Hidden wheel's label that turns into the real game.
// The server's clock is a variable the tests move; the wheel follows it frame by frame.

const START = Date.UTC(2090, 10, 7, 20, 0, 0)
const STOP = START + 6000
/** The spin's Clip starts here, and the result card with it (#959). */
const CLIP = STOP + 1500
const iso = (ms: number) => new Date(ms).toISOString()

const halo: RoundGame = { id: 'g-halo', name: 'Halo', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }

function spinOf(fields: Partial<SpinView> = {}): SpinView {
  return {
    roundId: 'r1', drawId: 'd1', spinStartAt: iso(START), stopAt: iso(STOP), slices: 4, resultIndex: 2, resultOffset: 0.25,
    labels: ['Halo', 'Kart', 'Pong', 'Schach'], game: null, current: true, ...fields,
  }
}
const wheelOf = (spin: SpinView | null, fields: Partial<WheelView> = {}): WheelView => ({
  count: 3, slices: [{ id: 'a', name: 'Halo' }, { id: 'b', name: 'Kart' }, { id: 'c', name: 'Schach' }], spin, vetoes: { left: [], own: null, revealed: null, draw: null }, ...fields,
})

let serverMs = START - 1000
/** How often the wheel looked at the server's clock. */
const serverNow = vi.fn(() => serverMs)
let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mount(wheel: WheelView, props: { hidden?: boolean, isHost?: boolean, hostGames?: Record<string, HostGameFacts> | null } = {}) {
  page = await mountSuspended(LuckyWheel, { props: { wheel, hidden: false, isHost: false, serverNow, ...props } })
  await flushPromises()
  return page
}

/** Moves the server's clock and lets the frame that follows it run. */
async function at(ms: number) {
  serverMs = ms
  vi.advanceTimersByTime(50)
  await flushPromises()
}

const rotation = () => Number(/rotate\((-?[\d.]+)deg\)/.exec(page!.get('[data-testid="wheel-rotor"]').attributes('style') ?? '')?.[1])
const text = () => page!.text().replace(/\s+/g, ' ')
const labelsShown = () => page!.findAll('text[data-testid^="wheel-label-"]').map((label: DOMWrapper<Element>) => label.text())

beforeEach(() => {
  vi.useFakeTimers()
  serverMs = START - 1000
  serverNow.mockClear()
})

afterEach(() => {
  page?.unmount()
  page = undefined
  document.documentElement.style.removeProperty('--cp-motion')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the spin toward its stop', () => {
  it('is at the same angle for a Member who opens the page in the middle of the spin as for one who watched', async () => {
    await mount(wheelOf(spinOf()))
    await at(START + 2345)
    const watched = rotation()
    page!.unmount()

    serverMs = START + 2345
    await mount(wheelOf(spinOf()))

    expect(rotation()).toBeCloseTo(watched, 3)
  })
})

describe('the clock it runs on (#257)', () => {
  it('stops reading the clock while scrolled out of view mid-spin, and is at the right angle at once on return', async () => {
    const view = stubInView()
    await mount(wheelOf(spinOf()))
    expect(view.observers[0]!.options.rootMargin).toBe('120px')
    await at(START + 1000)

    view.see(false)
    serverNow.mockClear()
    await at(START + 4000)
    expect(serverNow).not.toHaveBeenCalled()

    view.see(true)
    await flushPromises()
    const back = rotation()
    page!.unmount()
    vi.unstubAllGlobals()
    await mount(wheelOf(spinOf()))
    expect(rotation()).toBeCloseTo(back, 3)
  })
})

describe('the result', () => {
  // #959: the card comes with the Clip, 1.5 s after the stop, once every device shows the drawn game's name (the reveal at stop + 0.5 s).
  it('shows no result card before the Clip\'s start, 1.5 s after the stop, and the card with the game from it on; the result is announced at the stop', async () => {
    await mount(wheelOf(spinOf({ game: null })))
    await at(STOP - 100)
    expect(text()).not.toContain('Das Glücksrad sagt')

    page!.unmount()
    await mount(wheelOf(spinOf({ game: halo })))
    await at(STOP - 100)
    expect(text()).not.toContain('Das Glücksrad sagt')
    expect(page!.find('[role="status"]').text()).toBe('')

    await at(STOP)
    expect(text()).not.toContain('Das Glücksrad sagt')
    expect(page!.find('[data-testid="wheel-card"]').exists()).toBe(false)
    expect(page!.get('[role="status"]').text()).toBe('Glücksrad: Halo')
    await at(CLIP - 1)
    expect(page!.find('[data-testid="wheel-card"]').exists()).toBe(false)

    await at(CLIP)
    expect(text()).toContain('Das Glücksrad sagt')
    expect(page!.get('[data-testid="wheel-card"]').text()).toContain('Halo')
  })

  it('names no game once the spin is no longer the latest draw: a vetoed, replaced or put-back game (F6)', async () => {
    await mount(wheelOf(spinOf({ game: halo, current: false })))
    await at(CLIP + 100)

    expect(text()).not.toContain('Das Glücksrad sagt')
    expect(text()).not.toContain('Zuletzt gezogen')
    expect(page!.get('[role="status"]').text()).toBe('')
  })
})

describe('a Hidden wheel', () => {
  const placeholders = ['Counter-Strudel', 'League of Leberkäse', 'Mario Kartoffel', 'Rocket Lieg']

  it('shows a Member the placeholders of the spin, the drawn label turns into the real game half a second after the stop, and the card comes a second later (#959)', async () => {
    await mount(wheelOf(spinOf({ labels: placeholders, game: null }), { slices: null }), { hidden: true })
    await at(START + 3000)
    for (const label of placeholders) expect(text()).toContain(label)
    expect(text()).not.toContain('Halo')

    // The refetch at the stop brings the game and the label of the result slice with the real name (the server swaps it in).
    page!.unmount()
    serverMs = STOP + 100
    await mount(wheelOf(spinOf({ labels: ['Counter-Strudel', 'League of Leberkäse', 'Halo', 'Rocket Lieg'], game: halo }), { slices: null }), { hidden: true })
    await at(STOP + 100)
    expect(text()).not.toContain('Das Glücksrad sagt')
    expect(text()).not.toContain('Mario Kartoffel')
    expect(page!.get('[data-testid="wheel-label-2"]').text()).not.toBe('Halo')

    await at(STOP + 500 + 400)
    expect(page!.get('[data-testid="wheel-label-2"]').text()).toBe('Halo')
    expect(text()).not.toContain('Das Glücksrad sagt')

    await at(CLIP)
    expect(text()).toContain('Das Glücksrad sagt')
  })

  it('keeps the placeholder of the drawn slice when the real name arrives while the wheel is out of view and it comes back at once (#257)', async () => {
    const view = stubInView()
    await mount(wheelOf(spinOf({ labels: placeholders, game: null }), { slices: null }), { hidden: true })
    await at(START + 3000)
    view.see(false)

    await at(STOP + 100)
    await page!.setProps({ wheel: wheelOf(spinOf({ labels: ['Counter-Strudel', 'League of Leberkäse', 'Halo', 'Rocket Lieg'], game: halo }), { slices: null }) })
    view.see(true)
    await flushPromises()
    expect(page!.get('[data-testid="wheel-label-2"]').text()).not.toBe('Halo')

    await at(STOP + 500 + 400)
    expect(page!.get('[data-testid="wheel-label-2"]').text()).toBe('Halo')
  })

  it('shows a Member the spin\'s own labels while it runs and the placeholder names in their order again once the drawn slice has left (#949)', async () => {
    await mount(wheelOf(spinOf({ labels: placeholders, game: null }), { slices: null }), { hidden: true })
    await at(START + 3000)
    expect(labelsShown()).toEqual(placeholders)

    await at(STOP + 2800 + 600 + 50)
    expect(labelsShown()).toEqual(['Schießen Springen Sch…', 'Liga der Lemminge', 'Disco Disco Party Par…'])
  })

  it('shows the Host the real names on the slices from the start', async () => {
    await mount(wheelOf(spinOf({ game: halo }), { slices: [{ id: 'a', name: 'Kart' }] }), { hidden: true, isHost: true })
    await at(START + 3000)

    for (const name of ['Halo', 'Kart', 'Pong', 'Schach']) expect(text()).toContain(name)
  })
})
