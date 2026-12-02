import { describe, expect, it } from 'vitest'
import type { Phase } from '../../shared/phase'
import { DEMO_STATES, DEMO_TEAM, DEMO_TOUR, DEMO_TOUR_VERSION, HOST_TOUR, HOST_TOUR_VERSION, MEMBER_TOUR, parseTourKind, parseTourRole, parseTourVersion, TOUR_CALM_MS, TOUR_SEEN_FIELDS, TOUR_VERSION, TOURS, tourActDone, tourMayGoOn, tourMayStart, tourFace, tourMove, tourRun, tourSkip, tourStartInputOf, tourThing, type TourActFacts, type TourPage, type TourStartInput, type TourStep } from '../../shared/tour'

// The Tour's pure rules (#647, ADR 0017): which steps a run holds for the page it opens on, when it may start, and how a step moves.

const page: TourPage = { phase: 'poll', role: 'member', present: new Set<string>(), wide: true, teamChoiceOpen: false }
const withBoard: TourPage = { ...page, present: new Set(['board']) }
const ids = (run: readonly TourStep[]) => run.map(step => step.id)
const EVERYTHING = new Set(['head', 'poll', 'poll-card', 'board', 'how', 'panel', 'tab-activity', 'sound'])

describe('tourRun', () => {
  it('gives no run at all when nothing it points at is on the page: greeting and end alone are not a Tour (#648)', () => {
    expect(tourRun(MEMBER_TOUR, page)).toEqual([])
  })

  it('gives the Member\'s tour greeting, head and end when only the head is on the page (#460)', () => {
    expect(ids(tourRun(MEMBER_TOUR, { ...page, present: new Set(['head']) }))).toEqual(['greeting', 'head', 'end'])
  })

  it('gives a Member\'s full run in the poll Phase: greeting, head, poll, board, how, activity, sound, end (#648)', () => {
    expect(ids(tourRun(MEMBER_TOUR, { ...page, present: EVERYTHING }))).toEqual(['greeting', 'head', 'poll', 'board', 'how', 'activity', 'sound', 'end'])
  })

  it.each([
    ['poll', 'poll'],
    ['board', 'board'],
    ['how', 'how'],
    ['activity', 'panel'],
    ['sound', 'sound'],
  ])('leaves the %s step out when its thing (%s) is not on the page, and keeps it when it is', (id, thing) => {
    const without = new Set([...EVERYTHING].filter(value => value !== thing))

    expect(ids(tourRun(MEMBER_TOUR, { ...page, present: without }))).not.toContain(id)
    expect(ids(tourRun(MEMBER_TOUR, { ...page, present: EVERYTHING }))).toContain(id)
  })

  it('has the phone\'s tabs step in place of the panel\'s, never both (#648)', () => {
    expect(ids(tourRun(MEMBER_TOUR, { ...page, present: EVERYTHING, wide: true }))).toContain('activity')
    expect(ids(tourRun(MEMBER_TOUR, { ...page, present: EVERYTHING, wide: true }))).not.toContain('tabs')
    expect(ids(tourRun(MEMBER_TOUR, { ...page, present: EVERYTHING, wide: false }))).toContain('tabs')
    expect(ids(tourRun(MEMBER_TOUR, { ...page, present: EVERYTHING, wide: false }))).not.toContain('activity')
  })

  it.each([
    ['poll', false, 'board'],
    ['date_set', true, 'boardOpen'],
    ['running', false, 'boardLocked'],
  ] as const)('has exactly one Game board step in the %s Phase (team choice open: %s): %s', (phase, teamChoiceOpen, expected) => {
    const run = ids(tourRun(MEMBER_TOUR, { ...page, phase, teamChoiceOpen, present: EVERYTHING }))

    expect(run.filter(id => id.startsWith('board'))).toEqual([expected])
  })

  it('has the face each step shows: hello, points at a thing, cheers at the end (#460)', () => {
    const faces = Object.fromEntries(MEMBER_TOUR.map(step => [step.id, tourFace(step)]))

    expect(faces).toEqual({
      greeting: 'hello',
      head: 'points',
      poll: 'points',
      board: 'points',
      boardOpen: 'points',
      boardLocked: 'points',
      how: 'points',
      activity: 'points',
      tabs: 'points',
      sound: 'points',
      end: 'cheers',
    })
  })

  it('has the side panel\'s tab on the activity step alone, and a run keeps it (#766)', () => {
    expect(MEMBER_TOUR.filter(step => step.panelTab !== undefined).map(step => [step.id, step.panelTab])).toEqual([['activity', 'activity']])
    expect(tourRun(MEMBER_TOUR, { ...page, present: EVERYTHING }).find(step => step.id === 'activity')?.panelTab).toBe('activity')
  })

  it('points a step at its narrow child below the narrow width and at the thing otherwise (#648)', () => {
    const poll = MEMBER_TOUR.find(step => step.id === 'poll')!
    const board = MEMBER_TOUR.find(step => step.id === 'board')!

    expect(tourThing(poll, true)).toBe('poll-card')
    expect(tourThing(poll, false)).toBe('poll')
    expect(tourThing(board, true)).toBe('board')
    expect(tourThing(board, false)).toBe('board')
    expect(tourThing(MEMBER_TOUR[0]!, true)).toBeNull()
  })

  it('lets a step choose its face and defaults to pointing when it has a target, else hello', () => {
    expect(tourFace({ id: 'a', target: 'board' })).toBe('points')
    expect(tourFace({ id: 'b', target: null })).toBe('hello')
    expect(tourFace({ id: 'c', target: null, face: 'cheers' })).toBe('cheers')
    expect(tourFace({ id: 'd', target: 'board', face: 'hello' })).toBe('hello')
  })

  const steps: TourStep[] = [
    { id: 'a', target: null },
    { id: 'b', target: 'board' },
    { id: 'c', target: null },
  ]

  it('drops a step whose target is not on the page and keeps it when it is', () => {
    const more: TourStep[] = [...steps.slice(0, 2), { id: 'd', target: 'sound' }, steps[2]!]

    expect(ids(tourRun(more, { ...page, present: new Set(['sound']) }))).toEqual(['a', 'd', 'c'])
    expect(ids(tourRun(more, { ...page, present: new Set(['board', 'sound']) }))).toEqual(['a', 'b', 'd', 'c'])
  })

  it('gives no run for a list of greeting and end only (#648)', () => {
    expect(tourRun([steps[0]!, steps[2]!], page)).toEqual([])
  })

  it('drops a step whose own rule says no and hands it the page', () => {
    const seen: TourPage[] = []
    const run = tourRun([
      {
        id: 'a',
        target: 'board',
        applies: (given) => {
          seen.push(given)
          return false
        },
      },
      { id: 'b', target: 'board', applies: () => true },
    ], withBoard)

    expect(run.map(step => step.id)).toEqual(['b'])
    expect(seen).toEqual([withBoard])
  })

  it('keeps the order of the list', () => {
    const present = new Set(['x', 'y'])
    const run = tourRun([{ id: '3', target: 'y' }, { id: '1', target: null }, { id: '2', target: 'x' }], { ...page, present })

    expect(run.map(step => step.id)).toEqual(['3', '1', '2'])
  })

  it('runs another list the same way, which is how the Host tour works', () => {
    expect(tourRun([{ id: 'host-one', target: 'board' }], withBoard).map(step => step.id)).toEqual(['host-one'])
  })

  it('gives an empty run for an empty list', () => {
    expect(tourRun([], page)).toEqual([])
  })
})

