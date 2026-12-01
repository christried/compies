import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BattleReplay from '~/components/replay/BattleReplay.vue'
import BattleReplayLayer from '~/components/replay/BattleReplayLayer.vue'
import { raceAt } from '~/utils/replay/race'
import type { BoardTeam } from '~~/shared/event'
import type { ResultView } from '~~/shared/stage'
import { EIGHT, ffaParties, LONG_NAME, teamWording, withParties } from './ffa-parties'
import { motion } from './motion'

// The Battle replay (#684, spec #1073 stories 4 to 7, 9 to 11): the full variant is one GSAP timeline with a label per game; under Reduced
// motion it is still frames, one per game, with „Weiter“; a screen reader hears that it is a replay, the calm frames' Standings and the end.
// Real GSAP in happy-dom (no layout, so no pixels are asserted); the rig is a stub.

const chunk = vi.hoisted(() => ({ fail: false }))
mockNuxtImport('loadGsap', async () => {
  const { loadGsap: real } = await vi.importActual<typeof import('~/utils/common/gsap')>('~/utils/common/gsap')
  return async () => {
    if (chunk.fail) throw new Error('chunk failed')
    return real()
  }
})

type Line = [team: number, place: number, points: number]
function result(number: number, name: string, lines: Line[]): ResultView {
  return {
    roundId: `round-${number}`,
    number,
    game: { id: `game-${number}`, name } as ResultView['game'],
    places: lines.map(([team, place, points]) => ({ team, place, points, score: null })),
    corrected: false,
    correctedAt: null,
    resultAt: '2026-11-20T20:00:00.000Z',
  }
}

const TEAMS: BoardTeam[] = [{ position: 1, name: 'Wilde Gurken' }, { position: 2, name: 'Nacht Eulen' }, { position: 3, name: 'Käse Turbo' }]
const THREE = [
  result(1, 'Rocket League', [[1, 1, 3], [2, 2, 2], [3, 3, 1]]),
  result(2, 'Mario Kart 8', [[3, 1, 3], [2, 2, 2], [1, 3, 1]]),
  result(3, 'Codenames', [[3, 1, 3], [1, 2, 2], [2, 3, 1]]),
]
/** Ends in a Tie of teams 1 and 2. */
const TIE = [
  result(1, 'Among Us', [[1, 1, 3], [2, 2, 1], [3, 3, 0]]),
  result(2, 'Gang Beasts', [[2, 1, 3], [1, 2, 1], [3, 3, 0]]),
]

const STUBS = { global: { stubs: { CompibertRig: true } } }

async function mountReplay(results: ResultView[], teams: BoardTeam[] = TEAMS, extra: Record<string, unknown> = {}) {
  const page = await mountSuspended(BattleReplay, { props: { results, teams, autoplay: false }, ...STUBS, ...extra })
  // The variant is decided once GSAP has loaded (or not), or at once under Reduced motion.
  await vi.waitFor(() => expect(page.get('[data-replay]').attributes('data-variant')).toBeDefined())
  await flushPromises()
  return page
}

const live = (page: Awaited<ReturnType<typeof mountReplay>>) => page.get('[role="status"]').text()

beforeEach(() => {
  chunk.fail = false
})
afterEach(() => vi.restoreAllMocks())

