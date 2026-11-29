import { mountSuspended } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventCountdown from '~/components/event/EventCountdown.vue'
import type { CountdownView } from '~~/shared/stage'
import { stubInView } from './in-view'

// The Countdown on the stage (#236, spec #218 § Countdown): the time left as mm:ss from the server's clock, every animation frame
// while it runs, „Pausiert“ and „Zeit ist um“, and the Host's controls by state. The server clock is a fake here: the test moves it.

const T0 = Date.parse('2090-10-30T20:00:00.000Z')
const START = new Date(T0).toISOString()
const MINUTE: CountdownView = { durationMs: 60_000, remainingMs: 60_000, startedAt: START, lastStartedAt: null, title: null }

let serverTime = T0
const serverNow = vi.fn(() => serverTime)

type Command = (action: 'start' | 'pause' | 'reset') => Promise<boolean>
let command: ReturnType<typeof vi.fn<Command>>

let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mount(countdown: CountdownView, isHost = true) {
  mounted = await mountSuspended(EventCountdown, { props: { countdown, serverNow, isHost, command } })
  return mounted
}

/** Moves the server's clock by `ms` and lets the next animation frame run. */
async function passTime(ms: number) {
  serverTime += ms
  vi.advanceTimersByTime(20)
  await nextTick()
}

const timeOf = (page: NonNullable<typeof mounted>) => page.get('[data-testid="countdown-time"]')
/** What the screen reader reads on demand: the state is told here since the pill left the card (#802). */
const timerOf = (page: NonNullable<typeof mounted>) => page.get('[role="timer"]').text()
const buttonLabels = (page: NonNullable<typeof mounted>) => page.findAll('button').map((button: { text: () => string }) => button.text())

beforeEach(() => {
  serverTime = T0
  serverNow.mockClear()
  command = vi.fn<Command>(() => Promise.resolve(true))
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date(T0))
})

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the time left while it runs', () => {
  it('shows the time left as m:ss, from the server clock', async () => {
    const page = await mount(MINUTE)

    expect(timeOf(page).text()).toBe('1:00')
    expect(page.get('section').attributes('aria-labelledby')).toBeTruthy()
    expect(page.get('h2').text()).toBe('Countdown')
  })

  it('counts down on every animation frame as the server clock moves', async () => {
    const page = await mount(MINUTE)

    await passTime(10_000)
    expect(timeOf(page).text()).toBe('0:50')

    await passTime(45_000)
    expect(timeOf(page).text()).toBe('5')
  })

  it('rounds up to whole seconds: 59.5 s left shows 1:00 (ceil, never a decrement)', async () => {
    const page = await mount(MINUTE)

    await passTime(500)

    expect(timeOf(page).text()).toBe('1:00')
    await passTime(500)
    expect(timeOf(page).text()).toBe('0:59')
  })

  it('takes the time from the server clock, not from the User\'s own clock', async () => {
    vi.setSystemTime(new Date(T0 - 60 * 60_000))

    const page = await mount(MINUTE)

    expect(timeOf(page).text()).toBe('1:00')
    expect(serverNow).toHaveBeenCalled()
  })

  it('late joiners see the time that is left right away', async () => {
    serverTime = T0 + 30_000

    const page = await mount(MINUTE)

    expect(timeOf(page).text()).toBe('0:30')
  })

  it('uses tabular digits so the time does not jump', async () => {
    const page = await mount(MINUTE)

    expect(timeOf(page).classes()).toContain('tabular-nums')
  })

  it('runs no frames while paused: the server clock is not read again', async () => {
    await mount({ durationMs: 60_000, remainingMs: 25_000, startedAt: null, lastStartedAt: null, title: null })
    const pausedReads = serverNow.mock.calls.length

    await passTime(5_000)

    expect(serverNow.mock.calls.length).toBe(pausedReads)
  })

  it('stops its frames on unmount', async () => {
    const page = await mount(MINUTE)
    page.unmount()
    mounted = undefined
    const unmountedReads = serverNow.mock.calls.length

    await passTime(5_000)

    expect(serverNow.mock.calls.length).toBe(unmountedReads)
  })
})

