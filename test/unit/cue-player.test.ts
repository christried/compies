import { describe, expect, it, vi } from 'vitest'
import { createCuePlayer, CUE_MOVE_MS, exposesCueLog } from '../../app/utils/sound/cue-player'
import { CUE_VOLUME, type Cue, type CueId } from '../../app/utils/sound/sound-cues'
import { bytesOf, FakeAudioContext, type FakeSource } from '../fake-audio'

// The cue player (#531, spec #504 § The cue player): it hands every cue of a plan to the audio clock ahead of time, at the cue's server time
// minus the server's now, and keeps what it holds in step with the plan it is given. Tested against a fake audio context whose clock the
// test moves (test/fake-audio.ts); the server's now is a number the test holds.

const NOW = 1_000_000
/** The fake's `currentTime` at the start of every test (seconds). */
const CLOCK = 10

function setup(options: { enabled?: boolean, volumes?: { general: number, emotes: number }, loadFile?: (id: CueId) => Promise<ArrayBuffer>, onSounding?: (cue: { id: CueId, delayMs: number }) => void } = {}) {
  const context = new FakeAudioContext()
  let now = NOW
  const loadFile = vi.fn(options.loadFile ?? ((id: CueId) => Promise.resolve(bytesOf(id))))
  const onChange = vi.fn()
  const player = createCuePlayer({ context: context.asContext, serverNow: () => now, loadFile, onChange, enabled: options.enabled, volumes: options.volumes, onSounding: options.onSounding })
  /** Time passes on both clocks. */
  const advance = (ms: number) => {
    now += ms
    context.advance(ms)
  }
  /** The server clock's offset changes while the audio clock stands (#594). */
  const shift = (ms: number) => {
    now += ms
  }
  return { context, player, loadFile, onChange, advance, shift }
}

/** Lets the loads and decodes the player started finish. */
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0))

/** When a source was told to start, to the millisecond (the sums of seconds in the fake are floats). */
const when = (source: FakeSource) => Math.round(source.startedAt! * 1000) / 1000
const cue = (id: CueId, offset: number): Cue => ({ id, at: NOW + offset })
const outcomes = (player: ReturnType<typeof setup>['player']) => player.log.map(entry => `${entry.id}@${entry.at - NOW}:${entry.outcome}`)

describe('the offset of a cue', () => {
  it('starts a cue two seconds ahead at its own offset on the audio clock, at the volume of its cue', async () => {
    const { context, player } = setup()

    player.setPlan([cue('wheel-stop', 2000)])
    await settle()

    const [source, ...rest] = context.started()
    expect(rest).toEqual([])
    expect(source!.id).toBe('wheel-stop')
    expect(source!.startedAt).toBeCloseTo(12, 3)
    expect(source!.gain).toBe(0.7)
    expect(source!.rate).toBe(1) // the player sets no playback rate (the fake source has one since #740)
  })

  it('starts a tick half a second ahead at 10.5 with its gain of 0.30', async () => {
    const { context, player } = setup()

    player.setPlan([cue('wheel-tick', 500)])
    await settle()

    const [source] = context.started()
    expect(source!.startedAt).toBeCloseTo(10.5, 3)
    expect(source!.gain).toBe(0.3)
  })

  it('starts the three cues of one plan at their own offsets', async () => {
    const { context, player } = setup()

    player.setPlan([cue('wheel-windup', 250), cue('wheel-tick', 1000), cue('wheel-slice-out', 4500)])
    await settle()

    expect(context.started().map(source => [source.id, when(source)])).toEqual([
      ['wheel-windup', 10.25], ['wheel-tick', 11], ['wheel-slice-out', 14.5],
    ])
  })

  it('runs every cue through one bus into the destination, with no other gain', async () => {
    const { context, player } = setup()

    player.setPlan([cue('wheel-tick', 500), cue('wheel-stop', 900)])
    await settle()

    const [bus, ...cueGains] = context.gains
    expect(bus!.gain.value).toBe(1)
    expect(bus!.connected).toBe(context.destination)
    expect(cueGains.map(gain => gain.connected)).toEqual([bus, bus])
  })
})

describe('a cue that is late', () => {
  it.each([
    ['100 ms late', -100, 'late'],
    ['exactly 150 ms late', -150, 'late'],
  ])('starts a cue %s at once', async (_name, offset, outcome) => {
    const { context, player } = setup()

    player.setPlan([cue('wheel-stop', offset)])
    await settle()

    expect(context.started().map(source => when(source))).toEqual([CLOCK])
    expect(outcomes(player)).toEqual([`wheel-stop@${offset}:${outcome}`])
  })

  it('skips a cue 151 ms late: no source, and the log says skipped', async () => {
    const { context, player } = setup()

    player.setPlan([cue('wheel-stop', -151)])
    await settle()

    expect(context.started()).toEqual([])
    expect(outcomes(player)).toEqual(['wheel-stop@-151:skipped'])
  })

  it('logs where the cue stood on both clocks', async () => {
    const { player } = setup()

    player.setPlan([cue('wheel-tick', 500)])
    await settle()

    expect(player.log[0]).toMatchObject({ id: 'wheel-tick', at: NOW + 500, when: 10.5, currentTime: CLOCK, outcome: 'scheduled' })
    expect(typeof player.log[0]!.perf).toBe('number')
  })
})