describe('tourMayStart', () => {
  const calm: TourStartInput = { storedVersion: 0, role: 'member', setUp: true, phase: 'poll', sessionRunning: false, layerOpen: false, calmFor: TOUR_CALM_MS }

  it('starts for a Member who has not seen it, on a calm page before the finish', () => {
    expect(tourMayStart(calm)).toBe(true)
  })

  it('starts exactly at the calm second, and for a stored version below the current one', () => {
    expect(tourMayStart({ ...calm, calmFor: TOUR_CALM_MS })).toBe(true)
    expect(tourMayStart({ ...calm, storedVersion: TOUR_VERSION - 1 })).toBe(true)
  })

  it('starts for a Member on an Event that is not set up yet, as before the Host tour', () => {
    expect(tourMayStart({ ...calm, setUp: false })).toBe(true)
  })

  it.each([
    ['the stored version is the current one', { storedVersion: TOUR_VERSION }],
    ['the stored version is above the current one', { storedVersion: TOUR_VERSION + 1 }],
    ['nobody is signed in', { storedVersion: null }],
    ['the Event is finished', { phase: 'finished' as const }],
    ['there is no Event', { phase: null }],
    ['a Session runs', { sessionRunning: true }],
    ['a layer is open', { layerOpen: true }],
    ['the page was calm for less than the second', { calmFor: TOUR_CALM_MS - 1 }],
    ['the page was not calm at all', { calmFor: 0 }],
  ])('does not start when %s', (_what, change) => {
    expect(tourMayStart({ ...calm, ...change })).toBe(false)
  })

  it.each(['draft', 'poll', 'date_set', 'running'] as const)('starts in the %s Phase', (phase) => {
    expect(tourMayStart({ ...calm, phase })).toBe(true)
  })

  // The Host tour (#462): the same rule with the role turned around, on an Event that is set up, read against the Host tour's own number and version.
  describe('for the Host tour', () => {
    const host: TourStartInput = { ...calm, role: 'host' }

    it('starts for a Host who has not seen it, on their set-up Event, calm, before the finish', () => {
      expect(tourMayStart(host)).toBe(true)
      expect(tourMayStart({ ...host, storedVersion: HOST_TOUR_VERSION - 1 })).toBe(true)
    })

    it.each([
      ['the Event is not set up yet', { setUp: false }],
      ['the Host has seen this version', { storedVersion: HOST_TOUR_VERSION }],
      ['the stored version is above the current one', { storedVersion: HOST_TOUR_VERSION + 1 }],
      ['nobody is signed in', { storedVersion: null }],
      ['the Event is finished', { phase: 'finished' as const }],
      ['there is no Event', { phase: null }],
      ['a Session runs', { sessionRunning: true }],
      ['a layer is open', { layerOpen: true }],
      ['the page was calm for less than the second', { calmFor: TOUR_CALM_MS - 1 }],
    ])('does not start when %s', (_what, change) => {
      expect(tourMayStart({ ...host, ...change })).toBe(false)
    })

    it.each(['draft', 'poll', 'date_set'] as const)('starts in the %s Phase', (phase) => {
      expect(tourMayStart({ ...host, phase })).toBe(true)
    })
  })
})

