import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LoserPickPanel from '~/components/rounds/LoserPickPanel.vue'
import type { BoardTeam, MemberView } from '~~/shared/event'
import { GAME_NAME_MAX, type PoolGameFace } from '~~/shared/game'
import type { PickView, ResultView, StandingView, VetoView } from '~~/shared/stage'
import { MARK_CARD_CLASS } from '~/utils/rounds/catchup-motion'
import { memberView, restoreScreen, stubScreen } from './event-page'
import { motion } from './motion'
import { ffaParties, teamWording, withParties } from './ffa-parties'

// The pick panel of Loser's Pick (#1064, spec #1060 stories 25 to 33 and 37, 24-aufholjagd § LoserPickPanel, frames B1 to B10): what a Player of the
// Trailing Party, a Player of another Party, a Member on the Stands and the Host see while a Party picks, once it picked (the Veto window), after a
// Veto and while the wheel decides, in Teams and in free-for-all. It names the Party, never the Player who pressed (story 37).

const game = (id: string, name: string): PoolGameFace => ({ id, name, imageUrl: null, youtubeId: null, price: null, storeUrl: null, playersMin: 2, playersMax: 8, suitabilities: [] })
const POOL = [game('g1', 'Halo'), game('g2', 'Kart'), game('g3', 'Schach'), game('g4', 'Laser-Lama'), game('g5', 'Nebelhafen')]
/** The games left: Nebelhafen was played. */
const LEFT = [{ id: 'g1', name: 'Halo' }, { id: 'g2', name: 'Kart' }, { id: 'g3', name: 'Schach' }, { id: 'g4', name: 'Laser-Lama' }]
const RESULTS = [{ roundId: 'r1', number: 1, game: { ...game('g5', 'Nebelhafen'), clipStart: 0, clipLength: 30 }, places: [], corrected: false, correctedAt: null, resultAt: '2090-10-30T20:00:00.000Z' }] as unknown as ResultView[]
const STANDINGS: StandingView[] = [{ team: 1, rank: 1, points: 6 }, { team: 2, rank: 2, points: 3 }, { team: 3, rank: 2, points: 3 }]

const teams: BoardTeam[] = [{ position: 1, name: 'Nacht Eulen' }, { position: 2, name: 'Rote Socken' }, { position: 3, name: 'Wilde Gurken' }]
const members: MemberView[] = [
  memberView({ id: 'u-sanne', name: 'Sanne', isHost: true, zone: 'team', team: 1 }),
  memberView({ id: 'u-kiki', name: 'Kiki', zone: 'team', team: 1 }),
  memberView({ id: 'u-bo', name: 'Bo', zone: 'team', team: 2 }),
  memberView({ id: 'u-tilo', name: 'Tilo', zone: 'team', team: 2 }),
  memberView({ id: 'u-mats', name: 'Mats', zone: 'team', team: 3 }),
  memberView({ id: 'u-ronja', name: 'Ronja', zone: 'team', team: 3 }),
  memberView({ id: 'u-ole', name: 'Ole' }),
]

/** The turn as the Event read sends it, with Wilde Gurken (3) picking; `own` is the viewer's Party, null on the Stands and for a Host outside the teams. */
function turn(own: number | null, fields: Partial<PickView> = {}): PickView {
  const base: PickView = { forRound: 4, number: 4, closed: null, trailing: [3], picker: 3, vetoed: 0, own: null, ...fields }
  const rejection = base.closed ?? (base.picker === null ? 'wheel_decides' : own === base.picker ? null : 'not_picking')
  return { ...base, own: own === null ? null : { team: own, rejection } }
}
/** Every Party's Vetoes left, and the Veto window of the latest draw when there is one. */
const vetoes = (left: number[], fields: Partial<VetoView> = {}): VetoView => ({ left, own: null, revealed: null, draw: null, ...fields })
/** The Veto window of Wilde Gurken's pick of Laser-Lama, open; `own` the viewer's Party as the read gives it. */
function chosen(own: number | null): VetoView {
  const rejection = own === 3 ? 'own_pick' as const : null
  return vetoes([1, 1, 1], {
    own: own === null ? null : { team: own, cast: false, rejection },
    draw: { drawId: 'd4', kind: 'pick', team: 3, stopAt: '2090-10-30T20:10:00.000Z', vetoEndsAt: '2090-10-30T20:11:00.000Z', game: { ...game('g4', 'Laser-Lama'), clipStart: 0, clipLength: 30 } },
  })
}
const CLOSED = { closed: 'round_being_drawn' as const, trailing: [], picker: null }

