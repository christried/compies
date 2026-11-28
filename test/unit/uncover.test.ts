import { describe, expect, it } from 'vitest'
import { uncoverRejection, type UncoverInput } from '../../shared/uncover'

// The uncover rule of a Hidden wheel (#957, #1028; spec #1029 § The uncover after the Finish): in a running Event once every Round up to the
// Game count has its Result while the Session runs; in a finished Event at any time, while a game was on the wheel at the Finish.

const RUNNING: UncoverInput = { isHost: true, phase: 'running', running: true, hiddenWheel: true, uncovered: false, complete: true, onWheelAtFinish: 0 }
const FINISHED: UncoverInput = { isHost: true, phase: 'finished', running: false, hiddenWheel: true, uncovered: false, complete: true, onWheelAtFinish: 2 }

describe('the uncover in a finished Event (#1028)', () => {
  it('passes for the Host of a Hidden wheel not yet uncovered with a game left on the wheel', () => {
    expect(uncoverRejection(FINISHED)).toBeNull()
    expect(uncoverRejection({ ...FINISHED, onWheelAtFinish: 1 })).toBeNull()
  })

  it('passes for an Event finished before the Game count: no Running Session and no complete Game count asked', () => {
    expect(uncoverRejection({ ...FINISHED, complete: false, running: false })).toBeNull()
  })

  it('refuses an uncovered wheel, a visible wheel or Host pick, and an empty wheel', () => {
    expect(uncoverRejection({ ...FINISHED, uncovered: true })).toBe('wheel_uncovered')
    // Host pick and a visible wheel both reach the rule as no Hidden wheel setting.
    expect(uncoverRejection({ ...FINISHED, hiddenWheel: false })).toBe('wheel_not_hidden')
    expect(uncoverRejection({ ...FINISHED, onWheelAtFinish: 0 })).toBe('wheel_empty')
  })

  it('refuses everyone but the Host first', () => {
    expect(uncoverRejection({ ...FINISHED, isHost: false })).toBe('not_host')
    expect(uncoverRejection({ ...FINISHED, isHost: false, hiddenWheel: false, onWheelAtFinish: 0 })).toBe('not_host')
  })
})

describe('the uncover in a running Event stays as it was (#957)', () => {
  it('passes with a Running Session once every Round up to the Game count has its Result, whatever is left on the wheel', () => {
    expect(uncoverRejection(RUNNING)).toBeNull()
  })

  it('refuses in its order', () => {
    expect(uncoverRejection({ ...RUNNING, isHost: false })).toBe('not_host')
    expect(uncoverRejection({ ...RUNNING, running: false })).toBe('no_running_session')
    expect(uncoverRejection({ ...RUNNING, hiddenWheel: false })).toBe('wheel_not_hidden')
    expect(uncoverRejection({ ...RUNNING, uncovered: true })).toBe('wheel_uncovered')
    expect(uncoverRejection({ ...RUNNING, complete: false })).toBe('results_missing')
  })

  it('refuses the Phases before the Event runs', () => {
    for (const phase of ['draft', 'poll', 'date_set'] as const) expect(uncoverRejection({ ...RUNNING, phase })).toBe('wrong_phase')
  })
})
