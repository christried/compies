import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, type PropType } from 'vue'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import CeremonyLayer from '~/components/ceremony/CeremonyLayer.vue'
import { loadGsap } from '~/utils/common/gsap'
import { CEREMONY_LEAD_MS, ceremonyTimeline, type CeremonyGag } from '~~/shared/ceremony'
import type { BoardTeam, MemberView } from '~~/shared/event'
import type { CeremonyView } from '~~/shared/stage'
import { dialog, memberView, restoreScreen } from './event-page'

// The Award ceremony's layer (#309, #312, spec #308): it opens at the start instant for whoever has the Event open, plays the Pokal-Lauf
// from the server's clock to the end frame, and closes for the viewer and that start. The server clock is a fake here: the test moves it, as
// coin-flip.test.ts does. Real GSAP moves the real parts (happy-dom has no layout, so no positions are asserted; easing and duration are
// not tested, ADR 0024); the rig is a stub that shows the pose the layer asks for (#311 tests the rig).

// A test can make the GSAP chunk fail to load, hold it back (`hold`: a promise the chunk waits for) or make the run's build throw.
const chunk = vi.hoisted(() => ({ fail: false, loads: 0, hold: null as Promise<unknown> | null, buildFails: false }))
mockNuxtImport('loadGsap', async () => {
  const { loadGsap: real } = await vi.importActual<typeof import('~/utils/common/gsap')>('~/utils/common/gsap')
  return async () => {
    chunk.loads++
    if (chunk.hold) await chunk.hold
    if (chunk.fail) throw new Error('chunk failed')
    return real()
  }
})
vi.mock('~/utils/ceremony/ceremony-run', async (importOriginal) => {
  const original = await importOriginal<typeof import('~/utils/ceremony/ceremony-run')>()
  return {
    ...original,
    buildRun: ((...args: Parameters<typeof original.buildRun>) => {
      if (chunk.buildFails) throw new Error('build failed')
      return original.buildRun(...args)
    }) as typeof original.buildRun,
  }
})

/** The rig as the layer sees it: the pose it was asked for. */
const RigStub = defineComponent({
  props: { state: { type: String, default: 'idle' } },
  setup: props => () => h('span', { 'data-testid': 'rig', 'data-state': props.state }),
})

const T0 = Date.parse('2090-10-30T20:00:00.000Z')
const STARTS = T0 + CEREMONY_LEAD_MS
const RUN = ceremonyTimeline({ partyCount: 2, gag: 'trip', winners: 1 }).endMs
const ENDS = STARTS + RUN

type Layer = InstanceType<typeof CeremonyLayer>['$props']['view']

const ceremonyAt = (startsAt: number, parties = 2, gag: CeremonyGag = 'trip', winners = 1): CeremonyView => ({
  startsAt: new Date(startsAt).toISOString(),
  endsAt: new Date(startsAt + ceremonyTimeline({ partyCount: parties, gag, winners }).endMs).toISOString(),
  gag,
})
const team = (position: number, name: string | null = null): BoardTeam => ({ position, name })
const player = (id: string, name: string, teamPosition: number): MemberView => memberView({ id, name, zone: 'team', team: teamPosition })

/** A finished Event's read of two Parties: Wilde Gurken won with 9, Nacht Eulen have 3. */
const finished = (overrides: Partial<Layer> = {}): Layer => ({
  event: { name: 'Freitags-Zocken' },
  results: [{}, {}, {}] as Layer['results'],
  ceremony: ceremonyAt(STARTS),
  standings: [{ team: 1, rank: 1, points: 9 }, { team: 2, rank: 2, points: 3 }],
  members: [player('a', 'Anna', 1), player('b', 'Bert', 1), player('c', 'Cleo', 2)],
  teams: [team(1, 'Wilde Gurken'), team(2, 'Nacht Eulen')],
  ...overrides,
})

let serverTime = T0
const serverNow = vi.fn(() => serverTime)
/** The layer's `over` (#445): the page lifts what waits for the ceremony when it hears it. */
const overs = vi.fn()
let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined

/** The page around the layer: its heading (the focus's fallback), a button to have focus on, a button that replays (the finished page's, #314), and the layer. */
const Page = defineComponent({
  props: { view: { type: Object as PropType<Layer>, required: true } },
  setup(props) {
    const layer = ref<{ replay: () => void } | null>(null)
    return () => h('div', [
      h('main', { id: 'stage' }, [
        h('h1', { 'tabindex': -1, 'data-testid': 'heading' }, 'Freitags-Zocken'),
        h('button', { id: 'page-button', type: 'button' }, 'Seite'),
        h('button', { id: 'replay-button', type: 'button', onClick: () => layer.value?.replay() }, 'Siegerehrung ansehen'),
      ]),
      h(CeremonyLayer, { ref: layer, view: props.view, serverNow, onOver: overs }),
    ])
  },
})

/** The real rig (the #311 cases) or the stub. */
let realRig = false

async function mount(view: Layer, at = T0) {
  serverTime = at
  mounted = await mountSuspended(Page, { props: { view }, attachTo: document.body, global: { stubs: realRig ? {} : { CompibertRig: RigStub } } })
  await settle()
  return mounted
}

