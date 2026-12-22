import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VetoWindow from '~/components/rounds/VetoWindow.vue'
import type { BoardTeam } from '~~/shared/event'
import type { SpinView, VetoDrawView, VetoView, WheelView } from '~~/shared/stage'
import { windowMsFor } from '../draw-offsets'

// The Veto window on the stage (#231, 02-components § VetoWindow): the time left from the server's clock, every Party's Vetoes left
// before the end, and at the end the tiles with the Parties that vetoed (never the Player, #355), then what happens to the game.

const STOP = Date.parse('2090-10-30T20:00:10.000Z')
// A game with the default 30 s clip: its window lasts a minute (#505).
const END = STOP + windowMsFor(30)
const iso = (ms: number) => new Date(ms).toISOString()
const halo = { id: 'g1', name: 'Halo', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }
const teams = [{ position: 1, name: null }, { position: 2, name: null }]

const spin = (fields: Partial<SpinView> = {}): SpinView => ({
  roundId: 'r1', drawId: 'd1', spinStartAt: iso(STOP - 6000), stopAt: iso(STOP), slices: 4, resultIndex: 0, resultOffset: 0.5,
  labels: null, game: halo, current: true, ...fields,
})
const windowOf = (fields: Partial<VetoDrawView> = {}): VetoDrawView => ({ drawId: 'd1', kind: 'spin', team: null, stopAt: iso(STOP), vetoEndsAt: iso(END), game: halo, ...fields })
/** The wheel with the Veto window of the latest draw (a spin's by default), or none (`null`: the latest draw has no window). */
const wheelOf = (vetoes: Omit<VetoView, 'draw'>, draw: Partial<VetoDrawView> | null = {}): WheelView => ({ count: 3, slices: null, spin: spin(), vetoes: { ...vetoes, draw: draw && windowOf(draw) } })

let serverMs = STOP
/** How often the window looked at the server's clock. */
const serverNow = vi.fn(() => serverMs)
let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mount(wheel: WheelView, teamsProp: readonly BoardTeam[] = teams) {
  page = await mountSuspended(VetoWindow, { props: { vetoes: wheel.vetoes, teams: teamsProp, serverNow } })
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  return page
}
const text = () => page!.text().replace(/\s+/g, ' ')

beforeEach(() => {
  vi.useFakeTimers()
  serverMs = STOP
  serverNow.mockClear()
})

afterEach(() => {
  page?.unmount()
  page = undefined
  vi.useRealTimers()
})

describe('the Veto window', () => {
  it('shows no window to a Member before the stop, when the read carries no end yet (#505)', async () => {
    serverMs = STOP - 3000
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: null, game: null }))

    expect(page!.find('[role="timer"]').exists()).toBe(false)
    expect(page!.find('section').exists()).toBe(false)
  })

  it('reads the clock every frame until the end, then no more (#257)', async () => {
    serverMs = END - 1000
    await mount(wheelOf({ left: [2, 2], own: null, revealed: null }))
    serverNow.mockClear()

    await vi.advanceTimersByTimeAsync(64)
    expect(serverNow).toHaveBeenCalledTimes(4)

    serverMs = END + 100
    await vi.advanceTimersByTimeAsync(16)
    expect(page!.get('[role="timer"]').text()).toBe('Aufdecken …')
    serverNow.mockClear()
    await vi.advanceTimersByTimeAsync(1000)
    expect(serverNow).not.toHaveBeenCalled()
  })

  // #506: the Host's skip of the Clip moves the window's end earlier; the page gets it with the refetch and nothing remembers the old one.
  it('follows a read whose end moved: the clock and the bar start over from the new end, and the reveal comes at it', async () => {
    serverMs = STOP + 10_000
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: iso(STOP + 150_000) }))
    expect(page!.get('[role="timer"]').text()).toBe('Noch 2:20')
    expect(page!.get('.origin-left.bg-hot').attributes('style')).toContain('scaleX(0.93')

    await page!.setProps({ vetoes: wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: iso(STOP + 40_000) }).vetoes })
    await vi.advanceTimersByTimeAsync(16)
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:30')
    expect(page!.get('.origin-left.bg-hot').attributes('style')).toContain('scaleX(0.75)')

    serverMs = STOP + 39_000
    await vi.advanceTimersByTimeAsync(16)
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:01')
    serverMs = STOP + 40_000
    await vi.advanceTimersByTimeAsync(16)
    expect(page!.get('[role="timer"]').text()).toBe('Aufdecken …')
  })

  it('waits for the reveal at once when the moved end is already past', async () => {
    serverMs = STOP + 50_000
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: iso(STOP + 150_000) }))
    expect(page!.get('[role="timer"]').text()).toBe('Noch 1:40')

    await page!.setProps({ vetoes: wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: iso(STOP + 40_000) }).vetoes })
    await vi.advanceTimersByTimeAsync(16)

    expect(page!.get('[role="timer"]').text()).toBe('Aufdecken …')
  })

  it('waits for the reveal after the end: the numbers stay hidden until the page has read again', async () => {
    serverMs = END + 100
    await mount(wheelOf({ left: [2, 2], own: null, revealed: null }))

    expect(page!.get('[role="timer"]').text()).toBe('Aufdecken …')
    expect(text()).not.toContain('Kein Veto')
  })
})
