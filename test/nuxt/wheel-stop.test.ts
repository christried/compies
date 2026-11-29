import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LuckyWheel from '~/components/rounds/LuckyWheel.vue'
import type { RoundGame } from '~~/shared/game'
import type { SpinView, WheelView } from '~~/shared/stage'
import { stubInView } from './in-view'

// The pops at the stop (#523, 04-motion § Lucky Wheel `stop`): the drawn label at the stop and the result card at the Clip's start, 1.5 s
// later (#959), pop from the server's time alone, so a
// Member who arrives later sees the end state with no replay. What the User sees is the card's scale and opacity and the drawn label's
// scaleY, read here from the DOM at server times the test sets. The curve itself is tested in test/unit/wheel-stop.test.ts.

const START = Date.UTC(2090, 10, 7, 20, 0, 0)
const STOP = START + 6000
/** The spin's Clip starts here, and the result card pops in with it (#959). */
const CLIP = STOP + 1500
const iso = (ms: number) => new Date(ms).toISOString()

const halo: RoundGame = { id: 'g-halo', name: 'Halo', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }

function spinOf(fields: Partial<SpinView> = {}): SpinView {
  return {
    roundId: 'r1', drawId: 'd1', spinStartAt: iso(START), stopAt: iso(STOP), slices: 4, resultIndex: 2, resultOffset: 0.25,
    labels: ['Halo', 'Kart', 'Pong', 'Schach'], game: halo, current: true, ...fields,
  }
}
const wheelOf = (spin: SpinView | null, fields: Partial<WheelView> = {}): WheelView => ({
  count: 3, slices: [{ id: 'a', name: 'Halo' }, { id: 'b', name: 'Kart' }, { id: 'c', name: 'Schach' }], spin, vetoes: { left: [], own: null, revealed: null, draw: null }, ...fields,
})

let serverMs = START - 1000
const serverNow = vi.fn(() => serverMs)
let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mount(wheel: WheelView, props: { hidden?: boolean, isHost?: boolean } = {}) {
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

const card = () => page!.find('[data-testid="wheel-card"]')
/** The card's scale and opacity: 1 when it has no style, which it has only while a pop runs (#584 P4). */
const cardScale = () => Number(/scale\(([\d.]+)\)/.exec(card().attributes('style') ?? '')?.[1] ?? 1)
const cardOpacity = () => Number(/opacity:\s*([\d.]+)/.exec(card().attributes('style') ?? '')?.[1] ?? 1)
/** A label's transform without its rotation: what the pop could leave on it. */
const unrotated = (index: number) => label(index).attributes('transform')!.replace(/^rotate\([^)]*\) /, '')
const label = (index = 2) => page!.get(`[data-testid="wheel-label-${index}"]`)
/** The `s` of `scale(1 s)` in the label's transform: always there, 1 at rest. */
const labelScale = (index = 2) => Number(/scale\(1 ([\d.]+)\)/.exec(label(index).attributes('transform') ?? '')?.[1])

