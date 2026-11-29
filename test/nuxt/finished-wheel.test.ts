import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import type { DOMWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FinishedWheel from '~/components/rounds/FinishedWheel.vue'
import { GAME_NAME_MAX } from '~~/shared/game'
import type { FinishedWheelView } from '~~/shared/stage'
import { motion } from './motion'

// The finished Event's uncovered wheel (#1031, 21-spieleabend § FinishedWheel): the Lucky Wheel itself, read-only, with the games' real names, the list
// of the same names, how many games were drawn and the jump to the Spielverlauf. When it appears live (`reveal`), the placeholder names flip to the real
// ones, staggered (04-motion „Reveal transform“), or crossfade at once under reduced motion, and the region announces the uncover once.

const wheelOf = (...names: string[]): FinishedWheelView => ({ slices: names.map((name, index) => ({ id: `g${index}`, name })), drawn: 3 })
const TWO = wheelOf('Overcooked 2', 'Gang Beasts')

interface Call { target: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions }
let calls: Call[]
let finish: () => void
const realAnimate = Element.prototype.animate

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined
async function mount(wheel: FinishedWheelView, props: { reveal?: boolean, hostName?: string } = {}) {
  page = await mountSuspended(FinishedWheel, { props: { wheel, hostName: 'Kaktus', reveal: false, ...props } })
  await flushPromises()
  return page
}
const text = () => page!.text().replace(/\s+/g, ' ')
const labels = (prefix = 'wheel-label-') => page!.findAll(`[data-testid^="${prefix}"]`).map((label: DOMWrapper<Element>) => label.text())

beforeEach(() => {
  calls = []
  let resolve: () => void = () => {}
  const finished = new Promise<void>(done => (resolve = done))
  finish = () => resolve()
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
    calls.push({ target: this, keyframes, options })
    return { finished, cancel() {} }
  } as unknown as typeof Element.prototype.animate
})

afterEach(() => {
  page?.unmount()
  page = undefined
  Element.prototype.animate = realAnimate
  vi.restoreAllMocks()
})

describe('the finished wheel', () => {
  it('shows the wheel with the real names, the list, who uncovered it and how many games were drawn', async () => {
    await mount(TWO)

    expect(page!.get('h2').text()).toBe('Das Rad')
    // No badge: the line under the heading already says the wheel was uncovered (the operator's decision on the hand-off).
    expect(text()).not.toContain('Aufgedeckt')
    expect(text()).toContain('Kaktus hat das Rad aufgedeckt. Gedreht wird hier nicht mehr.')
    expect(labels()).toEqual(['Overcooked 2', 'Gang Beasts'])
    expect(text()).toContain('Noch auf dem Rad · 2')
    expect(page!.findAll('li').map((item: DOMWrapper<Element>) => item.text())).toEqual(['Overcooked 2', 'Gang Beasts'])
    expect(text()).toContain('3 Spiele wurden gezogen.')
    expect(page!.get('[role="img"]').attributes('aria-label')).toBe('Das Rad mit 2 Spielen: Overcooked 2, Gang Beasts.')
    expect(page!.get('section').attributes('aria-labelledby')).toBe(page!.get('h2').attributes('id'))
  })

  it('offers nothing to spin or press: no button, no flapper, no Compibert, nothing to focus on the wheel', async () => {
    await mount(TWO)

    expect(page!.findAll('button')).toHaveLength(0)
    expect(page!.find('[data-testid="wheel-flapper"]').exists()).toBe(false)
    expect(page!.find('[data-testid="wheel-mascot"]').exists()).toBe(false)
    expect(page!.find('[data-testid="wheel-card"]').exists()).toBe(false)
    expect(page!.findAll('[tabindex]').filter((element: DOMWrapper<Element>) => element.attributes('tabindex') !== '-1')).toHaveLength(0)
    // The one link jumps to the Spielverlauf, as the Head's jump link does.
    const links = page!.findAll('a')
    expect(links.map((link: DOMWrapper<Element>) => link.text())).toEqual(['Zum Spielverlauf'])
  })

  it('names a single game and a single drawn game in the singular', async () => {
    await mount({ slices: [{ id: 'g0', name: 'Codenames' }], drawn: 1 })

    expect(labels()).toEqual(['Codenames'])
    expect(text()).toContain('Ein Spiel wurde gezogen.')
    expect(page!.get('[role="img"]').attributes('aria-label')).toBe('Das Rad mit 1 Spiel: Codenames.')
  })

  it('shows an empty wheel when every game was drawn: no list, no slices', async () => {
    await mount({ slices: [], drawn: 4 })

    expect(text()).toContain('Kaktus hat das Rad aufgedeckt. Es ist leer: Jedes Spiel wurde gezogen.')
    expect(text()).toContain('Leer')
    expect(text()).toContain('Alle 4 Spiele wurden gezogen.')
    expect(text()).not.toContain('Noch auf dem Rad')
    expect(page!.findAll('li')).toHaveLength(0)
    expect(page!.find('[data-testid="wheel-slice"]').exists()).toBe(false)
    expect(page!.get('[role="img"]').attributes('aria-label')).toBe('Das Rad ist leer.')
  })

  it('falls back to „Der Host“ without a name', async () => {
    await mount(TWO, { hostName: '' })
    expect(text()).toContain('Der Host hat das Rad aufgedeckt.')
  })

  it('lists the longest name in full and cuts it on the wheel', async () => {
    const longest = 'W'.repeat(GAME_NAME_MAX)
    await mount(wheelOf(longest, 'Gang Beasts'))

    expect(page!.findAll('li')[0]!.text()).toBe(longest)
    expect(labels()[0]).toBe(`${'W'.repeat(21)}…`)
  })

  it('stands its labels upright on the left half of the wheel', async () => {
    await mount(wheelOf('Rechts', 'Unten', 'Links', 'Oben'))
    const transformOf = (index: number) => page!.get(`[data-testid="wheel-label-${index}"]`).element.parentElement!.getAttribute('transform')
    // Four slices: the middles lie at 45°, 135°, 225° and 315° clockwise from the top. The right half reads outward, the left half is turned half a turn.
    expect(transformOf(0)).toBe('rotate(-45 200 200)')
    expect(transformOf(1)).toBe('rotate(45 200 200)')
    expect(transformOf(2)).toBe('rotate(315 200 200)')
    expect(transformOf(3)).toBe('rotate(405 200 200)')
    expect(page!.get('[data-testid="wheel-label-0"]').attributes('text-anchor')).toBe('end')
    expect(page!.get('[data-testid="wheel-label-2"]').attributes('text-anchor')).toBe('start')
  })
})

