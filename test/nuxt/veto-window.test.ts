import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VetoWindow from '~/components/rounds/VetoWindow.vue'
import type { BoardTeam } from '~~/shared/event'
import type { SpinView, VetoDrawView, VetoView, WheelView } from '~~/shared/stage'
import { windowMsFor } from '../draw-offsets'
import type { Parties } from '~/utils/board/party-face'
import { EIGHT, LONG_NAME, ffaParties, teamWording, withParties } from './ffa-parties'

// The Veto window on the stage (#231, 02-components § VetoWindow): the time left from the server's clock, every Party's Vetoes left
// before the end, and at the end the tiles with the Parties that vetoed (never the Player, #355), then what happens to the game.

const STOP = Date.parse('2090-10-30T20:00:10.000Z')
// A game with the default 30 s clip: its window lasts a minute (#505).
const END = STOP + windowMsFor(30)
const iso = (ms: number) => new Date(ms).toISOString()
const halo = { id: 'g1', name: 'Halo', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }
const teams = [{ position: 1, name: null }, { position: 2, name: null }]

const spin = (fields: Partial<SpinView> = {}): SpinView => ({
  roundId: 'r1', drawId: 'd1', spinStartAt: iso(STOP - 6000), stopAt: iso(STOP), slices: 4, resultIndex: 0, resultOffset: 0.5,
  labels: null, game: halo, current: true, ...fields,
})
const windowOf = (fields: Partial<VetoDrawView> = {}): VetoDrawView => ({ drawId: 'd1', kind: 'spin', team: null, stopAt: iso(STOP), vetoEndsAt: iso(END), game: halo, ...fields })
/** The wheel with the Veto window of the latest draw (a spin's by default), or none (`null`: the latest draw has no window). */
const wheelOf = (vetoes: Omit<VetoView, 'draw'>, draw: Partial<VetoDrawView> | null = {}): WheelView => ({ count: 3, slices: null, spin: spin(), vetoes: { ...vetoes, draw: draw && windowOf(draw) } })

let serverMs = STOP
/** How often the window looked at the server's clock. */
const serverNow = vi.fn(() => serverMs)
let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mount(wheel: WheelView, teamsProp: readonly BoardTeam[] = teams) {
  page = await mountSuspended(VetoWindow, { props: { vetoes: wheel.vetoes, teams: teamsProp, serverNow } })
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
  return page
}
const text = () => page!.text().replace(/\s+/g, ' ')

beforeEach(() => {
  vi.useFakeTimers()
  serverMs = STOP
  serverNow.mockClear()
})

afterEach(() => {
  page?.unmount()
  page = undefined
  vi.useRealTimers()
})

