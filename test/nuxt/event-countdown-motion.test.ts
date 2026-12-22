import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventCountdown from '~/components/event/EventCountdown.vue'
import type { CountdownView } from '~~/shared/stage'
import { serverClockReadyKey } from '~/composables/event/useServerClock'
import { stubInView } from './in-view'
import { motion } from './motion'
import { tooltipOf } from './tooltip'

// The Countdown card's look and motion (#340, 13-countdown, 04-motion § Countdown): the four states, the keyed state of the last ten
// seconds, the tick and the zero burst (each only for a viewer who was there), reduced motion, and what the screen reader hears.
// The server clock is a fake the test moves; `Element.animate` is a stub that records what each element was asked to do.

const T0 = Date.parse('2090-10-30T20:00:00.000Z')
const DURATION = 300_000
const POP = 'cubic-bezier(.34,1.56,.64,1)'
const OUT = 'cubic-bezier(.16,1,.3,1)'
const IN = 'cubic-bezier(.7,0,.84,0)'
const SNAP = 'cubic-bezier(.2,0,0,1)'

let serverTime = T0
const serverNow = vi.fn(() => serverTime)
type Command = (action: 'start' | 'pause' | 'reset') => Promise<boolean>
let command: ReturnType<typeof vi.fn<Command>>
let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined

interface Call { el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions, anim: { currentTime: number } }
let calls: Call[]
const realAnimate = Element.prototype.animate

/** A running Countdown of `durationMs` with `leftMs` left; the server clock is set to match. */
function runningWith(leftMs: number, durationMs = DURATION): CountdownView {
  serverTime = T0 + durationMs - leftMs
  return { durationMs, remainingMs: durationMs, startedAt: new Date(T0).toISOString(), lastStartedAt: null, title: null }
}
const READY: CountdownView = { durationMs: DURATION, remainingMs: DURATION, startedAt: null, lastStartedAt: null, title: null }
const pausedAt = (remainingMs: number): CountdownView => ({ durationMs: DURATION, remainingMs, startedAt: null, lastStartedAt: null, title: null })
const DONE: CountdownView = { durationMs: DURATION, remainingMs: 0, startedAt: null, lastStartedAt: null, title: null }

async function mount(countdown: CountdownView, options: { isHost?: boolean, hostName?: string, attachTo?: HTMLElement, announceSet?: boolean } = {}) {
  mounted = await mountSuspended(EventCountdown, {
    props: { countdown, serverNow, isHost: options.isHost ?? true, command, hostName: options.hostName, announceSet: options.announceSet },
    attachTo: options.attachTo,
  })
  return mounted
}
type Page = NonNullable<typeof mounted>

/** Moves the server's clock by `ms` and lets the next animation frame run. */
async function passTime(ms: number) {
  serverTime += ms
  vi.advanceTimersByTime(20)
  await nextTick()
}

const tile = (p: Page) => p.get('[data-testid="countdown-tile"]')
const digits = (p: Page) => p.get('[data-testid="countdown-digits"]')
const timeOf = (p: Page) => p.get('[data-testid="countdown-time"]').text()
/** The header row (the round icon and the h2) holds nothing else: no pill at its right in any state (#802). */
const headerRow = (p: Page) => p.get('h2').element.parentElement!
const noPill = (p: Page) => {
  expect(p.find('[data-testid="countdown-pill"]').exists()).toBe(false)
  expect(headerRow(p).children).toHaveLength(2)
  expect(headerRow(p).textContent!.trim()).toBe('Countdown')
}
const status = (p: Page) => p.get('[role="status"]').text()
const timer = (p: Page) => p.get('[role="timer"]').text()
const labels = (p: Page) => p.findAll('button').map((b: { text: () => string }) => b.text())
const litPips = (p: Page) => p.findAll('[data-pip][data-lit="true"]').length
const scaleOf = (p: Page) => Number(/scale\(([\d.]+)\)/.exec((digits(p).element as HTMLElement).style.transform)?.[1])
const burstCalls = () => calls.filter(c => c.options.fill === 'backwards')
const tickCalls = (p: Page) => calls.filter(c => c.el === p.get('[data-cd="pulse"]').element)

/** The table of 13-countdown § What changes per second in the last ten, as literals. */
const SCALE = [1, 1.035, 1.07, 1.105, 1.14, 1.175, 1.21, 1.245, 1.28, 1.315]
const scaleAt = (s: number) => SCALE[10 - s]!