describe('Ton', () => {
  it('schedules nothing and requests no file while off', async () => {
    const { context, player, loadFile } = setup({ enabled: false })

    player.setPlan([cue('wheel-tick', 500), cue('wheel-stop', 900)])
    await settle()

    expect(context.started()).toEqual([])
    expect(context.gains).toHaveLength(1) // the bus only, made at construction
    expect(loadFile).not.toHaveBeenCalled()
  })

  it('stops all three scheduled cues when it is switched off, and leaves none', async () => {
    const { context, player } = setup()
    player.setPlan([cue('wheel-tick', 500), cue('wheel-tick', 800), cue('wheel-stop', 1200)])
    await settle()
    expect(context.started()).toHaveLength(3)

    player.setEnabled(false)

    expect(context.started().map(source => source.stopCalls)).toEqual([1, 1, 1])
    expect(outcomes(player)).toEqual(['wheel-tick@500:cancelled', 'wheel-tick@800:cancelled', 'wheel-stop@1200:cancelled'])
  })

  it('reschedules the still-future cues when it is switched on again, and skips the past ones', async () => {
    const { context, player, advance } = setup()
    player.setPlan([cue('wheel-tick', 500), cue('wheel-tick', 800), cue('wheel-stop', 1200)])
    await settle()
    player.setEnabled(false)

    advance(1000)
    player.setEnabled(true)
    await settle()

    // The tick at +500 is 500 ms past: skipped. The tick at +800 is 200 ms past: skipped. The stop is 200 ms ahead.
    const fresh = context.started().slice(3)
    expect(fresh.map(source => [source.id, when(source)])).toEqual([['wheel-stop', 11.2]])
    expect(player.log.slice(3).map(entry => entry.outcome)).toEqual(['skipped', 'skipped', 'scheduled'])
  })
})

describe('the same plan again', () => {
  it('starts each cue once however often the plan is set', async () => {
    const { context, player } = setup()
    const plan = [cue('wheel-tick', 500), cue('wheel-stop', 900)]

    player.setPlan(plan)
    player.setPlan([...plan])
    await settle()
    player.setPlan(plan.map(entry => ({ ...entry })))
    await settle()

    expect(context.started()).toHaveLength(2)
    expect(context.started().map(source => source.stopCalls)).toEqual([0, 0])
  })

  it('does not replay a cue that played 100 ms late when the plan is set again 50 ms later', async () => {
    const { context, player, advance } = setup()
    const plan = [cue('wheel-stop', -100), cue('wheel-slice-out', 3000)]
    player.setPlan(plan)
    await settle()

    advance(50)
    player.setPlan(plan)
    await settle()

    expect(context.started().map(source => source.id)).toEqual(['wheel-stop', 'wheel-slice-out'])
  })
})

describe('a new plan', () => {
  it('stops the old plan\'s pending cues and starts the new one\'s, and keeps a cue both plans hold', async () => {
    const { context, player } = setup()
    player.setPlan([cue('wheel-stop', 2000), cue('wheel-tick', 500), cue('wheel-slice-out', 4000)])
    await settle()

    player.setPlan([cue('wheel-stop', 3000), cue('wheel-slice-out', 4000)])
    await settle()

    const [stopA, tickA, outA, stopB] = context.started()
    expect(context.started()).toHaveLength(4)
    expect([stopA!.stopCalls, tickA!.stopCalls, outA!.stopCalls]).toEqual([1, 1, 0])
    expect([stopB!.id, stopB!.startedAt, stopB!.stopCalls]).toEqual(['wheel-stop', 13, 0])
    expect(outcomes(player)).toEqual(['wheel-stop@2000:cancelled', 'wheel-tick@500:cancelled', 'wheel-slice-out@4000:scheduled', 'wheel-stop@3000:scheduled'])
  })

  it('moves a cue whose end moved: the first is stopped, the second starts at 17', async () => {
    const { context, player } = setup()
    player.setPlan([cue('veto-reveal', 5000)])
    await settle()

    player.setPlan([cue('veto-reveal', 7000)])
    await settle()

    const [first, second, ...rest] = context.started()
    expect(rest).toEqual([])
    expect([first!.startedAt, first!.stopCalls]).toEqual([15, 1])
    expect([second!.startedAt, second!.stopCalls]).toEqual([17, 0])
  })
})