// The one mapping from the Event read to the start rule's input (#829): `useTour` and `useCuePlayer` both call it, so the Tour and the files requested for it agree.
describe('tourStartInputOf', () => {
  const read = (over: { isHost?: boolean, phase?: Phase, runningSessionId?: string | null, settings?: object | null } = {}) => ({
    event: { isHost: over.isHost ?? false, phase: over.phase ?? 'poll' },
    runningSessionId: over.runningSessionId ?? null,
    settings: over.settings === undefined ? {} : over.settings,
  })
  const unseen = { member: 0, host: 0 }

  it('reads a Member\'s calm page before the finish as the rule\'s starting input', () => {
    expect(tourStartInputOf(read(), unseen, false, TOUR_CALM_MS)).toEqual({ storedVersion: 0, role: 'member', setUp: true, phase: 'poll', sessionRunning: false, layerOpen: false, calmFor: TOUR_CALM_MS })
    expect(tourMayStart(tourStartInputOf(read(), unseen, false, TOUR_CALM_MS))).toBe(true)
  })

  it('maps the host flag, the phase and a running Session of the read, and passes the page\'s own values on', () => {
    expect(tourStartInputOf(read({ isHost: true }), { member: 1, host: 0 }, true, 40)).toMatchObject({ storedVersion: 0, role: 'host', layerOpen: true, calmFor: 40 })
    expect(tourStartInputOf(read({ phase: 'finished' }), unseen, false, 0).phase).toBe('finished')
    expect(tourStartInputOf(read({ runningSessionId: 's-1' }), unseen, false, 0).sessionRunning).toBe(true)
  })

  it('reads the number of the Tour the role calls for: the Members\' for a Member, the Host tour\'s for the Host (#462)', () => {
    const seen = { member: 7, host: 3 }

    expect(tourStartInputOf(read(), seen, false, 0).storedVersion).toBe(7)
    expect(tourStartInputOf(read({ isHost: true }), seen, false, 0).storedVersion).toBe(3)
  })

  it('reads an Event without settings as not set up (#462)', () => {
    expect(tourStartInputOf(read({ settings: null }), unseen, false, 0).setUp).toBe(false)
    expect(tourStartInputOf(read(), unseen, false, 0).setUp).toBe(true)
  })

  it('starts the Host tour for a Host who has seen the Members\' Tour, and not the other way round (#462)', () => {
    expect(tourMayStart(tourStartInputOf(read({ isHost: true }), { member: TOUR_VERSION, host: 0 }, false, TOUR_CALM_MS))).toBe(true)
    expect(tourMayStart(tourStartInputOf(read(), { member: TOUR_VERSION, host: 0 }, false, TOUR_CALM_MS))).toBe(false)
    expect(tourMayStart(tourStartInputOf(read(), { member: 0, host: HOST_TOUR_VERSION }, false, TOUR_CALM_MS))).toBe(true)
    expect(tourMayStart(tourStartInputOf(read({ isHost: true }), { member: 0, host: HOST_TOUR_VERSION }, false, TOUR_CALM_MS))).toBe(false)
  })

  it.each([[null], [undefined]])('reads no Event (%s) as a Member on no Phase with no Session, and a signed-out User\'s null version as it is', (nothing) => {
    expect(tourStartInputOf(nothing, null, false, TOUR_CALM_MS)).toEqual({ storedVersion: null, role: 'member', setUp: false, phase: null, sessionRunning: false, layerOpen: false, calmFor: TOUR_CALM_MS })
  })
})

