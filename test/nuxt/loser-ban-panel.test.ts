import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LoserBanPanel from '~/components/rounds/LoserBanPanel.vue'
import type { BoardTeam, MemberView } from '~~/shared/event'
import type { BanView } from '~~/shared/stage'
import { GAME_NAME_MAX } from '~~/shared/game'
import { useHostDock } from '~/composables/event/useHostDock'
import { MARK_CHIP_CLASS } from '~/utils/rounds/catchup-motion'
import { memberView, restoreScreen, stubScreen } from './event-page'
import { motion } from './motion'
import { ffaParties, LONG_NAME, teamWording, withParties } from './ffa-parties'

// The ban panel of Loser's Advantage (#1063, spec #1060 stories 7 to 11, 24-aufholjagd § LoserBanPanel, frames A1 to A8): what a Player of the
// Trailing Party, a Player of another Party, a Member on the Stands and the Host see in each state of the turn, in Teams and in free-for-all.
// It names the Party, never the Player who pressed (story 37), and both Trailing Parties ban at the same time (decision 3).

const SLICES = [{ id: 'g1', name: 'Halo' }, { id: 'g2', name: 'Kart' }, { id: 'g3', name: 'Schach' }, { id: 'g4', name: 'Pixel Panik' }]
const teams: BoardTeam[] = [{ position: 1, name: 'Nacht Eulen' }, { position: 2, name: 'Rote Socken' }, { position: 3, name: 'Wilde Gurken' }]
const SANNE = 'u-sanne'
const members: MemberView[] = [
  memberView({ id: SANNE, name: 'Sanne', isHost: true, zone: 'team', team: 1 }),
  memberView({ id: 'u-kiki', name: 'Kiki', zone: 'team', team: 1 }),
  memberView({ id: 'u-bo', name: 'Bo', zone: 'team', team: 2 }),
  memberView({ id: 'u-tilo', name: 'Tilo', zone: 'team', team: 2 }),
  memberView({ id: 'u-mats', name: 'Mats', zone: 'team', team: 3 }),
  memberView({ id: 'u-ronja', name: 'Ronja', zone: 'team', team: 3 }),
  memberView({ id: 'u-ole', name: 'Ole' }),
]

type Party = BanView['parties'][number]
const open = (team: number): Party => ({ team, state: 'open', game: null })
const banned = (team: number, game: { id: string, name: string }): Party => ({ team, state: 'banned', game })
const passed = (team: number): Party => ({ team, state: 'passed', game: null })

/** The turn as the Event read sends it: `own` is the viewer's Party, null on the Stands and for a Host outside the teams. */
function turn(parties: Party[], own: number | null): BanView {
  const acting = own !== null && parties.some(party => party.team === own && party.state === 'open')
  return { forRound: 4, closed: null, parties, own: own === null ? null : { team: own, rejection: acting ? null : parties.some(party => party.team === own) ? 'ban_already_made' : 'not_trailing' } }
}

let ban = vi.fn(async (_gameId: string) => true)
let pass = vi.fn(async () => true)

async function mount(bans: BanView, options: { isHost?: boolean, slices?: typeof SLICES, members?: MemberView[], provide?: ReturnType<typeof withParties> } = {}) {
  ban = vi.fn(async (_gameId: string) => true)
  pass = vi.fn(async () => true)
  return mountSuspended(LoserBanPanel, {
    props: { bans, slices: options.slices ?? SLICES, members: options.members ?? members, teams, isHost: options.isHost ?? false, pool: null, ban, pass },
    global: options.provide,
    attachTo: document.body,
  })
}
type Page = Awaited<ReturnType<typeof mount>>

const text = (page: Page) => page.text().replace(/\s+/g, ' ')
const title = (page: Page) => page.get('h2').text()
const chips = (page: Page) => page.findAll('[role="radiogroup"] [role="radio"]')
const holdButton = (page: Page) => page.findAll('button').find(button => button.text().includes('bannen') || button.text().includes('antippen'))
const passButton = (page: Page) => page.findAll('button').find(button => button.text() === 'Kein Ban')