describe('a suspended context', () => {
  const plan = [cue('wheel-tick', 200), cue('wheel-stop', 900), cue('wheel-slice-out', 3000)]

  it('plays nothing and throws nothing, and says it is suspended', async () => {
    const { context, player } = setup()
    context.state = 'suspended'

    expect(() => player.setPlan(plan)).not.toThrow()
    await settle()

    expect(context.started()).toEqual([])
    expect(player.suspended).toBe(true)
  })

  it('schedules what is still due once it resumes, and skips what the wait made too late', async () => {
    const { context, player, advance, onChange } = setup()
    context.state = 'suspended'
    player.setPlan(plan)
    await settle()
    advance(1100)

    await player.resume()

    // The tick is 900 ms late, the stop 200 ms late (skipped), the slice's leaving 1900 ms ahead.
    expect(player.suspended).toBe(false)
    expect(context.resumeCalls).toBe(1)
    expect(context.started().map(source => [source.id, when(source)])).toEqual([['wheel-slice-out', 13]])
    expect(outcomes(player)).toEqual(['wheel-tick@200:skipped', 'wheel-stop@900:skipped', 'wheel-slice-out@3000:scheduled'])
    expect(onChange).toHaveBeenCalled()
  })

  it('plays a cue 100 ms late at once when the context resumes', async () => {
    const { context, player, advance } = setup()
    context.state = 'suspended'
    player.setPlan([cue('wheel-stop', 900), cue('wheel-slice-out', 3000)])
    await settle()
    advance(1000)

    await player.resume()

    expect(context.started().map(source => [source.id, when(source)])).toEqual([['wheel-stop', 11], ['wheel-slice-out', 13]])
    expect(outcomes(player)).toEqual(['wheel-stop@900:late', 'wheel-slice-out@3000:scheduled'])
  })

  it('calls the context\'s resume in the same call, before any await', () => {
    const { context, player } = setup()
    context.state = 'suspended'

    void player.resume()

    expect(context.resumeCalls).toBe(1)
  })

  it('does not throw when the resume is refused, and stays suspended', async () => {
    const { context, player } = setup()
    context.state = 'suspended'
    context.resumeRejects = true
    player.setPlan(plan)

    await expect(player.resume()).resolves.toBeUndefined()

    expect(player.suspended).toBe(true)
    expect(context.started()).toEqual([])
  })

  it('takes the not-yet-due cues back when the state leaves running, and schedules them again when it returns', async () => {
    const { context, player, advance } = setup()
    player.setPlan([cue('wheel-tick', -100), cue('wheel-stop', 900), cue('wheel-slice-out', 3000)])
    await settle()
    expect(context.started()).toHaveLength(3)

    context.setState('interrupted')
    expect(player.suspended).toBe(true)
    expect(context.started().map(source => source.stopCalls)).toEqual([0, 1, 1])

    advance(400)
    context.setState('running')
    await settle()

    const again = context.started().slice(3)
    expect(again.map(source => [source.id, when(source)])).toEqual([['wheel-stop', 10.9], ['wheel-slice-out', 13]])
    expect(outcomes(player)).toEqual([
      'wheel-tick@-100:late', 'wheel-stop@900:cancelled', 'wheel-slice-out@3000:cancelled', 'wheel-stop@900:scheduled', 'wheel-slice-out@3000:scheduled',
    ])
  })
})