// The Host tour's list (#462, spec #1092 § The Host tour): a greeting, the dock's main button (the crown on a phone), „Einladen“, the Sessions, the
// Date poll, „Einstellungen“ through „Mehr“, an end; at most eight steps a run, and every step only points.
describe('the Host tour', () => {
  const hostPage: TourPage = { phase: 'poll', role: 'host', present: new Set<string>(), wide: true, teamChoiceOpen: false }
  const HOST_THINGS = new Set(['dock', 'dock-invite', 'dock-more', 'dock-crown', 'sessions', 'poll', 'poll-card', 'how', 'head', 'board', 'panel', 'tab-activity', 'sound'])

  it('gives a wide window greeting, dock, Einladen, Sessions, Date poll, Einstellungen and end', () => {
    expect(ids(tourRun(HOST_TOUR, { ...hostPage, present: HOST_THINGS }))).toEqual(['hostGreeting', 'hostDock', 'hostInvite', 'hostSessions', 'hostPoll', 'hostSettings', 'hostEnd'])
  })

  it('gives a narrow window the crown in place of the pill, Einladen and „Mehr“', () => {
    expect(ids(tourRun(HOST_TOUR, { ...hostPage, wide: false, present: HOST_THINGS }))).toEqual(['hostGreeting', 'hostCrown', 'hostSessions', 'hostPoll', 'hostEnd'])
  })

  it('leaves the Date poll out once the Date is set, and Einladen when it fell into „Mehr“', () => {
    const present = new Set([...HOST_THINGS].filter(value => !['poll', 'poll-card', 'dock-invite'].includes(value)))

    expect(ids(tourRun(HOST_TOUR, { ...hostPage, phase: 'date_set', present }))).toEqual(['hostGreeting', 'hostDock', 'hostSessions', 'hostSettings', 'hostEnd'])
  })

  it.each([true, false])('holds at most eight steps a run (wide: %s)', (wide) => {
    expect(tourRun(HOST_TOUR, { ...hostPage, wide, present: HOST_THINGS }).length).toBeLessThanOrEqual(8)
  })

  it('points the Date poll at the first card on a narrow window, as the Members\' Tour does', () => {
    const step = HOST_TOUR.find(each => each.id === 'hostPoll')!

    expect(tourThing(step, true)).toBe('poll-card')
    expect(tourThing(step, false)).toBe('poll')
  })

  it('greets with hello, points, and ends with cheers', () => {
    expect(Object.fromEntries(HOST_TOUR.map(step => [step.id, tourFace(step)]))).toEqual({
      hostGreeting: 'hello',
      hostDock: 'points',
      hostCrown: 'points',
      hostInvite: 'points',
      hostSessions: 'points',
      hostPoll: 'points',
      hostSettings: 'points',
      hostEnd: 'cheers',
    })
  })

  it('opens no tab of the side panel', () => {
    expect(HOST_TOUR.filter(step => step.panelTab !== undefined)).toEqual([])
  })

  it('shares no step id with the Members\' Tour: the texts are keyed by id', () => {
    const member = new Set(MEMBER_TOUR.map(step => step.id))

    expect(HOST_TOUR.filter(step => member.has(step.id))).toEqual([])
  })

  it('is the list of the Host\'s kind, beside the Members\'', () => {
    expect(TOURS).toEqual({ member: MEMBER_TOUR, host: HOST_TOUR })
  })
})