beforeEach(() => {
  serverTime = T0
  serverNow.mockClear()
  command = vi.fn<Command>(() => Promise.resolve(true))
  calls = []
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
    const anim = { currentTime: 0 }
    calls.push({ el: this, keyframes, options, anim })
    return anim
  } as unknown as typeof Element.prototype.animate
  motion('full')
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date(T0))
})

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  Element.prototype.animate = realAnimate
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the frame before the ticker has a value (the server render, #340)', () => {
  // The ticker is null until the page has mounted, and the server render shows that frame: a Member who opens the page while it runs
  // must get the current second and tone at once, not the start state that flips about half a second later. A clock that is not ready
  // holds the ticker at null, which is the same frame.
  it('shows the current second and the warning tone of a running Countdown at 7 s left', async () => {
    mounted = await mountSuspended(EventCountdown, {
      props: { countdown: runningWith(7000), serverNow, isHost: false, command },
      global: { provide: { [serverClockReadyKey as symbol]: () => false } },
    })
    const page = mounted

    expect(timeOf(page)).toBe('7')
    expect(tile(page).classes()).toContain('bg-warning')
    expect(litPips(page)).toBe(7)
  })
})

describe('the four states', () => {
  it('ready: no pill, a solid border, the full time, one button', async () => {
    const page = await mount(READY)

    noPill(page)
    expect(tile(page).classes()).toContain('bg-paper-2')
    expect(tile(page).classes()).toContain('border-solid')
    expect(timeOf(page)).toBe('5:00')
    expect(labels(page)).toEqual(['Starten'])
  })

  it('running: no pill and the primary tile', async () => {
    const page = await mount(runningWith(224_600))

    noPill(page)
    expect(tile(page).classes()).toContain('bg-primary')
    expect(tile(page).classes()).toContain('border-solid')
    expect(timeOf(page)).toBe('3:45')
    expect(labels(page)).toEqual(['Pausieren'])
  })

  it('paused: no pill, a dashed border, the badge, two buttons', async () => {
    const page = await mount(pausedAt(130_000))

    noPill(page)
    expect(tile(page).classes()).toContain('border-dashed')
    expect(tile(page).classes()).toContain('bg-paper-2')
    expect(page.find('[data-cd="badge"]').exists()).toBe(true)
    expect(timeOf(page)).toBe('2:10')
    expect(labels(page)).toEqual(['Fortsetzen', 'Zurücksetzen'])
  })

  it('done: no pill, the error tile, the stamp, a reset button', async () => {
    const page = await mount(DONE)

    noPill(page)
    expect(tile(page).classes()).toContain('bg-error')
    expect(page.get('[data-cd="stamp"]').text()).toBe('Zeit ist um')
    expect(timeOf(page)).toBe('0:00')
    expect(labels(page)).toEqual(['Zurücksetzen'])
  })

  it('shows no stamp and no badge in the other states', async () => {
    const page = await mount(runningWith(224_600))

    expect(page.find('[data-cd="stamp"]').exists()).toBe(false)
    expect(page.find('[data-cd="badge"]').exists()).toBe(false)
  })

  it('a Member has no buttons in any state, and the lines name the Host; paused has no line (#802)', async () => {
    const lines: [CountdownView, string | null][] = [
      [READY, 'Gestellt auf 5:00. Sanne startet ihn.'],
      [runningWith(224_600), 'Gestellt auf 5:00'],
      [pausedAt(130_000), null],
      [DONE, 'Bleibt stehen, bis Sanne zurücksetzt.'],
    ]
    for (const [countdown, line] of lines) {
      const page = await mount(countdown, { isHost: false, hostName: 'Sanne' })

      expect(page.findAll('button')).toHaveLength(0)
      if (line === null) expect(page.find('[data-testid="countdown-meta"]').exists()).toBe(false)
      else expect(page.get('[data-testid="countdown-meta"]').text()).toBe(line)
      // No empty row under the bar for a Member without a line.
      if (line === null) expect(page.find('[data-testid="countdown-meta"]').exists() || page.find('[data-testid="countdown-actions"]').exists()).toBe(false)
      page.unmount()
    }
    mounted = undefined
  })

  it('the Host\'s lines speak to the Host; ready and paused have none (#802)', async () => {
    const lines: [CountdownView, string | null][] = [
      [READY, null],
      [runningWith(224_600), 'Gestellt auf 5:00'],
      [pausedAt(130_000), null],
      [DONE, 'Bleibt stehen, bis du zurücksetzt.'],
    ]
    for (const [countdown, line] of lines) {
      const page = await mount(countdown)

      if (line === null) expect(page.find('[data-testid="countdown-meta"]').exists()).toBe(false)
      else expect(page.get('[data-testid="countdown-meta"]').text()).toBe(line)
      // The buttons keep their row with or without a line.
      expect(page.find('[data-testid="countdown-actions"]').exists()).toBe(true)
      page.unmount()
    }
    mounted = undefined
  })

  it('falls back to „Der Host“ when the Host\'s name is not given', async () => {
    const page = await mount(READY, { isHost: false })

    expect(page.get('[data-testid="countdown-meta"]').text()).toBe('Gestellt auf 5:00. Der Host startet ihn.')
  })
})