describe('the full variant', () => {
  beforeEach(() => motion('full'))

  it('is one timeline with a label per game, in order, and `end`', async () => {
    const page = await mountReplay(THREE)
    expect(page.get('[data-replay]').attributes('data-variant')).toBe('full')
    const timeline = (page.vm as unknown as { timeline: () => { labels: Record<string, number> } }).timeline()
    expect(timeline.labels).toEqual({ g0: raceAt(0), g1: raceAt(1), g2: raceAt(2), end: raceAt(3) })
  })

  it('has 30 game labels for 30 games', async () => {
    const thirty = Array.from({ length: 30 }, (_, index) => result(index + 1, `Spiel ${index + 1}`, [[1 + (index % 3), 1, 3]]))
    const page = await mountReplay(thirty)
    const timeline = (page.vm as unknown as { timeline: () => { labels: Record<string, number> } }).timeline()
    expect(Object.keys(timeline.labels)).toEqual([...Array.from({ length: 30 }, (_, index) => `g${index}`), 'end'])
  })

  it('takes one game as one label', async () => {
    const page = await mountReplay([THREE[0]!])
    const timeline = (page.vm as unknown as { timeline: () => { labels: Record<string, number> } }).timeline()
    expect(Object.keys(timeline.labels)).toEqual(['g0', 'end'])
  })

  it('stays silent while it runs and announces the end', async () => {
    const page = await mountReplay(THREE)
    expect(live(page)).toBe('')
    const timeline = (page.vm as unknown as { timeline: () => { progress: (value: number) => void } }).timeline()
    timeline.progress(1)
    await flushPromises()
    expect(live(page)).toBe('Käse Turbo gewinnt mit 7 Punkten.')
  })

  it('falls back to the calm frames when GSAP does not load', async () => {
    chunk.fail = true
    const page = await mountReplay(THREE)
    expect(page.get('[data-replay]').attributes('data-variant')).toBe('calm')
  })
})

describe('the calm variant (Reduced motion)', () => {
  beforeEach(() => motion('reduced'))

  it('shows one still frame per game and goes on with „Weiter“, to the result', async () => {
    const page = await mountReplay(THREE)
    const step = () => page.get('[data-step]')
    expect(page.get('[data-replay]').attributes('data-variant')).toBe('calm')
    expect(page.find('[data-play]').exists()).toBe(false)
    expect(step().text()).toBe('Start')
    expect(page.get('[data-counter]').text()).toBe('Start')
    expect(page.findAll('[data-points]').map(points => points.text())).toEqual(['0', '0', '0'])

    await step().trigger('click')
    expect(page.get('[data-counter]').text()).toBe('Spiel 1 / 3')
    expect(page.get('[data-cut]').text()).toContain('Rocket League')
    expect(page.findAll('[data-points]').map(points => points.text())).toEqual(['3', '2', '1'])
    expect(step().text()).toBe('Weiter')

    await step().trigger('click')
    expect(page.get('[data-cut]').text()).toContain('Mario Kart 8')
    expect(page.findAll('[data-points]').map(points => points.text())).toEqual(['4', '4', '4'])
    expect(step().text()).toBe('Weiter')

    await step().trigger('click')
    expect(page.findAll('[data-points]').map(points => points.text())).toEqual(['6', '5', '7'])
    expect(step().text()).toBe('Ergebnis')
    await step().trigger('click')
    expect(page.get('[data-cut]').text()).toContain('Käse Turbo')
    expect(page.get('[data-finale]').text()).toBe('Käse Turbo gewinnt mit 7 Punkten.')
    expect(page.findAll('[data-crown]')).toHaveLength(1)
    expect(step().text()).toBe('Fertig')
  })

  it('reads each game\'s Standings to a screen reader, then the end', async () => {
    const page = await mountReplay(THREE)
    expect(live(page)).toBe('')
    await page.get('[data-step]').trigger('click')
    expect(live(page)).toBe('Nach Spiel 1, Rocket League: 1. Wilde Gurken, 3 Punkte; 2. Nacht Eulen, 2 Punkte; 3. Käse Turbo, 1 Punkt.')
    await page.get('[data-step]').trigger('click')
    expect(live(page)).toBe('Nach Spiel 2, Mario Kart 8: 1. Wilde Gurken, 4 Punkte; 1. Nacht Eulen, 4 Punkte; 1. Käse Turbo, 4 Punkte.')
    await page.get('[data-step]').trigger('click')
    await page.get('[data-step]').trigger('click')
    expect(live(page)).toBe('Käse Turbo gewinnt mit 7 Punkten.')
    await page.get('[data-restart]').trigger('click')
    expect(page.get('[data-counter]').text()).toBe('Start')
    expect(live(page)).toBe('')
  })

  it('ends a Tie with every Winner crowned and in front, the others dimmed', async () => {
    const page = await mountReplay(TIE)
    for (let index = 0; index < 3; index++) await page.get('[data-step]').trigger('click')
    expect(page.findAll('[data-crown]')).toHaveLength(2)
    const tokens = page.findAll('[data-token]')
    expect(tokens.map(token => token.attributes('style')?.includes('scale(1.25)'))).toEqual([true, true, false])
    expect(tokens[2]!.attributes('style')).toContain('opacity: 0.6')
    expect(page.get('[data-cut]').text()).toContain('Wilde Gurken & Nacht Eulen')
    expect(live(page)).toBe('Unentschieden! Wilde Gurken und Nacht Eulen gewinnen mit je 4 Punkten.')
  })
})