const mounted: Page[] = []
afterEach(() => {
  mounted.splice(0).forEach(page => page.unmount())
})
async function show(bans: BanView, options?: Parameters<typeof mount>[1]) {
  const page = await mount(bans, options)
  mounted.push(page)
  return page
}

describe('LoserBanPanel in Teams', () => {
  it('is a region named by its title, with the kicker of the rule', async () => {
    const page = await show(turn([open(3)], 2))

    const region = page.get('section[data-aufholjagd]')
    expect(region.attributes('aria-labelledby')).toBe(page.get('h2').attributes('id'))
    expect(text(page)).toContain('Loser’s Advantage')
  })

  describe('a Player of the Trailing Party', () => {
    it('offers the wheel’s games in slice order, with the hold and „Kein Ban“', async () => {
      const page = await show(turn([open(3)], 3))

      expect(title(page)).toBe('Ihr dürft bannen')
      expect(text(page)).toContain('Werft ein Spiel vom Rad, bevor Sanne dreht. Oder lasst alle drauf.')
      expect(page.get('[role="radiogroup"]').attributes('aria-label')).toBe('Spiel zum Bannen')
      expect(chips(page).map(chip => chip.text())).toEqual(['Halo', 'Kart', 'Schach', 'Pixel Panik'])
      expect(chips(page).map(chip => chip.attributes('aria-checked'))).toEqual(['false', 'false', 'false', 'false'])
      expect(holdButton(page)!.attributes('aria-disabled')).toBe('true')
      expect(holdButton(page)!.text()).toBe('Erst ein Spiel antippen')
      expect(passButton(page)).toBeDefined()
    })

    it('marks one game at a time and bans it with the hold', async () => {
      vi.useFakeTimers()
      try {
        const page = await show(turn([open(3)], 3))

        await chips(page)[1]!.trigger('click')
        await chips(page)[3]!.trigger('click')

        expect(chips(page).map(chip => chip.attributes('aria-checked'))).toEqual(['false', 'false', 'false', 'true'])
        expect(holdButton(page)!.text()).toBe('Pixel Panik bannen')
        await holdButton(page)!.trigger('pointerdown')
        await vi.advanceTimersByTimeAsync(1000)
        await flushPromises()
        expect(ban).toHaveBeenCalledWith('g4')
        expect(pass).not.toHaveBeenCalled()
      }
      finally {
        vi.useRealTimers()
      }
    })

    it('moves the mark with the arrow keys', async () => {
      const page = await show(turn([open(3)], 3))

      await chips(page)[0]!.trigger('keydown', { key: 'ArrowRight' })

      expect(chips(page).map(chip => chip.attributes('aria-checked'))).toEqual(['false', 'true', 'false', 'false'])
      expect(chips(page).map(chip => chip.attributes('tabindex'))).toEqual(['-1', '0', '-1', '-1'])
    })

    it('passes with „Kein Ban“, a plain button without a hold', async () => {
      const page = await show(turn([open(3)], 3))

      await passButton(page)!.trigger('click')

      expect(pass).toHaveBeenCalledTimes(1)
      expect(ban).not.toHaveBeenCalled()
    })

    it('says „du drehst“ to a Host inside the Party', async () => {
      const page = await show(turn([open(1)], 1), { isHost: true })

      expect(title(page)).toBe('Ihr dürft bannen')
      expect(text(page)).toContain('Werft ein Spiel vom Rad, bevor du drehst.')
    })
  })

  describe('everyone else while the Party bans', () => {
    it('shows a Player of another Party who bans and that they think, never a mark', async () => {
      const page = await show(turn([open(3)], 2))

      expect(title(page)).toBe('Wilde Gurken bannen')
      expect(text(page)).toContain('Wilde Gurken liegen hinten und dürfen ein Spiel vom Rad werfen. Danach dreht Sanne.')
      expect(text(page)).toContain('Mats und Ronja überlegen')
      expect(page.find('[role="radiogroup"]').exists()).toBe(false)
      expect(passButton(page)).toBeUndefined()
      expect(text(page)).not.toContain('Tribüne')
    })

    it('tells a Member on the Stands that only who trails bans', async () => {
      const page = await show(turn([open(3)], null))

      expect(title(page)).toBe('Wilde Gurken bannen')
      expect(text(page)).toContain('Du schaust von der Tribüne zu. Bannen darf nur, wer hinten liegt.')
      expect(page.find('[role="radiogroup"]').exists()).toBe(false)
    })

    it('tells the Host outside the teams that they spin next', async () => {
      const page = await show(turn([open(3)], null), { isHost: true, members: members.map(member => (member.id === SANNE ? { ...member, zone: 'stands', team: null } : member)) })

      expect(text(page)).toContain('Danach drehst du.')
      expect(text(page)).not.toContain('Tribüne')
      expect(passButton(page)).toBeUndefined()
    })
  })

  describe('a made ban', () => {
    it('shows the banned game struck with its stamp and who banned it, and who spins', async () => {
      const page = await show(turn([banned(3, { id: 'g9', name: 'Turmbau Turbo' })], 2))

      expect(title(page)).toBe('Turmbau Turbo ist raus')
      expect(text(page)).toContain('Noch 4 Spiele auf dem Rad. Sanne dreht gleich.')
      expect(text(page)).toContain('Gebannt von Wilde Gurken')
      expect(page.get('[data-stamp]').text()).toBe('Gebannt')
      expect(page.get('[data-banned-game]').classes()).toContain('line-through')
      expect(page.find('[role="radiogroup"]').exists()).toBe(false)
    })

    it('tells the Host that they can spin', async () => {
      const page = await show(turn([banned(3, { id: 'g9', name: 'Turmbau Turbo' })], 1), { isHost: true })

      expect(text(page)).toContain('Du kannst drehen.')
    })

    it('shows the Party that banned it the result too', async () => {
      const page = await show(turn([banned(3, { id: 'g9', name: 'Turmbau Turbo' })], 3))

      expect(title(page)).toBe('Turmbau Turbo ist raus')
      expect(page.find('[role="radiogroup"]').exists()).toBe(false)
    })
  })

  it('shows „Kein Ban“ with every game left on the wheel', async () => {
    const page = await show(turn([passed(3)], 2))

    expect(title(page)).toBe('Kein Ban')
    expect(text(page)).toContain('4 Spiele bleiben auf dem Rad')
    expect(text(page)).toContain('Entschieden von Wilde Gurken')
    expect(page.get('[data-stamp]').text()).toBe('Kein Ban')
  })

  describe('two Trailing Parties, banning at the same time', () => {
    it('tells a Player of one of them that both ban', async () => {
      const page = await show(turn([open(2), open(3)], 3))

      expect(title(page)).toBe('Ihr dürft bannen')
      expect(text(page)).toContain('Ihr und Rote Socken liegt gleichauf hinten und werft jeweils ein Spiel vom Rad. Danach dreht Sanne.')
      expect(chips(page)).toHaveLength(4)
    })

    it('shows everyone else both Parties, each with its state', async () => {
      const page = await show(turn([open(2), banned(3, { id: 'g9', name: 'Turmbau Turbo' })], 1))

      expect(title(page)).toBe('Rote Socken bannen')
      const rows = page.findAll('[data-party]')
      expect(rows.map(row => row.attributes('data-party'))).toEqual(['2', '3'])
      expect(rows[0]!.text()).toContain('Bo und Tilo überlegen')
      expect(rows[1]!.text()).toContain('hat Turmbau Turbo gebannt')
    })

    it('names both Parties while both are open, and has no order', async () => {
      const page = await show(turn([open(2), open(3)], null))

      expect(title(page)).toBe('Rote Socken und Wilde Gurken bannen')
      expect(text(page)).toContain('Wer gleichauf hinten liegt, wirft jeweils ein Spiel vom Rad. Danach dreht Sanne.')
      expect(page.find('ol').exists()).toBe(false)
      expect(text(page)).not.toContain('Jetzt dran')
    })

    it('shows the game the other Party banned as a struck chip that cannot be marked', async () => {
      const page = await show(turn([banned(2, { id: 'g9', name: 'Turmbau Turbo' }), open(3)], 3))

      const out = chips(page)[4]!
      expect(out.text()).toContain('Turmbau Turbo')
      expect(out.text()).toContain('Gebannt')
      expect(out.attributes('aria-disabled')).toBe('true')
      await out.trigger('click')
      expect(out.attributes('aria-checked')).toBe('false')
    })

    it('waits for the other Party once the own Party has banned', async () => {
      const page = await show(turn([banned(2, { id: 'g9', name: 'Turmbau Turbo' }), open(3)], 2))

      expect(title(page)).toBe('Wilde Gurken bannen')
      expect(page.find('[role="radiogroup"]').exists()).toBe(false)
    })

    it('lists both results once both have decided', async () => {
      const page = await show(turn([banned(2, { id: 'g9', name: 'Turmbau Turbo' }), passed(3)], 1))

      expect(title(page)).toBe('Turmbau Turbo ist raus')
      const rows = page.findAll('[data-party]')
      expect(rows[0]!.text()).toContain('hat Turmbau Turbo gebannt')
      expect(rows[1]!.text()).toContain('bannt nicht')
    })

    it('names both games when both banned', async () => {
      const page = await show(turn([banned(2, { id: 'g9', name: 'Turmbau Turbo' }), banned(3, { id: 'g8', name: 'Laser-Lama' })], 1))

      expect(title(page)).toBe('Turmbau Turbo und Laser-Lama sind raus')
    })
  })

  it('names nobody who pressed', async () => {
    const page = await show(turn([banned(3, { id: 'g9', name: 'Turmbau Turbo' })], 2))

    expect(text(page)).not.toContain('Mats')
    expect(text(page)).not.toContain('Ronja')
  })
})

