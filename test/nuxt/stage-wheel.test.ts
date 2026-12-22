import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import type { DOMWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StageWheel from '~/components/rounds/StageWheel.vue'
import type { EventSettings } from '~~/shared/settings'
import type { EventView } from '~~/shared/event'
import type { SpinView, WheelView } from '~~/shared/stage'
import { WINDOW_MS } from '../draw-offsets'
import { memberView, SANNE, view } from './event-page'

// The wheel block of the Event page (#257, B4): the Lucky Wheel, and the Veto window while a draw has one. Both read the same
// wheel data and the page's server clock; the wheel's own edges stay in lucky-wheel.test.ts, the window's in veto-window.test.ts.

const STOP = Date.parse('2090-10-30T20:00:10.000Z')
const iso = (ms: number) => new Date(ms).toISOString()
const halo = { id: 'g1', name: 'Halo', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }
const teams = [{ position: 1, name: null }, { position: 2, name: null }]
const members = [
  memberView({ id: SANNE, name: 'Sanne', isHost: true, zone: 'team', team: 1 }),
  memberView({ id: 'mate', name: 'Zwei', zone: 'team', team: 2 }),
]

const spin: SpinView = {
  roundId: 'r1', drawId: 'd1', spinStartAt: iso(STOP - 6000), stopAt: iso(STOP), slices: 3, resultIndex: 0, resultOffset: 0.5,
  labels: null, game: halo, current: true,
}
/** A wheel with three games on it, and the Veto window of the latest draw (its spin) when `draw` is true. */
function wheelOf(draw: boolean): WheelView {
  return {
    count: 3,
    slices: [{ id: 'g1', name: 'Halo' }, { id: 'g2', name: 'Kart' }, { id: 'g3', name: 'Schach' }],
    spin: draw ? spin : null,
    vetoes: {
      left: [2, 2], own: null, revealed: null,
      draw: draw ? { drawId: 'd1', kind: 'spin', team: null, stopAt: iso(STOP), vetoEndsAt: iso(STOP + WINDOW_MS), game: halo } : null,
    },
  }
}

/** The page's view with a wheel, as the Event read sends it while a Lucky Wheel Event runs. */
function viewOf(wheel: WheelView, settings: Partial<EventSettings> = {}) {
  return view('stage-wheel', [], { wheel, members, teams, settings: { hiddenWheel: false, ...settings } as EventSettings }) as unknown as EventView
}

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mount(props: EventView) {
  page = await mountSuspended(StageWheel, { props: { view: props, serverNow: () => STOP } })
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  return page
}
const text = () => page!.text().replace(/\s+/g, ' ')
/** The titles of the cards that can take the stage's accent shadow in Dunkel (`shadow-stage`, `shadow-spot`). */
const accented = () => page!.findAll('[class*="shadow-stage"], [class*="shadow-spot"]').map((card: DOMWrapper<Element>) => card.get('h2').text())
const headings = () => page!.findAll('h2').map((heading: DOMWrapper<Element>) => heading.text())

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(STOP)
})

afterEach(() => {
  page?.unmount()
  page = undefined
  vi.useRealTimers()
})

describe('StageWheel', () => {
  it('renders the Glücksrad and no Veto window while no draw has one', async () => {
    await mount(viewOf(wheelOf(false)))

    expect(headings()).toEqual(['Glücksrad'])
    expect(text()).not.toContain('Veto-Fenster')
  })

  it('renders the Glücksrad and the Veto window while a draw has one', async () => {
    await mount(viewOf(wheelOf(true)))

    expect(headings()).toEqual(['Glücksrad', 'Veto-Fenster'])
  })

  it('shows the games on the wheel when the wheel is not hidden', async () => {
    await mount(viewOf(wheelOf(false)))

    expect(text()).toContain('Halo')
    expect(text()).not.toContain('???')
  })

  it('shows a Member the placeholder names under a Hidden wheel, where the server sends no games, and the count in the accessible name (#354, #949)', async () => {
    await mount(viewOf({ ...wheelOf(false), slices: null }, { hiddenWheel: true }))

    expect(page!.get('[role="img"]').attributes('aria-label')).toBe('Glücksrad mit 3 Spielen')
    expect(text()).not.toContain('auf dem Rad')
    expect(text()).not.toContain('Halo')
    expect(text()).not.toContain('???')
    expect(text()).toContain('Liga der Lemminge')
  })
})

