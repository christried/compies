import { describe, expect, expectTypeOf, it } from 'vitest'
import { eventPageState } from '../../app/utils/event/event-page'
import { stageUnsettled } from '../../app/utils/event/event-stage'
import { DEMO_START, demoActWrite, demoFactsIn, demoInterrupted, demoSpan, demoTimeline, demoView, demoWrite, type DemoFacts, type DemoWriteResult } from '../../app/utils/tour/demo-round'
import { DEMO_STATES, DEMO_TEAM, type DemoState } from '../../shared/tour'
import type { EventView } from '../../shared/event'
import type { RoomMessage } from '../../shared/realtime'

// The demo Event of the Tour's second chapter (#624, spec #1095 § The demo Event): its read in each state at its clock, what its clock does per state,
// the writes it takes without a request, and when the real Event ends it.

const OPENED = Date.parse('2026-12-01T17:40:00.000Z')
const viewer = { id: 'user-1', name: 'Kitty', displayName: null, image: 'https://example.com/kitty.png' }
const seated: DemoFacts = { ...DEMO_START, place: { zone: 'team', team: DEMO_TEAM } }

/** The read of a state where its clock holds (the end of its span), with these facts. */
function heldView(state: DemoState, facts: DemoFacts = seated, at: 'from' | 'to' = 'to'): EventView {
  const timeline = demoTimeline(OPENED, facts)
  return demoView({ state, facts, viewer, timeline, now: demoSpan(state, timeline)[at] })
}

const own = (view: EventView) => view.members.find(member => member.id === viewer.id)!

describe('the demo read is the Event read (type guard)', () => {
  it('is an EventView, and the room messages its writes make are RoomMessages', () => {
    expectTypeOf(demoView).returns.toEqualTypeOf<EventView>()
    expectTypeOf<Extract<DemoWriteResult, { taken: true }>['message']>().toEqualTypeOf<RoomMessage | null>()
  })
})

describe('demoView: one Round with the Lucky Wheel, state by state', () => {
  it('opens in Team choice: Teams with two teams, the Session dated today and not started, the User on the Stands beside a free Seat in Nudel', () => {
    const view = heldView('teamChoice', DEMO_START)
    expect(eventPageState(view).kind).toBe('teams')
    expect(view.teamChoiceOpen).toBe(true)
    expect(view.settings).toMatchObject({ format: 'teams', teamCount: 2, teamSize: 2, selectionMode: 'lucky_wheel', hiddenWheel: false })
    expect(view.teams).toEqual([{ position: 1, name: 'Nudel' }, { position: 2, name: 'Socken Sturm' }])
    expect(own(view)).toMatchObject({ name: 'Kitty', image: 'https://example.com/kitty.png', zone: 'stands', team: null })
    expect(view.members.filter(member => member.team === DEMO_TEAM)).toHaveLength(1)
    expect(view.wheel).toBeNull()
  })

  it('names no real person or picture but the User: the cast has initials only, the games no picture and no video', () => {
    const view = heldView('play')
    expect(view.members.filter(member => member.id !== viewer.id).every(member => member.image === null && member.id.startsWith('demo-'))).toBe(true)
    expect(view.pool?.every(game => game.imageUrl === null && game.youtubeId === null)).toBe(true)
    expect(view.members.filter(member => member.isHost).map(member => member.name)).toEqual(['Kim'])
  })

  it('starts the Session for the spin and seats the User: the wheel spins over all six games and stops on Socken Golf, known from the stop on', () => {
    const timeline = demoTimeline(OPENED, seated)
    const before = demoView({ state: 'spin', facts: seated, viewer, timeline, now: timeline.first.stopAt - 1 })
    expect(eventPageState(before).kind).toBe('running')
    expect(own(before)).toMatchObject({ zone: 'team', team: DEMO_TEAM })
    expect(before.wheel?.spin).toMatchObject({ slices: 6, game: null })
    expect(before.wheel?.spin?.labels?.[before.wheel.spin.resultIndex]).toBe('Socken Golf')
    const after = heldView('spin')
    expect(after.wheel?.spin?.game?.name).toBe('Socken Golf')
    expect(after.vetoes?.own).toMatchObject({ team: DEMO_TEAM, cast: false, rejection: null })
  })

  it('shows the game\'s card as the Clip, then holds the Veto window open after it', () => {
    expect(heldView('clip').clip?.game.name).toBe('Socken Golf')
    const veto = heldView('veto')
    expect(veto.clip).toBeNull()
    expect(veto.vetoes?.draw?.game?.name).toBe('Socken Golf')
    expect(veto.vetoes?.own?.rejection).toBeNull()
    expect(veto.vetoes?.revealed).toBeNull()
  })

  it('keeps the other team\'s Veto sealed until the end of the window, then reveals it and takes Socken Golf off the wheel', () => {
    expect(heldView('veto').vetoes?.left).toEqual([1, 1])
    const reveal = heldView('reveal')
    expect(reveal.vetoes?.revealed).toEqual([{ team: 2 }])
    expect(reveal.vetoes?.left).toEqual([1, 0])
    expect(reveal.wheel?.slices?.map(slice => slice.name)).not.toContain('Socken Golf')
    expect(reveal.wheel?.spin?.current).toBe(false)
  })

  it('reveals the User\'s own Veto beside it once they cast it', () => {
    const facts = { ...seated, vetoCast: true }
    expect(heldView('veto', facts).vetoes?.own).toMatchObject({ cast: true, rejection: 'veto_already_cast' })
    expect(heldView('veto', facts).vetoes?.left).toEqual([0, 1])
    expect(heldView('reveal', facts).vetoes?.revealed).toEqual([{ team: 1 }, { team: 2 }])
  })

  it('sets Kartoffel Kart for the Round after the second spin, whether or not the User\'s Party still had its Veto', () => {
    for (const facts of [seated, { ...seated, vetoCast: true }]) {
      const view = heldView('play', facts)
      expect(view.rounds.map(round => round.game.name)).toEqual(['Kartoffel Kart'])
      expect(view.clip).toBeNull()
      expect(view.results).toEqual([])
    }
  })

  it('enters the Result with the User\'s team first, and the Standings follow it', () => {
    const view = heldView('result')
    expect(view.rounds).toEqual([])
    expect(view.results).toHaveLength(1)
    expect(view.results[0]).toMatchObject({ number: 1, game: { name: 'Kartoffel Kart' } })
    expect(view.standings).toEqual([{ team: 1, rank: 1, points: 1 }, { team: 2, rank: 2, points: 0 }])
    expect(view.end).toMatchObject({ played: 1, complete: false })
  })

  it('is settled at every instant of every state: the page never reads again in a loop', () => {
    for (const state of DEMO_STATES) {
      const timeline = demoTimeline(OPENED, seated)
      const { from, to } = demoSpan(state, timeline)
      for (let now = from; now <= to; now += 250) {
        expect(stageUnsettled(demoView({ state, facts: seated, viewer, timeline, now }), now), `${state} at ${now - from} ms`).toBe(false)
      }
    }
  })
})

