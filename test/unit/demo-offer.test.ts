import { describe, expect, it } from 'vitest'
import { demoEndSeen, demoOffered } from '../../app/utils/tour/demo-offer'
import { DEMO_TOUR_VERSION, HOST_TOUR_VERSION, TOUR_VERSION } from '../../shared/tour'

// Whether a viewer is offered the demo (#1098, spec #1095 § The offer; decision 7): the chapter is not seen, the first chapter is done or skipped,
// and never in the visit that showed the first chapter. Where the card sits (Members only, a Session with a Date, none running) is the Stage module's.
describe('demoOffered', () => {
  const fresh = { seen: { member: TOUR_VERSION, host: HOST_TOUR_VERSION, demo: 0 }, firstChapterThisVisit: false }

  it('offers it to a viewer who has seen the first chapter and not the demo', () => {
    expect(demoOffered(fresh)).toBe(true)
  })

  it('does not offer it once the demo is seen: finished, left or dismissed', () => {
    expect(demoOffered({ ...fresh, seen: { ...fresh.seen, demo: DEMO_TOUR_VERSION } })).toBe(false)
  })

  it('waits for the first chapter, and never comes in the visit that showed it', () => {
    expect(demoOffered({ ...fresh, seen: { ...fresh.seen, member: 0 } })).toBe(false)
    expect(demoOffered({ ...fresh, firstChapterThisVisit: true })).toBe(false)
  })

  it('reads only the Members\' Tour of the first chapter: the Host tour does not matter', () => {
    expect(demoOffered({ ...fresh, seen: { ...fresh.seen, host: 0 } })).toBe(true)
  })

  it('offers nothing when nobody is signed in', () => {
    expect(demoOffered({ ...fresh, seen: null })).toBe(false)
  })
})

// How the demo ended (#1097's `ended`) and whether that stores it as seen (decision 3): finishing and leaving are the User's choice, a real Session
// that starts on the Event is not.
describe('demoEndSeen', () => {
  it.each(['finished', 'left'] as const)('stores the demo as seen when it was %s', (how) => {
    expect(demoEndSeen(how)).toBe(true)
  })

  it('keeps the offer when a real Session interrupted it', () => {
    expect(demoEndSeen('interrupted')).toBe(false)
  })
})
