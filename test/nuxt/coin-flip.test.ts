import { mountSuspended } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CoinFlip from '~/components/rounds/CoinFlip.vue'
import { COIN_DURATION_MS, COIN_LEAD_MS } from '~~/shared/coin'
import type { CoinView } from '~~/shared/stage'

// The Coin flip on the stage (#235, spec #218 § Coin flip, 04-motion § Coin): every Member's coin flies from the same start instant and
// lands at the same instant; the result shows only at the landing, in a live region; a late joiner is seeked into the flight; reduced
// motion runs no flight and fades to the final face. The server clock is a fake here: the test moves it.

const T0 = Date.parse('2090-10-30T20:00:00.000Z')
const STARTS = T0 + COIN_LEAD_MS
const LANDS = STARTS + COIN_DURATION_MS
const BANNER_MS = 380
const POP = 'cubic-bezier(.34,1.56,.64,1)'

const toss = (side: 'heads' | 'tails'): CoinView => ({ id: 'toss-1', side, startedAt: new Date(STARTS).toISOString(), landsAt: new Date(LANDS).toISOString() })

let serverTime = T0
const serverNow = vi.fn(() => serverTime)
let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined
let animate: ReturnType<typeof vi.fn>
const originalAnimate = Element.prototype.animate

function fakeAnimation() {
  return { currentTime: 0, pause: vi.fn(), play: vi.fn(), cancel: vi.fn(), finish: vi.fn(), onfinish: null }
}

/** The page's motion setting, as the tokens put it in `--cp-motion`. */
function motion(value: 'full' | 'reduced') {
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? value : '') } as CSSStyleDeclaration)
}

async function mount(view: CoinView, at = T0) {
  serverTime = at
  mounted = await mountSuspended(CoinFlip, { props: { toss: view, serverNow } })
  return mounted
}

/** Moves the server's clock to `ms` after the start of the page's clock and lets the next animation frame run. */
async function passTo(ms: number) {
  serverTime = T0 + ms
  vi.advanceTimersByTime(20)
  await nextTick()
}

/** The card's live region: the card may sit in the overlay on the body, so it is looked up in the document. */
const liveText = (page: NonNullable<typeof mounted>) => (document.querySelector('[aria-live="polite"]') ?? new DOMParser().parseFromString(page.html(), 'text/html').querySelector('[aria-live="polite"]'))?.textContent?.trim() ?? ''
/** The animations that run for `duration` ms. */
const runsOf = (duration: number) => animate.mock.calls.filter(call => call[1]?.duration === duration)

beforeEach(() => {
  serverTime = T0
  serverNow.mockClear()
  animate = vi.fn(() => fakeAnimation())
  Element.prototype.animate = animate as unknown as typeof Element.prototype.animate
  motion('full')
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date(T0))
})

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  Element.prototype.animate = originalAnimate
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the result, which shows only at the landing (#235)', () => {
  it('shows no side before the landing, not even in the live region', async () => {
    const page = await mount(toss('heads'))

    expect(liveText(page)).toBe('')
    await passTo(COIN_LEAD_MS + 1000)
    expect(liveText(page)).toBe('')
    await passTo(COIN_LEAD_MS + COIN_DURATION_MS - 1)
    expect(liveText(page)).toBe('')
    expect(document.body.textContent).not.toMatch(/Kopf|Schwanz/)
  })

  it('announces „Kopf!“ in the live region at the landing', async () => {
    const page = await mount(toss('heads'))

    await passTo(COIN_LEAD_MS + COIN_DURATION_MS)

    expect(liveText(page)).toBe('Kopf!')
  })

  it('announces „Schwanz!“ at the landing of a tails toss', async () => {
    const page = await mount(toss('tails'))

    await passTo(COIN_LEAD_MS + COIN_DURATION_MS - 1)
    expect(liveText(page)).toBe('')
    await passTo(COIN_LEAD_MS + COIN_DURATION_MS)

    expect(liveText(page)).toBe('Schwanz!')
  })

  it('pops the result in with 0.38 s of the pop curve', async () => {
    await mount(toss('heads'))
    await passTo(COIN_LEAD_MS + COIN_DURATION_MS)

    const banner = runsOf(BANNER_MS)
    expect(banner).toHaveLength(1)
    const [keyframes, options] = banner[0] as [{ transform: string }[], { duration: number, easing: string }]
    expect(options).toEqual({ duration: BANNER_MS, easing: POP })
    expect(keyframes[0]!.transform).toContain('scale(.4)')
    expect(keyframes.at(-1)!.transform).toContain('scale(1)')
  })
})

// The coin shows in a fixed overlay from the toss's start until 1.5 s after the landing (review 0.7, F5), moved there by a Teleport so the
// flight is not restarted; the inline card keeps the result before and after.
const card = () => document.querySelector<HTMLElement>('[data-testid="coin-card"]') ?? (mounted ? new DOMParser().parseFromString(mounted.html(), 'text/html').querySelector<HTMLElement>('[data-testid="coin-card"]') : null)
const inOverlay = () => card()?.parentElement === document.body

describe('its ticker (#257)', () => {
  it('takes a new toss while the old overlay is still up: the overlay stands down until the new start, and the flight begins anew', async () => {
    await mount(toss('heads'), STARTS + 1000)
    expect(inOverlay()).toBe(true)

    const next = STARTS + 1000 + COIN_LEAD_MS
    await mounted!.setProps({ toss: { id: 'toss-2', side: 'tails', startedAt: new Date(next).toISOString(), landsAt: new Date(next + COIN_DURATION_MS).toISOString() } })
    expect(inOverlay()).toBe(false)
    expect(liveText(mounted!)).toBe('')

    await passTo(COIN_LEAD_MS + 1000 + COIN_LEAD_MS + 1)
    expect(inOverlay()).toBe(true)
    await passTo(COIN_LEAD_MS + 1000 + COIN_LEAD_MS + COIN_DURATION_MS)
    expect(liveText(mounted!)).toBe('Schwanz!')
  })
})
