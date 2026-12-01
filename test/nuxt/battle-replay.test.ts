import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BattleReplay from '~/components/replay/BattleReplay.vue'
import BattleReplayLayer from '~/components/replay/BattleReplayLayer.vue'
import { loadGsap, type Gsap } from '~/utils/common/gsap'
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

type Timeline = ReturnType<Gsap['timeline']>
type Tween = ReturnType<Gsap['to']>
const timelineOf = (page: Awaited<ReturnType<typeof mountReplay>>) => (page.vm as unknown as { timeline: () => Timeline }).timeline()
/** The tweens of the built timeline that move `element`, with what CODING_STANDARDS § Motion asks of them: start, duration, ease, vars. */
function tweensOn(timeline: Timeline, element: Element) {
  return (timeline.getChildren(true, true, false) as Tween[])
    .filter(tween => tween.targets().includes(element))
    .map(tween => ({ at: ms(tween.startTime()), duration: tween.duration(), ease: tween.vars.ease, vars: tween.vars }))
}
/** A track 400 px wide: happy-dom has no layout. 42 px tokens (3 lanes): x = 4 + 306 × points / top score. */
/** A time on the timeline, to the millisecond. */
const ms = (seconds: number) => Math.round(seconds * 1000) / 1000
const wideTrack = () => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)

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

  it('draws the lanes in from the left: 0.5 s on power2.out', async () => {
    const page = await mountReplay(THREE)
    const lane = tweensOn(timelineOf(page), page.get('[data-lane]').element)
    // 0.5 s each, staggered over 0.3 s: 0.8 s for the three.
    expect(lane).toEqual([expect.objectContaining({ at: 0, duration: 0.8, ease: 'power2.out', vars: expect.objectContaining({ scaleX: 1, duration: 0.5, stagger: 0.15 }) })])
  })

  it('pops each game\'s cut-in in on back.out(2.5) for 0.2 s and takes it away on power2.in for 0.18 s at 1.15', async () => {
    const page = await mountReplay(THREE)
    const cut = tweensOn(timelineOf(page), page.get('[data-cut]').element)
    expect(cut.filter(tween => tween.at === ms(raceAt(1))).map(({ duration, ease }) => ({ duration, ease }))).toEqual([{ duration: 0.2, ease: 'back.out(2.5)' }])
    expect(cut.filter(tween => tween.at === ms(raceAt(1) + 1.15)).map(({ duration, ease }) => ({ duration, ease }))).toEqual([{ duration: 0.18, ease: 'power2.in' }])
    // The end's cut-in, with the Winners, in 0.25 s.
    expect(cut.filter(tween => tween.at === ms(raceAt(3))).map(({ duration, ease }) => ({ duration, ease }))).toEqual([{ duration: 0.25, ease: 'back.out(2.5)' }])
  })

  it('moves the tokens to their points in 0.5 s on power2.inOut, staggered by 0.03 s, and hops the game\'s winner', async () => {
    wideTrack()
    const page = await mountReplay(THREE)
    const timeline = timelineOf(page)
    const tokens = page.findAll('[data-token]').map(token => token.element)
    // Game 2 (Mario Kart 8): totals 4, 4, 4 of a top score of 7.
    const moves = tokens.map(token => tweensOn(timeline, token).find(tween => tween.at >= raceAt(1) && tween.at < raceAt(2) && 'x' in tween.vars)!)
    expect(moves.map(({ at, duration, ease, vars }) => ({ at, duration, ease, x: vars.x }))).toEqual([0, 1, 2].map(party => ({
      at: ms(raceAt(1) + 0.35 + party * 0.03), duration: 0.5, ease: 'power2.inOut', x: 4 + 306 * 4 / 7,
    })))
    // Käse Turbo won it: it hops 4 × 0.12 s on power1.out.
    const hop = tweensOn(timeline, tokens[2]!).find(tween => tween.at === ms(raceAt(1) + 0.4))!
    expect({ duration: hop.duration, ease: hop.ease, y: hop.vars.y, repeat: hop.vars.repeat, yoyo: hop.vars.yoyo }).toEqual({ duration: 0.12, ease: 'power1.out', y: -10, repeat: 3, yoyo: true })
  })

  it('ends with every Winner scaled to 1.25 on back.out(3) in 0.35 s, a crown dropping on each on back.out(2) in 0.4 s, the others dimmed', async () => {
    const page = await mountReplay(TIE)
    const timeline = timelineOf(page)
    const tokens = page.findAll('[data-token]').map(token => token.element)
    const crowns = page.findAll('[data-crown]').map(crown => crown.element)
    const end = ms(raceAt(2))
    for (const winner of [tokens[0]!, tokens[1]!]) {
      expect(tweensOn(timeline, winner).filter(tween => tween.at === end).map(({ duration, ease, vars }) => ({ duration, ease, scale: vars.scale }))).toEqual([{ duration: 0.35, ease: 'back.out(3)', scale: 1.25 }])
    }
    expect(tweensOn(timeline, tokens[2]!).filter(tween => tween.at === end).map(({ duration, vars }) => ({ duration, opacity: vars.opacity }))).toEqual([{ duration: 0.35, opacity: 0.6 }])
    for (const crown of [crowns[0]!, crowns[1]!]) {
      expect(tweensOn(timeline, crown).map(({ at, duration, ease, vars }) => ({ at, duration, ease, y: vars.y }))).toEqual([{ at: ms(end + 0.1), duration: 0.4, ease: 'back.out(2)', y: 0 }])
    }
    expect(tweensOn(timeline, crowns[2]!)).toEqual([])
  })

  /** The end pose: the Winners (teams 1 and 2 of the Tie, 4 points each) at the right end at 1.25 and crowned, team 3 at the start, dimmed. */
  async function expectEndPose(page: Awaited<ReturnType<typeof mountReplay>>) {
    const gsap = await loadGsap()
    const tokens = page.findAll('[data-token]').map(token => token.element)
    const crowns = page.findAll('[data-crown]').map(crown => crown.element)
    expect(tokens.map(token => [gsap.getProperty(token, 'x'), gsap.getProperty(token, 'scale'), gsap.getProperty(token, 'opacity')])).toEqual([[310, 1.25, 1], [310, 1.25, 1], [4, 1, 0.6]])
    expect(page.findAll('[data-points]').map(points => gsap.getProperty(points.element, 'x'))).toEqual([310 + 42 + 16, 310 + 42 + 16, 4 + 42 + 10])
    expect(crowns.map(crown => [gsap.getProperty(crown, 'x'), gsap.getProperty(crown, 'y'), gsap.getProperty(crown, 'opacity')])).toEqual([[314, 0, 1], [314, 0, 1], [expect.any(Number), expect.any(Number), 0]])
    expect(page.get('[data-cut]').text()).toContain('Wilde Gurken und Nacht Eulen')
    expect(live(page)).toBe('Unentschieden! Wilde Gurken und Nacht Eulen gewinnen mit je 4 Punkten.')
  }

  it('lands on the end pose when it has run', async () => {
    wideTrack()
    const page = await mountReplay(TIE)
    timelineOf(page).progress(1)
    await flushPromises()
    await expectEndPose(page)
  })

  it('goes game by game with „Nächstes Spiel“, and from the last game to the end pose', async () => {
    wideTrack()
    const page = await mountReplay(TIE)
    const gsap = await loadGsap()
    const xs = () => page.findAll('[data-token]').map(token => gsap.getProperty(token.element, 'x'))
    await page.get('[data-next]').trigger('click')
    expect(page.get('[data-counter]').text()).toBe('Spiel 1 / 2')
    expect(xs()).toEqual([4, 4, 4])
    await page.get('[data-next]').trigger('click')
    expect(page.get('[data-counter]').text()).toBe('Spiel 2 / 2')
    // After game 1: 3, 1 and 0 of 4.
    expect(xs()).toEqual([4 + 306 * 3 / 4, 4 + 306 / 4, 4])
    expect(page.findAll('[data-points]').map(points => points.text())).toEqual(['3', '1', '0'])
    await page.get('[data-next]').trigger('click')
    await flushPromises()
    await expectEndPose(page)
    expect(page.get('[data-replay]').attributes('data-state')).toBe('done')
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
    // In front: the Winners at the top score's place (94 px short of the right edge for 42 px tokens), team 3 at the start.
    expect(tokens.map(token => (token.element as HTMLElement).style.left)).toEqual(['calc(-90px + 100%)', 'calc(-90px + 100%)', 'calc(4px + 0%)'])
    expect(page.findAll('[data-crown]').map(crown => (crown.element as HTMLElement).style.left)).toEqual(['calc(calc(-90px + 100%) + 4px)', 'calc(calc(-90px + 100%) + 4px)'])
    expect(page.get('[data-cut]').text()).toContain('Wilde Gurken und Nacht Eulen')
    expect(live(page)).toBe('Unentschieden! Wilde Gurken und Nacht Eulen gewinnen mit je 4 Punkten.')
  })

  it('cross-fades from one still frame to the next in 0.2 s', async () => {
    const animate = vi.spyOn(Element.prototype, 'animate')
    const page = await mountReplay(THREE)
    await page.get('[data-step]').trigger('click')
    await page.get('[data-step]').trigger('click')
    const fades = animate.mock.calls.flatMap((call, index) => (call[1] && typeof call[1] === 'object' && call[1].duration === 200 ? [{ keyframes: call[0], options: call[1], element: animate.mock.contexts[index] as HTMLElement }] : []))
    expect(fades).toHaveLength(2)
    // The outgoing frame, a still copy over the new one, fades out linearly: the one before the step (after game 1: 3, 2, 1).
    expect(fades[1]!.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }])
    expect(fades[1]!.options).toMatchObject({ duration: 200, easing: 'linear' })
    expect(fades[1]!.element.getAttribute('aria-hidden')).toBe('true')
    expect(fades[1]!.element.textContent!.replace(/\s+/g, '')).toContain('321')
    // The copy is no part of the frame: the frame shows game 2's points once.
    expect(page.findAll('[data-points]').map(points => points.text())).toEqual(['4', '4', '4'])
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

  it('names the layer „Replay“, the glossary\'s UI word, and describes it', async () => {
    const page = await mountSuspended(BattleReplayLayer, { props: { open: true, view: { results: THREE, teams: TEAMS } }, ...STUBS })
    await flushPromises()
    const layer = document.querySelector<HTMLElement>('[data-replay-layer]')!
    expect(layer.getAttribute('role')).toBe('dialog')
    expect(document.getElementById(layer.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Replay')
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
    document.querySelector('[data-replay-layer]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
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
