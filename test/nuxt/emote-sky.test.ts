import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import EmoteSky from '~/components/emote/EmoteSky.vue'
import type { EmoteGround, FlyingEmoteEntry } from '~/composables/emote/useFlyingEmotes'
import { memberView } from './event-page'
import { motion } from './motion'

// The layer the Emotes fly in (#1027; 21-spieleabend § EmoteSky, FlyingEmote, EmoteCorner): over everything, with no pointer events and hidden from assistive technology.
// jsdom has no layout and no Web Animations: the window's size is stubbed and `Element.animate` records each call with its element.

const KITTY = memberView({ id: 'u-kitty', name: 'Kitty' })
/** A sender with no picture of their own: the picture is the explicit override, every other Member carries one (CODING_STANDARDS § Tests). */
const NO_PICTURE = memberView({ id: 'u-larsi', name: 'larsi', image: null })
const NO_GROUND: EmoteGround = { player: null, cornerBottom: 24 }
const PLAYER = { left: 360, top: 100, right: 1080, bottom: 505 }

let key = 0
function flight(overrides: Partial<FlyingEmoteEntry> = {}): FlyingEmoteEntry {
  key += 1
  return { key, emote: 'roar', user: KITTY, calm: false, wide: true, x: 200, startRight: false, ...overrides }
}

interface Call { element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions, end: () => void, pause: ReturnType<typeof vi.fn> }
let calls: Call[]
const realAnimate = Element.prototype.animate

const mountSky = (flights: FlyingEmoteEntry[], ground: EmoteGround = NO_GROUND) => mountSuspended(EmoteSky, { props: { flights, ground }, attachTo: document.body })
type Sky = Awaited<ReturnType<typeof mountSky>>
const paths = () => calls.filter(call => String(call.keyframes[0]?.transform).startsWith('translateY'))
const settle = async () => {
  for (let round = 0; round < 3; round += 1) await Promise.resolve()
  await nextTick()
}
const lastTransform = (call: Call) => call.keyframes.at(-1)!.transform

beforeEach(() => {
  calls = []
  motion('full')
  vi.stubGlobal('innerWidth', 1440)
  vi.stubGlobal('innerHeight', 900)
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
    let end: () => void = () => {}
    const finished = new Promise<void>(resolve => (end = resolve))
    const pause = vi.fn()
    calls.push({ element: this, keyframes, options, end, pause })
    return { finished, pause, cancel() {} }
  } as unknown as typeof Element.prototype.animate
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Element.prototype.animate = realAnimate
  document.body.innerHTML = ''
})

describe('the layer', () => {
  it('covers the window on the Emote layer, takes no pointer events and is hidden from assistive technology', async () => {
    const sky = await mountSky([flight()])

    expect(sky.attributes('aria-hidden')).toBe('true')
    expect(sky.classes()).toEqual(expect.arrayContaining(['fixed', 'inset-0', 'layer-emote', 'pointer-events-none']))
    expect(sky.findAll('button, a, [tabindex], [aria-live], [role="status"]')).toHaveLength(0)
  })

  it('is there with nothing in the air, empty', async () => {
    const sky = await mountSky([])

    expect(sky.attributes('aria-hidden')).toBe('true')
    expect(sky.element.children).toHaveLength(0)
  })
})