describe('demoSpan: the demo\'s own clock', () => {
  const timeline = demoTimeline(OPENED, seated)

  it('runs the spin through its stop, the end of the window into the reveal and the Result\'s arrival, and holds every other state', () => {
    const runs = DEMO_STATES.filter(state => demoSpan(state, timeline).to > demoSpan(state, timeline).from)
    expect(runs).toEqual(['spin', 'reveal', 'result'])
    expect(demoSpan('spin', timeline).to).toBeGreaterThan(timeline.first.stopAt)
  })

  it('holds the Veto window open more than 10 s before its end, so it never runs out and its last seconds never drum', () => {
    const held = demoSpan('veto', timeline).to
    expect(held).toBeGreaterThan(timeline.first.stopAt)
    expect(timeline.first.vetoEndsAt! - held).toBeGreaterThan(10_000)
  })

  it('dates the Session today on a quarter hour at least half an hour after the demo opened', () => {
    expect(new Date(timeline.sessionAt).toISOString()).toBe('2026-12-01T18:15:00.000Z')
  })
})

describe('demoWrite: the page\'s writes, taken without a request', () => {
  const timeline = demoTimeline(OPENED, DEMO_START)
  const at = (state: DemoState, facts: DemoFacts) => ({ state, facts, viewer, timeline: demoTimeline(OPENED, facts), now: demoSpan(state, timeline).to })
  const move = (to: unknown) => ({ method: 'POST' as const, path: 'move', body: { userId: viewer.id, to } })

  it('takes the User\'s Seat in Nudel while Team choice is open, with the room\'s move for the board', () => {
    const result = demoWrite(move({ zone: 'team', team: 1 }), at('teamChoice', DEMO_START))
    expect(result).toEqual({
      taken: true,
      facts: { ...DEMO_START, place: { zone: 'team', team: 1 } },
      answer: { userId: viewer.id, to: { zone: 'team', team: 1 } },
      message: { type: 'member.moved', userId: viewer.id, from: { zone: 'stands' }, to: { zone: 'team', team: 1 }, by: viewer.id },
    })
  })

  it('refuses what the route refuses: a full team, another Member\'s move, any move once the Session runs', () => {
    expect(demoWrite(move({ zone: 'team', team: 2 }), at('teamChoice', DEMO_START))).toEqual({ taken: false, code: 'team_full' })
    expect(demoWrite({ ...move({ zone: 'stands' }), body: { userId: 'demo-pit', to: { zone: 'stands' } } }, at('teamChoice', DEMO_START))).toEqual({ taken: false, code: 'host_only' })
    expect(demoWrite(move({ zone: 'stands' }), at('spin', seated))).toEqual({ taken: false, code: 'teams_locked' })
  })

  it('takes the Party\'s Veto in the open window, with the named `veto.cast`, and refuses a second one', () => {
    const result = demoWrite({ method: 'POST', path: 'draws/demo-draw-1/veto' }, at('veto', seated))
    expect(result).toEqual({ taken: true, facts: { ...seated, vetoCast: true }, answer: { drawId: 'demo-draw-1', team: 1 }, message: { type: 'veto.cast', drawId: 'demo-draw-1', team: 1 } })
    expect(demoWrite({ method: 'POST', path: 'draws/demo-draw-1/veto' }, at('veto', { ...seated, vetoCast: true }))).toEqual({ taken: false, code: 'veto_already_cast' })
    expect(demoWrite({ method: 'POST', path: 'draws/demo-draw-1/veto' }, at('reveal', seated))).toEqual({ taken: false, code: 'veto_window_closed' })
  })

  it('takes the User\'s Team word in a team, and refuses every write of the Host', () => {
    expect(demoWrite({ method: 'POST', path: 'team-word', body: { word: 'Blitz' } }, at('teamChoice', seated))).toMatchObject({ taken: true, facts: { teamWord: 'Blitz' }, answer: { team: 1, word: 'Blitz' } })
    expect(demoWrite({ method: 'POST', path: 'team-word', body: { word: 'Blitz' } }, at('teamChoice', DEMO_START))).toEqual({ taken: false, code: 'not_in_team' })
    expect(demoWrite({ method: 'POST', path: 'rounds/spin' }, at('teamChoice', seated))).toEqual({ taken: false, code: 'not_host' })
  })
})

