import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emoteCorner, emoteCornerMs, emoteCut, emoteFlight, emotePop, emoteRing } from '~/utils/common/motion'
import { EMOTE_PAGE_WAIT_MS } from '~~/shared/emote'
import { motion } from './motion'

// The Emote's flight (#1027, 21-spieleabend § 04-motion addition › Emote flight), its calm variant in the Emote corner, the board avatar's pop and the bar's ring (#668).
// `Element.animate` is a stub that records each call with the element it ran on.

const POP = 'cubic-bezier(.34,1.56,.64,1)'
const IO = 'cubic-bezier(.65,0,.35,1)'

interface Call { element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions }
let calls: Call[]
const realAnimate = Element.prototype.animate

beforeEach(() => {
  calls = []
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
    calls.push({ element: this, keyframes, options })
    return { finished: Promise.resolve(), cancel() {} }
  } as unknown as typeof Element.prototype.animate
})

afterEach(() => {
  Element.prototype.animate = realAnimate
  vi.restoreAllMocks()
})

function parts() {
  return { outer: document.createElement('span'), sway: document.createElement('span'), pop: document.createElement('span') }
}
const on = (element: Element) => calls.filter(call => call.element === element)

describe('the flight of an Emote', () => {
  beforeEach(() => motion('full'))

  it('moves the outer element along the path, linear, for the path\'s duration', () => {
    const elements = parts()

    emoteFlight(elements, { from: 908, to: -104, duration: 3600 }, { swayMs: 3600, startRight: false })

    const [path] = on(elements.outer)
    expect(on(elements.outer)).toHaveLength(1)
    expect(path!.options).toMatchObject({ duration: 3600, easing: 'linear', fill: 'both' })
    expect(path!.keyframes[0]!.transform).toBe('translateY(908px)')
    expect(path!.keyframes.at(-1)!.transform).toBe('translateY(-104px)')
  })

  it('fades in over the first 6 %, stays to 70 % and fades out over the last 30 %', () => {
    const elements = parts()

    emoteFlight(elements, { from: 908, to: -104, duration: 3600 }, { swayMs: 3600, startRight: false })

    const { keyframes } = on(elements.outer)[0]!
    expect(keyframes.map(frame => frame.offset)).toEqual([0, 0.06, 0.7, 1])
    expect(keyframes.map(frame => frame.opacity)).toEqual([0, 1, 1, 0])
    // The path is linear over the whole run, so the keyframes between its ends lie on the line.
    expect(keyframes.map(frame => frame.transform)).toEqual(['translateY(908px)', 'translateY(847.28px)', 'translateY(199.6px)', 'translateY(-104px)'])
  })

  it('pops the picture from .6 to 1 in 240 ms on --cp-ease-pop', () => {
    const elements = parts()

    emoteFlight(elements, { from: 908, to: -104, duration: 3600 }, { swayMs: 3600, startRight: false })

    const [pop] = on(elements.pop)
    expect(pop!.keyframes).toEqual([{ transform: 'scale(.6)' }, { transform: 'scale(1)' }])
    expect(pop!.options).toMatchObject({ duration: 240, easing: POP })
  })

  it('sways three times, a third of the full flight each, there and back on --cp-ease-io', () => {
    const elements = parts()

    emoteFlight(elements, { from: 908, to: -104, duration: 3600 }, { swayMs: 3600, startRight: false })

    const [sway] = on(elements.sway)
    expect(sway!.keyframes).toEqual([{ transform: 'translateX(-10px) rotate(-6deg)' }, { transform: 'translateX(10px) rotate(6deg)' }])
    expect(sway!.options).toMatchObject({ duration: 1200, iterations: 3, direction: 'alternate', easing: IO })
  })

  it('starts the sway on the other side when asked to', () => {
    const elements = parts()

    emoteFlight(elements, { from: 908, to: -104, duration: 3600 }, { swayMs: 3600, startRight: true })

    expect(on(elements.sway)[0]!.options.direction).toBe('alternate-reverse')
  })

  it('a shortened flight ends at its stop in its own time and sways at the full flight\'s pace', () => {
    const elements = parts()

    emoteFlight(elements, { from: 908, to: 402, duration: 1800 }, { swayMs: 3600, startRight: false })

    const [path] = on(elements.outer)
    expect(path!.options.duration).toBe(1800)
    expect(path!.keyframes.at(-1)!.transform).toBe('translateY(402px)')
    expect(path!.keyframes.map(frame => frame.offset)).toEqual([0, 0.06, 0.7, 1])
    expect(on(elements.sway)[0]!.options.duration).toBe(1200)
  })

  it('returns the path\'s animation, whose end is the flight\'s', () => {
    const elements = parts()
    const finished = Promise.resolve()
    Element.prototype.animate = function (this: Element) {
      return { finished: this === elements.outer ? finished : new Promise(() => {}), cancel() {} }
    } as unknown as typeof Element.prototype.animate

    expect(emoteFlight(elements, { from: 908, to: -104, duration: 3600 }, { swayMs: 3600, startRight: false })!.finished).toBe(finished)
  })

  it('does nothing where an element cannot animate', () => {
    Element.prototype.animate = undefined as unknown as typeof Element.prototype.animate

    expect(emoteFlight(parts(), { from: 908, to: -104, duration: 3600 }, { swayMs: 3600, startRight: false })).toBeUndefined()
  })

  it('a flight cut short stops where it is and fades in 140 ms, linear', () => {
    const outer = document.createElement('span')
    const pause = vi.fn()

    emoteCut(outer, { pause } as unknown as Animation)

    expect(pause).toHaveBeenCalledTimes(1)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.keyframes).toEqual([{ opacity: 0 }])
    expect(calls[0]!.options).toMatchObject({ duration: 140, easing: 'linear', fill: 'forwards' })
  })
})