describe('the Veto window', () => {
  it('counts the seconds left from the server clock and lists every Party with its Vetoes left, while the window runs', async () => {
    serverMs = STOP + 15_000
    await mount(wheelOf({ left: [2, 1], own: { team: 1, cast: false, rejection: null }, revealed: null }))

    expect(text()).toContain('Veto-Fenster')
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:45')
    const tiles = page!.findAll('[data-testid="veto-tile"]').map((tile: { text: () => string }) => tile.text().replace(/\s+/g, ' '))
    expect(tiles).toHaveLength(2)
    expect(tiles[0]).toContain('Noch 2 Vetos')
    expect(tiles[1]).toContain('Noch 1 Veto')
    // The hold button is the VetoBar's: the inline window shows the time, the game and the Parties only (F4).
    expect(page!.find('button').exists()).toBe(false)
  })

  it('draws the bar from the Draw\'s own window, not from a 60 s constant: 90 s into a 150 s window it stands at 0.4', async () => {
    serverMs = STOP + 90_000
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: iso(STOP + 150_000) }))

    expect(page!.get('[role="timer"]').text()).toBe('Noch 1:00')
    expect(page!.get('.origin-left.bg-hot').attributes('style')).toContain('scaleX(0.4)')
  })

  // #505: the window lasts the clip plus 30 s, up to 150 s, and the clock counts in m:ss.
  it('shows a window of 150 s as "Noch 2:30" and counts down in m:ss', async () => {
    const long = { vetoEndsAt: iso(STOP + 150_000) }
    const wheel = wheelOf({ left: [2, 1], own: null, revealed: null }, long)
    serverMs = STOP
    await mount(wheel)
    expect(page!.get('[role="timer"]').text()).toBe('Noch 2:30')
    page!.unmount()

    serverMs = STOP + 90_000
    await mount(wheel)
    expect(page!.get('[role="timer"]').text()).toBe('Noch 1:00')
    page!.unmount()

    serverMs = STOP + 91_000
    await mount(wheel)
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:59')
    page!.unmount()

    serverMs = STOP + 149_000
    await mount(wheel)
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:01')
  })

  // #1123: the Veto time sets the window's length; the clock and the bar read the stored end, so another time needs nothing of their own.
  it('counts down a window with a Veto time of 15 s after a game without a video, and one of 180 s after a 30 s clip', async () => {
    serverMs = STOP
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }, { kind: 'set', vetoEndsAt: iso(STOP + 15_000) }))
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:15')
    expect(page!.get('[role="timer"]').classes()).not.toContain('text-error-fg')
    page!.unmount()

    serverMs = STOP + 5_000
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }, { kind: 'set', vetoEndsAt: iso(STOP + 15_000) }))
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:10')
    expect(page!.get('[role="timer"]').classes()).toContain('text-error-fg')
    page!.unmount()

    serverMs = STOP + 30_000
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }, { kind: 'set', vetoEndsAt: iso(STOP + 210_000) }))
    expect(page!.get('[role="timer"]').text()).toBe('Noch 3:00')
    expect(page!.get('.origin-left.bg-hot').attributes('style')).toContain('scaleX(0.857')
  })

  it('turns the clock red from 0:10 on, and not at 0:11', async () => {
    const wheel = wheelOf({ left: [2, 1], own: null, revealed: null })
    serverMs = END - 11_000
    await mount(wheel)
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:11')
    expect(page!.get('[role="timer"]').classes()).not.toContain('text-error-fg')
    page!.unmount()

    serverMs = END - 10_000
    await mount(wheel)
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:10')
    expect(page!.get('[role="timer"]').classes()).toContain('text-error-fg')
  })

  it('shows no window to a Member before the stop, when the read carries no end yet (#505)', async () => {
    serverMs = STOP - 3000
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: null, game: null }))

    expect(page!.find('[role="timer"]').exists()).toBe(false)
    expect(page!.find('section').exists()).toBe(false)
  })

  it('reads "Noch 0:01" for the last second (F9)', async () => {
    serverMs = END - 1000
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }))

    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:01')
  })

  it('names its game with a card, for a spin and for a game the Host set (F6)', async () => {
    serverMs = STOP + 1000
    await mount(wheelOf({ left: [2, 2], own: null, revealed: null }, { kind: 'set', game: { ...halo, name: 'Halo Infinite' } }))

    expect(page!.text()).toContain('Halo Infinite')
    page!.unmount()

    await mount(wheelOf({ left: [2, 2], own: null, revealed: null }, { game: null }))
    expect(page!.text()).not.toContain('Halo')
  })

  it('shows nothing before the wheel has stopped, and nothing for a spin without a window', async () => {
    serverMs = STOP - 1000
    await mount(wheelOf({ left: [2, 2], own: null, revealed: null }))
    expect(page!.find('[data-testid="veto-tile"]').exists()).toBe(false)
    page!.unmount()

    serverMs = STOP + 1000
    await mount(wheelOf({ left: [0, 0], own: null, revealed: null }, null))
    expect(page!.find('[data-testid="veto-tile"]').exists()).toBe(false)
  })

  it('turns the tiles at the end: the Party that vetoed, never a Player, and the game flies off the wheel (#355)', async () => {
    serverMs = END + 100
    await mount(wheelOf({ left: [1, 2], own: { team: 1, cast: true, rejection: 'veto_window_closed' }, revealed: [{ team: 1 }] }))

    const tiles = page!.findAll('[data-testid="veto-tile"]').map((tile: { text: () => string }) => tile.text().replace(/\s+/g, ' '))
    expect(tiles[0]).toContain('Team Rot')
    expect(tiles[0]).toContain('Veto')
    expect(tiles[0]).not.toContain('von')
    expect(tiles[1]).toContain('Team Orange')
    expect(tiles[1]).toContain('Kein Veto')
    expect(tiles[1]).toContain('Vetos gespart')
    // The cast tile reads „Veto“ twice, the line and the stamp; the tile of the Party that did not veto has no stamp.
    expect(tiles[1]).toMatch(/gespart$/)
    expect(tiles[1]!.match(/Veto/g)).toHaveLength(2)
    expect(text()).toContain('Veto von Team Rot. Halo fliegt vom Rad, es wird neu gedreht.')
  })

  it('lists both Parties that vetoed, by their Team names (#355)', async () => {
    serverMs = END + 100
    await mount(wheelOf({ left: [1, 1], own: { team: 1, cast: true, rejection: 'veto_window_closed' }, revealed: [{ team: 1 }, { team: 2 }] }))

    expect(text()).toContain('Veto von Team Rot und Team Orange. Halo fliegt vom Rad, es wird neu gedreht.')
  })

  it('names a Party by its Team name, in the tile and in the sentence, also the longest one (#355)', async () => {
    serverMs = END + 100
    const longest = 'Abcdefghijkl Bcdefghijklm Cdefghijklmn'
    await mount(wheelOf({ left: [1, 2], own: null, revealed: [{ team: 1 }] }), [{ position: 1, name: longest }, teams[1]!])

    expect(page!.findAll('[data-testid="veto-tile"]')[0]!.text()).toContain(longest)
    expect(text()).toContain(`Veto von ${longest}. Halo fliegt vom Rad`)
  })

  it('says the game is played when nobody vetoed', async () => {
    serverMs = END + 100
    await mount(wheelOf({ left: [2, 2], own: { team: 1, cast: false, rejection: 'veto_window_closed' }, revealed: [] }))

    expect(text()).toContain('Kein Veto. Halo wird gespielt. Viel Glück!')
    for (const tile of page!.findAll('[data-testid="veto-tile"]')) expect(tile.text()).toContain('Kein Veto')
  })

  it('says a vetoed game the Host set is chosen anew, not that it flies off the wheel (#232)', async () => {
    serverMs = END + 100
    await mount(wheelOf({ left: [1, 2], own: { team: 1, cast: true, rejection: 'veto_window_closed' }, revealed: [{ team: 1 }] }, { kind: 'set' }))

    expect(text()).toContain('Veto von Team Rot. Halo fliegt raus, es wird neu gewählt.')
  })

  it('says a vetoed pick is chosen anew: nothing was spun, so nothing flies off the wheel (#665)', async () => {
    serverMs = END + 100
    await mount(wheelOf({ left: [1, 2], own: { team: 1, cast: true, rejection: 'veto_window_closed' }, revealed: [{ team: 1 }] }, { kind: 'pick', team: 2 }))

    // The same Party picks again (#1064): the line names it.
    expect(text()).toContain('Veto von Team Rot. Halo fliegt raus, Team Orange suchen neu aus.')
    expect(text()).not.toContain('neu gedreht')
  })

  // The line under the game of a pick (#1064, 24-aufholjagd § VetoWindow): the Party that picked, never the Player.
  it('says which Party picked the game while the window runs', async () => {
    await mount(wheelOf({ left: [1, 2], own: null, revealed: null }, { kind: 'pick', team: 2 }))

    expect(text()).toContain('Team Orange haben gewählt')
  })

  it('has no such line for a spin or a set', async () => {
    await mount(wheelOf({ left: [1, 2], own: null, revealed: null }, { kind: 'set' }))

    expect(text()).not.toContain('gewählt')
  })

  it('says a set game is played when nobody vetoed it (#232)', async () => {
    serverMs = END + 100
    await mount(wheelOf({ left: [2, 2], own: { team: 1, cast: false, rejection: 'veto_window_closed' }, revealed: [] }, { kind: 'set' }))

    expect(text()).toContain('Kein Veto. Halo wird gespielt.')
  })

  it('runs from the set instant for a game the Host set, with no spin on the wheel at all (#232)', async () => {
    serverMs = STOP + 20_000
    const wheel: WheelView = { ...wheelOf({ left: [2, 2], own: { team: 1, cast: false, rejection: null }, revealed: null }, { kind: 'set' }), spin: null }
    await mount(wheel)

    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:40')
    // The set game has no card on the wheel, so the window names it (F6).
    expect(page!.text()).toContain('Halo')
  })

  it('reads the clock every frame until the end, then no more (#257)', async () => {
    serverMs = END - 1000
    await mount(wheelOf({ left: [2, 2], own: null, revealed: null }))
    serverNow.mockClear()

    await vi.advanceTimersByTimeAsync(64)
    expect(serverNow).toHaveBeenCalledTimes(4)

    serverMs = END + 100
    await vi.advanceTimersByTimeAsync(16)
    expect(page!.get('[role="timer"]').text()).toBe('Aufdecken …')
    serverNow.mockClear()
    await vi.advanceTimersByTimeAsync(1000)
    expect(serverNow).not.toHaveBeenCalled()
  })

  // #506: the Host's skip of the Clip moves the window's end earlier; the page gets it with the refetch and nothing remembers the old one.
  it('follows a read whose end moved: the clock and the bar start over from the new end, and the reveal comes at it', async () => {
    serverMs = STOP + 10_000
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: iso(STOP + 150_000) }))
    expect(page!.get('[role="timer"]').text()).toBe('Noch 2:20')
    expect(page!.get('.origin-left.bg-hot').attributes('style')).toContain('scaleX(0.93')

    await page!.setProps({ vetoes: wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: iso(STOP + 40_000) }).vetoes })
    await vi.advanceTimersByTimeAsync(16)
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:30')
    expect(page!.get('.origin-left.bg-hot').attributes('style')).toContain('scaleX(0.75)')

    serverMs = STOP + 39_000
    await vi.advanceTimersByTimeAsync(16)
    expect(page!.get('[role="timer"]').text()).toBe('Noch 0:01')
    serverMs = STOP + 40_000
    await vi.advanceTimersByTimeAsync(16)
    expect(page!.get('[role="timer"]').text()).toBe('Aufdecken …')
  })

  it('waits for the reveal at once when the moved end is already past', async () => {
    serverMs = STOP + 50_000
    await mount(wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: iso(STOP + 150_000) }))
    expect(page!.get('[role="timer"]').text()).toBe('Noch 1:40')

    await page!.setProps({ vetoes: wheelOf({ left: [2, 1], own: null, revealed: null }, { vetoEndsAt: iso(STOP + 40_000) }).vetoes })
    await vi.advanceTimersByTimeAsync(16)

    expect(page!.get('[role="timer"]').text()).toBe('Aufdecken …')
  })

  it('waits for the reveal after the end: the numbers stay hidden until the page has read again', async () => {
    serverMs = END + 100
    await mount(wheelOf({ left: [2, 2], own: null, revealed: null }))

    expect(page!.get('[role="timer"]').text()).toBe('Aufdecken …')
    expect(text()).not.toContain('Kein Veto')
  })
})