describe('its ticker (#257)', () => {
  it('stops reading the server clock while the card is scrolled out of view, and shows the right time on return', async () => {
    const view = stubInView()
    const page = await mount(MINUTE)
    expect(view.observers[0]!.options.rootMargin).toBe('120px')
    await passTime(5_000)

    view.see(false)
    const awayReads = serverNow.mock.calls.length
    await passTime(20_000)
    expect(serverNow.mock.calls.length).toBe(awayReads)

    view.see(true)
    await nextTick()
    expect(timeOf(page).text()).toBe('0:35')
    await passTime(5_000)
    expect(timeOf(page).text()).toBe('0:30')
    vi.unstubAllGlobals()
  })

  it('shows the zero at once when the Countdown ran out before the page mounted, and runs no frames', async () => {
    serverTime = T0 + 90_000

    const page = await mount(MINUTE)
    const reads = serverNow.mock.calls.length
    await passTime(5_000)

    expect(timeOf(page).text()).toBe('0:00')
    expect(page.text()).toContain('Zeit ist um')
    expect(serverNow.mock.calls.length).toBe(reads)
  })

  it('goes back to the full duration and stops its frames when the Host resets a running Countdown', async () => {
    const page = await mount(MINUTE)
    await passTime(10_000)

    await page.setProps({ countdown: { durationMs: 60_000, remainingMs: 60_000, startedAt: null, lastStartedAt: null, title: null } })
    const reads = serverNow.mock.calls.length
    await passTime(5_000)

    expect(timeOf(page).text()).toBe('1:00')
    expect(serverNow.mock.calls.length).toBe(reads)
  })

  it('runs again from the new start when the Host resumes a paused Countdown', async () => {
    const page = await mount({ durationMs: 60_000, remainingMs: 25_000, startedAt: null, lastStartedAt: null, title: null })

    await passTime(10_000)
    await page.setProps({ countdown: { durationMs: 60_000, remainingMs: 25_000, startedAt: new Date(serverTime).toISOString(), lastStartedAt: null, title: null } })
    await passTime(5_000)

    expect(timeOf(page).text()).toBe('0:20')
  })
})

describe('paused and at zero', () => {
  it('shows the stored remainder and „Pausiert“ while paused, without moving', async () => {
    const page = await mount({ durationMs: 60_000, remainingMs: 25_000, startedAt: null, lastStartedAt: null, title: null })

    expect(timeOf(page).text()).toBe('0:25')
    expect(timerOf(page)).toBe('Pausiert, noch 25 Sekunden')
    expect(page.find('[data-testid="countdown-pill"]').exists()).toBe(false)

    await passTime(10_000)
    expect(timeOf(page).text()).toBe('0:25')
  })

  it('shows „Zeit ist um“ at zero, and keeps it there', async () => {
    const page = await mount(MINUTE)

    await passTime(61_000)

    expect(timeOf(page).text()).toBe('0:00')
    expect(timerOf(page)).toBe('Zeit ist um')
    await passTime(30_000)
    expect(timerOf(page)).toBe('Zeit ist um')
  })

  it('shows the full duration while ready, without „Pausiert“ or „Zeit ist um“', async () => {
    const page = await mount({ durationMs: 300_000, remainingMs: 300_000, startedAt: null, lastStartedAt: null, title: null })

    expect(timeOf(page).text()).toBe('5:00')
    expect(timerOf(page)).not.toContain('Pausiert')
    expect(timerOf(page)).not.toContain('Zeit ist um')
  })
})

describe('the Host\'s controls, by state', () => {
  it('offers Starten while ready, and nothing else', async () => {
    const page = await mount({ durationMs: 60_000, remainingMs: 60_000, startedAt: null, lastStartedAt: null, title: null })

    expect(buttonLabels(page)).toEqual(['Starten'])
  })

  it('offers Pausieren while it runs', async () => {
    const page = await mount(MINUTE)

    expect(buttonLabels(page)).toEqual(['Pausieren'])
  })

  it('offers Fortsetzen and Zurücksetzen while paused', async () => {
    const page = await mount({ durationMs: 60_000, remainingMs: 25_000, startedAt: null, lastStartedAt: null, title: null })

    expect(buttonLabels(page)).toEqual(['Fortsetzen', 'Zurücksetzen'])
  })

  it('offers Zurücksetzen only at zero', async () => {
    const page = await mount(MINUTE)
    await passTime(60_000)

    expect(buttonLabels(page)).toEqual(['Zurücksetzen'])
  })

  it('sends the command of the button that was pressed', async () => {
    const page = await mount(MINUTE)

    await page.findAll('button')[0]!.trigger('click')

    expect(command).toHaveBeenCalledWith('pause')
  })

  it('shows no control to a Member', async () => {
    const page = await mount({ durationMs: 60_000, remainingMs: 25_000, startedAt: null, lastStartedAt: null, title: null }, false)

    expect(page.findAll('button')).toHaveLength(0)
    expect(timeOf(page).text()).toBe('0:25')
  })
})
