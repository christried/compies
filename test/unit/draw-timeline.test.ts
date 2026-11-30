import { describe, expect, it } from 'vitest'
import { SPIN_MAX_MS, SPIN_MIN_MS, clipEnded, clipLengthOf, clipRunning, clipStartAt, clipStarted, clipWindow, drawGameKnown, drawInstants, isDue, settleAt, spinCommitAt, stopReached, stopsAtCommit, vetoEndAfterSkip, vetoEndCap, vetoesSealed, windowEnded, windowFraction, windowOpen, type DrawInstants } from '../../shared/draw-timeline'

// The Draw's timeline (#414, ADR 0013 amendment 2026-10-31): a Draw's instants and what each decides at `now`. Every comparison
// keeps its edge, pinned here at the four boundary milliseconds (stop - 1, stop, end - 1, end); nothing may move them silently.
// The SQL twins (stoppedDraws, dueDraws) are held to the same table by test/integration/draw-timeline.test.ts.

const C = Date.parse('2090-10-30T10:00:00.000Z')
const ms = (date: Date | null) => date!.getTime()

describe('drawInstants', () => {
  // #520: a spin lasts what its caller draws, 6 to 10 s; the writer adds it to the start and does not clamp it.
  // #959: a spin's Clip starts 1.5 s after the stop, and its window ends 30 s after the Clip's end, so 1.5 s later than the stop plus the clip and 30 s.
  it.each([SPIN_MIN_MS, 8500, SPIN_MAX_MS])('a spin of %i ms stops that long after its start, the window ends 1.5 s plus the clip length plus 30 s after the stop', (spinLengthMs) => {
    const instants = drawInstants({ kind: 'spin', spinLengthMs, commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 30 })
    expect(ms(instants.spinStartAt)).toBe(C + 1500)
    expect(ms(instants.stopAt)).toBe(C + 1500 + spinLengthMs)
    expect(ms(instants.vetoEndsAt)).toBe(C + 1500 + spinLengthMs + 1500 + 60_000)
    expect(spinCommitAt({ spinStartAt: instants.spinStartAt! })).toBe(C)
  })

  it('a set draw stops at the commit and has no spin start', () => {
    const instants = drawInstants({ kind: 'set', commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 30 })
    expect(instants.spinStartAt).toBeNull()
    expect(ms(instants.stopAt)).toBe(C)
  })

  // The type refuses a spin without its length and a set with one (#605). Nothing runs: `pnpm typecheck` reads these calls.
  it('refuses a spin without its length and a set with one, at compile time', () => {
    const refused = (): void => {
      // @ts-expect-error a spin needs its length
      drawInstants({ kind: 'spin', commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 30 })
      // @ts-expect-error a set has no length
      drawInstants({ kind: 'set', spinLengthMs: SPIN_MIN_MS, commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 30 })
    }
    expect(refused).toBeTypeOf('function')
  })

  it('a spin with a window: starts a lead after the commit, stops 6 s later, the window ends 30 s after the Clip, which starts 1.5 s after the stop', () => {
    const instants = drawInstants({ kind: 'spin', spinLengthMs: SPIN_MIN_MS, commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 30 })
    expect(ms(instants.spinStartAt)).toBe(C + 1500)
    expect(ms(instants.stopAt)).toBe(C + 7500)
    expect(ms(instants.vetoEndsAt)).toBe(C + 9000 + 60_000)
  })

  it('a spin without a window has no end, whatever the clip length', () => {
    for (const clipLength of [null, 10, 30, 120]) {
      const instants = drawInstants({ kind: 'spin', spinLengthMs: SPIN_MIN_MS, commitAt: C, windowOpens: false, vetoSeconds: 30, clipLength })
      expect(ms(instants.spinStartAt)).toBe(C + 1500)
      expect(ms(instants.stopAt)).toBe(C + 7500)
      expect(instants.vetoEndsAt).toBeNull()
    }
  })

  it('a set draw with a window stops at the commit and has no spin start', () => {
    const instants = drawInstants({ kind: 'set', commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 30 })
    expect(instants.spinStartAt).toBeNull()
    expect(ms(instants.stopAt)).toBe(C)
    expect(ms(instants.vetoEndsAt)).toBe(C + 60_000)
  })

  // A pick (Loser's Pick, #665) is timed like a set: its game is known at the commit, so nothing spins and nothing waits.
  it('a pick stops at the commit as a set does, with the same window, and its Clip starts at the stop', () => {
    const pick = drawInstants({ kind: 'pick', commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 30 })
    expect(pick).toEqual(drawInstants({ kind: 'set', commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 30 }))
    expect(ms(pick.stopAt)).toBe(C)
    expect(ms(pick.vetoEndsAt)).toBe(C + 60_000)
    expect(drawInstants({ kind: 'pick', commitAt: C, windowOpens: false, vetoSeconds: 30, clipLength: 30 }).vetoEndsAt).toBeNull()
    expect(clipStartAt({ kind: 'pick', stopAt: C })).toBe(C)
    expect(clipStartAt({ kind: 'set', stopAt: C })).toBe(C)
    expect(clipStartAt({ kind: 'spin', stopAt: C })).toBe(C + 1500)
  })

  it('only a spin does not stop at its commit', () => {
    expect(stopsAtCommit('spin')).toBe(false)
    expect(stopsAtCommit('set')).toBe(true)
    expect(stopsAtCommit('pick')).toBe(true)
  })

  it('a set draw without a window has no end, whatever the clip length', () => {
    for (const clipLength of [null, 10, 30, 120]) {
      const instants = drawInstants({ kind: 'set', commitAt: C, windowOpens: false, vetoSeconds: 30, clipLength })
      expect(instants.spinStartAt).toBeNull()
      expect(ms(instants.stopAt)).toBe(C)
      expect(instants.vetoEndsAt).toBeNull()
    }
  })

  it('takes the commit as a number, a Date or an ISO string', () => {
    const expected = drawInstants({ kind: 'spin', spinLengthMs: SPIN_MIN_MS, commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 30 })
    expect(drawInstants({ kind: 'spin', spinLengthMs: SPIN_MIN_MS, commitAt: new Date(C), windowOpens: true, vetoSeconds: 30, clipLength: 30 })).toEqual(expected)
    expect(drawInstants({ kind: 'spin', spinLengthMs: SPIN_MIN_MS, commitAt: new Date(C).toISOString(), windowOpens: true, vetoSeconds: 30, clipLength: 30 })).toEqual(expected)
  })

  // #505: the Veto window lasts the drawn game's clip length plus 30 s, 30 s for a game without a video. #959: a spin's window opens at the
  // stop and lasts 1.5 s longer, since its Clip starts 1.5 s after the stop; a set draw's is unchanged.
  it.each([
    { clipLength: 10, window: 40_000 },
    { clipLength: 30, window: 60_000 },
    { clipLength: 120, window: 150_000 },
    { clipLength: null, window: 30_000 },
  ])('a window for a clip of $clipLength s lasts $window ms after a set draw\'s stop and 1.5 s more after a spin\'s', ({ clipLength, window }) => {
    const set = drawInstants({ kind: 'set', commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength })
    expect(ms(set.vetoEndsAt) - ms(set.stopAt)).toBe(window)
    expect(ms(set.vetoEndsAt)).toBe(C + window)
    const spin = drawInstants({ kind: 'spin', spinLengthMs: SPIN_MIN_MS, commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength })
    expect(ms(spin.vetoEndsAt) - ms(spin.stopAt)).toBe(1500 + window)
    expect(ms(spin.vetoEndsAt)).toBe(C + 7500 + 1500 + window)
  })
})