describe('parseTourKind', () => {
  it('reads no kind as the Members\' Tour, which an older client sends (brief decision 3)', () => {
    expect(parseTourKind(undefined)).toBe('member')
  })

  it.each(['member', 'host', 'demo'] as const)('takes %s', (kind) => {
    expect(parseTourKind(kind)).toBe(kind)
  })

  it.each([null, '', 'Host', 'admin', 1, true, [], {}])('refuses %j', (raw) => {
    expect(parseTourKind(raw)).toBeNull()
  })
})

describe('parseTourRole', () => {
  it('reads a reset\'s Tour like parseTourKind: none is the Members\' Tour', () => {
    expect(parseTourRole(undefined)).toBe('member')
    expect(parseTourRole('host')).toBe('host')
  })

  it.each(['demo', 'admin', null])('refuses %j: the demo has no reset (#1098)', (raw) => {
    expect(parseTourRole(raw)).toBeNull()
  })
})

describe('TOUR_SEEN_FIELDS', () => {
  it('names the field of the User that holds each Tour\'s number, for the client and the routes alike (#462; the demo, #1098)', () => {
    expect(TOUR_SEEN_FIELDS).toEqual({ member: 'tourSeen', host: 'hostTourSeen', demo: 'demoSeen' })
  })
})

describe('parseTourVersion', () => {
  it('takes a whole number from 1 up to the current version of the kind', () => {
    expect(parseTourVersion(TOUR_VERSION, 'member')).toBe(TOUR_VERSION)
    expect(parseTourVersion(HOST_TOUR_VERSION, 'host')).toBe(HOST_TOUR_VERSION)
    expect(parseTourVersion(DEMO_TOUR_VERSION, 'demo')).toBe(DEMO_TOUR_VERSION)
  })

  it.each(['member', 'host', 'demo'] as const)('refuses what is no version of the %s Tour', (kind) => {
    const current = { member: TOUR_VERSION, host: HOST_TOUR_VERSION, demo: DEMO_TOUR_VERSION }[kind]
    for (const raw of [0, -1, 1.5, '1', null, undefined, current + 1]) expect(parseTourVersion(raw, kind), String(raw)).toBeNull()
  })
})