// The acting steps' „Überspringen“ (#691): the demo makes the write the board or the Veto bar would, and takes it like any of the page's.
describe('demoActWrite: the demo acts for the User', () => {
  const momentAt = (state: DemoState, facts: DemoFacts) => {
    const timeline = demoTimeline(OPENED, facts)
    return { state, facts, viewer, timeline, now: demoSpan(state, timeline).to }
  }

  it('seats the User in Nudel during Team choice', () => {
    const write = demoActWrite('seat', { view: heldView('teamChoice', DEMO_START), viewerId: viewer.id })
    expect(demoWrite(write, momentAt('teamChoice', DEMO_START))).toMatchObject({ taken: true, facts: { place: { zone: 'team', team: DEMO_TEAM } } })
  })

  it('casts the Party\'s Veto on the open window\'s draw', () => {
    const write = demoActWrite('veto', { view: heldView('veto'), viewerId: viewer.id })
    expect(demoWrite(write, momentAt('veto', seated))).toMatchObject({ taken: true, facts: { vetoCast: true } })
  })
})

describe('demoFactsIn: past Team choice the User plays in their team', () => {
  it('seats a User still on the Stands in Nudel from the spin on, and keeps the facts as they are otherwise', () => {
    expect(demoFactsIn('spin', DEMO_START)).toEqual({ ...DEMO_START, place: { zone: 'team', team: DEMO_TEAM } })
    expect(demoFactsIn('teamChoice', DEMO_START)).toBe(DEMO_START)
    expect(demoFactsIn('result', seated)).toBe(seated)
  })
})

describe('demoInterrupted: the real Event ends the demo (story 16)', () => {
  it('ends it once a Session of the real Event runs, or the real Event is gone, and not while its read loads', () => {
    expect(demoInterrupted({ view: { runningSessionId: null }, failed: false })).toBe(false)
    expect(demoInterrupted({ view: { runningSessionId: 's1' }, failed: false })).toBe(true)
    expect(demoInterrupted({ view: undefined, failed: false })).toBe(false)
    expect(demoInterrupted({ view: undefined, failed: true })).toBe(true)
    expect(demoInterrupted({ view: { runningSessionId: null }, failed: true })).toBe(false)
  })
})
