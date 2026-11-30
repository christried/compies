import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATCHUP_PILL_TRANSITION, catchupFade, catchupStamp, MARK_CARD_CLASS, MARK_CHIP_CLASS, pickFlip, resultRowIn } from '~/utils/rounds/catchup-motion'

// The motion of a catch-up turn (24-aufholjagd § 04-motion addition): what each helper asks the Web Animations API for, its curve and duration from the
// tokens, and its calm twin under reduced motion. happy-dom has no stylesheet, so the tokens are the helpers' fallbacks, which are the tokens' values.

const POP = 'cubic-bezier(.34,1.56,.64,1)'
const OUT = 'cubic-bezier(.16,1,.3,1)'
const SLOW = 360
const BASE = 220

let animate: ReturnType<typeof vi.fn>
const original = Element.prototype.animate
/** The page's motion setting, as the tokens put it in `--cp-motion`. */
function motion(value: 'full' | 'reduced') {
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? value : '') } as CSSStyleDeclaration)
}
const call = (index = 0) => ({ keyframes: animate.mock.calls[index]![0] as Keyframe[], options: animate.mock.calls[index]![1] as KeyframeAnimationOptions })

beforeEach(() => {
  animate = vi.fn()
  Element.prototype.animate = animate as unknown as typeof Element.prototype.animate
})
afterEach(() => {
  Element.prototype.animate = original
  vi.restoreAllMocks()
})

describe('catchupStamp („Gebannt“, „Kein Ban“, „Veto“)', () => {
  it('lands from 2.2 times its size in dur-slow on ease-pop, held at its first frame until it starts', () => {
    motion('full')
    catchupStamp(document.createElement('span'))

    expect(call().keyframes).toEqual([{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }])
    expect(call().options).toMatchObject({ duration: SLOW, easing: POP, fill: 'backwards' })
  })

  it('fades in without a scale under reduced motion, in dur-base on ease-out', () => {
    motion('reduced')
    catchupStamp(document.createElement('span'))

    expect(call().keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }])
    expect(call().keyframes.some(frame => 'transform' in frame)).toBe(false)
    expect(call().options).toMatchObject({ duration: BASE, easing: OUT })
  })
})

describe('catchupFade (the result cross-fade, the title swap)', () => {
  it('fades in over dur-base on ease-out, in full and reduced motion alike (an opacity is no motion)', () => {
    motion('full')
    catchupFade(document.createElement('div'))
    motion('reduced')
    catchupFade(document.createElement('div'))

    for (const index of [0, 1]) {
      expect(call(index).keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }])
      expect(call(index).options).toMatchObject({ duration: BASE, easing: OUT })
    }
  })
})

describe('pickFlip (the marked card into the result cover)', () => {
  const FROM = { left: 40, top: 300, width: 160, height: 120 }
  const TO = { left: 20, top: 100, width: 112, height: 72 }

  it('draws the cover at the card first and brings it to its place in dur-slow on ease-out', () => {
    motion('full')
    pickFlip(document.createElement('img'), FROM, TO)

    expect(call().keyframes).toEqual([
      { transform: `translate(20px, 200px) scale(${160 / 112}, ${120 / 72})`, transformOrigin: '0 0' },
      { transform: 'none', transformOrigin: '0 0' },
    ])
    expect(call().options).toMatchObject({ duration: SLOW, easing: OUT })
  })

  it('does nothing under reduced motion: the cover is at its place at once', () => {
    motion('reduced')
    pickFlip(document.createElement('img'), FROM, TO)

    expect(animate).not.toHaveBeenCalled()
  })

  it('does nothing for a cover that has no box yet (nothing to scale to)', () => {
    motion('full')
    pickFlip(document.createElement('img'), FROM, { ...TO, width: 0 })

    expect(animate).not.toHaveBeenCalled()
  })
})

describe('the mark', () => {
  it('a chip swaps its fill and border in dur-fast on ease-snap; reduced motion swaps at once', () => {
    expect(MARK_CHIP_CLASS.split(' ')).toEqual(['transition-colors', 'dur-fast', 'ease-snap', 'motion-reduce:transition-none', 'reduced:transition-none'])
  })

  it('a card lifts with its shadow in dur-base on ease-out and swaps its border in dur-fast on ease-snap; reduced motion swaps at once', () => {
    const [transition, ...rest] = MARK_CARD_CLASS.split(' ')
    expect(transition).toBe('[transition:translate_var(--cp-dur-base)_var(--cp-ease-out),box-shadow_var(--cp-dur-base)_var(--cp-ease-out),border-color_var(--cp-dur-fast)_var(--cp-ease-snap)]')
    expect(rest).toEqual(['motion-reduce:transition-none', 'reduced:transition-none'])
  })
})

describe('the Standings’ catch-up pill', () => {
  it('comes and goes with its opacity and a scale from .9 in dur-base on ease-out; reduced motion keeps the opacity only', () => {
    expect(CATCHUP_PILL_TRANSITION).toEqual({
      enterActiveClass: 'transition-[opacity,scale] dur-base ease-out',
      enterFromClass: 'opacity-0 scale-90 motion-reduce:scale-100 reduced:scale-100',
      leaveActiveClass: 'transition-[opacity,scale] dur-base ease-out',
      leaveToClass: 'opacity-0 scale-90 motion-reduce:scale-100 reduced:scale-100',
    })
  })
})

// Pick & Ban's reveal (#1069, 25-pick-und-ban § 04-motion addition „Reveal“): after the tiles turn, the result rows come in one after the other.
describe('resultRowIn (a result row of a Pick & Ban reveal)', () => {
  it('rises 8 px and fades in over dur-base on ease-out, each row a stagger later, the stagger capped', () => {
    motion('full')
    resultRowIn(document.createElement('li'), 0)
    resultRowIn(document.createElement('li'), 2)
    resultRowIn(document.createElement('li'), 40)

    expect(call(0).keyframes).toEqual([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }])
    expect(call(0).options).toMatchObject({ duration: BASE, easing: OUT, delay: 0, fill: 'backwards' })
    expect(call(1).options).toMatchObject({ delay: 80 })
    expect(call(2).options).toMatchObject({ delay: 400 })
  })

  it('fades only under reduced motion, all rows together', () => {
    motion('reduced')
    resultRowIn(document.createElement('li'), 3)

    expect(call().keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }])
    expect(call().options).toMatchObject({ duration: 200, delay: 0 })
  })
})