describe('tourMove', () => {
  it('walks forward and finishes on the last step', () => {
    expect(tourMove(2, 0, 'next')).toEqual({ at: 1 })
    expect(tourMove(2, 1, 'next')).toEqual({ over: 'finished' })
  })

  it('goes back, and stays on the first step', () => {
    expect(tourMove(2, 1, 'back')).toEqual({ at: 0 })
    expect(tourMove(2, 0, 'back')).toEqual({ at: 0 })
  })

  it('skips from any step', () => {
    expect(tourMove(3, 0, 'skip')).toEqual({ over: 'skipped' })
    expect(tourMove(3, 2, 'skip')).toEqual({ over: 'skipped' })
  })

  it('finishes a run of one step on next', () => {
    expect(tourMove(1, 0, 'next')).toEqual({ over: 'finished' })
  })

  it('does not step past the end when an index is already beyond it', () => {
    expect(tourMove(2, 5, 'next')).toEqual({ over: 'finished' })
  })
})

describe('TOUR_VERSION', () => {
  // A changed text is no reworked Tour (spec #1029 § Volume): the step `sound` got a new text in 0.25 (#1032), and nobody sees the Tour again for it.
  it('stays 1', () => {
    expect(TOUR_VERSION).toBe(1)
  })

  it('has the Host tour start at 1 (#462)', () => {
    expect(HOST_TOUR_VERSION).toBe(1)
  })
})

// The second chapter (#1097, spec #1095 § The chapter): a third list, on the demo Event. Each step names the demo's state it needs; the demo moves there.
describe('the demo chapter', () => {
  it('walks one Round in this order: hello, Seat, spin, Clip, Veto, reveal, play, points, end', () => {
    expect(ids(DEMO_TOUR)).toEqual(['demoHello', 'demoSeat', 'demoSpin', 'demoClip', 'demoVeto', 'demoReveal', 'demoPlay', 'demoPoints', 'demoEnd'])
  })

  it('names the demo\'s state each step needs', () => {
    expect(DEMO_TOUR.map(step => [step.id, step.demo])).toEqual([
      ['demoHello', 'teamChoice'],
      ['demoSeat', 'teamChoice'],
      ['demoSpin', 'spin'],
      ['demoClip', 'clip'],
      ['demoVeto', 'veto'],
      ['demoReveal', 'reveal'],
      ['demoPlay', 'play'],
      ['demoPoints', 'result'],
      ['demoEnd', 'result'],
    ])
  })

  it('never goes back in the Round, and passes through every state of the demo', () => {
    const order = DEMO_TOUR.map(step => DEMO_STATES.indexOf(step.demo))

    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect([...new Set(DEMO_TOUR.map(step => step.demo))]).toEqual([...DEMO_STATES])
  })

  it('points at the page\'s things in between and at nothing at its start and end, where Compibert waves and cheers', () => {
    expect(DEMO_TOUR.map(step => step.target)).toEqual([null, 'board', 'wheel', 'clip', 'veto-bar', 'veto-window', 'rounds', 'standings', null])
    expect(tourFace(DEMO_TOUR[0]!)).toBe('hello')
    expect(tourFace(DEMO_TOUR.at(-1)!)).toBe('cheers')
  })

  it('has two acting steps (#691): the Seat before the spin, the Veto in the window', () => {
    const seat = DEMO_TOUR.findIndex(step => step.id === 'demoSeat')
    const veto = DEMO_TOUR.find(step => step.id === 'demoVeto')!

    expect(DEMO_TOUR[seat]!.demo).toBe('teamChoice')
    expect(DEMO_TOUR[seat + 1]!.demo).toBe('spin')
    expect(veto.demo).toBe('veto')
    expect(veto.target).toBe('veto-bar')
    expect(DEMO_TOUR.filter(step => step.act).map(step => [step.id, step.act])).toEqual([['demoSeat', 'seat'], ['demoVeto', 'veto']])
  })

  it('holds every step on any page: its data is fixed, so no step is left out', () => {
    expect(tourRun(DEMO_TOUR, { ...page, present: new Set(DEMO_TOUR.flatMap(step => (step.target ? [step.target] : []))) })).toEqual(DEMO_TOUR)
  })

  it('ends on „Fertig“ at its last step, and on leaving at any step', () => {
    const last = DEMO_TOUR.length - 1

    expect(tourMove(DEMO_TOUR.length, last, 'next')).toEqual({ over: 'finished' })
    expect(tourMove(DEMO_TOUR.length, 3, 'skip')).toEqual({ over: 'skipped' })
  })

  it('shares no id with the other two lists: the texts are keyed by id', () => {
    const all = [...MEMBER_TOUR, ...HOST_TOUR, ...DEMO_TOUR].map(step => step.id)

    expect(new Set(all).size).toBe(all.length)
  })

  it('is no Tour a page starts by itself: neither of the other lists names a demo state', () => {
    expect([...MEMBER_TOUR, ...HOST_TOUR].every(step => step.demo === undefined)).toBe(true)
  })
})

