import { describe, expect, it } from 'vitest'
import { CUE_GROUPS, cueFilesOf, tourStepCue } from '../../app/utils/sound/sound-cues'
import { DEMO_TOUR, HOST_TOUR, MEMBER_TOUR, type TourStep } from '../../shared/tour'

// The Tour's voice (#747, spec #718): which step sounds which cue, and which group of files the Tour's rule reaches. The Tour's own start rule is
// `tourMayStart` (shared/tour.ts); `groupInputOf` asks it with `tourStartInputOf`, so no copy of its conditions is tested here.

describe('tourStepCue', () => {
  const step = (id: string) => [...MEMBER_TOUR, ...HOST_TOUR].find(each => each.id === id)!

  it('gives the greeting its chirp and the end its cheer', () => {
    expect(tourStepCue(step('greeting'))).toBe('cb-hi')
    expect(tourStepCue(step('end'))).toBe('cb-yay')
  })

  it('keeps every other step of the Member\'s Tour silent', () => {
    const others = MEMBER_TOUR.filter(each => each.id !== 'greeting' && each.id !== 'end')

    expect(others.length).toBeGreaterThan(0)
    for (const each of others) expect(tourStepCue(each), each.id).toBeNull()
  })

  it('gives the Host tour\'s greeting and end the same chirp and cheer, and keeps its other steps silent (#462)', () => {
    expect(tourStepCue(step('hostGreeting'))).toBe('cb-hi')
    expect(tourStepCue(step('hostEnd'))).toBe('cb-yay')
    const others = HOST_TOUR.filter(each => each.id !== 'hostGreeting' && each.id !== 'hostEnd')

    expect(others.length).toBeGreaterThan(0)
    for (const each of others) expect(tourStepCue(each), each.id).toBeNull()
  })

  it('gives the demo chapter\'s hello and end the chirp and cheer by their faces alone, and keeps its other steps silent (#1097)', () => {
    expect(DEMO_TOUR.map(each => tourStepCue(each))).toEqual(['cb-hi', ...DEMO_TOUR.slice(1, -1).map(() => null), 'cb-yay'])
  })

  it('reads the cue off the step\'s face, so a new Tour\'s list sounds without naming its ids here (review 0.35)', () => {
    const steps: TourStep[] = [{ id: 'anyGreeting', target: null }, { id: 'anyThing', target: 'thing' }, { id: 'anyEnd', target: null, face: 'cheers' }]

    expect(steps.map(each => tourStepCue(each))).toEqual(['cb-hi', null, 'cb-yay'])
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