describe('the files', () => {
  it('requests each file once however often the plan is set', async () => {
    const { player, loadFile } = setup()

    player.setPlan([cue('wheel-tick', 500), cue('wheel-tick', 800), cue('wheel-stop', 900)])
    player.setPlan([cue('wheel-tick', 500), cue('wheel-tick', 800), cue('wheel-stop', 900)])
    player.preload(['wheel-tick', 'wheel-windup'])
    await settle()
    player.setPlan([cue('wheel-tick', 500), cue('wheel-stop', 900), cue('wheel-tick', 1100)])
    await settle()

    expect(loadFile.mock.calls.map(([id]) => id).sort()).toEqual(['wheel-stop', 'wheel-tick', 'wheel-windup'])
  })

  it('waits for the decode: the cue starts once the buffer is there, timed from that moment', async () => {
    let deliver: (bytes: ArrayBuffer) => void = () => {}
    const { context, player, advance } = setup({ loadFile: () => new Promise((resolve) => {
      deliver = resolve
    }) })
    player.setPlan([cue('wheel-stop', 1000)])
    await settle()
    expect(context.started()).toEqual([])

    advance(400)
    deliver(bytesOf('wheel-stop'))
    await settle()

    expect(context.started().map(source => [source.id, when(source)])).toEqual([['wheel-stop', 11]])
  })

  it('applies the 150 ms rule when the decode arrives too late', async () => {
    let deliver: (bytes: ArrayBuffer) => void = () => {}
    const { context, player, advance } = setup({ loadFile: () => new Promise((resolve) => {
      deliver = resolve
    }) })
    player.setPlan([cue('wheel-stop', 1000)])

    advance(1300)
    deliver(bytesOf('wheel-stop'))
    await settle()

    expect(context.started()).toEqual([])
    expect(outcomes(player)).toEqual(['wheel-stop@1000:skipped'])
  })

  describe('a dropped request (#594)', () => {
    /** The first request fails (a dropped connection), every later one is answered. */
    const rejectsOnce = () => {
      let failed = false
      return (id: CueId) => {
        if (failed) return Promise.resolve(bytesOf(id))
        failed = true
        return Promise.reject(new Error('dropped'))
      }
    }

    it('is not asked for again within 30 s, and is asked again after it: a cue planned later is scheduled, the one skipped meanwhile stays skipped', async () => {
      const { context, player, loadFile, advance } = setup({ loadFile: rejectsOnce() })
      player.setPlan([cue('wheel-stop', 1000)])
      await settle()

      advance(29_000)
      player.setPlan([cue('wheel-stop', 1000)])
      await settle()
      expect(loadFile).toHaveBeenCalledTimes(1)

      advance(1000)
      player.setPlan([cue('wheel-stop', 1000), cue('wheel-stop', 40_000)])
      await settle()

      expect(loadFile).toHaveBeenCalledTimes(2)
      expect(context.started().map(source => source.id)).toEqual(['wheel-stop'])
      expect(outcomes(player)).toEqual(['wheel-stop@1000:skipped', 'wheel-stop@40000:scheduled'])
    })

    it('is asked for again by preload after 30 s', async () => {
      const { player, loadFile, advance } = setup({ loadFile: rejectsOnce() })
      player.preload(['veto-seal'])
      await settle()
      advance(29_999)
      player.preload(['veto-seal'])
      await settle()
      expect(loadFile).toHaveBeenCalledTimes(1)

      advance(1)
      player.preload(['veto-seal'])
      await settle()

      expect(loadFile).toHaveBeenCalledTimes(2)
    })

    it('is asked for again by playNow after 30 s, which is itself skipped as the file is not there yet', async () => {
      const { context, player, loadFile, advance } = setup({ loadFile: rejectsOnce() })
      player.preload(['veto-seal'])
      await settle()
      player.playNow('veto-seal')
      expect(loadFile).toHaveBeenCalledTimes(1)

      advance(30_000)
      player.playNow('veto-seal')
      await settle()

      expect(loadFile).toHaveBeenCalledTimes(2)
      expect(player.log.map(entry => entry.outcome)).toEqual(['skipped', 'skipped'])
      expect(context.started()).toEqual([])
    })

    it('is never asked for again when the file arrived but cannot be decoded', async () => {
      const { context, player, loadFile, advance } = setup()
      context.decodeFails = true
      player.setPlan([cue('wheel-stop', 1000)])
      await settle()

      advance(60_000)
      player.setPlan([cue('wheel-stop', 1000), cue('wheel-stop', 70_000)])
      player.preload(['wheel-stop'])
      await settle()

      expect(loadFile).toHaveBeenCalledTimes(1)
      expect(context.started()).toEqual([])
    })
  })

  it('skips only the cues of a file that failed, throws nothing and does not try it again within 30 s', async () => {
    const { context, player, loadFile } = setup({ loadFile: id => (id === 'wheel-tick' ? Promise.reject(new Error('404')) : Promise.resolve(bytesOf(id))) })

    player.setPlan([cue('wheel-tick', 500), cue('wheel-stop', 900)])
    await settle()
    player.setPlan([cue('wheel-tick', 500), cue('wheel-stop', 900), cue('wheel-tick', 1100)])
    await settle()

    expect(context.started().map(source => source.id)).toEqual(['wheel-stop'])
    expect(loadFile.mock.calls.filter(([id]) => id === 'wheel-tick')).toHaveLength(1)
    expect(outcomes(player)).toEqual(['wheel-tick@500:skipped', 'wheel-stop@900:scheduled', 'wheel-tick@1100:skipped'])
  })

  it('skips the cues of a file the browser cannot decode', async () => {
    const { context, player } = setup()
    context.decodeFails = true

    player.setPlan([cue('wheel-stop', 900)])
    await settle()

    expect(context.started()).toEqual([])
    expect(outcomes(player)).toEqual(['wheel-stop@900:skipped'])
  })
})