let pick = vi.fn(async (_gameId: string) => true)

interface Options { isHost?: boolean, vetoes?: VetoView, slices?: typeof LEFT, pool?: PoolGameFace[], results?: ResultView[], members?: MemberView[], provide?: ReturnType<typeof withParties> }
async function mount(picks: PickView, options: Options = {}) {
  pick = vi.fn(async (_gameId: string) => true)
  return mountSuspended(LoserPickPanel, {
    props: {
      picks,
      vetoes: options.vetoes ?? vetoes([1, 1, 1]),
      slices: options.slices ?? LEFT,
      pool: options.pool ?? POOL,
      results: options.results ?? RESULTS,
      standings: STANDINGS,
      members: options.members ?? members,
      teams,
      isHost: options.isHost ?? false,
      pick,
    },
    global: options.provide,
    attachTo: document.body,
  })
}
type Page = Awaited<ReturnType<typeof mount>>

const mounted: Page[] = []
afterEach(() => {
  mounted.splice(0).forEach(page => page.unmount())
})
async function show(picks: PickView, options?: Options) {
  const page = await mount(picks, options)
  mounted.push(page)
  return page
}

const text = (page: Page) => page.text().replace(/\s+/g, ' ')
const title = (page: Page) => page.get('h2').text()
const cards = (page: Page) => page.findAll('[role="radiogroup"] [role="radio"]')
const holdButton = (page: Page) => page.findAll('button').find(button => button.text().includes('wählen') || button.text().includes('antippen'))