describe('a flying Emote', () => {
  const one = (sky: Sky) => sky.find('[data-emote]')

  it('carries its picture and its sender\'s Profile picture', async () => {
    const sky = await mountSky([flight({ emote: 'roar', user: KITTY })])

    expect(one(sky).attributes('data-emote')).toBe('roar')
    expect(one(sky).attributes('data-emote-for')).toBe(KITTY.id)
    const pictures = one(sky).findAll('img').map(img => img.attributes('src'))
    expect(pictures).toEqual(['/emotes/emote-bruellen.svg', KITTY.image])
    expect(one(sky).findAll('img').every(img => img.attributes('alt') === '')).toBe(true)
  })

  it('carries the initial of a sender with no picture of their own, and no name', async () => {
    const sky = await mountSky([flight({ user: NO_PICTURE })])

    expect(one(sky).findAll('img')).toHaveLength(1)
    expect(one(sky).text()).toBe('L')
  })

  it('is 64 px with a 28 px picture from md up, centred on its lane\'s x', async () => {
    const sky = await mountSky([flight({ x: 200 })])

    expect(one(sky).attributes('style')).toContain('left: 168px')
    expect(one(sky).find('img').attributes()).toMatchObject({ width: '64', height: '64' })
    expect(one(sky).find('[data-emote-sender]').attributes('style')).toContain('width: 28px')
  })

  it('is 48 px with a 22 px picture below md', async () => {
    const sky = await mountSky([flight({ x: 48, wide: false })])

    expect(one(sky).attributes('style')).toContain('left: 24px')
    expect(one(sky).find('img').attributes()).toMatchObject({ width: '48', height: '48' })
    expect(one(sky).find('[data-emote-sender]').attributes('style')).toContain('width: 22px')
  })

  it('flies from 8 px under the window to above it in 3.6 s, and 2.8 s below md', async () => {
    await mountSky([flight(), flight({ wide: false })])

    expect(paths().map(call => [call.keyframes[0]!.transform, lastTransform(call), call.options.duration])).toEqual([
      ['translateY(908px)', 'translateY(-104px)', 3600],
      ['translateY(908px)', 'translateY(-88px)', 2800],
    ])
  })

  it('says done when its flight ends', async () => {
    const sky = await mountSky([flight({ key: 41 })])

    paths()[0]!.end()
    await settle()

    expect(sky.emitted('done')).toEqual([[41]])
  })

  it('says done 50 ms after the flight\'s length where the animation never reports its end', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const sky = await mountSky([flight({ key: 42 })])

    vi.advanceTimersByTime(3600 + 49)
    expect(sky.emitted('done')).toBeUndefined()
    vi.advanceTimersByTime(1)
    expect(sky.emitted('done')).toEqual([[42]])
  })
})

describe('with the Clip\'s YouTube player on the page', () => {
  const ground: EmoteGround = { player: PLAYER, cornerBottom: 24 }

  it('a flight whose lane crosses the player stops 8 px under it, at the same speed', async () => {
    await mountSky([flight({ x: 700 })], ground)

    const [path] = paths()
    expect(lastTransform(path!)).toBe('translateY(513px)')
    // 908 − 513 = 395 px of the full 1012 px.
    expect(path!.options.duration).toBe(Math.round(3600 * 395 / 1012))
  })

  it('a flight beside the player flies the whole way', async () => {
    await mountSky([flight({ x: 200 }), flight({ x: 1300 })], ground)

    expect(paths().map(lastTransform)).toEqual(['translateY(-104px)', 'translateY(-104px)'])
  })

  it('a flight whose stop is under the window is not drawn and says done at once', async () => {
    const sky = await mountSky([flight({ key: 43, x: 700 })], { player: { ...PLAYER, bottom: 905 }, cornerBottom: 24 })
    await settle()

    expect(paths()).toHaveLength(0)
    expect(sky.emitted('done')).toEqual([[43]])
  })

  it('a flight in the air when the player opens keeps its path, stops under the player and fades in 140 ms', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const sky = await mountSky([flight({ key: 44, x: 700 })])
    const [path] = paths()
    expect(lastTransform(path!)).toBe('translateY(-104px)')

    vi.advanceTimersByTime(500)
    await sky.setProps({ ground })
    // It reaches y 513 after 3600 × 395 / 1012 ≈ 1405 ms of its flight.
    vi.advanceTimersByTime(900)
    expect(path!.pause).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10)
    expect(path!.pause).toHaveBeenCalledTimes(1)

    const fade = calls.at(-1)!
    expect(fade.element).toBe(path!.element)
    expect(fade.keyframes).toEqual([{ opacity: 0 }])
    expect(fade.options.duration).toBe(140)
    expect(sky.emitted('done')).toBeUndefined()

    fade.end()
    await settle()
    expect(sky.emitted('done')).toEqual([[44]])
  })

  it('a flight already at the player\'s height when it opens fades at once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    await mountSky([flight({ x: 700 })]).then(async (sky) => {
      vi.advanceTimersByTime(2000)
      await sky.setProps({ ground })
      vi.advanceTimersByTime(0)
    })

    expect(paths()[0]!.pause).toHaveBeenCalledTimes(1)
  })

  it('a flight already above the player when it opens keeps its path', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const sky = await mountSky([flight({ key: 45, x: 700 })])
    const [path] = paths()

    // After 3300 ms its top is at 908 − 1012 × 3300 / 3600 ≈ −20, its picture's lower edge far above the player's top at 100.
    vi.advanceTimersByTime(3300)
    await sky.setProps({ ground })
    vi.advanceTimersByTime(300)

    expect(path!.pause).not.toHaveBeenCalled()
    expect(calls.filter(call => call.element === path!.element && call !== path)).toHaveLength(0)
    expect(sky.emitted('done')).toBeUndefined()
  })

  it('a flight beside the player is left alone when it opens', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const sky = await mountSky([flight({ x: 200 })])

    await sky.setProps({ ground })
    vi.advanceTimersByTime(3000)

    expect(paths()[0]!.pause).not.toHaveBeenCalled()
  })
})