describe('a clock that moves (#594)', () => {
  it('moves a pending cue when the server clock is corrected: a phone 3 s ahead hears the stop at 15, not 12', async () => {
    const { context, player, shift } = setup()
    shift(+3000)
    player.setPlan([cue('wheel-stop', 5000)])
    await settle()
    expect(when(context.started()[0]!)).toBe(12)

    shift(-3000)
    player.refresh()

    const [first, second, ...rest] = context.started()
    expect(rest).toEqual([])
    expect(first!.stopCalls).toBe(1)
    expect(when(second!)).toBe(15)
    expect(second!.stopCalls).toBe(0)
    expect(outcomes(player)).toEqual(['wheel-stop@5000:scheduled'])
    expect(player.log[0]).toMatchObject({ when: 15, moved: 1 })
  })

  it('moves it on a refetch of the same plan too, with no refresh', async () => {
    const { context, player, shift } = setup()
    const plan = [cue('wheel-stop', 5000)]
    shift(+3000)
    player.setPlan(plan)
    await settle()

    shift(-3000)
    player.setPlan(plan.map(entry => ({ ...entry })))

    expect(context.started().map(source => [source.stopCalls, when(source)])).toEqual([[1, 12], [0, 15]])
    expect(player.log).toHaveLength(1)
  })

  it('leaves a cue alone whose instant moved by less than the threshold', async () => {
    const { context, player, shift } = setup()
    player.setPlan([cue('wheel-stop', 5000)])
    await settle()

    shift(+20)
    player.refresh()

    expect(context.started().map(source => source.stopCalls)).toEqual([0])
    expect(player.log[0]!.moved).toBeUndefined()
  })

  it('reads the threshold in whole milliseconds: 25 stays, 26 moves', async () => {
    const { context, player, shift } = setup()
    player.setPlan([cue('wheel-stop', 5000)])
    await settle()

    shift(+CUE_MOVE_MS)
    player.refresh()
    expect(context.started()).toHaveLength(1)

    shift(+1)
    player.refresh()
    expect(context.started()).toHaveLength(2)
  })

  it('does not touch a cue that has sounded or started late, only the pending one', async () => {
    const { context, player, advance, shift } = setup()
    player.setPlan([cue('wheel-tick', -100), cue('wheel-stop', 500), cue('wheel-slice-out', 3000)])
    await settle()
    advance(600)

    shift(+300)
    player.refresh()

    const [tick, stop, out, outAgain, ...rest] = context.started()
    expect(rest).toEqual([])
    expect([tick!.stopCalls, stop!.stopCalls, out!.stopCalls]).toEqual([0, 0, 1])
    expect(when(outAgain!)).toBe(12.7)
  })

  it('plays a moved cue that now falls 100 ms past at once, as late', async () => {
    const { context, player, shift } = setup()
    player.setPlan([cue('wheel-stop', 1000)])
    await settle()

    shift(+1100)
    player.refresh()

    expect(context.started().map(source => [source.stopCalls, when(source)])).toEqual([[1, 11], [0, CLOCK]])
    expect(outcomes(player)).toEqual(['wheel-stop@1000:late'])
  })

  it('skips a moved cue that now falls 151 ms past: the source is stopped and no new one starts', async () => {
    const { context, player, shift } = setup()
    player.setPlan([cue('wheel-stop', 1000)])
    await settle()

    shift(+1151)
    player.refresh()

    expect(context.started().map(source => source.stopCalls)).toEqual([1])
    expect(outcomes(player)).toEqual(['wheel-stop@1000:skipped'])
  })

  it('brings a cue back that a clock too far ahead made look late: a phone 3 s ahead sounds the cue at 1000 once the clock is right', async () => {
    const { context, player, shift } = setup()
    shift(+3000)
    player.setPlan([cue('wheel-stop', 1000)])
    await settle()
    expect(outcomes(player)).toEqual(['wheel-stop@1000:skipped'])

    shift(-3000)
    player.refresh()

    expect(context.started().map(source => [source.stopCalls, when(source)])).toEqual([[0, 11]])
    expect(outcomes(player)).toEqual(['wheel-stop@1000:scheduled'])
    expect(player.log[0]!.moved).toBe(1)
  })

  it('leaves a late join silent: its skipped cue stays skipped on a refresh, and after a shift that leaves it past', async () => {
    const { context, player, shift } = setup()
    player.setPlan([cue('wheel-stop', -400)])
    await settle()

    player.refresh()
    shift(-200) // 200 ms past is still more than 150
    player.refresh()

    expect(context.started()).toEqual([])
    expect(outcomes(player)).toEqual(['wheel-stop@-400:skipped'])
  })

  it('does not bring back a cue whose file is missing when the clock moves', async () => {
    const { context, player, shift } = setup({ loadFile: () => Promise.reject(new Error('404')) })
    player.setPlan([cue('wheel-stop', 1000)])
    await settle()

    shift(+500)
    player.refresh()

    expect(context.started()).toEqual([])
    expect(outcomes(player)).toEqual(['wheel-stop@1000:skipped'])
  })

  it('keeps one log line for a cue however often it moves, and counts the moves', async () => {
    const { context, player, shift } = setup()
    player.setPlan([cue('wheel-stop', 5000)])
    await settle()

    shift(+500)
    player.refresh()
    shift(-300)
    player.refresh()

    expect(context.started()).toHaveLength(3)
    expect(outcomes(player)).toEqual(['wheel-stop@5000:scheduled'])
    expect(player.log[0]!.moved).toBe(2)
  })

  it('does nothing with Ton off, on a context that does not run, or after dispose', async () => {
    const off = setup({ enabled: false })
    off.player.setPlan([cue('wheel-stop', 5000)])
    off.shift(+500)
    off.player.refresh()
    expect(off.context.started()).toEqual([])

    const held = setup()
    held.player.setPlan([cue('wheel-stop', 5000)])
    await settle()
    held.context.state = 'suspended'
    held.shift(+500)
    held.player.refresh()
    expect(held.context.started().map(source => source.stopCalls)).toEqual([0])

    const gone = setup()
    gone.player.setPlan([cue('wheel-stop', 5000)])
    await settle()
    gone.player.dispose()
    gone.shift(+500)
    gone.player.refresh()
    expect(gone.context.started().map(source => source.stopCalls)).toEqual([1])
    expect(gone.context.started()).toHaveLength(1)
  })
})

describe('the log hook (#594)', () => {
  it.each([
    ['the dev server', true, false, true],
    ['a staging build', false, true, true],
    ['production', false, false, false],
  ])('is exposed by %s: %s %s -> %s', (_name, dev, staging, exposed) => {
    expect(exposesCueLog(dev, staging)).toBe(exposed)
  })
})