describe('what a screen reader hears of it', () => {
  beforeEach(() => motion('reduced'))

  it('says that it is a replay, and hides the race itself', async () => {
    const page = await mountReplay(THREE)
    expect(page.get('.sr-only').text()).toBe('Spiel für Spiel, wie sich die Tabelle bis zum Ende bewegt hat.')
    expect(page.get('ol').element.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(page.get('[data-token]').element.closest('[aria-hidden="true"]')).not.toBeNull()
  })

  it('names the layer „Battle-Replay“ and describes it', async () => {
    const page = await mountSuspended(BattleReplayLayer, { props: { open: true, view: { results: THREE, teams: TEAMS } }, ...STUBS })
    await flushPromises()
    const layer = document.querySelector<HTMLElement>('[data-replay-layer]')!
    expect(layer.getAttribute('role')).toBe('dialog')
    expect(document.getElementById(layer.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Battle-Replay')
    expect(document.getElementById(layer.getAttribute('aria-describedby')!)!.textContent!.trim()).toBe('Spiel für Spiel, wie sich die Tabelle bis zum Ende bewegt hat.')
    page.unmount()
  })
})

describe('the layer', () => {
  beforeEach(() => motion('reduced'))

  it('shows nothing while closed', async () => {
    await mountSuspended(BattleReplayLayer, { props: { open: false, view: { results: THREE, teams: TEAMS } }, ...STUBS })
    expect(document.querySelector('[data-replay-layer]')).toBeNull()
  })

  it('asks to close with its close button and with Escape', async () => {
    const page = await mountSuspended(BattleReplayLayer, { props: { open: true, view: { results: THREE, teams: TEAMS } }, ...STUBS })
    await flushPromises()
    document.querySelector<HTMLButtonElement>('[data-replay-layer] button[aria-label="Schließen"]')!.click()
    expect(page.emitted('close')).toHaveLength(1)
    document.querySelector('[data-replay-layer]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(page.emitted('close')).toHaveLength(2)
    page.unmount()
  })
})

describe('a free-for-all Event', () => {
  beforeEach(() => motion('reduced'))

  it('shows each lane\'s Player: their picture on the token and their Display name, the longest in full', async () => {
    const lines: Line[] = EIGHT.map((_, index) => [index + 1, index + 1, 8 - index])
    const page = await mountReplay([result(1, 'Pummel Party', lines)], EIGHT.map((_, index) => ({ position: index + 1, name: null })), withParties(ffaParties(EIGHT)))
    expect(page.findAll('[data-lane-name]').map(name => name.text())).toEqual(EIGHT)
    expect(page.text()).toContain(LONG_NAME)
    expect(page.findAll('[data-token]').map(token => token.find('[data-party-picture]').exists())).toEqual(EIGHT.map(() => true))
    await page.get('[data-step]').trigger('click')
    await page.get('[data-step]').trigger('click')
    expect(teamWording(page.text() + live(page))).toEqual([])
    expect(live(page)).toBe('Kiki gewinnt mit 8 Punkten.')
  })
})