describe('under Reduced motion', () => {
  const calm = (overrides: Partial<FlyingEmoteEntry> = {}) => flight({ calm: true, x: 0, ...overrides })
  const corner = (sky: Sky) => sky.find('[data-emote-corner]')

  it('shows the Emote and its sender\'s picture in the corner: 24 px from the left and as far up as the bars leave', async () => {
    const sky = await mountSky([calm({ emote: 'tears', user: KITTY })], { player: null, cornerBottom: 152 })

    expect(corner(sky).attributes('style')).toContain('left: 24px')
    expect(corner(sky).attributes('style')).toContain('bottom: 152px')
    const pictures = corner(sky).findAll('img')
    expect(pictures.map(img => img.attributes('src'))).toEqual(['/emotes/emote-freudentraenen.svg', KITTY.image])
    expect(pictures[0]!.attributes()).toMatchObject({ width: '56', height: '56' })
  })

  it('sits 12 px from the left with a 48 px Emote below md, and carries the initial', async () => {
    const sky = await mountSky([calm({ wide: false, user: NO_PICTURE })])

    expect(corner(sky).attributes('style')).toContain('left: 12px')
    expect(corner(sky).find('img').attributes()).toMatchObject({ width: '48', height: '48' })
    expect(corner(sky).text()).toBe('L')
  })

  it('lists them oldest first, the newest at the bottom', async () => {
    const sky = await mountSky([calm({ emote: 'clap' }), calm({ emote: 'tears' }), calm({ emote: 'angry' })])

    expect(corner(sky).findAll('[data-emote]').map(item => item.attributes('data-emote'))).toEqual(['clap', 'tears', 'angry'])
  })

  it('moves nothing across the page: each Emote only fades in, holds and fades out', async () => {
    await mountSky([calm(), calm()])

    expect(calls).toHaveLength(2)
    for (const call of calls) {
      expect(call.options.duration).toBe(1940)
      expect(call.keyframes.map(frame => frame.opacity)).toEqual([0, 1, 1, 0])
      for (const frame of call.keyframes) expect(Object.keys(frame).sort()).toEqual(['offset', 'opacity'])
    }
  })

  it('does not start an Emote\'s fade again when another one joins it', async () => {
    const first = calm()
    const sky = await mountSky([first])
    expect(calls).toHaveLength(1)

    await sky.setProps({ flights: [first, calm()] })

    expect(calls).toHaveLength(2)
    expect(calls[1]!.element).not.toBe(calls[0]!.element)
  })

  it('says done when an Emote has faded, and 50 ms after its length where the animation never reports its end', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const sky = await mountSky([calm({ key: 51 }), calm({ key: 52 })])

    calls[0]!.end()
    await settle()
    expect(sky.emitted('done')).toEqual([[51]])

    vi.advanceTimersByTime(1940 + 50)
    expect(sky.emitted('done')).toEqual([[51], [52]])
  })

  it('has no corner with no calm Emote', async () => {
    const sky = await mountSky([flight()])

    expect(corner(sky).exists()).toBe(false)
  })
})