const KINDS = ['spin', 'set'] as const
// A window of 40 s (10 s clip), one minute (30 s clip), 150 s (the longest clip) and 30 s (no video): every edge holds for each.
const CLIPS = [{ clipLength: 10, windowMs: 40_000 }, { clipLength: 30, windowMs: 60_000 }, { clipLength: 120, windowMs: 150_000 }, { clipLength: null, windowMs: 30_000 }]
// A spin at both ends of its range (#520): the edges hold for the longest too, since the stop moves with the length. A set has no
// length (#605), so its title says what it is.
const SHAPES = [{ kind: 'spin', spinLengthMs: SPIN_MIN_MS, title: `a spin draw of ${SPIN_MIN_MS} ms` }, { kind: 'spin', spinLengthMs: SPIN_MAX_MS, title: `a spin draw of ${SPIN_MAX_MS} ms` }, { kind: 'set', title: 'a set draw' }] as const
const CASES = SHAPES.flatMap(shape => CLIPS.map(clip => ({ ...shape, ...clip })))

describe.each(CASES)('$title with a Veto window and a clip of $clipLength s', (c) => {
  // A spin's window is 1.5 s longer: its Clip starts 1.5 s after the stop (#959).
  const windowMs = c.windowMs + (c.kind === 'spin' ? 1500 : 0)
  const draw = drawInstants({ ...(c.kind === 'spin' ? { kind: c.kind, spinLengthMs: c.spinLengthMs } : { kind: c.kind }), commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: c.clipLength })
  const S = ms(draw.stopAt)
  const E = ms(draw.vetoEndsAt)
  const probes = [S - 1, S, E - 1, E]
  const row = { stopAt: draw.stopAt, vetoEndsAt: draw.vetoEndsAt }
  const at = (fn: (now: number) => unknown) => probes.map(now => fn(now))

  it('is known to a non-Host from the stop on, stop inclusive', () => {
    expect(at(now => drawGameKnown({ isHost: false, draw: row, now }))).toEqual([false, true, true, true])
  })

  it('has its stop reached from the stop on, stop inclusive: the client\'s spelling of the edge a non-Host knows the game at', () => {
    expect(at(now => stopReached(row, now))).toEqual([false, true, true, true])
    expect(at(now => stopReached(row, now))).toEqual(at(now => drawGameKnown({ isHost: false, draw: row, now })))
  })

  it('is known to the Host always', () => {
    expect(at(now => drawGameKnown({ isHost: true, draw: row, now }))).toEqual([true, true, true, true])
  })

  it('has its window open from the stop (inclusive) to the end (exclusive)', () => {
    expect(at(now => windowOpen(row, now))).toEqual([false, true, true, false])
  })

  it('has its window ended from the end on, never before the stop', () => {
    expect(at(now => windowEnded(row, now))).toEqual([false, false, false, true])
  })

  it('keeps the Vetoes sealed until the end, end exclusive', () => {
    expect(at(now => vetoesSealed(row, now))).toEqual([true, true, true, false])
  })

  it('is due at the end, inclusive, when it has no outcome', () => {
    expect(at(now => isDue({ ...row, outcome: null }, now))).toEqual([false, false, false, true])
  })

  it('is never due once it has an outcome', () => {
    expect(at(now => isDue({ ...row, outcome: 'set' }, now))).toEqual([false, false, false, false])
  })

  it('settles at the end of the window', () => {
    expect(settleAt(row).getTime()).toBe(E)
  })

  it('has a bar that is full at the stop and empty at the end', () => {
    expect(at(now => windowFraction(row, now))).toEqual([1, 1, 1 / windowMs, 0])
  })
})