describe('LoserPickPanel in Teams', () => {
  it('is a region named by its title, with the kicker of the rule', async () => {
    const page = await show(turn(1))

    const region = page.get('section[data-aufholjagd]')
    expect(region.attributes('aria-labelledby')).toBe(page.get('h2').attributes('id'))
    expect(text(page)).toContain('Loser’s Pick')
  })

  describe('a Player of the Party that picks', () => {
    it('offers the whole Game pool, the played game stamped and not markable, with the hold and no way to pass', async () => {
      const page = await show(turn(3))

      expect(title(page)).toBe('Ihr sucht Spiel 4 aus')
      expect(text(page)).toContain('Ihr liegt hinten. Die anderen können danach ein Veto einlegen, ihr nicht.')
      expect(page.get('[role="radiogroup"]').attributes('aria-label')).toBe('Spielepool')
      expect(cards(page).map(card => card.attributes('aria-label'))).toEqual(['Halo', 'Kart', 'Schach', 'Laser-Lama', 'Nebelhafen, gespielt'])
      expect(cards(page).map(card => card.attributes('aria-disabled'))).toEqual([undefined, undefined, undefined, undefined, 'true'])
      expect(text(page)).toContain('Gespielt')
      expect(holdButton(page)!.attributes('aria-disabled')).toBe('true')
      expect(holdButton(page)!.text()).toBe('Erst ein Spiel antippen')
      expect(page.findAll('button').some(button => button.text().includes('Kein'))).toBe(false)
    })

    it('marks one game at a time and picks it with the hold', async () => {
      vi.useFakeTimers()
      try {
        const page = await show(turn(3))

        await cards(page)[1]!.trigger('click')
        await cards(page)[3]!.trigger('click')
        await cards(page)[4]!.trigger('click')

        expect(cards(page).map(card => card.attributes('aria-checked'))).toEqual(['false', 'false', 'false', 'true', 'false'])
        expect(holdButton(page)!.text()).toBe('Laser-Lama wählen')
        await holdButton(page)!.trigger('pointerdown')
        await vi.advanceTimersByTimeAsync(1000)
        await flushPromises()
        expect(pick).toHaveBeenCalledWith('g4')
      }
      finally {
        vi.useRealTimers()
      }
    })

    it('moves the mark over the games left with the arrow keys', async () => {
      const page = await show(turn(3))

      await cards(page)[3]!.trigger('keydown', { key: 'ArrowRight' })

      expect(cards(page).map(card => card.attributes('aria-checked'))).toEqual(['true', 'false', 'false', 'false', 'false'])
      expect(cards(page).map(card => card.attributes('tabindex'))).toEqual(['0', '-1', '-1', '-1', undefined])
    })

    it('says that the pick stands when no other Party has a Veto left', async () => {
      const page = await show(turn(3), { vetoes: vetoes([0, 0, 2]) })

      expect(text(page)).toContain('Die anderen haben keine Vetos mehr: Was ihr wählt, wird gespielt.')
      expect(text(page)).not.toContain('ein Veto einlegen')
    })

    it('picks again after a Veto: the vetoed game is out, and the pill counts the pick', async () => {
      const page = await show(turn(3, { vetoed: 1 }), { slices: LEFT.filter(slice => slice.id !== 'g4') })

      expect(title(page)).toBe('Sucht nochmal aus')
      expect(text(page)).toContain('2. Pick')
      expect(text(page)).toContain('Gegen euren Pick kam ein Veto, das Spiel ist raus. Sucht ein anderes aus.')
      expect(cards(page)[3]!.attributes('aria-label')).toBe('Laser-Lama, Veto')
      expect(cards(page)[3]!.attributes('aria-disabled')).toBe('true')
    })

    it('gives a Host inside the Party the same panel', async () => {
      const page = await show(turn(3), { isHost: true })

      expect(title(page)).toBe('Ihr sucht Spiel 4 aus')
      expect(cards(page)).toHaveLength(5)
    })
  })

  describe('everyone else while a Party picks', () => {
    it('shows a Player of another Party who picks and that they think, and when their Veto comes', async () => {
      const page = await show(turn(1))

      expect(title(page)).toBe('Wilde Gurken suchen aus')
      expect(text(page)).toContain('Wilde Gurken liegen hinten und bestimmen Spiel 4. Danach habt ihr Zeit für ein Veto.')
      expect(text(page)).toContain('Mats und Ronja überlegen')
      expect(page.find('[role="radiogroup"]').exists()).toBe(false)
      expect(holdButton(page)).toBeUndefined()
      expect(page.get('section').attributes('data-emphasis')).toBe('wait')
    })

    it('promises no Veto to a Party that has none left', async () => {
      const page = await show(turn(1), { vetoes: vetoes([0, 1, 1]) })

      expect(text(page)).toContain('Wilde Gurken liegen hinten und bestimmen Spiel 4.')
      expect(text(page)).not.toContain('Veto')
    })

    it('tells the Stands why they only watch', async () => {
      const page = await show(turn(null))

      expect(text(page)).toContain('Danach können die anderen Parteien ein Veto einlegen.')
      expect(text(page)).toContain('Von der Tribüne aus schaust du zu. Vetos haben nur Parteien.')
    })

    it('shows a Host outside the teams who picks, without the Stands’ line', async () => {
      const page = await show(turn(null), { isHost: true })

      expect(title(page)).toBe('Wilde Gurken suchen aus')
      expect(text(page)).not.toContain('Tribüne')
    })

    it('says that the Party picks again after a Veto', async () => {
      const page = await show(turn(2, { vetoed: 2 }))

      expect(title(page)).toBe('Wilde Gurken suchen nochmal aus')
      expect(text(page)).toContain('3. Pick')
      expect(text(page)).toContain('Nach einem Veto suchen Wilde Gurken ein anderes Spiel aus.')
    })
  })

  // The Veto window of the pick (frames B5 to B7): the block says who picked and what, the Veto window below it runs as for any draw.
  describe('once the Party picked', () => {
    it('tells the picking Party that it has no Veto on its own pick', async () => {
      const page = await show(turn(3, CLOSED), { vetoes: chosen(3) })

      expect(title(page)).toBe('Ihr habt gewählt')
      expect(text(page)).toContain('Die anderen können jetzt ein Veto einlegen. Bei eurem eigenen Pick habt ihr keins.')
      expect(text(page)).toContain('Laser-Lama')
      expect(text(page)).toContain('gewählt von Wilde Gurken')
      expect(page.get('section').attributes('data-emphasis')).toBe('result')
    })

    it('offers another Party its Veto', async () => {
      const page = await show(turn(1, CLOSED), { vetoes: chosen(1) })

      expect(title(page)).toBe('Wilde Gurken haben gewählt')
      expect(text(page)).toContain('Gefällt’s euch nicht? Ihr könnt jetzt ein Veto einlegen.')
    })

    it('tells the Stands who may veto, and names no Player', async () => {
      const page = await show(turn(null, CLOSED), { vetoes: chosen(null) })

      expect(text(page)).toContain('Die anderen Parteien können jetzt ein Veto einlegen.')
      expect(text(page)).not.toMatch(/Mats|Ronja/)
    })
  })

  // The wheel's turn (frames B9, B10): nobody, everybody or several Parties trail, so nobody picks alone and the Host spins.
  describe('while the wheel decides', () => {
    it('names the tied Parties with their points', async () => {
      const page = await show(turn(1, { trailing: [2, 3], picker: null }))

      expect(title(page)).toBe('Diesmal dreht das Rad')
      expect(text(page)).toContain('Rote Socken und Wilde Gurken liegen gleichauf hinten, also sucht niemand allein aus: Das Glücksrad bestimmt Spiel 4 aus dem Pool. Vetos wie immer, für alle.')
      expect(page.findAll('[data-party]').map(row => [row.get('b').text(), row.findAll('span').at(-1)!.text()])).toEqual([['Rote Socken', '3 Punkte'], ['Wilde Gurken', '3 Punkte']])
      expect(page.find('[role="radiogroup"]').exists()).toBe(false)
    })

    it('explains the first game', async () => {
      const page = await show(turn(1, { trailing: [], picker: null, number: 1 }), { results: [] })

      expect(text(page)).toContain('Noch liegt niemand hinten: Das erste Spiel bestimmt das Glücksrad. Danach sucht aus, wer hinten liegt.')
    })

    it('explains a Standings where everyone is level', async () => {
      const page = await show(turn(1, { trailing: [], picker: null }))

      expect(text(page)).toContain('Alle liegen gleichauf, also sucht niemand allein aus: Das Glücksrad bestimmt Spiel 4 aus dem Pool.')
    })
  })
})

