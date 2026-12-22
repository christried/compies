import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStageOrder } from '~/composables/event/useStageOrder'
import { RISE_DELAY_MS, stageBlocks, type StageInput } from '~/utils/event/event-stage'
import { riseSettleMs } from '~/utils/common/motion'
import { defaultSettings } from '~~/shared/settings'
import type { CountdownView, ResultView } from '~~/shared/stage'
import { viewWithSessions, type EventOverrides } from './event-page'
import { afterResult, FIRST, members, SESSION, STARTED, team } from './event-page-states'

// The stage follows the game (#441): the block where something just happened takes the top of the stage half a second after its moment,
// or at once when the news is older; a hidden tab takes the order at once. The order itself is the Stage module's table
// (event-stage.test.ts); here the page's clock for it (useStageOrder). The tests set the system time and replace the view.

const T = Date.parse('2090-11-10T20:00:00.000Z')
const iso = (epoch: number) => new Date(epoch).toISOString()
const RUNNING_ONE = SESSION(1, FIRST, { startedAt: STARTED })

const countdownAt = (startedAt: number | null, lastStartedAt: number | null = startedAt): CountdownView => ({
  durationMs: 600_000, remainingMs: 600_000, startedAt: startedAt === null ? null : iso(startedAt), lastStartedAt: lastStartedAt === null ? null : iso(lastStartedAt), title: null,
})
/** A Result entered at `at`, the second one of the Event. */
const resultAt = (at: number): ResultView => ({ ...afterResult.results![0]!, roundId: 'r9', number: 2, resultAt: iso(at) })

/** The Event read of a running Event with the open Round and the first Result of `afterResult` (both settled long ago), and what the test adds. */
const readOf = (slug: string, overrides: EventOverrides = {}) => viewWithSessions(slug, [RUNNING_ONE], 0, {
  event: { phase: 'running', isHost: false },
  settings: defaultSettings(),
  teams: [team(1), team(2)],
  members: members(),
  runningSessionId: `session-${slug}-0`,
  ...afterResult,
  ...overrides,
})