describe.each(KINDS)('a %s draw without a Veto window', (kind) => {
  const draw = drawInstants({ ...(kind === 'spin' ? { kind, spinLengthMs: SPIN_MIN_MS } : { kind }), commitAt: C, windowOpens: false, vetoSeconds: 30, clipLength: null })
  const S = ms(draw.stopAt)
  const probes = [S - 1, S, S + 1]
  const row = { stopAt: draw.stopAt, vetoEndsAt: null }
  const at = (fn: (now: number) => unknown) => probes.map(now => fn(now))

  it('is known to a non-Host from the stop on', () => {
    expect(at(now => drawGameKnown({ isHost: false, draw: row, now }))).toEqual([false, true, true])
  })

  it('has no window to open, end or seal', () => {
    expect(at(now => windowOpen(row, now))).toEqual([false, false, false])
    expect(at(now => windowEnded(row, now))).toEqual([false, false, false])
    expect(at(now => vetoesSealed(row, now))).toEqual([false, false, false])
  })

  it('is due from the stop on, inclusive', () => {
    expect(at(now => isDue({ ...row, outcome: null }, now))).toEqual([false, true, true])
    expect(at(now => isDue({ ...row, outcome: 'set' }, now))).toEqual([false, false, false])
  })

  it('settles at the stop', () => {
    expect(settleAt(row).getTime()).toBe(S)
  })

  it('has an empty bar', () => {
    expect(at(now => windowFraction(row, now))).toEqual([0, 0, 0])
  })
})