describe('LoserBanPanel in free-for-all', () => {
  const names = ['Kiki', 'Sanne', 'Bo', 'Pia']
  const parties = ffaParties(names, 4)
  const ffaMembers = parties.members.map(member => memberView({ ...member, isHost: member.name === 'Sanne' }) as MemberView)

  it('speaks to the Player who trails in the singular', async () => {
    const page = await show(turn([open(4)], 4), { members: ffaMembers, provide: withParties(parties) })

    expect(title(page)).toBe('Du darfst bannen')
    expect(text(page)).toContain('Wirf ein Spiel vom Rad, bevor Sanne dreht. Oder lass alle drauf.')
    expect(teamWording(text(page))).toEqual([])
  })

  it('shows everyone else who bans, by the Player', async () => {
    const page = await show(turn([open(4)], 1), { members: ffaMembers, provide: withParties(ffaParties(names, 1)) })

    expect(title(page)).toBe('Pia bannt')
    expect(text(page)).toContain('Pia liegt hinten und darf ein Spiel vom Rad werfen. Danach dreht Sanne.')
    expect(text(page)).toContain('Pia überlegt')
    expect(teamWording(text(page))).toEqual([])
  })

  it('tells a Player tied with another that both ban', async () => {
    const page = await show(turn([open(3), open(4)], 4), { members: ffaMembers, provide: withParties(parties) })

    expect(text(page)).toContain('Du und Bo liegt gleichauf hinten und werft jeweils ein Spiel vom Rad.')
  })

  it('keeps the longest name whole in the title', async () => {
    const long = ffaParties(['Kiki', LONG_NAME], 1)
    const page = await show(turn([open(2)], 1), { members: long.members.map(member => member as MemberView), provide: withParties(long) })

    expect(title(page)).toBe(`${LONG_NAME} bannt`)
    expect(page.find(`[data-party="2"]`).exists()).toBe(true)
  })

  it('shows a ban by the Player’s name', async () => {
    const page = await show(turn([banned(4, { id: 'g9', name: 'Turmbau Turbo' })], 1), { members: ffaMembers, provide: withParties(ffaParties(names, 1)) })

    expect(text(page)).toContain('Gebannt von Pia')
  })
})