describe('LoserPickPanel in free-for-all', () => {
  const names = ['Kiki', 'Sanne', 'Bo', 'Pia']
  const ffaMembers = ffaParties(names).members.map(member => memberView({ ...member, isHost: member.name === 'Sanne' }) as MemberView)
  const ffa = (viewer: number) => ({ members: ffaMembers, provide: withParties(ffaParties(names, viewer)) })
  const pia = (own: number | null, fields: Partial<PickView> = {}) => turn(own, { trailing: [4], picker: 4, ...fields })

  it('speaks to the Player who picks in the singular', async () => {
    const page = await show(pia(4), { ...ffa(4), vetoes: vetoes([1, 1, 1, 1]) })

    expect(title(page)).toBe('Du suchst Spiel 4 aus')
    expect(text(page)).toContain('Du liegst hinten. Die anderen können danach ein Veto einlegen, du nicht.')
    expect(teamWording(text(page))).toEqual([])
  })

  it('shows everyone else who picks, by the Player', async () => {
    const page = await show(pia(1), { ...ffa(1), vetoes: vetoes([1, 1, 1, 1]) })

    expect(title(page)).toBe('Pia sucht aus')
    expect(text(page)).toContain('Pia liegt hinten und bestimmt Spiel 4. Danach hast du Zeit für ein Veto.')
    expect(text(page)).toContain('Pia überlegt')
    expect(teamWording(text(page))).toEqual([])
  })

  it('says „Such nochmal aus“ after a Veto', async () => {
    const page = await show(pia(4, { vetoed: 1 }), { ...ffa(4), vetoes: vetoes([1, 1, 1, 1]) })

    expect(title(page)).toBe('Such nochmal aus')
    expect(text(page)).toContain('Gegen deinen Pick kam ein Veto, das Spiel ist raus. Such ein anderes aus.')
  })

  it('tells the Player who picked that there is no Veto on the own pick', async () => {
    const window = chosen(4)
    const page = await show(pia(4, CLOSED), { ...ffa(4), vetoes: { ...window, own: { team: 4, cast: false, rejection: 'own_pick' }, draw: { ...window.draw!, team: 4 } } })

    expect(title(page)).toBe('Du hast gewählt')
    expect(text(page)).toContain('Bei deinem eigenen Pick hast du keins.')
    expect(teamWording(text(page))).toEqual([])
  })
})