describe('the state of the last ten seconds, keyed to the second (late joiners)', () => {
  for (let s = 10; s >= 1; s--) {
    it(`a viewer who mounts with ${s} s left gets the ${s} row at once`, async () => {
      const page = await mount(runningWith(s * 1000 - 500))

      expect(timeOf(page)).toBe(String(s))
      expect(scaleOf(page)).toBeCloseTo(scaleAt(s), 3)
      expect(litPips(page)).toBe(s)
      expect(page.findAll('[data-pip]')).toHaveLength(10)
      expect(tile(page).classes()).toContain(s >= 6 ? 'bg-warning' : 'bg-error')
      expect(page.find('[data-cd="fill"]').exists()).toBe(false)
    })
  }

  it('at 0:07 it is the 7 row, with no stamp and no burst', async () => {
    const page = await mount(runningWith(6400))

    expect(timeOf(page)).toBe('7')
    expect(scaleOf(page)).toBeCloseTo(1.105, 3)
    expect(litPips(page)).toBe(7)
    expect(tile(page).classes()).toContain('bg-warning')
    expect(page.find('[data-cd="stamp"]').exists()).toBe(false)
    expect(burstCalls()).toHaveLength(0)
  })

  it('follows the table second by second, and the bar turns into pips at 11 to 10', async () => {
    const page = await mount(runningWith(10_500))
    expect(timeOf(page)).toBe('0:11')
    expect(page.find('[data-cd="fill"]').exists()).toBe(true)
    expect(page.findAll('[data-pip]')).toHaveLength(0)
    expect(tile(page).classes()).toContain('bg-primary')

    for (let s = 10; s >= 1; s--) {
      await passTime(1000)

      expect(timeOf(page)).toBe(String(s))
      expect(scaleOf(page)).toBeCloseTo(scaleAt(s), 3)
      expect(litPips(page)).toBe(s)
      expect(tile(page).classes()).toContain(s >= 6 ? 'bg-warning' : 'bg-error')
      expect(page.find('[data-cd="fill"]').exists()).toBe(false)
    }
  })

  it('paused inside the last ten holds the second: pips and scale stay, the digits carry the colour, the tile is paper', async () => {
    const seven = await mount(pausedAt(6400))
    expect(timeOf(seven)).toBe('7')
    expect(litPips(seven)).toBe(7)
    expect(scaleOf(seven)).toBeCloseTo(1.105, 3)
    expect(tile(seven).classes()).toContain('bg-paper-2')
    expect(tile(seven).classes()).toContain('text-warning-fg')
    seven.unmount()

    const three = await mount(pausedAt(2400))
    expect(timeOf(three)).toBe('3')
    expect(litPips(three)).toBe(3)
    expect(tile(three).classes()).toContain('text-error-fg')
  })

  it('lit pips are warning-coloured from 10 to 6 and error-coloured from 5 to 1, running and paused', async () => {
    for (let s = 10; s >= 1; s--) {
      const lit = s >= 6 ? 'bg-warning' : 'bg-error'
      const other = s >= 6 ? 'bg-error' : 'bg-warning'
      for (const countdown of [runningWith(s * 1000 - 500), pausedAt(s * 1000 - 400)]) {
        const page = await mount(countdown)
        const pips = page.findAll('[data-pip]')

        expect(pips.filter((p: { attributes: (name: string) => string | undefined }) => p.attributes('data-lit') === 'true'), `${s} s lit`).toHaveLength(s)
        for (const pip of pips) {
          if (pip.attributes('data-lit') === 'true') {
            expect(pip.classes(), `${s} s lit pip`).toContain(lit)
            expect(pip.classes(), `${s} s lit pip`).not.toContain(other)
          }
          else {
            expect(pip.classes(), `${s} s unlit pip`).not.toContain('bg-warning')
            expect(pip.classes(), `${s} s unlit pip`).not.toContain('bg-error')
            expect(pip.classes(), `${s} s unlit pip`).toContain('border-dashed')
          }
        }
        page.unmount()
      }
    }
  })

  it('shows the bar as the share left while running above ten seconds', async () => {
    const page = await mount(runningWith(150_000))

    expect(page.get('[data-cd="fill"]').attributes('style')).toContain('width: 50%')
  })

  it('shows no pip lit at zero', async () => {
    const page = await mount(DONE)

    expect(page.findAll('[data-pip]')).toHaveLength(10)
    expect(litPips(page)).toBe(0)
  })
})

describe('the tick on each second of the last ten (04-motion § Countdown)', () => {
  it('pulses the digits once per boundary, sought to the time already spent in the second', async () => {
    const page = await mount(runningWith(10_500))

    await passTime(580)

    const ticks = tickCalls(page)
    expect(ticks).toHaveLength(1)
    expect(ticks[0]!.keyframes).toEqual([
      { transform: 'scale(1)', easing: POP },
      { transform: 'scale(1.14)', offset: 0.5, easing: POP },
      { transform: 'scale(1)' },
    ])
    expect(ticks[0]!.options).toMatchObject({ duration: 220 })
    expect(ticks[0]!.anim.currentTime).toBe(80)
  })

  it('ticks every boundary down to the last second', async () => {
    const page = await mount(runningWith(10_100))

    await passTime(200)
    await passTime(1000)
    await passTime(1000)

    expect(timeOf(page)).toBe('8')
    expect(tickCalls(page).map(c => c.anim.currentTime)).toEqual([100, 100, 100])
  })

  it('skips a boundary seen 300 ms late: the steady frame is already right', async () => {
    const page = await mount(runningWith(10_500))

    await passTime(800)

    expect(timeOf(page)).toBe('10')
    expect(tickCalls(page)).toHaveLength(0)
  })

  it('does not tick above ten seconds', async () => {
    const page = await mount(runningWith(20_500))

    await passTime(1000)
    await passTime(1000)

    expect(timeOf(page)).toBe('0:19')
    expect(calls).toHaveLength(0)
  })

  it('does not tick while paused', async () => {
    const page = await mount(runningWith(7500))
    await page.setProps({ countdown: pausedAt(7500) })
    calls = []

    await passTime(1000)
    await passTime(1000)

    expect(calls).toHaveLength(0)
  })
})