describe('the log', () => {
  it('holds at most 500 entries, the newest last', async () => {
    const { player } = setup()

    player.setPlan(Array.from({ length: 520 }, (_, index) => cue('wheel-tick', 1000 + index)))
    await settle()

    expect(player.log).toHaveLength(500)
    expect(player.log.at(-1)!.at).toBe(NOW + 1519)
    expect(player.log[0]!.at).toBe(NOW + 1020)
  })
})

describe('the volume of a log line', () => {
  it('is the gain of the cue\'s volume for a plan cue, scheduled, late or skipped (#770)', async () => {
    const { player } = setup()

    player.setPlan([cue('wheel-stop', 2000), cue('wheel-tick', 500)])
    await settle()

    expect(player.log.map(entry => [entry.id, entry.volume])).toEqual([['wheel-stop', 0.7], ['wheel-tick', 0.3]])
  })

  it('is what a skipped plan cue would have had (#770)', async () => {
    const { player } = setup({ loadFile: () => Promise.reject(new Error('404')) })

    player.setPlan([cue('wheel-stop', 2000)])
    await settle()

    expect(player.log.map(entry => [entry.outcome, entry.volume])).toEqual([['skipped', 0.7]])
  })
})

describe('dispose', () => {
  it('stops everything, and a later plan does nothing', async () => {
    const { context, player } = setup()
    player.setPlan([cue('wheel-tick', 500), cue('wheel-stop', 900)])
    await settle()

    player.dispose()
    player.setPlan([cue('wheel-slice-out', 3000)])
    player.preload(['wheel-windup'])
    await settle()

    expect(context.started().map(source => source.stopCalls)).toEqual([1, 1])
    expect(context.started()).toHaveLength(2)
    expect(context.listeners.size).toBe(0)
    expect(context.closed).toBe(false)
  })
})

describe('two players on one context (#594)', () => {
  it('lets the first one go without taking the second one\'s handler: the second still takes back its pending cues', async () => {
    const { context, player: first } = setup()
    const second = createCuePlayer({ context: context.asContext, serverNow: () => NOW, loadFile: id => Promise.resolve(bytesOf(id)) })
    second.setPlan([cue('wheel-stop', 2000)])
    await settle()

    first.dispose()
    context.setState('interrupted')

    expect(context.started().map(source => source.stopCalls)).toEqual([1])
    expect(second.suspended).toBe(true)
  })
})

describe('a cue that left the plan', () => {
  it('is not cut off once it sounded: a cue 100 ms past that played rings out when the plan no longer holds it (#532)', async () => {
    const { context, player } = setup()
    player.setPlan([cue('veto-clip-close', -100)])
    await settle()

    player.setPlan([])

    expect(context.started().map(source => source.stopCalls)).toEqual([0])
    expect(outcomes(player)).toEqual(['veto-clip-close@-100:late'])
  })

  it('is stopped and logged cancelled while it is not yet due', async () => {
    const { context, player } = setup()
    player.setPlan([cue('veto-reveal', 2000)])
    await settle()

    player.setPlan([])

    expect(context.started().map(source => source.stopCalls)).toEqual([1])
    expect(outcomes(player)).toEqual(['veto-reveal@2000:cancelled'])
  })

  it('is still stopped by Ton going off, after it started', async () => {
    const { context, player } = setup()
    player.setPlan([cue('veto-clip-close', -100)])
    await settle()

    player.setEnabled(false)

    expect(context.started().map(source => source.stopCalls)).toEqual([1])
  })
})

