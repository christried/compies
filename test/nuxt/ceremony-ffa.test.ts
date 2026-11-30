import { mountSuspended } from '@nuxt/test-utils/runtime'
import { useNuxtApp } from '#app'
import { afterEach, describe, expect, it } from 'vitest'
import AwardCeremony from '~/components/ceremony/AwardCeremony.vue'
import CeremonyStandingRow from '~/components/ceremony/CeremonyStandingRow.vue'
import { ceremonyLayout, ceremonyModel, type CeremonyModel } from '~/utils/ceremony/ceremony'
import { buildRun, runGeometry, runPartsOf } from '~/utils/ceremony/ceremony-run'
import { loadGsap } from '~/utils/common/gsap'
import type { Translate } from '~/utils/setup/settings-summary'
import type { Parties } from '~/utils/board/party-face'
import { ceremonyTimeline } from '~~/shared/ceremony'
import { memberView, restoreScreen, stubScreen } from './event-page'
import { EIGHT, ffaParties, LONG_NAME, teamWording } from './ffa-parties'

// The Award ceremony of a finished free-for-all Event (#1058, spec #1053 stories 29 and 32, 23-alle-gegen-alle § E): the Winner is one Player with
// their picture on a card of their own, a Tie is several Players, and the rows below are Players. The model is the real `ceremonyModel` of the
// Parties the Event page hands down; the run is the real Pokal-Lauf on the rendered parts, so the picture pops where a Teams Winner's people pop.

/** The app's own `t`: the locale file is compiled in this environment. */
const t: Translate = (key, named = {}, plural) => {
  const i18n = useNuxtApp().$i18n as unknown as { t: (key: string, named: Record<string, unknown>, plural?: number) => string }
  return plural === undefined ? i18n.t(key, named) : i18n.t(key, named, plural)
}

/** Standings of `parties` Players, the first `winners` of them on rank 1. */
const standingsOf = (players: number, winners: number) => Array.from({ length: players }, (_, index) => ({ team: index + 1, rank: index < winners ? 1 : index + 1, points: index < winners ? 30 : 30 - index }))
const CEREMONY = { startsAt: '2090-10-30T20:00:01.500Z', endsAt: '2090-10-30T20:00:20.000Z', gag: 'bonk' as const }

/** The model of a finished free-for-all Event with `names` on Seats 1, 2, …, the first `winners` of them on rank 1; `viewer` is the viewer's Seat. */
function modelOf(names: readonly string[], winners: number, viewer = 0): CeremonyModel {
  const parties: Parties = ffaParties(names, viewer)
  return ceremonyModel({ standings: standingsOf(names.length, winners), members: parties.members.map(member => memberView(member)), teams: [...parties.teams], ceremony: CEREMONY }, t, parties)!
}

async function mountStage(model: CeremonyModel, wide: boolean) {
  stubScreen(wide)
  const layout = ceremonyLayout(model.winners.length, model.rows.length, wide)
  const page = await mountSuspended(AwardCeremony, { props: { model, headingId: 'h', state: 'idle', layout }, global: { stubs: { CompibertRig: true } } })
  return { page, layout }
}

afterEach(() => restoreScreen())

describe('one Winner (story 29)', () => {
  it('celebrates the Player on one card with their 120 px picture and „Gewonnen!“, and calls nobody a team', async () => {
    const { page } = await mountStage(modelOf(EIGHT, 1), true)
    const card = page.get('[data-part="card"]')

    expect(page.get('[data-part="banner"]').text()).toBe('Gewonnen!')
    expect(page.findAll('[data-part="card"]')).toHaveLength(1)
    expect(card.get('[data-part="winner-name"]').text()).toBe('Kiki')
    expect(card.get('[data-part="person"]').find('span[aria-hidden="true"]').attributes('style')).toContain('width: 120px')
    expect(card.text()).toContain('30 P.')
    expect(card.text()).toContain('SIEGER')
    // No list of people under the card: a Party is one person.
    expect(page.find('ul[aria-label="Die Leute der Sieger"]').exists()).toBe(false)
    expect(teamWording(page.text())).toEqual([])
  })

  it('names every other Player in the rows, the longest name in full, and marks the viewer\'s own with „Du“', async () => {
    const { page } = await mountStage(modelOf(EIGHT, 1, 3), true)
    const rows = page.findAll('[data-part="row"]')

    expect(rows).toHaveLength(7)
    expect(rows[1]!.text()).toContain(LONG_NAME)
    expect(rows[1]!.find('[data-you]').exists()).toBe(true)
    expect(rows[0]!.find('[data-you]').exists()).toBe(false)
    expect(rows[0]!.find('[data-party-picture]').exists()).toBe(true)
  })

  it('puts „Du“ on the card when the viewer won', async () => {
    const { page } = await mountStage(modelOf(['Kiki', 'Bo'], 1, 1), false)

    expect(page.get('[data-part="card"]').find('[data-you]').exists()).toBe(true)
  })

  it('pops the picture in at the members\' moment, as the Teams run pops the people (the run, its moments and its sound unchanged)', async () => {
    const { page } = await mountStage(modelOf(EIGHT, 1), true)
    const parts = runPartsOf(page.element as HTMLElement)!
    const gsap = await loadGsap()
    const shape = { partyCount: 8, winners: 1, grid: false, gag: 'bonk' as const }
    const box = { stage: { width: 1000, height: 600 }, card: { left: 300, top: 120, width: 320 }, compibert: { width: 150, height: 128 } }
    const timeline = buildRun(gsap, parts, runGeometry(box), { ...shape, rigState: () => {}, onBurst: () => {} })

    expect(parts.people).toHaveLength(1)
    expect(parts.card.contains(parts.people[0]!)).toBe(true)
    timeline.time(ceremonyTimeline(shape).membersAtMs / 1000 - 0.01)
    expect(gsap.getProperty(parts.people[0]!, 'scale')).toBe(0)
    timeline.time(ceremonyTimeline(shape).endMs / 1000)
    expect(gsap.getProperty(parts.people[0]!, 'scale')).toBe(1)
  })
})