describe('the clock of the stage order', () => {
  const stageInput = (overrides: EventOverrides = {}) => readOf('clock', overrides) as unknown as StageInput
  let scope: ReturnType<typeof effectScope>
  /** How far the page's server clock reads from the system time: negative = it lags (the estimate is behind). */
  let skew: number
  const now = () => Date.now() + skew

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(new Date(T))
    skew = 0
    scope = effectScope()
  })

  afterEach(() => {
    scope.stop()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  /** The order clock on a view the test replaces, as the page's `data` is replaced by every read. */
  function clock(initial: StageInput | null = stageInput(), ready: () => boolean = () => true) {
    const view = shallowRef<StageInput | null>(initial)
    const { orderAt, counted, arrivals } = scope.run(() => useStageOrder(() => view.value, now, ready))!
    return { view, orderAt, counted, arrivals }
  }
  const read = async (view: ReturnType<typeof clock>['view'], next: StageInput) => {
    view.value = next
    await nextTick()
  }

  it('does not lower a block the page showed risen: a reload\'s first read keeps the Countdown on top (#442)', async () => {
    // The page mounts at T + 100 with a Countdown 100 ms old: orderAt is null, so the block is shown lifted. The first read sets orderAt = T + 100 and
    // the moment is not counted for 0.4 s more, which used to drop the block into its rank place and lift it again.
    vi.setSystemTime(new Date(T + 100))
    const { view, orderAt, counted } = clock(stageInput({ countdown: countdownAt(T) }))
    expect(orderAt.value).toBeNull()

    vi.setSystemTime(new Date(T + 200))
    await read(view, stageInput({ countdown: countdownAt(T) }))

    expect(orderAt.value).toBe(T + 200)
    const lifted = (list: string[]) => list.filter(block => block !== 'head' && block !== 'reopen')[0]
    expect(lifted(stageBlocks(view.value!, 'running', orderAt.value, counted.value))).toBe('countdown')
    // Without what the page counted the block drops into its rank place: the fault, pinned.
    expect(lifted(stageBlocks(view.value!, 'running', orderAt.value))).toBe('rounds')
  })

  it('starts at null: every moment counted, as the server render and the first client render have it', () => {
    const { orderAt } = clock(stageInput({ countdown: countdownAt(T) }))

    expect(orderAt.value).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('takes the page\'s clock at a read, and arms one timer for the next rise: the moment plus half a second', async () => {
    const { view, orderAt } = clock()
    vi.setSystemTime(new Date(T + 100))

    await read(view, stageInput({ countdown: countdownAt(T) }))

    expect(orderAt.value).toBe(T + 100)
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(RISE_DELAY_MS - 100)
    expect(orderAt.value).toBe(T + RISE_DELAY_MS)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('counts a rise that the page\'s clock lags behind: the timer takes its due instant, never less', async () => {
    const { view, orderAt } = clock()
    vi.setSystemTime(new Date(T + 100))
    await read(view, stageInput({ countdown: countdownAt(T) }))

    // The server clock estimate is 80 ms behind the timer: the moment must still count when it fires.
    skew = -80
    await vi.advanceTimersByTimeAsync(400)

    expect(orderAt.value).toBe(T + RISE_DELAY_MS)
  })

  it('arms no timer for a read with no moment, for a moment already counted, or for a pause', async () => {
    const { view } = clock()
    vi.setSystemTime(new Date(T + 2000))

    await read(view, stageInput())
    expect(vi.getTimerCount()).toBe(0)

    await read(view, stageInput({ countdown: countdownAt(T) }))
    expect(vi.getTimerCount()).toBe(0)

    await read(view, stageInput({ countdown: { ...countdownAt(T), startedAt: null } }))
    expect(vi.getTimerCount()).toBe(0)
  })

  it('arms for the nearest rise first, then for the next one', async () => {
    const { view, orderAt } = clock()
    vi.setSystemTime(new Date(T + 100))
    await read(view, stageInput({ countdown: countdownAt(T), results: [afterResult.results![0]!, resultAt(T + 300)] }))

    await vi.advanceTimersByTimeAsync(RISE_DELAY_MS - 100)
    expect(orderAt.value).toBe(T + RISE_DELAY_MS)
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(300)
    expect(orderAt.value).toBe(T + 300 + RISE_DELAY_MS)
    // The Standings' block moves (the Countdown, newer than the first Result, sits above it), so its arrival is one more tick after its glide (#442); the Countdown has none.
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(riseSettleMs())
    expect(orderAt.value).toBe(T + 300 + RISE_DELAY_MS + riseSettleMs())
    expect(vi.getTimerCount()).toBe(0)
  })

  it('counts a moment once and never forgets it: a newer moment keeps the first one until it is counted itself (#442)', async () => {
    const { view, counted } = clock()
    vi.setSystemTime(new Date(T + 2000))
    await read(view, stageInput({ countdown: countdownAt(T) }))
    expect(counted.value.countdown).toBe(T)

    // The Countdown resumes at T + 2100: the read counts nothing new for 0.5 s, and the first moment stays.
    vi.setSystemTime(new Date(T + 2200))
    await read(view, stageInput({ countdown: countdownAt(T, T + 2100) }))
    expect(counted.value.countdown).toBe(T)

    await vi.advanceTimersByTimeAsync(2100 + RISE_DELAY_MS - 2200)
    expect(counted.value.countdown).toBe(T + 2100)
  })

  it('follows the view while its clock is null: a hidden tab counts every moment, and the first read after it lowers nothing (#442)', async () => {
    const { view, orderAt, counted } = clock()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    vi.setSystemTime(new Date(T + 100))

    await read(view, stageInput({ countdown: countdownAt(T) }))
    expect(orderAt.value).toBeNull()
    expect(counted.value.countdown).toBe(T)

    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    vi.setSystemTime(new Date(T + 200))
    await read(view, stageInput({ countdown: countdownAt(T) }))

    expect(orderAt.value).toBe(T + 200)
    expect(stageBlocks(view.value!, 'running', orderAt.value, counted.value).indexOf('countdown')).toBeLessThan(stageBlocks(view.value!, 'running', orderAt.value, counted.value).indexOf('rounds'))
  })

  it('arms the arrival tick for the Standings only, and no timer is left when everything has arrived (#442)', async () => {
    const { view, orderAt, arrivals } = clock()
    vi.setSystemTime(new Date(T + 100))
    await read(view, stageInput({ countdown: countdownAt(T) }))
    expect(arrivals.value).toEqual({})
    await vi.advanceTimersByTimeAsync(RISE_DELAY_MS)
    expect(vi.getTimerCount()).toBe(0)

    vi.setSystemTime(new Date(T + 2000))
    await read(view, stageInput({ countdown: countdownAt(T), results: [afterResult.results![0]!, resultAt(T + 2000)] }))
    expect(arrivals.value.standings).toBe(T + 2000 + RISE_DELAY_MS + riseSettleMs())
    await vi.advanceTimersByTimeAsync(RISE_DELAY_MS)
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(riseSettleMs())
    expect(orderAt.value).toBe(T + 2000 + RISE_DELAY_MS + riseSettleMs())
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the arrival of a moment after the moment is counted: a read inside the glide waits for the rest of it (#442)', async () => {
    const { view, arrivals } = clock()
    vi.setSystemTime(new Date(T + 2000))
    await read(view, stageInput({ countdown: countdownAt(T), results: [afterResult.results![0]!, resultAt(T + 2000)] }))
    const arrival = T + 2000 + RISE_DELAY_MS + riseSettleMs()
    expect(arrivals.value.standings).toBe(arrival)

    // The rise is counted, then a read arrives in the middle of the glide.
    await vi.advanceTimersByTimeAsync(RISE_DELAY_MS + 100)
    await read(view, stageInput({ countdown: countdownAt(T), results: [afterResult.results![0]!, resultAt(T + 2000)] }))

    expect(arrivals.value.standings).toBe(arrival)
  })

  it('has no arrival for a Standings that was there at mount or comes with a null clock, and none for a view without a Result moment (#442)', async () => {
    const { view, arrivals } = clock(stageInput({ results: [afterResult.results![0]!, resultAt(T)] }))
    expect(arrivals.value).toEqual({})

    vi.setSystemTime(new Date(T + 100))
    await read(view, stageInput({ results: [afterResult.results![0]!, resultAt(T)] }))
    expect(arrivals.value).toEqual({})
  })

  it('never goes backwards: a resync of the clock does not lower a block that has risen', async () => {
    const { view, orderAt } = clock()
    vi.setSystemTime(new Date(T + 2000))
    await read(view, stageInput({ countdown: countdownAt(T) }))
    expect(orderAt.value).toBe(T + 2000)

    skew = -1000
    await read(view, stageInput({ countdown: countdownAt(T) }))

    expect(orderAt.value).toBe(T + 2000)
  })

  it('is null while the tab is hidden, and a tab that turns hidden drops its timer', async () => {
    const { view, orderAt } = clock()
    vi.setSystemTime(new Date(T + 100))
    await read(view, stageInput({ countdown: countdownAt(T) }))
    expect(vi.getTimerCount()).toBe(1)

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(orderAt.value).toBeNull()
    expect(vi.getTimerCount()).toBe(0)

    await read(view, stageInput({ countdown: countdownAt(T + 50) }))
    expect(orderAt.value).toBeNull()
    expect(vi.getTimerCount()).toBe(0)

    // Back visible it stays null until the next read.
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(orderAt.value).toBeNull()
    await read(view, stageInput({ countdown: countdownAt(T + 50) }))
    expect(orderAt.value).toBe(T + 100)
  })

  it('clears its timer and its listener when its scope ends', async () => {
    const { view, orderAt } = clock()
    vi.setSystemTime(new Date(T + 100))
    await read(view, stageInput({ countdown: countdownAt(T) }))
    expect(vi.getTimerCount()).toBe(1)

    scope.stop()

    expect(vi.getTimerCount()).toBe(0)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(orderAt.value).toBe(T + 100)
  })
  describe('before the server clock is ready (#488)', () => {
    // Until the first clock.pong the page's clock is the device's own (useServerClock): a read must not take it. A device clock a minute ahead
    // used to set orderAt a minute ahead for good (no 0.5 s wait, the Standings never held), one a minute behind armed the timer on the wrong clock.
    it('takes no order from a device clock that runs ahead, and the synced clock once it is ready', async () => {
      const ready = ref(false)
      const { view, orderAt } = clock(stageInput(), () => ready.value)
      vi.setSystemTime(new Date(T + 100))
      skew = 60_000

      await read(view, stageInput({ countdown: countdownAt(T) }))

      expect(orderAt.value).toBeNull()
      expect(vi.getTimerCount()).toBe(0)

      skew = 0
      ready.value = true
      await nextTick()

      expect(orderAt.value).toBe(T + 100)
      expect(vi.getTimerCount()).toBe(1)
      await vi.advanceTimersByTimeAsync(RISE_DELAY_MS - 100)
      expect(orderAt.value).toBe(T + RISE_DELAY_MS)
    })

    it('arms no timer on a device clock that runs behind, and arms it on the synced clock once it is ready', async () => {
      const ready = ref(false)
      const { view, orderAt } = clock(stageInput(), () => ready.value)
      vi.setSystemTime(new Date(T + 100))
      skew = -60_000

      await read(view, stageInput({ countdown: countdownAt(T) }))

      expect(orderAt.value).toBeNull()
      expect(vi.getTimerCount()).toBe(0)

      skew = 0
      ready.value = true
      await nextTick()
      await vi.advanceTimersByTimeAsync(RISE_DELAY_MS - 100)

      expect(orderAt.value).toBe(T + RISE_DELAY_MS)
    })
  })
})