describe('spinCommitAt', () => {
  it('is the commit a spin was written with: the inverse of drawInstants, for the stage that lifts at the commit (#441)', () => {
    const instants = drawInstants({ kind: 'spin', spinLengthMs: SPIN_MIN_MS, commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 30 })
    expect(spinCommitAt({ spinStartAt: instants.spinStartAt! })).toBe(C)
    expect(spinCommitAt({ spinStartAt: instants.spinStartAt!.toISOString() })).toBe(C)
    expect(spinCommitAt({ spinStartAt: C + 1500 })).toBe(C)
  })
})

describe('windowFraction from the Draw\'s own instants', () => {
  const stop = C + 7500

  it('follows a window longer than 60 s: 0.4 left at 90 s of 150 s', () => {
    expect(windowFraction({ stopAt: stop, vetoEndsAt: stop + 150_000 }, stop + 90_000)).toBeCloseTo(0.4, 10)
  })

  it('is 0 for a zero-length window, not NaN', () => {
    const instants: DrawInstants = { spinStartAt: null, stopAt: new Date(stop), vetoEndsAt: new Date(stop), vetoSeconds: 30 }
    expect(windowFraction(instants, stop)).toBe(0)
    expect(windowFraction(instants, stop - 1)).toBe(0)
  })

  it('takes Dates and ISO strings', () => {
    const draw = { stopAt: new Date(stop).toISOString(), vetoEndsAt: new Date(stop + 60_000) }
    expect(windowFraction(draw, new Date(stop + 30_000))).toBe(0.5)
  })
})

describe('the Clip window', () => {
  const S = C + 7500

  it('of a set draw starts at the stop and ends the clip length later', () => {
    expect(clipWindow({ kind: 'set', stopAt: S, vetoSeconds: 30 }, { youtubeId: 'aaaaaaaaaaa', clipLength: 30 })).toEqual({ startAt: S, endsAt: S + 30_000 })
    expect(clipStartAt({ kind: 'set', stopAt: S })).toBe(S)
  })

  // #959: every device shows the drawn game's name at stop + 0.5 s (the Hidden reveal); the Clip comes a second after that.
  it('of a spin starts 1.5 s after the stop and ends the clip length later', () => {
    expect(clipWindow({ kind: 'spin', stopAt: S, vetoSeconds: 30 }, { youtubeId: 'aaaaaaaaaaa', clipLength: 30 })).toEqual({ startAt: S + 1500, endsAt: S + 31_500 })
    expect(clipWindow({ kind: 'spin', stopAt: S, vetoSeconds: 30 }, { youtubeId: null, clipLength: 120 })).toEqual({ startAt: S + 1500, endsAt: S + 31_500 })
    expect(clipStartAt({ kind: 'spin', stopAt: S })).toBe(S + 1500)
  })

  it('takes the stop as a Date or an ISO string too', () => {
    expect(clipWindow({ kind: 'set', stopAt: new Date(S), vetoSeconds: 30 }, { youtubeId: 'aaaaaaaaaaa', clipLength: 5 })).toEqual({ startAt: S, endsAt: S + 5_000 })
    expect(clipWindow({ kind: 'spin', stopAt: new Date(S).toISOString(), vetoSeconds: 30 }, { youtubeId: 'aaaaaaaaaaa', clipLength: 60 })).toEqual({ startAt: S + 1500, endsAt: S + 61_500 })
  })

  it('runs from the start (inclusive) to the end (exclusive)', () => {
    const clip = clipWindow({ kind: 'set', stopAt: S, vetoSeconds: 30 }, { youtubeId: 'aaaaaaaaaaa', clipLength: 30 })
    const E = S + 30_000
    expect([S - 1, S, E - 1, E].map(now => clipRunning(clip, now))).toEqual([false, true, true, false])
  })

  it('of a spin does not run between the stop and its start', () => {
    const clip = clipWindow({ kind: 'spin', stopAt: S, vetoSeconds: 30 }, { youtubeId: 'aaaaaaaaaaa', clipLength: 30 })
    expect([S, S + 1499, S + 1500].map(now => clipRunning(clip, now))).toEqual([false, false, true])
    expect([S, S + 1499, S + 1500].map(now => clipEnded(clip, now))).toEqual([false, false, false])
  })

  it('has started from its start on, start inclusive, and stays started after its end (the wheel\'s result card, #959)', () => {
    const clip = clipWindow({ kind: 'spin', stopAt: S, vetoSeconds: 30 }, { youtubeId: 'aaaaaaaaaaa', clipLength: 30 })
    expect([S, S + 1499, S + 1500, S + 31_500, S + 90_000].map(now => clipStarted(clip, now))).toEqual([false, false, true, true, true])
  })

  it('has ended from its end on, end inclusive', () => {
    const clip = clipWindow({ kind: 'set', stopAt: S, vetoSeconds: 30 }, { youtubeId: 'aaaaaaaaaaa', clipLength: 30 })
    const E = S + 30_000
    expect([S - 1, S, E - 1, E].map(now => clipEnded(clip, now))).toEqual([false, false, false, true])
  })
})