describe('the zero burst (04-motion § Countdown)', () => {
  const stamp = (p: Page) => p.get('[data-cd="stamp"]')

  it('plays the seven tracks, each sought to the time since the end, for a viewer who saw the last second', async () => {
    const page = await mount(runningWith(1800))
    await passTime(1000)
    await passTime(900)

    expect(stamp(page).exists()).toBe(true)
    const burst = burstCalls()
    expect(burst.map(c => c.el)).toEqual([
      page.get('[data-cd="ghost"]').element,
      tile(page).element,
      page.get('[data-cd="ringA"]').element,
      page.get('[data-cd="ringB"]').element,
      digits(page).element,
      stamp(page).element,
      page.element,
    ])
    expect(burst.map(c => c.options.delay)).toEqual([0, 0, 0, 160, 80, 200, 200])
    expect(burst.map(c => c.options.duration)).toEqual([140, 360, 600, 600, 220, 360, 220])
    expect(burst.map(c => c.options.easing)).toEqual([IN, OUT, OUT, OUT, OUT, POP, SNAP])
    expect(burst.map(c => c.anim.currentTime)).toEqual(Array(7).fill(100))
  })

  it('animates the values of the table', async () => {
    const page = await mount(runningWith(1800))
    await passTime(1000)
    await passTime(900)

    const [ghost, thump, ringA, ringB, zero, stampCall, cardCall] = burstCalls()
    expect(ghost!.keyframes).toEqual([{ transform: 'scale(1.315)', opacity: 1 }, { transform: 'scale(1.644)', opacity: 0 }])
    expect(thump!.keyframes).toEqual([{ transform: 'scale(1)', offset: 0 }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)', offset: 1 }])
    expect(ringA!.keyframes).toEqual([{ transform: 'scale(1, 1)', opacity: 1 }, { transform: 'scale(1.12, 1.4)', opacity: 0 }])
    expect(ringB!.keyframes).toEqual(ringA!.keyframes)
    expect(zero!.keyframes).toEqual([{ transform: 'scale(1.4)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }])
    expect(stampCall!.keyframes).toEqual([
      { transform: 'translate(-50%, -50%) rotate(-14deg) scale(2.4)', opacity: 0 },
      { transform: 'translate(-50%, -50%) rotate(-6deg) scale(1)', opacity: 1 },
    ])
    expect(cardCall!.keyframes).toEqual([{ boxShadow: 'var(--cp-shadow-stage, var(--cp-shadow-card))' }, { boxShadow: '6px 6px 0 var(--cp-error)' }])
    expect(page.exists()).toBe(true)
  })

  it('ends on the steady done view: the stamp at -6 degrees, the error shadow, 0:00', async () => {
    const page = await mount(runningWith(1800))
    await passTime(1000)
    await passTime(900)

    const steady = await mount(DONE)
    for (const view of [page, steady]) {
      expect((stamp(view).element as HTMLElement).style.transform).toBe('translate(-50%, -50%) rotate(-6deg)')
      expect(view.element.className).toContain('shadow-[6px_6px_0_var(--cp-error)]')
      expect(timeOf(view)).toBe('0:00')
    }
    expect(burstCalls().at(5)!.keyframes.at(-1)!.transform).toBe('translate(-50%, -50%) rotate(-6deg) scale(1)')
    page.unmount()
  })

  it('plays nothing for a viewer who opened the page after zero: the steady view is on screen', async () => {
    serverTime = T0 + DURATION + 200
    const page = await mount({ durationMs: DURATION, remainingMs: DURATION, startedAt: new Date(T0).toISOString(), lastStartedAt: null, title: null })

    expect(stamp(page).exists()).toBe(true)
    expect(timeOf(page)).toBe('0:00')
    expect(tile(page).classes()).toContain('bg-error')
    expect(burstCalls()).toHaveLength(0)
  })

  it('plays nothing for one who opened it five seconds after zero', async () => {
    serverTime = T0 + DURATION + 5000
    const page = await mount({ durationMs: DURATION, remainingMs: DURATION, startedAt: new Date(T0).toISOString(), lastStartedAt: null, title: null })

    expect(stamp(page).exists()).toBe(true)
    expect(burstCalls()).toHaveLength(0)
  })

  it('plays nothing for a card scrolled out of view through the last second', async () => {
    const view = stubInView()
    const page = await mount(runningWith(3500))

    view.see(false)
    await passTime(3300)
    await passTime(600)
    view.see(true)
    await nextTick()

    expect(timeOf(page)).toBe('0:00')
    expect(stamp(page).exists()).toBe(true)
    expect(burstCalls()).toHaveLength(0)
  })

  it('seeks in when the frame lands 500 ms after zero, and plays nothing at 800 ms', async () => {
    const early = await mount(runningWith(1800))
    await passTime(1000)
    await passTime(1300)
    expect(burstCalls()).toHaveLength(7)
    expect(burstCalls().every(c => Math.abs(c.anim.currentTime - 500) < 1)).toBe(true)
    early.unmount()

    calls = []
    const late = await mount(runningWith(1800))
    await passTime(1000)
    await passTime(1600)
    expect(stamp(late).exists()).toBe(true)
    expect(burstCalls()).toHaveLength(0)
  })

  it('forgets the last second when the Host resets, so a Countdown found past its end afterwards plays nothing', async () => {
    const page = await mount(runningWith(1800))
    await passTime(1000)
    await passTime(900)
    expect(burstCalls()).toHaveLength(7)

    await page.setProps({ countdown: READY })
    calls = []
    serverTime = T0
    await page.setProps({ countdown: { durationMs: DURATION, remainingMs: DURATION, startedAt: new Date(serverTime - DURATION - 100).toISOString(), lastStartedAt: null, title: null } })

    expect(burstCalls()).toHaveLength(0)
  })
})

describe('the card stays inside the viewport (#379)', () => {
  // The ghost is the invisible last digit that blows out in the burst (scale 1.315 at rest, 1.644 at its peak): its box is wider than the tile,
  // and an unclipped box makes the page scroll sideways on a 390 px phone. Its own wrapper clips it, and the stamp (held at scale 2.4 until
  // its drop) has one too; nothing on the way from the rings or the digits to the card does, because the shock rings radiate past the
  // tile on purpose.
  const ghost = (p: Page) => p.get('[data-cd="ghost"]')
  const card = (p: Page) => p.get('[data-cd="card"]')
  const stamp = (p: Page) => p.get('[data-cd="stamp"]')
  const hasOverflowClass = (el: Element) => [...el.classList].some(c => /^(md:)?overflow-/.test(c))
  /** The element and its ancestors up to and including the card. */
  function chainToCard(el: Element): Element[] {
    const chain: Element[] = []
    for (let node: Element | null = el; node; node = node.parentElement) {
      chain.push(node)
      if (node.getAttribute('data-cd') === 'card') break
    }
    return chain
  }

  it('done: the ghost sits in a clipping wrapper inside the tile, and keeps its resting scale', async () => {
    const page = await mount(DONE)
    const wrapper = ghost(page).element.parentElement!

    expect(wrapper.classList).toContain('overflow-hidden')
    expect(wrapper).not.toBe(tile(page).element)
    expect(wrapper.parentElement).toBe(tile(page).element)
    expect(wrapper.classList).toContain('pointer-events-none')
    expect(wrapper.classList).toContain('absolute')
    expect(wrapper.getAttribute('aria-hidden')).toBe('true')
    expect((ghost(page).element as HTMLElement).style.transform).toBe('scale(1.315)')
  })

  it('done: the stamp sits in a wrapper that clips horizontally on phones only, inside the tile, and keeps its own element and classes', async () => {
    const page = await mount(DONE)
    const wrapper = stamp(page).element.parentElement!

    expect(wrapper.classList).toContain('max-md:overflow-x-clip')
    expect(wrapper.classList).not.toContain('overflow-hidden')
    expect(wrapper).not.toBe(tile(page).element)
    expect(wrapper.parentElement).toBe(tile(page).element)
    expect(stamp(page).classes()).toContain('rounded-[8px]')
    expect(stamp(page).classes()).toContain('whitespace-nowrap')
    expect((stamp(page).element as HTMLElement).style.transform).toBe('translate(-50%, -50%) rotate(-6deg)')
  })

  it('done: no element from the rings or the digits up to the card clips its overflow', async () => {
    const page = await mount(DONE)
    for (const el of [page.get('[data-cd="ringA"]').element, page.get('[data-cd="ringB"]').element, digits(page).element]) {
      const chain = chainToCard(el)
      expect(chain.at(-1)).toBe(card(page).element)
      expect(chain.some(hasOverflowClass)).toBe(false)
    }
  })

  it.each([
    ['ready', READY],
    ['running', runningWith(224_600)],
    ['the last ten', runningWith(7000)],
    ['paused', pausedAt(130_000)],
    ['done', DONE],
  ])('%s: neither the card nor the tile clips, and the ghost exists only in done', async (_state, countdown) => {
    const page = await mount(countdown)

    expect(hasOverflowClass(card(page).element)).toBe(false)
    expect(hasOverflowClass(tile(page).element)).toBe(false)
    expect(page.find('[data-cd="ghost"]').exists()).toBe(countdown === DONE)
  })

  it('after the burst, the ghost animation still targets the inner ghost, inside its clipping wrapper', async () => {
    const page = await mount(runningWith(1800))
    await passTime(1000)
    await passTime(900)

    expect(burstCalls()[0]!.el).toBe(ghost(page).element)
    expect(ghost(page).element.parentElement!.classList).toContain('overflow-hidden')
  })
})

describe('reduced motion (04-motion § Countdown)', () => {
  beforeEach(() => motion('reduced'))

  for (const s of [10, 7, 5, 1]) {
    it(`still keys the ${s} row: colour, scale and pips, set at once`, async () => {
      const page = await mount(runningWith(s * 1000 - 500))

      expect(timeOf(page)).toBe(String(s))
      expect(scaleOf(page)).toBeCloseTo(scaleAt(s), 3)
      expect(litPips(page)).toBe(s)
      expect(tile(page).classes()).toContain(s >= 6 ? 'bg-warning' : 'bg-error')
    })
  }

  it('animates nothing on a boundary or at zero, and shows the stamp at once', async () => {
    const page = await mount(runningWith(2500))
    await passTime(600)
    await passTime(1000)
    await passTime(1000)

    expect(timeOf(page)).toBe('0:00')
    expect(page.get('[data-cd="stamp"]').exists()).toBe(true)
    expect(tile(page).classes()).toContain('bg-error')
    expect(calls).toHaveLength(0)
  })

  it('writes the same live-region text', async () => {
    await mount(runningWith(11_500))

    await passTime(1500)

    expect(status(mounted!)).toBe('Noch 10 Sekunden.')
  })
})

describe('for the screen reader', () => {
  it('writes nothing on page load for a running card, and the timer says how much is left', async () => {
    const page = await mount(runningWith(224_600))

    expect(status(page)).toBe('')
    expect(timer(page)).toBe('Noch 3 Minuten 45 Sekunden')
    expect(page.get('[data-testid="countdown-digits"]').attributes('aria-hidden')).toBe('true')
  })

  it('the timer reads by state', async () => {
    const paused = await mount(pausedAt(130_000))
    expect(timer(paused)).toBe('Pausiert, noch 2 Minuten 10 Sekunden')
    paused.unmount()
    const ready = await mount(READY)
    expect(timer(ready)).toBe('Countdown gestellt auf 5 Minuten')
    ready.unmount()
    const done = await mount(DONE)
    expect(timer(done)).toBe('Zeit ist um')
  })

  it('writes nothing on page load for a paused or done card', async () => {
    const paused = await mount(pausedAt(130_000))
    expect(status(paused)).toBe('')
    paused.unmount()
    const done = await mount(DONE)
    expect(status(done)).toBe('')
  })

  it('announces a card that appears ready after the page has loaded (the stage says so)', async () => {
    const page = await mount(READY, { announceSet: true })

    expect(status(page)).toBe('Countdown gestellt: 5 Minuten.')
  })

  it('writes nothing for a ready card that was there when the page opened, by load or by navigation (#332)', async () => {
    const page = await mount(READY)

    expect(status(page)).toBe('')
    expect(timer(page)).toBe('Countdown gestellt auf 5 Minuten')
  })

  it('does not write per second', async () => {
    const page = await mount(runningWith(224_600))

    for (let i = 0; i < 10; i++) await passTime(1000)

    expect(status(page)).toBe('')
    expect(timer(page)).toBe('Noch 3 Minuten 35 Sekunden')
  })

  it('writes „Noch 10 Sekunden.“ once on entering the last ten, then nothing until zero, which it announces', async () => {
    const page = await mount(runningWith(11_500))
    await passTime(500)
    expect(status(page)).toBe('')

    await passTime(1000)
    expect(status(page)).toBe('Noch 10 Sekunden.')
    for (let s = 9; s >= 1; s--) {
      await passTime(1000)
      expect(status(page)).toBe('Noch 10 Sekunden.')
    }

    await passTime(1000)
    expect(status(page)).toBe('Zeit ist um.')
    expect(timer(page)).toBe('Zeit ist um')
  })

  it('writes one message per change of the Host: pause, resume, reset', async () => {
    const page = await mount(runningWith(130_000))

    await page.setProps({ countdown: pausedAt(130_000) })
    expect(status(page)).toBe('Countdown pausiert. Noch 2 Minuten 10 Sekunden.')

    await page.setProps({ countdown: { durationMs: DURATION, remainingMs: 130_000, startedAt: new Date(serverTime).toISOString(), lastStartedAt: null, title: null } })
    expect(status(page)).toBe('Countdown läuft. Noch 2 Minuten 10 Sekunden.')

    await page.setProps({ countdown: READY })
    expect(status(page)).toBe('Countdown zurückgesetzt: 5 Minuten.')
  })

  it('writes the start of a ready card, and its own message only when the start also enters the last ten', async () => {
    const page = await mount({ durationMs: 8000, remainingMs: 8000, startedAt: null, lastStartedAt: null, title: null }, { announceSet: true })
    expect(status(page)).toBe('Countdown gestellt: 8 Sekunden.')

    await page.setProps({ countdown: { durationMs: 8000, remainingMs: 8000, startedAt: new Date(serverTime).toISOString(), lastStartedAt: null, title: null } })

    expect(status(page)).toBe('Countdown läuft. Noch 8 Sekunden.')
  })

  it('writes the reset of a card that ran out', async () => {
    const page = await mount(DONE)

    await page.setProps({ countdown: READY })

    expect(status(page)).toBe('Countdown zurückgesetzt: 5 Minuten.')
  })
})

describe('focus after a Host action', () => {
  let host: HTMLElement
  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
  })
  afterEach(() => host.remove())

  const RUNNING = () => runningWith(224_600)
  const flush = async () => {
    await vi.advanceTimersByTimeAsync(0)
    await nextTick()
  }

  it('moves to Pausieren after Starten, once the card is running', async () => {
    const page = await mount(READY, { attachTo: host })
    const start = page.findAll('button')[0]!
    ;(start.element as HTMLElement).focus()

    await start.trigger('click')
    await flush()
    await page.setProps({ countdown: RUNNING() })
    await flush()

    expect(command).toHaveBeenCalledWith('start')
    expect(document.activeElement).toBe(page.findAll('button')[0]!.element)
    expect(labels(page)).toEqual(['Pausieren'])
  })

  it('moves to Starten after Zurücksetzen', async () => {
    const page = await mount(pausedAt(130_000), { attachTo: host })
    const reset = page.findAll('button')[1]!
    ;(reset.element as HTMLElement).focus()

    await reset.trigger('click')
    await flush()
    await page.setProps({ countdown: READY })
    await flush()

    expect(labels(page)).toEqual(['Starten'])
    expect(document.activeElement).toBe(page.findAll('button')[0]!.element)
  })

  it('does not move when the press did not have focus', async () => {
    const page = await mount(READY, { attachTo: host })
    const outside = document.createElement('button')
    host.append(outside)
    outside.focus()

    await page.findAll('button')[0]!.trigger('click')
    await flush()
    await page.setProps({ countdown: RUNNING() })
    await flush()

    expect(document.activeElement).toBe(outside)
  })

  it('does not move when the server did not take the command', async () => {
    command.mockResolvedValue(false)
    const page = await mount(READY, { attachTo: host })
    const start = page.findAll('button')[0]!
    ;(start.element as HTMLElement).focus()

    await start.trigger('click')
    await flush()
    await page.setProps({ countdown: RUNNING() })
    await flush()

    expect(document.activeElement).not.toBe(page.findAll('button')[0]!.element)
  })
})

// The CSS transitions of the card (13-countdown § 04-motion addition, #332 S4): state changes of the tile take `dur-fast` with
// `ease-snap`, the card enters with `animate-enter` (fade, `dur-base`, `ease-out`), and reduced motion turns the transitions off. jsdom
// computes no transition, so the test reads the classes and the tokens they stand for.
describe('the card’s CSS transitions', () => {
  const themeCss = readFileSync(resolve(import.meta.dirname, '../../app/assets/css/compies-theme.css'), 'utf8')
  const tokensCss = readFileSync(resolve(import.meta.dirname, '../../app/assets/css/compies-tokens.css'), 'utf8')

  it('moves the tile’s colours with dur-fast and ease-snap, and not under reduced motion', async () => {
    const page = await mount(READY)

    expect(tile(page).classes()).toEqual(expect.arrayContaining(['transition-colors', 'dur-fast', 'ease-snap', 'motion-reduce:transition-none', 'reduced:transition-none']))
  })

  it('enters with animate-enter', async () => {
    const page = await mount(READY)

    expect(tile(page).element.closest('section')!.classList).toContain('animate-enter')
  })

  it('has tokens that are the curve and the duration 04-motion names', () => {
    expect(tokensCss).toMatch(/--cp-dur-fast:\s*140ms/)
    expect(tokensCss).toMatch(/--cp-dur-base:\s*220ms/)
    expect(tokensCss).toContain(`--cp-ease-snap: ${SNAP};`)
    expect(tokensCss).toContain(`--cp-ease-out: ${OUT};`)
    expect(themeCss).toMatch(/--dur-fast:\s*var\(--cp-dur-fast\)/)
    expect(themeCss).toMatch(/--ease-snap:\s*var\(--cp-ease-snap\)/)
    expect(themeCss).toMatch(/--animate-enter:\s*cp-fade-in var\(--cp-dur-base\) var\(--cp-ease-out\) both/)
  })
})

describe('the card keeps its height', () => {
  it('has the same tile height classes in every state', async () => {
    const states = [READY, runningWith(224_600), runningWith(6400), pausedAt(130_000), DONE]
    const heights = new Set<string>()
    for (const countdown of states) {
      const page = await mount(countdown)
      heights.add(tile(page).classes().filter((c: string) => /^(md:)?h-\[/.test(c)).sort().join(' '))
      page.unmount()
    }
    mounted = undefined

    expect([...heights]).toEqual(['h-[100px] md:h-[132px]'])
  })

  it('gives a Member no button row, and a Host one', async () => {
    const member = await mount(READY, { isHost: false })
    expect(member.find('[data-testid="countdown-actions"]').exists()).toBe(false)
    member.unmount()

    const host = await mount(READY)
    expect(host.find('[data-testid="countdown-actions"]').exists()).toBe(true)
  })
})

describe('the Countdown title (spec #1029 § Countdown title, 21-spieleabend § EventCountdown)', () => {
  const titled = (countdown: CountdownView, title = 'Pause'): CountdownView => ({ ...countdown, title })
  /** What the heading shows: its text without the prefix that only the screen reader reads. */
  const shownHeading = (p: Page) => {
    const h2 = p.get('h2').element.cloneNode(true) as HTMLElement
    h2.querySelectorAll('.sr-only').forEach(element => element.remove())
    return h2.textContent!.trim()
  }

  it.each([
    ['Bereit', READY],
    ['Läuft', null],
    ['Pausiert', pausedAt(130_000)],
    ['Zeit ist um', DONE],
  ] as const)('stands in the heading\'s place while %s, for the Host and for a Member', async (_, countdown) => {
    for (const isHost of [true, false]) {
      const page = await mount(titled(countdown ?? runningWith(130_000)), { isHost })

      expect(shownHeading(page)).toBe('Pause')
      expect(page.get('h2 .sr-only').text()).toBe('Countdown: Pause')
      expect(headerRow(page).children).toHaveLength(2)
      page.unmount()
    }
  })

  it('names the card\'s region „Countdown: {title}“, and without a title only „Countdown“', async () => {
    const page = await mount(titled(READY))
    expect(page.get('h2').attributes('id')).toBe(page.get('section').attributes('aria-labelledby'))
    expect(page.get('h2 .sr-only').text()).toBe('Countdown: Pause')
    expect(page.get('h2 [aria-hidden="true"]').text()).toBe('Pause')
    // A title cut with „…“ shows in full in the tooltip, a whole one shows none (#1039).
    expect(await tooltipOf(page.get('h2'), { cut: true })).toBe('Pause')
    expect(await tooltipOf(page.get('h2'))).toBeNull()
    page.unmount()

    const plain = await mount(READY)
    expect(plain.get('h2').text()).toBe('Countdown')
    expect(await tooltipOf(plain.get('h2'), { cut: true })).toBeNull()
    expect(plain.get('h2').classes()).toContain('text-[24px]')
  })

  it('steps the heading\'s size down by the title\'s length until it can measure', async () => {
    const short = await mount(titled(READY, 'Pause'))
    expect(short.get('h2').classes()).toEqual(expect.arrayContaining(['text-[24px]', 'md:text-[28px]']))
    short.unmount()

    const medium = await mount(titled(READY, 'Pizza ist da, alle an den Tisch'))
    expect(medium.get('h2').classes()).toEqual(expect.arrayContaining(['text-[18px]', 'md:text-[28px]']))
    medium.unmount()

    const long = await mount(titled(READY, 'Challenge: Wer zuerst 10 Kills hat gewin'))
    expect(long.get('h2').classes()).toEqual(expect.arrayContaining(['text-[16px]', 'line-clamp-2', 'md:text-[28px]']))
  })

  it('reads the title in the timer text while ready', async () => {
    const page = await mount(titled(READY))

    expect(timer(page)).toBe('Pause: Countdown gestellt auf 5 Minuten')
  })

  it('names the title in each message of the status region, and keeps „Noch 10 Sekunden.“ as it is', async () => {
    const page = await mount(titled(READY), { announceSet: true })
    expect(status(page)).toBe('Countdown „Pause“ gestellt: 5 Minuten.')

    await page.setProps({ countdown: titled({ ...READY, startedAt: new Date(serverTime).toISOString() }) })
    expect(status(page)).toBe('Countdown „Pause“ läuft. Noch 5 Minuten.')

    await page.setProps({ countdown: titled(pausedAt(130_000)) })
    expect(status(page)).toBe('Countdown „Pause“ pausiert. Noch 2 Minuten 10 Sekunden.')

    await page.setProps({ countdown: titled(READY) })
    expect(status(page)).toBe('Countdown „Pause“ zurückgesetzt: 5 Minuten.')

    await page.setProps({ countdown: titled(DONE) })
    expect(status(page)).toBe('Zeit ist um: Pause.')
  })

  it('keeps „Noch 10 Sekunden.“ for a titled Countdown', async () => {
    await mount(titled(runningWith(11_500)))

    await passTime(1500)

    expect(status(mounted!)).toBe('Noch 10 Sekunden.')
  })
})