beforeEach(() => {
  vi.useFakeTimers()
  stubInView()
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

describe('the pops at the stop', () => {
  it('shows no card and draws the drawn label at identity before the stop', async () => {
    await mount(wheelOf(spinOf()))
    await at(STOP - 100)

    expect(card().exists()).toBe(false)
    expect(label().attributes('transform')).toContain('scale(1 1)')
  })

  it('starts the label small at the stop, flat, and shows no card yet: it comes with the Clip (#959)', async () => {
    await mount(wheelOf(spinOf()))
    await at(STOP - 100)
    await at(STOP)

    expect(labelScale()).toBe(0)
    expect(card().exists()).toBe(false)
  })

  it('starts the card small at the Clip\'s start, 1.5 s after the stop: at 0.6 and invisible (#959)', async () => {
    await mount(wheelOf(spinOf()))
    await at(STOP - 100)
    await at(CLIP - 1)
    expect(card().exists()).toBe(false)
    await at(CLIP)

    expect(cardScale()).toBe(0.6)
    expect(cardOpacity()).toBe(0)
  })

  it('pops past its size near the peak, 1.25 for the label at most after the stop and 1.08 for the card after the Clip\'s start', async () => {
    await mount(wheelOf(spinOf()))
    await at(STOP - 100)
    await at(STOP + 54)

    expect(labelScale()).toBeGreaterThan(1.15)
    expect(labelScale()).toBeLessThanOrEqual(1.25)

    await at(CLIP + 54)
    expect(cardScale()).toBeGreaterThan(1.05)
    expect(cardScale()).toBeLessThanOrEqual(1.08)
  })

  it('dips a little under its size in the overshoot', async () => {
    await mount(wheelOf(spinOf()))
    await at(STOP - 100)
    await at(STOP + 250)

    expect(labelScale()).toBeGreaterThan(0.93)
    expect(labelScale()).toBeLessThan(1)

    await at(CLIP + 250)
    expect(cardScale()).toBeGreaterThan(0.97)
    expect(cardScale()).toBeLessThan(1)
  })

  it('rests after the run, and the card has no style left: nothing of the pop stays on it (#584 P4)', async () => {
    await mount(wheelOf(spinOf()))
    await at(STOP - 100)
    await at(CLIP + 3000)

    expect(card().attributes('style')).toBeUndefined()
    expect(cardScale()).toBe(1)
    expect(cardOpacity()).toBe(1)
    expect(labelScale()).toBe(1)
    expect(unrotated(2)).toBe(unrotated(0))
  })

  it('ends the card\'s style with the run: still there at 419 ms after the Clip\'s start, gone at 420 ms', async () => {
    await mount(wheelOf(spinOf()))
    await at(STOP - 100)

    await at(CLIP + 419)
    expect(card().attributes('style')).toBeDefined()
    await at(CLIP + 420)
    expect(card().attributes('style')).toBeUndefined()
  })

  it('shows a late joiner the end state at once, with no frame below its size', async () => {
    serverMs = CLIP + 1500
    await mount(wheelOf(spinOf()))

    expect(card().exists()).toBe(true)
    expect(card().attributes('style')).toBeUndefined()
    expect(cardScale()).toBe(1)
    expect(cardOpacity()).toBe(1)
    expect(labelScale()).toBe(1)
    expect(unrotated(2)).toBe(unrotated(0))
    await at(CLIP + 1550)
    expect(card().attributes('style')).toBeUndefined()
    expect(cardScale()).toBe(1)
  })

  it('pops the single label of a wheel with one game', async () => {
    await mount(wheelOf(spinOf({ slices: 1, resultIndex: 0, labels: ['Halo'] }), { count: 1, slices: [{ id: 'a', name: 'Halo' }] }))
    await at(STOP - 100)
    expect(labelScale(0)).toBe(1)
    await at(STOP + 54)

    expect(labelScale(0)).toBeGreaterThan(1.15)
    await at(CLIP)
    expect(card().exists()).toBe(true)
  })

  it('pops only the drawn label, not the others', async () => {
    await mount(wheelOf(spinOf()))
    await at(STOP - 100)
    await at(STOP + 54)

    expect(labelScale(0)).toBe(1)
    expect(labelScale(1)).toBe(1)
    expect(labelScale(3)).toBe(1)
  })
})

describe('the pops under reduced motion', () => {
  it('crossfades the drawn label at the stop and the card at the Clip\'s start in place, with no scale', async () => {
    document.documentElement.style.setProperty('--cp-motion', 'reduced')
    await mount(wheelOf(spinOf()))
    await at(STOP - 100)
    await at(STOP + 100)

    expect(labelScale()).toBe(1)
    expect(Number(label().attributes('opacity'))).toBeCloseTo(0.5, 1)
    expect(card().exists()).toBe(false)

    await at(CLIP + 100)
    expect(cardScale()).toBe(1)
    expect(cardOpacity()).toBeCloseTo(0.5, 1)
    expect(card().attributes('style')).toBeDefined()
  })

  it('has no style on the card from the end of the 0.2 s crossfade on', async () => {
    document.documentElement.style.setProperty('--cp-motion', 'reduced')
    await mount(wheelOf(spinOf()))
    await at(STOP - 100)

    await at(CLIP + 199)
    expect(card().attributes('style')).toBeDefined()
    await at(CLIP + 200)
    expect(card().attributes('style')).toBeUndefined()
  })
})

describe('the pops under a Hidden wheel', () => {
  const placeholders = ['Counter-Strudel', 'League of Leberkäse', 'Mario Kartoffel', 'Rocket Lieg']

  it('gives a Member no card and an unpopped placeholder before the stop', async () => {
    await mount(wheelOf(spinOf({ labels: placeholders, game: null }), { slices: null }), { hidden: true })
    await at(STOP - 100)

    expect(card().exists()).toBe(false)
    expect(label().attributes('transform')).toContain('scale(1 1)')
    expect(label().text()).toBe('Mario Kartoffel')
  })

  it('pops the placeholder at the stop, which names nothing', async () => {
    await mount(wheelOf(spinOf({ labels: placeholders, game: null }), { slices: null }), { hidden: true })
    await at(STOP - 100)
    await at(STOP + 54)

    expect(labelScale()).toBeGreaterThan(1.15)
    expect(label().text()).toBe('Mario Kartoffel')
  })
})