describe('playNow', () => {
  it('starts a cue at the audio clock\'s now with the gain of its cue, and logs it scheduled', async () => {
    const { context, player } = setup()
    player.preload(['veto-seal'])
    await settle()

    player.playNow('veto-seal')

    const [source, ...rest] = context.started()
    expect(rest).toEqual([])
    expect(source!.id).toBe('veto-seal')
    expect(source!.startedAt).toBe(CLOCK)
    expect(source!.gain).toBe(0.55)
    expect(outcomes(player)).toEqual(['veto-seal@0:scheduled'])
    expect(player.log[0]).toMatchObject({ when: CLOCK, currentTime: CLOCK })
  })

  it('starts after its delay: 80 ms is 10.08', async () => {
    const { context, player } = setup()
    player.preload(['veto-seal'])
    await settle()

    player.playNow('veto-seal', 80)

    expect(when(context.started()[0]!)).toBe(10.08)
    expect(outcomes(player)).toEqual(['veto-seal@80:scheduled'])
  })

  it('plays nothing and logs nothing while Ton is off', async () => {
    const { context, player } = setup({ enabled: false })
    player.preload(['veto-seal'])
    await settle()

    player.playNow('veto-seal')
    player.setEnabled(false)
    player.playNow('veto-seal')

    expect(context.started()).toEqual([])
    expect(player.log).toEqual([])
  })

  it('is skipped on a context that does not run', async () => {
    const { context, player } = setup()
    player.preload(['veto-seal'])
    await settle()
    context.state = 'suspended'

    player.playNow('veto-seal')

    expect(context.started()).toEqual([])
    expect(outcomes(player)).toEqual(['veto-seal@0:skipped'])
  })

  it('is skipped when its file is not decoded yet, and asks for the file', async () => {
    const { context, player, loadFile } = setup()

    player.playNow('veto-seal')
    await settle()

    expect(context.started()).toEqual([])
    expect(outcomes(player)).toEqual(['veto-seal@0:skipped'])
    expect(loadFile.mock.calls.map(([id]) => id)).toEqual(['veto-seal'])
  })

  it('is skipped when its file failed to decode', async () => {
    const { context, player } = setup()
    context.decodeFails = true
    player.preload(['veto-seal'])
    await settle()

    player.playNow('veto-seal')

    expect(context.started()).toEqual([])
    expect(outcomes(player)).toEqual(['veto-seal@0:skipped'])
  })

  it('is not cancelled by the plan: the next plan stops its pending cue, not the seal', async () => {
    const { context, player } = setup()
    player.preload(['veto-seal'])
    await settle()
    player.setPlan([cue('veto-open', 1000)])
    await settle()

    player.playNow('veto-seal')
    player.setPlan([])

    const seal = context.started().find(source => source.id === 'veto-seal')!
    const open = context.started().find(source => source.id === 'veto-open')!
    expect([seal.stopCalls, open.stopCalls]).toEqual([0, 1])
  })

  it('starts nothing after dispose', async () => {
    const { context, player } = setup()
    player.preload(['veto-seal'])
    await settle()

    player.dispose()
    player.playNow('veto-seal')

    expect(context.started()).toEqual([])
  })

  it('plays at the volume of its cue times a per-play factor, and logs that volume (#770)', async () => {
    const { context, player } = setup()
    player.preload(['emo-clap', 'emo-roar'])
    await settle()

    player.playNow('emo-clap', 0, 0.6)
    player.playNow('emo-roar', 0, 0.6)
    player.playNow('emo-clap')

    const [clap, roar, own] = context.started()
    expect(clap!.gain).toBeCloseTo(0.27, 6)
    expect(roar!.gain).toBeCloseTo(0.33, 6)
    expect(own!.gain).toBeCloseTo(0.45, 6)
    expect(player.log.map(entry => [entry.id, entry.outcome])).toEqual([['emo-clap', 'scheduled'], ['emo-roar', 'scheduled'], ['emo-clap', 'scheduled']])
    expect(player.log[0]!.volume).toBeCloseTo(0.27, 6)
    expect(player.log[2]!.volume).toBeCloseTo(0.45, 6)
  })

  it('plays nothing and logs nothing with a factor while Ton is off (#770)', async () => {
    const { context, player } = setup({ enabled: false })
    player.preload(['emo-clap'])
    await settle()

    player.playNow('emo-clap', 0, 0.6)

    expect(context.started()).toEqual([])
    expect(player.log).toEqual([])
  })

  it('logs a suspended context\'s cue skipped with the volume it would have had (#770)', async () => {
    const { context, player } = setup()
    player.preload(['emo-clap'])
    await settle()
    context.state = 'suspended'

    player.playNow('emo-clap', 0, 0.6)

    expect(context.started()).toEqual([])
    expect(player.log).toHaveLength(1)
    expect(player.log[0]).toMatchObject({ id: 'emo-clap', outcome: 'skipped' })
    expect(player.log[0]!.volume).toBeCloseTo(0.27, 6)
  })

  it('leaves a spin\'s plan as it was: the same sources and log lines, and the same plan again stops nothing of the Emote (#770)', async () => {
    const { context, player } = setup()
    player.preload(['emo-clap'])
    const plan = [cue('wheel-tick', 500), cue('wheel-stop', 900)]
    player.setPlan(plan)
    await settle()
    const sourcesBefore = context.started().map(source => [source.id, source.gain, source.stopCalls])
    const linesBefore = player.log.map(entry => ({ ...entry }))

    player.playNow('emo-clap', 0, 0.6)

    expect(context.started().slice(0, 2).map(source => [source.id, source.gain, source.stopCalls])).toEqual(sourcesBefore)
    expect(player.log.slice(0, 2)).toEqual(linesBefore)
    expect(player.log.at(-1)).toMatchObject({ id: 'emo-clap', outcome: 'scheduled' })

    player.setPlan(plan)

    const emote = context.started().find(source => source.id === 'emo-clap')!
    expect(emote.stopCalls).toBe(0)
    expect(context.started()).toHaveLength(3)
  })

  describe('onSounding (#670)', () => {
    it('is told the id and the delay of a cue that was scheduled', async () => {
      const onSounding = vi.fn()
      const { player } = setup({ onSounding })
      player.preload(['emo-clap', 'veto-seal'])
      await settle()

      player.playNow('emo-clap', 0, 0.6)
      player.playNow('veto-seal', 80)

      expect(onSounding.mock.calls).toEqual([[{ id: 'emo-clap', delayMs: 0 }], [{ id: 'veto-seal', delayMs: 80 }]])
    })

    it('is not told of a cue that was skipped: the file is not decoded, or the context does not run', async () => {
      const onSounding = vi.fn()
      const { context, player } = setup({ onSounding })
      player.playNow('veto-seal')
      player.preload(['emo-clap'])
      await settle()
      context.state = 'suspended'

      player.playNow('emo-clap')

      expect(onSounding).not.toHaveBeenCalled()
    })

    it('is not told of anything while Ton is off', async () => {
      const onSounding = vi.fn()
      const { player } = setup({ enabled: false, onSounding })
      player.preload(['veto-seal'])
      await settle()

      player.playNow('veto-seal')
      player.setEnabled(false)
      player.playNow('veto-seal')

      expect(onSounding).not.toHaveBeenCalled()
    })

    it('is not told of anything after dispose', async () => {
      const onSounding = vi.fn()
      const { player } = setup({ onSounding })
      player.preload(['veto-seal'])
      await settle()

      player.dispose()
      player.playNow('veto-seal')

      expect(onSounding).not.toHaveBeenCalled()
    })

    it('is not told of a cue of a plan', async () => {
      const onSounding = vi.fn()
      const { context, player } = setup({ onSounding })

      player.setPlan([cue('wheel-stop', 500), cue('veto-seal', 900)])
      player.setPlan([cue('wheel-tick', 500)], 'ceremony')
      await settle()

      expect(context.started()).not.toEqual([])
      expect(onSounding).not.toHaveBeenCalled()
    })
  })
})