// #505, #546: a game without a video has no Clip, so its Veto window is the 30 s alone and its card shows for its stored length, at most as long as the window.
describe('a game without a video (#546)', () => {
  const rows = [
    { youtubeId: null, clipLength: 10, card: 10_000, window: 30_000 },
    { youtubeId: null, clipLength: 30, card: 30_000, window: 30_000 },
    { youtubeId: null, clipLength: 120, card: 30_000, window: 30_000 },
    { youtubeId: 'aaaaaaaaaaa', clipLength: 10, card: 10_000, window: 40_000 },
    { youtubeId: 'aaaaaaaaaaa', clipLength: 30, card: 30_000, window: 60_000 },
    { youtubeId: 'aaaaaaaaaaa', clipLength: 120, card: 120_000, window: 150_000 },
  ]

  for (const kind of ['spin', 'set'] as const) {
    it.each(rows)(`a ${kind} of $youtubeId / $clipLength s: card $card ms, window $window ms`, ({ youtubeId, clipLength, card, window }) => {
      const game = { youtubeId, clipLength }
      const draw = drawInstants({ ...(kind === 'spin' ? { kind, spinLengthMs: SPIN_MIN_MS } : { kind }), commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: clipLengthOf(game) })
      const clip = clipWindow({ kind, stopAt: draw.stopAt, vetoSeconds: draw.vetoSeconds }, game)
      // #959: a spin's Clip, and with it the window's end, comes 1.5 s after the stop.
      const later = kind === 'spin' ? 1500 : 0
      expect(clip.startAt).toBe(ms(draw.stopAt) + later)
      expect(clip.endsAt - clip.startAt).toBe(card)
      expect(ms(draw.vetoEndsAt) - ms(draw.stopAt)).toBe(later + window)
      expect(ms(draw.vetoEndsAt) - clip.startAt).toBe(window)
    })
  }

  it('has no clip length without a video, the stored one with a video', () => {
    expect(clipLengthOf({ youtubeId: null, clipLength: 120 })).toBeNull()
    expect(clipLengthOf({ youtubeId: 'aaaaaaaaaaa', clipLength: 120 })).toBe(120)
  })
})