describe('the uncover, live', () => {
  it('shows the real names at once to a viewer who opens the page later, and announces nothing', async () => {
    await mount(TWO)

    expect(calls).toEqual([])
    expect(page!.find('[data-testid^="wheel-placeholder-"]').exists()).toBe(false)
    expect(page!.get('[aria-live="polite"]').text()).toBe('')
  })

  it('flips each placeholder to its real name: 300 ms ease-in out, 300 ms ease-pop in, staggered by 40 ms per slice', async () => {
    motion('full')
    await mount(wheelOf('Overcooked 2', 'Gang Beasts', 'Codenames'), { reveal: true })

    // The copy's placeholders in their order, cut at the wheel's 22 characters as every label is.
    expect(labels('wheel-placeholder-')).toEqual(['Schießen Springen Sch…', 'Liga der Lemminge', 'Disco Disco Party Par…'])
    expect(page!.get('[aria-live="polite"]').text()).toBe('Das Rad ist aufgedeckt.')
    const outs = calls.filter(call => call.target.getAttribute('data-testid')?.startsWith('wheel-placeholder-'))
    const ins = calls.filter(call => call.target.getAttribute('data-testid')?.startsWith('wheel-label-'))
    expect(outs).toHaveLength(3)
    expect(ins).toHaveLength(3)
    for (const [index, call] of outs.entries()) {
      expect(call.keyframes).toEqual([{ transform: 'scaleY(1)' }, { transform: 'scaleY(0)' }])
      expect(call.options).toMatchObject({ duration: 300, easing: 'cubic-bezier(.7,0,.84,0)', delay: index * 40, fill: 'both' })
    }
    for (const [index, call] of ins.entries()) {
      expect(call.keyframes).toEqual([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }])
      expect(call.options).toMatchObject({ duration: 300, easing: 'cubic-bezier(.34,1.56,.64,1)', delay: index * 40 + 300, fill: 'both' })
    }

    // The flip lands on the real names: the placeholders go.
    finish()
    await flushPromises()
    expect(page!.find('[data-testid^="wheel-placeholder-"]').exists()).toBe(false)
    expect(labels()).toEqual(['Overcooked 2', 'Gang Beasts', 'Codenames'])
  })

  it('crossfades all at once in 200 ms under reduced motion', async () => {
    motion('reduced')
    await mount(TWO, { reveal: true })

    expect(calls).toHaveLength(4)
    for (const call of calls) {
      const out = call.target.getAttribute('data-testid')!.startsWith('wheel-placeholder-')
      expect(call.keyframes).toEqual(out ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }])
      expect(call.options).toMatchObject({ duration: 200, easing: 'linear', delay: 0, fill: 'both' })
    }
    expect(page!.get('[aria-live="polite"]').text()).toBe('Das Rad ist aufgedeckt.')
  })

  it('plays nothing on an empty wheel, and still announces the uncover', async () => {
    await mount({ slices: [], drawn: 4 }, { reveal: true })

    expect(calls).toEqual([])
    expect(page!.get('[aria-live="polite"]').text()).toBe('Das Rad ist aufgedeckt.')
  })
})