// A Deleted User keeps their Seat with an empty name (#915): every place that names a person shows „Gelöschtes Konto“ (shownPerson).
describe('LoserBanPanel with a Deleted User', () => {
  const gone = (member: MemberView): MemberView => ({ ...member, name: '', image: null, deleted: true })
  const withGone = (...ids: string[]) => members.map(member => (ids.includes(member.id) ? gone(member) : member))

  it('names a Deleted User of the Party that thinks as „Gelöschtes Konto“', async () => {
    const page = await show(turn([open(3)], 2), { members: withGone('u-ronja') })

    expect(text(page)).toContain('Mats und Gelöschtes Konto überlegen')
  })

  it('does so in the row of each Party that trails together', async () => {
    const page = await show(turn([open(2), open(3)], null), { members: withGone('u-ronja') })

    expect(page.get('[data-party="3"]').text()).toContain('Mats und Gelöschtes Konto überlegen')
  })

  it('names a deleted Host who spins next as „Gelöschtes Konto“', async () => {
    const page = await show(turn([open(3)], 2), { members: withGone(SANNE) })

    expect(text(page)).toContain('Danach dreht Gelöschtes Konto.')
  })
})

describe('LoserBanPanel at the wheel’s edges', () => {
  it('keeps a game name of GAME_NAME_MAX characters whole on its chip, inside the chip', async () => {
    const long = 'W'.repeat(GAME_NAME_MAX)
    const page = await show(turn([open(3)], 3), { slices: [{ id: 'g1', name: long }, ...SLICES.slice(1)] })

    const chip = chips(page)[0]!
    expect(chip.text()).toContain(long)
    expect(chip.classes()).toContain('min-w-0')
    expect(chip.get('span.flex-1').classes()).toEqual(expect.arrayContaining(['min-w-0', '[overflow-wrap:break-word]']))
  })

  it('offers the one game a wheel of two has besides the one that must stay, as two chips', async () => {
    const page = await show(turn([open(3)], 3), { slices: SLICES.slice(0, 2) })

    expect(chips(page)).toHaveLength(2)
  })

  it('says „Noch 1 Spiel“ when one is left', async () => {
    const page = await show(turn([banned(3, { id: 'g9', name: 'Turmbau Turbo' })], 2), { slices: SLICES.slice(0, 1) })

    expect(text(page)).toContain('Noch 1 Spiel auf dem Rad.')
  })
})