describe('a Tie (story 29)', () => {
  it('stands two Players on a chain of cards under the plate, each with their picture as their one person', async () => {
    const { page, layout } = await mountStage(modelOf(['Kiki', LONG_NAME, 'Bo', 'Dana', 'Emre'], 2), true)
    const parts = runPartsOf(page.element as HTMLElement)!

    expect(layout.stage).toBe('chain')
    expect(page.get('[data-part="banner"]').text()).toBe('Siegerehrung!')
    expect(page.findAll('[data-part="winner-name"]').map(name => name.text())).toEqual(['Kiki', LONG_NAME])
    expect(parts.tie!.parties.map(party => party.length)).toEqual([1, 1])
    expect(parts.tie!.cards.every((card, index) => card.contains(parts.tie!.parties[index]![0]!))).toBe(true)
    expect(page.get('[data-part="party"] span[aria-hidden="true"]').attributes('style')).toContain('width: 96px')
    expect(teamWording(page.text())).toEqual([])
  })

  it('stands three Players on a phone as a grid of cards, each picture the stack the run pops', async () => {
    const { page, layout } = await mountStage(modelOf(EIGHT, 3), false)
    const parts = runPartsOf(page.element as HTMLElement)!

    expect(layout.stage).toBe('grid')
    expect(parts.tie!.stacks).toHaveLength(3)
    expect(parts.tie!.cards.every((card, index) => card.contains(parts.tie!.stacks[index]!))).toBe(true)
    expect(page.findAll('[data-part="row"]')).toHaveLength(5)
    expect(teamWording(page.text())).toEqual([])
  })

  it('stands three Players on a wide screen as a chain, and pops them left to right 0.2 s apart', async () => {
    const { page } = await mountStage(modelOf(EIGHT, 3), true)
    const parts = runPartsOf(page.element as HTMLElement)!
    const gsap = await loadGsap()
    const shape = { partyCount: 8, winners: 3, grid: false, gag: 'bonk' as const }
    const cards = [0, 1, 2].map(index => ({ left: 100 + 270 * index, top: 200, width: 220, height: 220 }))
    const box = { stage: { width: 1000, height: 700 }, card: cards[0]!, compibert: { width: 150, height: 128 }, tie: { grid: false, cards, plate: { left: 100, top: 150, width: 756, height: 40 } } }
    const timeline = buildRun(gsap, parts, runGeometry(box), { ...shape, rigState: () => {}, onBurst: () => {} })
    const membersAt = ceremonyTimeline(shape).membersAtMs / 1000
    const people = parts.tie!.parties.map(party => party[0]!)

    timeline.time(membersAt + 0.1)
    expect(people.map(person => Number(gsap.getProperty(person, 'scale')) > 0)).toEqual([true, false, false])
    timeline.time(ceremonyTimeline(shape).endMs / 1000)
    expect(people.map(person => gsap.getProperty(person, 'scale'))).toEqual([1, 1, 1])
  })
})

describe('a free-for-all row on its own', () => {
  it.each(['side', 'below', 'chips'] as const)('shows the Player\'s picture in place of the swatch in the %s variant', async (variant) => {
    const [row] = modelOf(['Kiki', 'Bo'], 1, 2).rows
    const page = await mountSuspended(CeremonyStandingRow, { props: { row: row!, variant } })

    expect(page.find('i').exists()).toBe(false)
    expect(page.find('[data-party-picture]').exists()).toBe(true)
    expect(page.text()).toContain('Bo')
    expect(page.find('[data-you]').exists()).toBe(true)
  })
})