// Free-for-all (#1057, spec #1053 stories 24, 25; 23-alle-gegen-alle § D): one tile per Player, and the reveal names the Players who cast a Veto.
describe('the Veto window in free-for-all', () => {
  const eight = ffaParties(EIGHT, 2)
  const tilesOf = () => page!.findAll('[data-testid="veto-tile"]')

  async function mountFfa(wheel: WheelView, parties: Parties = eight) {
    page = await mountSuspended(VetoWindow, { props: { vetoes: wheel.vetoes, teams: [...parties.teams], serverNow }, global: withParties(parties) })
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    return page
  }

  it('has a tile per Player, eight of them, with their picture, their Display name and their Vetoes left, and „Du“ on the viewer\'s own', async () => {
    await mountFfa(wheelOf({ left: [1, 2, 1, 1, 0, 1, 1, 1], own: { team: 2, cast: false, rejection: null }, revealed: null }))

    expect(tilesOf().map((tile: { get: (selector: string) => { text: () => string } }) => tile.get('[data-party-name]').text())).toEqual(EIGHT)
    expect(tilesOf().every((tile: { find: (selector: string) => { exists: () => boolean } }) => tile.find('img').exists())).toBe(true)
    expect(tilesOf().map((tile: { find: (selector: string) => { exists: () => boolean } }) => tile.find('[data-you]').exists())).toEqual([false, true, false, false, false, false, false, false])
    expect(tilesOf()[1]!.text()).toContain('Noch 2 Vetos')
    expect(tilesOf()[4]!.text()).toContain('Keine Vetos mehr')
    expect(tilesOf()[2]!.text()).toContain(LONG_NAME)
  })

  // Hand-off 23 § D, „Own, running“: the viewer's own tile has the 3 px focus border while the window runs; the others keep their colour's.
  it('marks the viewer\'s own tile with the focus border while the window runs, and no longer after the reveal', async () => {
    await mountFfa(wheelOf({ left: [1, 1, 1, 1, 1, 1, 1, 1], own: { team: 2, cast: false, rejection: null }, revealed: null }))

    expect(tilesOf().map((tile: { classes: () => string[] }) => tile.classes().includes('border-focus'))).toEqual([false, true, false, false, false, false, false, false])
    expect(tilesOf()[1]!.classes()).toContain('border-[3px]')

    page!.unmount()
    serverMs = END + 1000
    await mountFfa(wheelOf({ left: [1, 1, 1, 1, 1, 1, 1, 1], own: { team: 2, cast: false, rejection: null }, revealed: [] }))
    expect(tilesOf().some((tile: { classes: () => string[] }) => tile.classes().includes('border-focus'))).toBe(false)
  })

  it('names the Players who cast a Veto at the reveal, in the tiles and in the outcome', async () => {
    serverMs = END + 1000
    await mountFfa(wheelOf({ left: [0, 1, 0, 1, 1, 1, 1, 1], own: { team: 2, cast: false, rejection: null }, revealed: [{ team: 1 }, { team: 3 }] }))

    expect(page!.get('[role="status"]').text()).toBe(`Veto von Kiki und ${LONG_NAME}. Halo fliegt vom Rad, es wird neu gedreht.`)
    expect(tilesOf().map((tile: { text: () => string }) => tile.text().includes('Kein Veto'))).toEqual([false, true, false, true, true, true, true, true])
    expect(teamWording(text())).toEqual([])
  })

  it('shows a Seat that nobody has by its colour name, with two Parties', async () => {
    await mountFfa(wheelOf({ left: [1, 1], own: null, revealed: null }), ffaParties(['Kiki', null]))

    expect(tilesOf()).toHaveLength(2)
    expect(tilesOf()[0]!.text()).toContain('Kiki')
    expect(tilesOf()[1]!.text()).toContain('Orange')
    expect(teamWording(text())).toEqual([])
  })
})
