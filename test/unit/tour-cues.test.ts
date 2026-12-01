import { describe, expect, it } from 'vitest'
import { CUE_GROUPS, cueFilesOf, tourStepCue } from '../../app/utils/sound/sound-cues'
import { HOST_TOUR, MEMBER_TOUR } from '../../shared/tour'

// The Tour's voice (#747, spec #718): which step sounds which cue, and which group of files the Tour's rule reaches. The Tour's own start rule is
// `tourMayStart` (shared/tour.ts); `groupInputOf` asks it with `tourStartInputOf`, so no copy of its conditions is tested here.

describe('tourStepCue', () => {
  it('gives the greeting its chirp and the end its cheer', () => {
    expect(tourStepCue('greeting')).toBe('cb-hi')
    expect(tourStepCue('end')).toBe('cb-yay')
  })

  it('keeps every other step of the Member\'s Tour silent', () => {
    const others = MEMBER_TOUR.map(step => step.id).filter(id => id !== 'greeting' && id !== 'end')

    expect(others.length).toBeGreaterThan(0)
    for (const id of others) expect(tourStepCue(id), id).toBeNull()
    expect(tourStepCue('')).toBeNull()
  })

  it('gives the Host tour\'s greeting and end the same chirp and cheer, and keeps its other steps silent (#462)', () => {
    expect(tourStepCue('hostGreeting')).toBe('cb-hi')
    expect(tourStepCue('hostEnd')).toBe('cb-yay')
    const others = HOST_TOUR.map(step => step.id).filter(id => id !== 'hostGreeting' && id !== 'hostEnd')

    expect(others.length).toBeGreaterThan(0)
    for (const id of others) expect(tourStepCue(id), id).toBeNull()
  })
})

// The group's rule is a row of the table in sound-cues.test.ts.
describe('the Tour group', () => {
  it('holds the chirp, and the cheer which the wheel holds too', () => {
    expect(CUE_GROUPS['cb-hi']).toEqual(['tour'])
    expect(CUE_GROUPS['cb-yay']).toEqual(['wheel', 'tour'])
    expect([...cueFilesOf(['tour'])].sort()).toEqual(['cb-hi', 'cb-yay'])
  })

  it('asks for the cheer once, whichever group comes first', () => {
    const both = cueFilesOf(['wheel', 'tour'])

    expect(both.filter(id => id === 'cb-yay')).toHaveLength(1)
    expect(cueFilesOf(['tour', 'wheel'])).toEqual(both)
  })
})