// Loser's Pick (#1064, 24-aufholjagd § EventPage, frames B1 to B10): the pick panel takes the wheel's place while a Party picks and while its pick's Veto
// window runs; while the wheel decides, the block stands before the wheel (beside it from 980 px). The panel's states are in loser-pick-panel.test.ts.
describe('StageWheel with Loser’s Pick', () => {
  const picksOf = (fields: Partial<NonNullable<EventView['picks']>>): EventView['picks'] => ({ forRound: 2, number: 2, closed: null, trailing: [2], picker: 2, vetoed: 0, own: null, ...fields })
  const withPicks = (picks: EventView['picks'], wheel = wheelOf(false)) => ({ ...viewOf(wheel, { selectionMode: 'losers_pick', poolPreview: true }), picks }) as EventView

  it('puts the panel in the wheel’s place while a Party picks', async () => {
    await mount(withPicks(picksOf({})))

    expect(headings()).toEqual(['Team Orange suchen aus'])
    expect(page!.find('[role="img"]').exists()).toBe(false)
    // The stage's accent is on the running turn, also for who only waits (review of 0.37, 28-gedrucktes-dunkel.md § Shadows).
    expect(accented()).toEqual(['Team Orange suchen aus'])
  })

  it('shows the pick and its Veto window in the wheel’s place while the window runs', async () => {
    const wheel = wheelOf(true)
    const window = { ...wheel, spin: null, vetoes: { ...wheel.vetoes, draw: { ...wheel.vetoes.draw!, kind: 'pick' as const, team: 2 } } }
    await mount(withPicks(picksOf({ closed: 'round_being_drawn', trailing: [], picker: null }), window))

    expect(headings()).toEqual(['Team Orange haben gewählt', 'Veto-Fenster'])
    expect(accented()).toEqual(['Veto-Fenster'])
  })

  it('puts the block before the wheel while the wheel decides', async () => {
    await mount(withPicks(picksOf({ trailing: [1, 2], picker: null })))

    expect(headings()).toEqual(['Diesmal dreht das Rad', 'Glücksrad'])
  })

  it('shows the wheel alone while no turn is open', async () => {
    await mount(withPicks(picksOf({ closed: 'result_awaited', trailing: [], picker: null })))

    expect(headings()).toEqual(['Glücksrad'])
  })
})

// Loser's Advantage (#1063, 24-aufholjagd § EventPage and StageWheel, frames A1 to A8): the ban panel stands beside the wheel while the Event read has
// a ban turn, and the wheel says whether it waits for a ban or is ready. The panel's states are in loser-ban-panel.test.ts.
describe('StageWheel with Loser’s Advantage', () => {
  const bansOf = (states: ('open' | 'banned' | 'passed')[]): NonNullable<EventView['bans']> => ({
    forRound: 2,
    closed: null,
    parties: states.map((state, index) => ({ team: index + 1, state, game: state === 'banned' ? { id: 'g9', name: 'Turmbau' } : null })),
    own: null,
  })
  const withBans = (bans: EventView['bans']) => ({ ...viewOf(wheelOf(false), { loserAdvantage: true }), bans }) as EventView

  it('puts the ban panel before the wheel, so a phone shows it above, and the wheel waits for the ban', async () => {
    await mount(withBans(bansOf(['open'])))

    expect(headings()).toEqual(['Team Rot bannen', 'Glücksrad'])
    expect(text()).toContain('Wartet auf den Ban')
  })

  it('waits for the bans of two Parties', async () => {
    await mount(withBans(bansOf(['open', 'open'])))

    expect(text()).toContain('Wartet auf die Bans')
  })

  it('is ready to spin once every Party decided', async () => {
    await mount(withBans(bansOf(['banned', 'passed'])))

    expect(text()).toContain('Bereit zum Drehen')
    expect(text()).not.toContain('Wartet')
  })

  it('has no panel and no line while no turn is open, after the spin or before the first Result', async () => {
    await mount(withBans({ ...bansOf([]), closed: 'not_trailing' } as unknown as EventView['bans']))

    expect(headings()).toEqual(['Glücksrad'])
    expect(text()).not.toContain('Bereit zum Drehen')
  })

  it('has no panel without the option', async () => {
    await mount(viewOf(wheelOf(false)))

    expect(page!.find('[data-aufholjagd]').exists()).toBe(false)
  })
})
