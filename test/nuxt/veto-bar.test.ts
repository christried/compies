import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VetoBar from '~/components/rounds/VetoBar.vue'
import type { DockAction } from '~/components/event/HostDock.vue'
import type { BoardTeam } from '~~/shared/event'
import type { OwnVetoView, SpinView, VetoDrawView, VetoView, WheelView } from '~~/shared/stage'
import { windowMsFor } from '../draw-offsets'

// The Veto bar (review 0.7, F4; reference App Spielrunde „Clip + Veto-Fenster“, „Eigenes Veto versiegelt“): the Veto window's hold
// button in a fixed layer, for a Player of a Party while the window is open.

const STOP = Date.parse('2090-10-30T20:00:10.000Z')
// A game with the default 30 s clip: its window lasts a minute (#505).
const END = STOP + windowMsFor(30)
const iso = (ms: number) => new Date(ms).toISOString()
const halo = { id: 'g1', name: 'Halo', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }
const teams: BoardTeam[] = [{ position: 1, name: null }, { position: 2, name: null }]
const spin: SpinView = { roundId: 'r1', drawId: 'd1', spinStartAt: iso(STOP - 6000), stopAt: iso(STOP), slices: 4, resultIndex: 0, resultOffset: 0.5, labels: null, game: halo, current: true }
const windowOf = (fields: Partial<VetoDrawView> = {}): VetoDrawView => ({ drawId: 'd1', kind: 'spin', team: null, stopAt: iso(STOP), vetoEndsAt: iso(END), game: halo, ...fields })
const own = (fields: Partial<OwnVetoView> = {}): OwnVetoView => ({ team: 1, cast: false, rejection: null, ...fields })
const wheelOf = (vetoes: Partial<VetoView> = {}): WheelView => ({ count: 3, slices: null, spin, vetoes: { left: [2, 2], own: own(), revealed: null, draw: windowOf(), ...vetoes } })

let serverMs = STOP
let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mount(wheel: WheelView, props: { cast?: (drawId: string) => Promise<boolean>, solo?: boolean, teams?: BoardTeam[], reopenClip?: (() => void) | null, hostActions?: DockAction[] } = {}) {
  page = await mountSuspended(VetoBar, { props: { vetoes: wheel.vetoes, teams, serverNow: () => serverMs, cast: () => Promise.resolve(true), ...props } })
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  return page
}
const bar = () => page!.find('[data-testid="veto-bar"]')

beforeEach(() => {
  vi.useFakeTimers()
  serverMs = STOP
})

afterEach(() => {
  page?.unmount()
  page = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('who gets the bar and when', () => {
  // #506: a skip of the Clip moves the end earlier. The clock decides, not the stale `own.rejection` of a read taken just before.
  it('leaves at the moved end, and does not invite a cast the server would refuse', async () => {
    serverMs = STOP + 50_000
    await mount(wheelOf({ draw: windowOf({ vetoEndsAt: iso(STOP + 150_000) }) }))
    expect(bar().exists()).toBe(true)
    expect(page!.get('[role="timer"]').text()).toBe('1:40')

    await page!.setProps({ vetoes: wheelOf({ draw: windowOf({ vetoEndsAt: iso(STOP + 40_000) }), own: own({ rejection: null }) }).vetoes })
    await vi.advanceTimersByTimeAsync(16)

    expect(bar().exists()).toBe(false)
  })

  it('shows no bar before the stop, nor from the end of the window on', async () => {
    serverMs = STOP - 1000
    await mount(wheelOf({ own: own({ rejection: 'veto_window_closed' }) }))
    expect(bar().exists()).toBe(false)
    page!.unmount()

    serverMs = END + 100
    await mount(wheelOf({ own: own({ rejection: 'veto_window_closed' }), revealed: [] }))
    expect(bar().exists()).toBe(false)
  })

  it('shows no bar when no Session runs any more (the read says so in the Party\'s rejection)', async () => {
    serverMs = STOP + 1000
    await mount(wheelOf({ own: own({ rejection: 'no_running_session' }) }))

    expect(bar().exists()).toBe(false)
  })

  it('casts on the draw of the window, not on the latest spin (#232)', async () => {
    serverMs = STOP + 1000
    const cast = vi.fn((_drawId: string) => Promise.resolve(true))
    await mount(wheelOf({ draw: windowOf({ drawId: 'set-draw', kind: 'set', team: null }) }), { cast })

    await page!.get('button').trigger('pointerdown')
    await vi.advanceTimersByTimeAsync(1000)

    expect(cast).toHaveBeenCalledWith('set-draw')
  })
})