// Steps in which the User acts (#691, spec #1095 § The chapter): only on the demo; what counts as done and what „Überspringen“ does are the Tour's own rules.
describe('acting steps', () => {
  const seatStep = DEMO_TOUR.find(step => step.id === 'demoSeat')!
  const vetoStep = DEMO_TOUR.find(step => step.id === 'demoVeto')!
  const lookStep = DEMO_TOUR.find(step => step.id === 'demoSpin')!
  const start: TourActFacts = { place: { zone: 'stands' }, vetoCast: false }
  const seated: TourActFacts = { place: { zone: 'team', team: DEMO_TEAM }, vetoCast: false }

  it('are none in the first chapter nor in the Host tour: on a real Event the Tour only points (ADR 0017)', () => {
    expect(MEMBER_TOUR.filter(step => step.act !== undefined)).toEqual([])
    expect(HOST_TOUR.filter(step => step.act !== undefined)).toEqual([])
  })

  it('count the Seat as taken when the User sits in the demo\'s team, not on the Stands nor in the other team', () => {
    expect(tourActDone(seatStep, start)).toBe(false)
    expect(tourActDone(seatStep, { ...start, place: { zone: 'team', team: DEMO_TEAM + 1 } })).toBe(false)
    expect(tourActDone(seatStep, seated)).toBe(true)
  })

  it('count the Veto as held when the User\'s Party cast it, and a Seat alone is not a Veto', () => {
    expect(tourActDone(vetoStep, seated)).toBe(false)
    expect(tourActDone(vetoStep, { ...seated, vetoCast: true })).toBe(true)
    expect(tourActDone(seatStep, { ...start, vetoCast: true })).toBe(false)
  })

  it('wait for the action before „Weiter“: a step that only points never waits', () => {
    expect(tourMayGoOn(seatStep, start)).toBe(false)
    expect(tourMayGoOn(seatStep, seated)).toBe(true)
    expect(tourMayGoOn(vetoStep, seated)).toBe(false)
    expect(tourMayGoOn(vetoStep, { ...seated, vetoCast: true })).toBe(true)
    expect(tourMayGoOn(lookStep, start)).toBe(true)
    expect(tourMayGoOn(MEMBER_TOUR[1]!, null)).toBe(true)
  })

  it('make „Überspringen“ do the action for the User, where it ends the Tour on a step that only points', () => {
    expect(tourSkip(seatStep)).toEqual({ act: 'seat' })
    expect(tourSkip(vetoStep)).toEqual({ act: 'veto' })
    expect(tourSkip(lookStep)).toEqual({ over: 'skipped' })
    expect(tourSkip(MEMBER_TOUR[1]!)).toEqual({ over: 'skipped' })
  })
})