// #506: a skip of the Clip ends the window 30 s after it when that is sooner; it never moves the end later.
describe('vetoEndAfterSkip (#506)', () => {
  const windowOf = (clipLength: number | null) => drawInstants({ kind: 'set', commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength })
  const after = (clipLength: number | null, skipAt: number) => {
    const moved = vetoEndAfterSkip(windowOf(clipLength), skipAt)
    return moved === null ? null : ms(moved)
  }

  it('the cap is 30 s after the skip', () => {
    expect(ms(vetoEndCap(C, 30))).toBe(C + 30_000)
    expect(ms(vetoEndCap(new Date(C + 5), 30))).toBe(C + 30_005)
  })

  it('a skip early in a 150 s window ends it 30 s later', () => {
    expect(after(120, C + 10_000)).toBe(C + 40_000)
    expect(after(120, C)).toBe(C + 30_000)
  })

  it('moves the end while more than 30 s are left, and not from exactly 30 s on', () => {
    expect(after(120, C + 119_999)).toBe(C + 149_999)
    expect(after(120, C + 120_000)).toBeNull()
    expect(after(120, C + 120_001)).toBeNull()
    expect(after(120, C + 130_000)).toBeNull()
  })

  it('changes nothing at the end of the window or after it', () => {
    for (const skipAt of [C + 149_999, C + 150_000, C + 200_000]) expect(after(120, skipAt)).toBeNull()
  })

  it('works for the other clip lengths', () => {
    expect(after(30, C + 10_000)).toBe(C + 40_000)
    expect(after(10, C + 9_999)).toBe(C + 39_999)
  })

  it('never shortens the 30 s window of a game without a video', () => {
    for (const skipAt of [C, C + 1, C + 29_999]) expect(after(null, skipAt)).toBeNull()
  })

  it('has nothing to move for a draw without a window', () => {
    expect(vetoEndAfterSkip({ vetoEndsAt: null, vetoSeconds: null }, C)).toBeNull()
  })

  it('works for a spin, from its stop', () => {
    const spin = drawInstants({ kind: 'spin', spinLengthMs: SPIN_MIN_MS, commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength: 120 })
    const stop = ms(spin.stopAt)
    expect(stop).toBe(C + 7500)
    expect(ms(vetoEndAfterSkip(spin, stop + 10_000))).toBe(stop + 40_000)
  })

  it('takes the skip and the end as a number, a Date or an ISO string', () => {
    const end = C + 150_000
    for (const vetoEndsAt of [end, new Date(end), new Date(end).toISOString()]) {
      for (const skipAt of [C + 10_000, new Date(C + 10_000), new Date(C + 10_000).toISOString()]) {
        expect(ms(vetoEndAfterSkip({ vetoEndsAt, vetoSeconds: 30 }, skipAt))).toBe(C + 40_000)
      }
    }
  })

  it.each(CASES)('never moves the end later, in a $kind draw with a clip of $clipLength s', ({ kind, clipLength }) => {
    const draw = drawInstants({ ...(kind === 'spin' ? { kind, spinLengthMs: SPIN_MIN_MS } : { kind }), commitAt: C, windowOpens: true, vetoSeconds: 30, clipLength })
    const stop = ms(draw.stopAt)
    const end = ms(draw.vetoEndsAt)
    const skips = [stop, stop + 1, end - 30_001, end - 30_000, end - 29_999, end - 1, end, end + 1]
    for (let s = stop; s <= end + 60_000; s += 1000) skips.push(s)
    for (const skipAt of skips) {
      const moved = vetoEndAfterSkip(draw, skipAt)
      if (moved === null) continue
      expect(ms(moved), `skip at stop + ${skipAt - stop}`).toBe(skipAt + 30_000)
      expect(ms(moved)).toBeGreaterThanOrEqual(stop)
      expect(ms(moved)).toBeLessThan(end)
    }
  })
})