// The grid at its edges (CODING_STANDARDS § Tests): no game, one, two, and a name of GAME_NAME_MAX characters.
describe('LoserPickPanel at the pool’s edges', () => {
  const only = (count: number) => ({ pool: POOL.slice(0, count), slices: LEFT.slice(0, count), results: [] })

  it('shows no card and keeps the hold disabled when no game is left', async () => {
    const page = await show(turn(3), only(0))

    expect(page.find('[role="radiogroup"]').exists()).toBe(true)
    expect(cards(page)).toHaveLength(0)
    expect(holdButton(page)!.attributes('aria-disabled')).toBe('true')
  })

  it('offers one game as one card that takes the focus and keeps the mark under the arrow keys', async () => {
    const page = await show(turn(3), only(1))

    expect(cards(page).map(card => card.attributes('tabindex'))).toEqual(['0'])
    await cards(page)[0]!.trigger('keydown', { key: 'ArrowRight' })
    expect(cards(page).map(card => card.attributes('aria-checked'))).toEqual(['true'])
    expect(holdButton(page)!.text()).toBe('Halo wählen')
  })

  it('offers two games as two cards side by side', async () => {
    const page = await show(turn(3), only(2))

    expect(cards(page).map(card => card.attributes('aria-label'))).toEqual(['Halo', 'Kart'])
    expect(page.get('[role="radiogroup"]').classes()).toContain('grid-cols-2')
  })

  it('keeps a game name of GAME_NAME_MAX characters whole on its card, and in the hold', async () => {
    const long = 'W'.repeat(GAME_NAME_MAX)
    const page = await show(turn(3), { pool: [game('g1', long), ...POOL.slice(1)], slices: [{ id: 'g1', name: long }, ...LEFT.slice(1)] })

    const card = cards(page)[0]!
    expect(card.text()).toContain(long)
    expect(card.classes()).toContain('min-w-0')
    expect(card.get('span.block').classes()).toContain('[overflow-wrap:break-word]')
    await card.trigger('click')
    expect(holdButton(page)!.text()).toBe(`${long} wählen`)
  })
})

// A Deleted User keeps their Seat with an empty name (#915): the Party that thinks names them „Gelöschtes Konto“ (shownPerson).
describe('LoserPickPanel with a Deleted User', () => {
  it('names a Deleted User of the Party that picks as „Gelöschtes Konto“', async () => {
    const page = await show(turn(1), { members: members.map(member => (member.id === 'u-mats' ? { ...member, name: '', image: null, deleted: true as const } : member)) })

    expect(text(page)).toContain('Gelöschtes Konto und Ronja überlegen')
  })
})

describe('LoserPickPanel: players on the cards (24-aufholjagd § LoserPickPanel, frames B1, B5)', () => {
  it('shows each card’s players under its name, as a game card counts them', async () => {
    const counted = [{ ...game('g1', 'Halo'), playersMin: 3, playersMax: 6 }, { ...game('g2', 'Kart'), playersMin: null, playersMax: null }, ...POOL.slice(2)]
    const page = await mountSuspended(LoserPickPanel, {
      props: { picks: turn(3), vetoes: vetoes([1, 1, 1]), slices: LEFT, pool: counted, results: RESULTS, standings: STANDINGS, members, teams, isHost: false, pick },
    })
    mounted.push(page)

    expect(cards(page).map(card => card.find('[data-players]').exists() ? card.get('[data-players]').text() : null)).toEqual(['3–6', null, 'bis 8', 'bis 8', 'bis 8'])
  })

  it('shows the picked game’s players beside the Party that picked it', async () => {
    const page = await show(turn(1, CLOSED), { vetoes: chosen(1) })

    expect(page.get('[data-players]').text()).toBe('bis 8')
    expect(text(page)).toContain('gewählt von Wilde Gurken')
  })
})

