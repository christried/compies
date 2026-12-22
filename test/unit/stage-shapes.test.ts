import { describe, expect, it } from 'vitest'
import type { EventView } from '../../shared/event'
import { driftRate, nextDriftEdge, slowWindows } from '../../app/utils/event/stage-shapes'

// When the shapes behind the Event page's stage drift slowly (#1138, note 29-memphis-formen): which windows slow them and the rate in them. A pure
// function of the viewer's own Event read, as the sound cues are: no clock in it, so every device, a late joiner included, holds the same plan.
type StageView = Pick<EventView, 'wheel' | 'vetoes' | 'coin' | 'ceremony'>

const iso = (ms: number) => new Date(ms).toISOString()
const T = Date.parse('2026-11-26T20:00:00.000Z')

const none: StageView = { wheel: null, vetoes: null, coin: null, ceremony: null }

/** The read of a Lucky Wheel Event: its Vetoes are the wheel's own, in `vetoes` too (#816). */
const withWheel = (wheel: StageView['wheel']): StageView => ({ ...none, wheel, vetoes: wheel?.vetoes ?? null })

function wheelView(spin: { spinStartAt: number, stopAt: number } | null, vetoEndsAt: number | null | 'no-draw'): StageView['wheel'] {
  return {
    count: 5,
    slices: null,
    spin: spin && {
      roundId: 'r1',
      drawId: 'd1',
      spinStartAt: iso(spin.spinStartAt),
      stopAt: iso(spin.stopAt),
      slices: 5,
      resultIndex: 0,
      resultOffset: 0,
      labels: null,
      game: null,
      current: true,
    },
    vetoes: {
      left: [],
      own: null,
      revealed: null,
      draw: vetoEndsAt === 'no-draw' ? null : { drawId: 'd1', kind: 'spin', team: null, stopAt: iso(T), vetoEndsAt: vetoEndsAt === null ? null : iso(vetoEndsAt), game: null },
    },
  }
}

describe('slowWindows', () => {
  it('reads nothing from a read without a wheel, a coin and a ceremony', () => {
    expect(slowWindows(none)).toEqual([])
  })

  it('the Lucky Wheel slows the shapes from the spin start to 2.2 s after the stop', () => {
    const view = withWheel(wheelView({ spinStartAt: T, stopAt: T + 5000 }, 'no-draw'))
    expect(slowWindows(view)).toEqual([{ from: T, to: T + 5000 + 2200 }])
  })

  it('a wheel without a spin has no window', () => {
    expect(slowWindows(withWheel(wheelView(null, 'no-draw')))).toEqual([])
  })

  it('the Veto reveal slows it from the end of the Veto window for 1.2 s', () => {
    const view = withWheel(wheelView(null, T + 30_000))
    expect(slowWindows(view)).toEqual([{ from: T + 30_000, to: T + 31_200 }])
  })

  it('a Veto window whose end is not known yet (a Member before the stop) has no window', () => {
    expect(slowWindows(withWheel(wheelView(null, null)))).toEqual([])
  })

  it('the coin flip slows it from the toss to the landing', () => {
    const view = { ...none, coin: { id: 'c1', side: 'heads' as const, startedAt: iso(T + 100), landsAt: iso(T + 4100) } }
    expect(slowWindows(view)).toEqual([{ from: T + 100, to: T + 4100 }])
  })

  it('the Award ceremony slows it from its start to its end', () => {
    const view = { ...none, ceremony: { startsAt: iso(T), endsAt: iso(T + 60_000), gag: 'trip' as const } }
    expect(slowWindows(view)).toEqual([{ from: T, to: T + 60_000 }])
  })

  it('the Veto reveal of a set game under Host pick slows it too, without a wheel (#1049)', () => {
    const vetoes = wheelView(null, T + 30_000)!.vetoes
    expect(slowWindows({ ...none, vetoes })).toEqual([{ from: T + 30_000, to: T + 31_200 }])
  })

  it('a spin and its Veto reveal give two windows', () => {
    const view = withWheel(wheelView({ spinStartAt: T, stopAt: T + 5000 }, T + 30_000))
    expect(slowWindows(view)).toEqual([{ from: T, to: T + 7200 }, { from: T + 30_000, to: T + 31_200 }])
  })
})

describe('driftRate', () => {
  const windows = [{ from: 1000, to: 2000 }]

  it('is 1 before a window, half speed from its first instant, 1 again from its end', () => {
    expect(driftRate(windows, 999)).toBe(1)
    expect(driftRate(windows, 1000)).toBe(0.5)
    expect(driftRate(windows, 1500)).toBe(0.5)
    expect(driftRate(windows, 1999)).toBe(0.5)
    expect(driftRate(windows, 2000)).toBe(1)
    expect(driftRate(windows, 9000)).toBe(1)
  })

  it('stays at half speed while any of two overlapping windows holds', () => {
    const overlapping = [{ from: 1000, to: 3000 }, { from: 2000, to: 2500 }]
    expect(driftRate(overlapping, 2600)).toBe(0.5)
    expect(driftRate(overlapping, 3000)).toBe(1)
  })

  it('is 1 without windows', () => {
    expect(driftRate([], 1500)).toBe(1)
  })
})

describe('nextDriftEdge', () => {
  const windows = [{ from: 1000, to: 2000 }, { from: 5000, to: 6000 }]

  it('names the next start or end after now, and null after the last', () => {
    expect(nextDriftEdge(windows, 0)).toBe(1000)
    expect(nextDriftEdge(windows, 1000)).toBe(2000)
    expect(nextDriftEdge(windows, 2500)).toBe(5000)
    expect(nextDriftEdge(windows, 5500)).toBe(6000)
    expect(nextDriftEdge(windows, 6000)).toBeNull()
    expect(nextDriftEdge([], 0)).toBeNull()
  })
})
