import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LuckyWheel from '~/components/rounds/LuckyWheel.vue'
import type { HostGameFacts } from '~~/shared/game'
import type { SpinView, WheelView } from '~~/shared/stage'
import { stubInView } from './in-view'

// The Lucky Wheel drawn as the Show-Rad (#519, spec #503): under a Hidden wheel a Member's pins
// say no more than the placeholders do.

const START = Date.UTC(2090, 10, 7, 20, 0, 0)

const wheelOf = (spin: SpinView | null, fields: Partial<WheelView> = {}): WheelView => ({
  count: 3, slices: [{ id: 'a', name: 'Halo' }, { id: 'b', name: 'Kart' }, { id: 'c', name: 'Schach' }], spin, vetoes: { left: [], own: null, revealed: null, draw: null }, ...fields,
})

let serverMs = START - 1000
const serverNow = vi.fn(() => serverMs)
let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mount(wheel: WheelView, props: { hidden?: boolean, isHost?: boolean, hostGames?: Record<string, HostGameFacts> | null } = {}) {
  // Compibert's rig (#526) has its own svg and hook inside the disc; this file is about the wheel's drawing, and wheel-mascot.test.ts about him.
  page = await mountSuspended(LuckyWheel, { props: { wheel, hidden: false, isHost: false, serverNow, ...props }, global: { stubs: { CompibertRig: true } } })
  await flushPromises()
  return page
}

const all = (selector: string) => page!.findAll(selector)

beforeEach(() => {
  vi.useFakeTimers()
  serverMs = START - 1000
  serverNow.mockClear()
  stubInView()
})

afterEach(() => {
  page?.unmount()
  page = undefined
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.style.removeProperty('--cp-motion')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the rim at rest', () => {
  it('gives a Member under a Hidden wheel the same pins as the placeholders', async () => {
    await mount(wheelOf(null, { slices: null }), { hidden: true })

    expect(all('[data-testid="wheel-pin"]')).toHaveLength(3)
    expect(page!.text()).not.toContain('???')
  })
})