describe('LoserPickPanel on a phone: the action bar (24-aufholjagd § LoserPickPanel „Desktop / phone“)', () => {
  const bar = () => document.body.querySelector<HTMLElement>('[data-catchup-bar]')
  afterEach(() => restoreScreen())

  it('moves the hold out of the block into the bar, with no „Kein Ban“', async () => {
    stubScreen(false)
    const page = await show(turn(3))

    const shown = bar()!
    expect(page.element.contains(shown)).toBe(false)
    expect(shown.getAttribute('aria-label')).toBe('Loser’s Pick: Ihr sucht Spiel 4 aus')
    expect(shown.classList).toContain('animate-bar-in')
    expect([...shown.querySelectorAll('button')].map(button => button.textContent!.trim())).toEqual(['Erst ein Spiel antippen'])
  })

  it('leaves once the Party picked, and is never there for others', async () => {
    stubScreen(false)
    const page = await show(turn(3))

    await page.setProps({ picks: turn(3, CLOSED), vetoes: chosen(3) })
    expect(bar()).toBeNull()

    await page.setProps({ picks: turn(1), vetoes: vetoes([1, 1, 1]) })
    expect(bar()).toBeNull()
  })
})

describe('LoserPickPanel in motion (24-aufholjagd § 04-motion addition)', () => {
  let animate: ReturnType<typeof vi.fn>
  const original = Element.prototype.animate
  const CARD = { left: 40, top: 300, width: 160, height: 120 }
  const COVER = { left: 20, top: 100, width: 112, height: 72 }
  beforeEach(() => {
    animate = vi.fn()
    Element.prototype.animate = animate as unknown as typeof Element.prototype.animate
    motion('full')
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const box = this.matches('[data-picked-cover]') ? COVER : this.matches('[role="radio"]') ? CARD : { left: 0, top: 0, width: 0, height: 0 }
      return { ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top, toJSON: () => box } as DOMRect
    })
  })
  afterEach(() => {
    Element.prototype.animate = original
    vi.restoreAllMocks()
  })
  const callsOn = (selector: string) => animate.mock.calls.filter((_call, index) => (animate.mock.contexts[index] as Element).matches(selector))

  it('marks a card with the lift and the border swap', async () => {
    const page = await show(turn(3))

    for (const card of cards(page).filter(card => card.attributes('aria-disabled') === undefined)) {
      expect(card.classes()).toEqual(expect.arrayContaining(MARK_CARD_CLASS.split(' ')))
    }
  })

  it('lands the pick: the marked card flips into the result’s cover', async () => {
    const page = await show(turn(3))
    await cards(page)[3]!.trigger('click')
    animate.mockClear()

    await page.setProps({ picks: turn(3, CLOSED), vetoes: chosen(3) })

    const flips = callsOn('[data-picked-cover]')
    expect(flips).toHaveLength(1)
    expect(flips[0]![0]).toEqual([
      { transform: `translate(20px, 200px) scale(${160 / 112}, ${120 / 72})`, transformOrigin: '0 0' },
      { transform: 'none', transformOrigin: '0 0' },
    ])
  })

  it('flips nothing when the Party picked another game than the one marked here (a teammate was faster)', async () => {
    const page = await show(turn(3))
    await cards(page)[0]!.trigger('click')
    animate.mockClear()

    await page.setProps({ picks: turn(3, CLOSED), vetoes: chosen(3) })

    expect(callsOn('[data-picked-cover]')).toHaveLength(0)
  })

  it('flips nothing under reduced motion: the cover is there at once', async () => {
    motion('reduced')
    const page = await show(turn(3))
    await cards(page)[3]!.trigger('click')
    animate.mockClear()

    await page.setProps({ picks: turn(3, CLOSED), vetoes: chosen(3) })

    expect(callsOn('[data-picked-cover]')).toHaveLength(0)
  })

  it('stamps „Veto“ on the vetoed card when the Party picks again, and swaps the title', async () => {
    const page = await show(turn(3, CLOSED), { vetoes: chosen(3) })
    animate.mockClear()

    await page.setProps({ picks: turn(3, { vetoed: 1 }), vetoes: vetoes([1, 0, 1]), slices: LEFT.filter(slice => slice.id !== 'g4') })

    const stamps = callsOn('[data-stamp]')
    expect(stamps).toHaveLength(1)
    expect(stamps[0]![0]).toEqual([{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }])
    expect((animate.mock.contexts[animate.mock.calls.indexOf(stamps[0]!)] as Element).textContent).toBe('Veto')
    expect(callsOn('h2')).toHaveLength(1)
  })

  it('stamps nothing for a Veto the page finds already made, nor for a played game', async () => {
    await show(turn(3, { vetoed: 1 }), { slices: LEFT.filter(slice => slice.id !== 'g4') })

    expect(callsOn('[data-stamp]')).toHaveLength(0)
  })
})