describe('LoserBanPanel on a phone: the action bar (24-aufholjagd § LoserBanPanel „Desktop / phone“)', () => {
  const bar = () => document.body.querySelector<HTMLElement>('[data-catchup-bar]')
  afterEach(() => restoreScreen())

  it('moves the hold and „Kein Ban“ out of the block into a bar fixed above the tab bar, „Kein Ban“ first, rising in', async () => {
    stubScreen(false)
    const page = await show(turn([open(3)], 3))

    const shown = bar()!
    expect(page.element.contains(shown)).toBe(false)
    expect(shown.getAttribute('role')).toBe('group')
    expect(shown.getAttribute('aria-label')).toBe('Loser’s Advantage: Ihr dürft bannen')
    expect(shown.classList).toContain('fixed')
    expect(shown.classList).toContain('layer-sticky')
    expect(shown.classList).toContain('animate-bar-in')
    expect(shown.classList).toContain('bottom-[90px]')
    expect(shown.hasAttribute('data-emote-floor')).toBe(true)
    expect([...shown.querySelectorAll('button')].map(button => button.textContent!.trim())).toEqual(['Kein Ban', 'Erst ein Spiel antippen'])
    expect(page.findAll('button').map(button => button.text())).toEqual(['Halo', 'Kart', 'Schach', 'Pixel Panik'])
  })

  it('stands above the Host’s crown while a dock is on the page', async () => {
    stubScreen(false)
    const leave = useHostDock().attach()
    try {
      await show(turn([open(3)], 3))

      expect(bar()!.classList).toContain('bottom-[162px]')
      expect(bar()!.classList).not.toContain('bottom-[90px]')
    }
    finally {
      leave()
    }
  })

  it('bans the chip marked in the block with the hold in the bar', async () => {
    stubScreen(false)
    vi.useFakeTimers()
    try {
      const page = await show(turn([open(3)], 3))

      await chips(page)[2]!.trigger('click')
      const hold = [...bar()!.querySelectorAll('button')].find(button => button.textContent!.includes('Schach bannen'))!
      hold.dispatchEvent(new Event('pointerdown'))
      await vi.advanceTimersByTimeAsync(1000)
      await flushPromises()

      expect(ban).toHaveBeenCalledWith('g3')
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('leaves with the turn: a Party that decided has no bar', async () => {
    stubScreen(false)
    const page = await show(turn([open(3)], 3))

    await page.setProps({ bans: turn([banned(3, SLICES[1]!)], 3) })

    expect(bar()).toBeNull()
  })

  it('keeps the actions inside the block on a desktop, with no bar', async () => {
    stubScreen(true)
    const page = await show(turn([open(3)], 3))

    expect(bar()).toBeNull()
    expect(passButton(page)).toBeDefined()
    expect(holdButton(page)).toBeDefined()
  })

  it('has no bar for a Player who only watches', async () => {
    stubScreen(false)
    await show(turn([open(3)], 2))

    expect(bar()).toBeNull()
  })
})

describe('LoserBanPanel in motion (24-aufholjagd § 04-motion addition)', () => {
  let animate: ReturnType<typeof vi.fn>
  const original = Element.prototype.animate
  beforeEach(() => {
    animate = vi.fn()
    Element.prototype.animate = animate as unknown as typeof Element.prototype.animate
    motion('full')
  })
  afterEach(() => {
    Element.prototype.animate = original
    vi.restoreAllMocks()
  })
  const animated = (selector: string) => animate.mock.contexts.filter((element: Element) => element.matches(selector)).length
  const stampCall = () => animate.mock.calls.find((_call, index) => (animate.mock.contexts[index] as Element).matches('[data-stamp]'))

  it('marks a chip with the fill and border swap', async () => {
    const page = await show(turn([open(3)], 3))

    for (const chip of chips(page)) expect(chip.classes()).toEqual(expect.arrayContaining(MARK_CHIP_CLASS.split(' ')))
  })

  it('lands a ban: the result fades in and the stamp „Gebannt“ lands from 2.2 times its size', async () => {
    const page = await show(turn([open(3)], 3))
    animate.mockClear()

    await page.setProps({ bans: turn([banned(3, SLICES[3]!)], 3) })

    expect(animated('[data-party="3"]')).toBe(1)
    expect(stampCall()![0]).toEqual([{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }])
    expect(page.get('[data-stamp]').text()).toBe('Gebannt')
  })

  it('lands „Kein Ban“ with the same stamp, seen by another Party', async () => {
    const page = await show(turn([open(3)], 2))
    animate.mockClear()

    await page.setProps({ bans: turn([passed(3)], 2) })

    expect(animated('[data-party="3"]')).toBe(1)
    expect(page.get('[data-stamp]').text()).toBe('Kein Ban')
    expect(stampCall()![0]).toEqual([{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }])
  })

  it('stamps only the Party that just decided when several trail', async () => {
    const page = await show(turn([open(2), banned(3, SLICES[0]!)], 1))
    animate.mockClear()

    await page.setProps({ bans: turn([passed(2), banned(3, SLICES[0]!)], 1) })

    expect(animated('[data-party="2"]')).toBe(1)
    expect(animated('[data-party="3"]')).toBe(0)
    expect(animate.mock.contexts.filter((element: Element) => element.matches('[data-party="2"] [data-stamp]'))).toHaveLength(1)
  })

  it('plays nothing for a ban the page finds already made (a load, a late join)', async () => {
    await show(turn([banned(3, SLICES[3]!)], 3))

    expect(animated('[data-stamp]')).toBe(0)
    expect(animated('[data-party]')).toBe(0)
  })

  it('lands the stamp without a scale under reduced motion', async () => {
    motion('reduced')
    const page = await show(turn([open(3)], 3))
    animate.mockClear()

    await page.setProps({ bans: turn([banned(3, SLICES[3]!)], 3) })

    expect(stampCall()![0]).toEqual([{ opacity: 0 }, { opacity: 1 }])
  })

  it('swaps the title with a fade when it changes, not when the block appears', async () => {
    const page = await show(turn([open(3)], 3))
    expect(animated('h2')).toBe(0)

    await page.setProps({ bans: turn([banned(3, SLICES[3]!)], 3) })

    expect(animated('h2')).toBe(1)
  })
})