// #1123: the Veto time replaces the fixed 30 s after the Clip's end, after a skip, and as the whole window of a game without a video. The Draw stores the time it was
// written with, so a change of the setting moves no window that runs; a Draw stored without one (before 0.31, or by the previous deployment) counts 30.
describe('the Veto time (#1123)', () => {
  const window = (kind: 'spin' | 'set' | 'pick', clipLength: number | null, vetoSeconds: number) =>
    drawInstants({ ...(kind === 'spin' ? { kind, spinLengthMs: SPIN_MIN_MS } : { kind }), commitAt: C, windowOpens: true, vetoSeconds, clipLength })

  describe.each([30, 90, 15])('of %i s', (vetoSeconds) => {
    it('ends the window that long after the Clip\'s end, for a spin, a set game and a pick', () => {
      expect(ms(window('set', 30, vetoSeconds).vetoEndsAt)).toBe(C + 30_000 + vetoSeconds * 1000)
      expect(ms(window('pick', 30, vetoSeconds).vetoEndsAt)).toBe(C + 30_000 + vetoSeconds * 1000)
      expect(ms(window('spin', 30, vetoSeconds).vetoEndsAt)).toBe(C + 7500 + 1500 + 30_000 + vetoSeconds * 1000)
    })

    it('is the whole window of a game without a video, and that game\'s card never outlasts it', () => {
      const game = { youtubeId: null, clipLength: 120 }
      const draw = window('set', clipLengthOf(game), vetoSeconds)
      expect(ms(draw.vetoEndsAt)).toBe(C + vetoSeconds * 1000)
      const card = clipWindow({ kind: 'set', stopAt: draw.stopAt, vetoSeconds: draw.vetoSeconds }, game)
      expect(card.endsAt).toBe(Math.min(card.startAt + 120_000, ms(draw.vetoEndsAt)))
      expect(clipWindow({ kind: 'set', stopAt: C, vetoSeconds }, { youtubeId: null, clipLength: 10 }).endsAt).toBe(C + Math.min(10, vetoSeconds) * 1000)
    })

    it('ends the window that long after a skip, when that is sooner', () => {
      const draw = window('set', 120, vetoSeconds)
      const end = C + 120_000 + vetoSeconds * 1000
      expect(ms(draw.vetoEndsAt)).toBe(end)
      expect(ms(vetoEndCap(C + 10_000, vetoSeconds))).toBe(C + 10_000 + vetoSeconds * 1000)
      expect(ms(vetoEndAfterSkip(draw, C + 10_000))).toBe(C + 10_000 + vetoSeconds * 1000)
      expect(ms(vetoEndAfterSkip(draw, end - vetoSeconds * 1000 - 1))).toBe(end - 1)
      expect(vetoEndAfterSkip(draw, end - vetoSeconds * 1000)).toBeNull()
    })

    it('is stored on a Draw with a window, and none on a Draw without one', () => {
      expect(window('set', 30, vetoSeconds).vetoSeconds).toBe(vetoSeconds)
      expect(window('spin', null, vetoSeconds).vetoSeconds).toBe(vetoSeconds)
      expect(drawInstants({ kind: 'set', commitAt: C, windowOpens: false, vetoSeconds, clipLength: 30 }).vetoSeconds).toBeNull()
    })
  })

  it('of the window itself decides a skip, not the Event\'s time of now: a window of 90 s keeps its 90 s', () => {
    const draw = window('set', 120, 90)
    expect(ms(vetoEndAfterSkip(draw, C + 10_000))).toBe(C + 100_000)
  })

  it('is 30 s for a Draw stored without one: before 0.31 and what the previous deployment writes', () => {
    expect(ms(vetoEndAfterSkip({ vetoEndsAt: C + 150_000, vetoSeconds: null }, C + 10_000))).toBe(C + 40_000)
    expect(clipWindow({ kind: 'set', stopAt: C, vetoSeconds: null }, { youtubeId: null, clipLength: 120 }).endsAt).toBe(C + 30_000)
  })

  // Decision 9 of #1066: no window opens (Pick & Ban, or no Party has a Veto left), so there is no Veto time, and the card keeps its 30 s.
  it('leaves a card without a video in a Draw with no window at 30 s', () => {
    const draw = drawInstants({ kind: 'set', commitAt: C, windowOpens: false, vetoSeconds: 90, clipLength: null })
    expect(clipWindow({ kind: 'set', stopAt: draw.stopAt, vetoSeconds: draw.vetoSeconds }, { youtubeId: null, clipLength: 120 }).endsAt).toBe(C + 30_000)
  })
})