describe('the Volume (#1024)', () => {
  const bus = (context: FakeAudioContext) => context.gains[0]!

  it('carries the general level on the bus, which is 1 at 100', () => {
    expect(bus(setup({ volumes: { general: 100, emotes: 100 } }).context).gain.value).toBe(1)
    expect(bus(setup({ volumes: { general: 40, emotes: 100 } }).context).gain.value).toBe(0.4)
  })

  it('changes the bus at once when the general level changes, a sounding cue included', async () => {
    const { context, player } = setup()
    player.preload(['wheel-stop'])
    await settle()
    player.playNow('wheel-stop')

    player.setVolumes({ general: 25, emotes: 100 })

    expect(bus(context).gain.value).toBe(0.25)
    expect(context.started()[0]!.gain).toBe(0.7)
  })

  it('is silent at a general level of 0', () => {
    const { context } = setup({ volumes: { general: 0, emotes: 100 } })
    expect(bus(context).gain.value).toBe(0)
  })

  it('multiplies an Emote cue\'s gain by the Emote level, and leaves every other cue at its own', async () => {
    const { context, player } = setup({ volumes: { general: 100, emotes: 50 } })
    player.preload(['emo-clap', 'emo-roar', 'veto-seal'])
    await settle()

    player.playNow('emo-clap', 0, 0.6)
    player.playNow('emo-roar')
    player.playNow('veto-seal')

    const [clap, roar, seal] = context.started()
    expect(clap!.gain).toBeCloseTo(0.135, 6)
    expect(roar!.gain).toBeCloseTo(0.275, 6)
    expect(seal!.gain).toBe(CUE_VOLUME['veto-seal'] / 100)
  })

  it('gives the next Emote cue a changed Emote level', async () => {
    const { context, player } = setup()
    player.preload(['emo-clap'])
    await settle()

    player.playNow('emo-clap')
    player.setVolumes({ general: 100, emotes: 0 })
    player.playNow('emo-clap')

    expect(context.started().map(source => source.gain)).toEqual([0.45, 0])
  })

  it('logs the gain a cue is heard at: its own, the factor, the Emote level and the general level', async () => {
    const { player } = setup({ volumes: { general: 50, emotes: 50 } })
    player.preload(['emo-clap', 'wheel-stop'])
    await settle()

    player.playNow('emo-clap', 0, 0.6)
    player.playNow('wheel-stop')

    expect(player.log[0]!.volume).toBeCloseTo(0.0675, 6)
    expect(player.log[1]!.volume).toBeCloseTo(0.35, 6)
  })

  it('stays silent with Ton off whatever the levels are', async () => {
    const { context, player } = setup({ enabled: false, volumes: { general: 100, emotes: 100 } })
    player.preload(['emo-clap'])
    await settle()

    player.setVolumes({ general: 80, emotes: 60 })
    player.playNow('emo-clap')
    player.setPlan([cue('wheel-stop', 900)])
    await settle()

    expect(context.started()).toEqual([])
  })
})

// A moment that must not start before its files are there (the demo's chapter, whose greeting sounds as it opens; review 0.36).
describe('loaded', () => {
  it('asks for the files and resolves once each is decoded, so a cue of them then plays', async () => {
    const { context, player, loadFile } = setup()

    await player.loaded(['cb-hi', 'cb-yay'])

    expect(loadFile.mock.calls.map(([id]) => id)).toEqual(['cb-hi', 'cb-yay'])
    player.playNow('cb-hi')
    expect(context.started().map(source => source.id)).toEqual(['cb-hi'])
  })

  it('resolves too for a file whose request failed: a missing sound never holds the moment', async () => {
    const { player } = setup({ loadFile: () => Promise.reject(new Error('dropped')) })

    await expect(player.loaded(['cb-hi'])).resolves.toBeUndefined()
  })

  it('resolves at once for files already decoded', async () => {
    const { player, loadFile } = setup()
    await player.loaded(['cb-hi'])

    await player.loaded(['cb-hi'])

    expect(loadFile).toHaveBeenCalledTimes(1)
  })
})