/** Lets the ticker's frame, the watchers and the dialog's focus run. */
async function settle() {
  vi.advanceTimersByTime(20)
  await nextTick()
  await flushPromises()
  await nextTick()
  await flushPromises()
}

/** Moves the server's clock to `at` (epoch ms). */
async function passTo(at: number) {
  serverTime = at
  await settle()
}

async function refetch(view: Layer) {
  await mounted!.setProps({ view })
  await settle()
}

const closeButton = () => dialog()?.querySelector<HTMLButtonElement>('button[aria-label="Schließen"]')
const pageButton = () => document.querySelector<HTMLButtonElement>('#page-button')!

async function pressEscape(target: EventTarget) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await settle()
}

// The layer's `await loadGsap()` is a microtask under fake timers once the chunk has been imported.
beforeAll(() => loadGsap())

const originalAnimate = Element.prototype.animate

beforeEach(() => {
  chunk.fail = false
  chunk.loads = 0
  chunk.hold = null
  chunk.buildFails = false
  realRig = false
  Element.prototype.animate = vi.fn(() => ({ onfinish: null })) as unknown as typeof Element.prototype.animate
  serverTime = T0
  serverNow.mockClear()
  overs.mockClear()
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date(T0))
})

afterEach(() => {
  Element.prototype.animate = originalAnimate
  vi.unstubAllGlobals()
  restoreScreen()
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('when the layer opens', () => {
  it('opens at the start instant as a dialog named „Siegerehrung!“', async () => {
    await mount(finished(), STARTS)

    expect(dialog()).not.toBeNull()
    expect(dialog()!.getAttribute('aria-modal')).toBe('true')
    const heading = document.getElementById(dialog()!.getAttribute('aria-labelledby')!)
    expect(heading?.textContent?.trim()).toBe('Siegerehrung!')
  })

  it('does not open before the start instant, and opens at it', async () => {
    await mount(finished(), STARTS - 1000)
    expect(dialog()).toBeNull()

    await passTo(STARTS - 1)
    expect(dialog()).toBeNull()

    await passTo(STARTS)
    expect(dialog()).not.toBeNull()
  })

  it('opens for a Member who comes in mid-run, and during the lead it waits', async () => {
    await mount(finished(), STARTS + 2000)
    expect(dialog()).not.toBeNull()
    mounted!.unmount()

    await mount(finished(), STARTS - CEREMONY_LEAD_MS)
    expect(dialog()).toBeNull()
  })

  it('does not open for a page first mounted at the end of the run or later', async () => {
    await mount(finished(), ENDS)
    expect(dialog()).toBeNull()
    mounted!.unmount()

    await mount(finished(), ENDS + 60_000)
    expect(dialog()).toBeNull()
  })

  it('stays open when the clock passes the end of the run: the end frame waits to be closed', async () => {
    await mount(finished(), STARTS)

    await passTo(ENDS - 1)
    expect(dialog()).not.toBeNull()
    await passTo(ENDS + 5000)
    expect(dialog()).not.toBeNull()
  })

  it('has no layer without a ceremony', async () => {
    await mount(finished({ ceremony: null }), STARTS)

    expect(dialog()).toBeNull()
  })
})

describe('closing it', () => {
  it('closes with the close button', async () => {
    await mount(finished(), STARTS)

    closeButton()!.click()
    await settle()

    expect(dialog()).toBeNull()
  })

  it('stays closed across a refetch of the same start', async () => {
    await mount(finished(), STARTS)
    closeButton()!.click()
    await settle()

    await refetch(finished())
    await passTo(STARTS + 500)

    expect(dialog()).toBeNull()
  })

  it('opens again for a new start, at its own instant', async () => {
    await mount(finished(), STARTS)
    closeButton()!.click()
    await settle()
    const later = STARTS + RUN + 10_000

    await passTo(later - CEREMONY_LEAD_MS)
    await refetch(finished({ ceremony: ceremonyAt(later) }))
    expect(dialog()).toBeNull()

    await passTo(later)
    expect(dialog()).not.toBeNull()
  })

  it('goes and comes back when a new start arrives while the old end frame is open', async () => {
    await mount(finished(), STARTS)
    await passTo(STARTS + RUN + 1000)
    expect(dialog()).not.toBeNull()
    const later = STARTS + RUN + 10_000

    await passTo(later - CEREMONY_LEAD_MS)
    await refetch(finished({ ceremony: ceremonyAt(later) }))
    expect(dialog()).toBeNull()

    await passTo(later)
    expect(dialog()).not.toBeNull()
  })

  it('forgets a close on a reload: the run is still on, so the layer opens again', async () => {
    await mount(finished(), STARTS + 1000)
    closeButton()!.click()
    await settle()
    mounted!.unmount()

    await mount(finished(), STARTS + 2000)

    expect(dialog()).not.toBeNull()
  })

  it('closes with Escape while focus is inside', async () => {
    await mount(finished(), STARTS)
    expect(dialog()!.contains(document.activeElement)).toBe(true)

    await pressEscape(document.activeElement!)

    expect(dialog()).toBeNull()
  })

  it('closes with Escape while focus is on the page, since the side panel stays clickable', async () => {
    await mount(finished(), STARTS)
    pageButton().focus()

    await pressEscape(pageButton())

    expect(dialog()).toBeNull()
  })
})