describe('an Emote in the corner, under Reduced motion', () => {
  beforeEach(() => motion('reduced'))

  it('fades in for 140 ms, holds 1.6 s and fades out for 200 ms, linear', () => {
    emoteCorner(document.createElement('span'))

    expect(calls).toHaveLength(1)
    const { keyframes, options } = calls[0]!
    expect(emoteCornerMs()).toBe(1940)
    expect(options).toMatchObject({ duration: 1940, easing: 'linear', fill: 'both' })
    expect(keyframes.map(frame => frame.offset)).toEqual([0, expect.closeTo(140 / 1940, 6), expect.closeTo(1740 / 1940, 6), 1])
    expect(keyframes.map(frame => frame.opacity)).toEqual([0, 1, 1, 0])
  })

  it('reads its fade-in from --cp-dur-fast, in the minified spelling too, and keeps the hold and the fade-out', () => {
    document.documentElement.style.setProperty('--cp-dur-fast', '.1s')
    try {
      emoteCorner(document.createElement('span'))

      const { keyframes, options } = calls[0]!
      expect(emoteCornerMs()).toBe(1900)
      expect(options.duration).toBe(1900)
      expect(keyframes.map(frame => frame.offset)).toEqual([0, expect.closeTo(100 / 1900, 6), expect.closeTo(1700 / 1900, 6), 1])
    }
    finally {
      document.documentElement.style.removeProperty('--cp-dur-fast')
    }
  })

  it('stays at its place: no keyframe moves, scales or turns it', () => {
    emoteCorner(document.createElement('span'))

    for (const frame of calls[0]!.keyframes) {
      expect(frame).not.toHaveProperty('transform')
      expect(frame).not.toHaveProperty('translate')
      expect(frame).not.toHaveProperty('scale')
      expect(frame).not.toHaveProperty('rotate')
    }
  })
})

describe('the pop of the sender\'s avatar on the Game board', () => {
  function person() {
    const button = document.createElement('button')
    const picture = button.appendChild(document.createElement('span'))
    return { button, picture }
  }

  it('scales the picture 1 → 1.06 → 1 in --cp-dur-base on --cp-ease-pop', () => {
    motion('full')
    const { button, picture } = person()

    emotePop(button)

    expect(calls).toHaveLength(1)
    expect(calls[0]!.element).toBe(picture)
    expect(calls[0]!.keyframes).toEqual([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }])
    expect(calls[0]!.options).toMatchObject({ duration: 220, easing: POP })
  })

  it('does nothing under Reduced motion', () => {
    motion('reduced')

    emotePop(person().button)

    expect(calls).toHaveLength(0)
  })
})

describe('the ring of the Emote bar', () => {
  it.each(['full', 'reduced'] as const)('drains once over the wait, linear, with motion %s: it is information, not decoration', (setting) => {
    motion(setting)

    emoteRing(document.createElementNS('http://www.w3.org/2000/svg', 'circle'))

    expect(calls).toHaveLength(1)
    const { keyframes, options } = calls[0]!
    expect(keyframes).toEqual([{ strokeDashoffset: 0 }, { strokeDashoffset: 1 }])
    expect(options.duration).toBe(EMOTE_PAGE_WAIT_MS)
    expect(options.easing).toBe('linear')
  })
  it('starts part-way through the wait for a ring that mounts in it (#1034): the same length, the elapsed part behind it', () => {
    motion('full')

    emoteRing(document.createElementNS('http://www.w3.org/2000/svg', 'circle'), 800)

    const { options } = calls[0]!
    expect(options.duration).toBe(EMOTE_PAGE_WAIT_MS)
    expect(options.delay).toBe(-800)
  })
})
