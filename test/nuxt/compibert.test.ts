import { mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Compibert from '~/components/compibert/Compibert.vue'
import CompibertRig from '~/components/compibert/CompibertRig.vue'
import EmptyState from '~/components/common/EmptyState.vue'
import FullScreenState from '~/components/common/FullScreenState.vue'
import { motion } from './motion'

// The party hat (#38, 02-components § Compibert, 04-motion § Compibert): the header head wears it on the Event page; it pops once when it
// appears on an open page, never on load, and not under reduced motion. `Element.animate` is a stub that records what each element was asked.

interface Call { el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions }
let calls: Call[]
const realAnimate = Element.prototype.animate
const HAT_TRANSFORM = 'translate(324.4 56) scale(.7) rotate(15 40 86)'
const HARD_HAT_TRANSFORM = 'translate(236 6) scale(.95) rotate(-7 80 66)'

beforeEach(() => {
  calls = []
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
    calls.push({ el: this, keyframes, options })
    return { currentTime: 0 } as Animation
  } as unknown as typeof Element.prototype.animate
  motion('full')
})

afterEach(() => {
  Element.prototype.animate = realAnimate
  vi.restoreAllMocks()
})

describe('Compibert', () => {
  // The bust is a framed upper-body pose: its round sticker frame belongs to the pose, so every place
  // that shows it gets the frame. The full body and the head have no frame.
  it('frames the bust as a round sticker', async () => {
    const page = await mountSuspended(Compibert, { props: { variant: 'bust' } })

    expect(page.get('.compibert').classes()).toEqual(expect.arrayContaining(['rounded-full', 'shadow-sticker']))
  })

  it('draws no frame on the full body pose', async () => {
    const page = await mountSuspended(Compibert, { props: { variant: 'full' } })

    expect(page.get('.compibert').classes()).not.toContain('rounded-full')
  })

  // The empty and full-page states show the head, not the framed bust (#794). The head's crop is pinned by its
  // viewBox (the bust's is 150 36 254 254). No rig loads for them: the head ships without an emotion.
  describe('on the empty and full-page states', () => {
    const HEAD_VIEWBOX = '212 40 192 192'

    function expectHead(page: Awaited<ReturnType<typeof mountSuspended>>) {
      const face = page.get('.compibert')
      expect(face.classes()).not.toContain('rounded-full')
      expect(face.classes()).not.toContain('shadow-sticker')
      expect(face.html().toLowerCase()).toContain(`viewbox="${HEAD_VIEWBOX}"`)
      expect(face.html().toLowerCase()).not.toContain('viewbox="150 36 254 254"')
      expect(page.findComponent(CompibertRig).exists()).toBe(false)
    }

    it('EmptyState shows the head', async () => {
      expectHead(await mountSuspended(EmptyState, { props: { title: 'Noch keine Events' } }))
    })

    it.each(['notFound', 'noPermission', 'generic', 'invalid', 'deleted', 'removed'] as const)('FullScreenState %s shows the head', async (kind) => {
      expectHead(await mountSuspended(FullScreenState, { props: { kind } }))
    })

    // The moods (#819): baked stills of the rig's `confused` and `sad`, never the rig (ADR 0015).
    it.each([
      ['confused', undefined],
      ['sad', '#3a86ff'],
    ] as const)('Compibert with the mood %s is the baked head', async (mood, tear) => {
      const page = await mountSuspended(Compibert, { props: { variant: 'head', mood } })
      const html = page.get('.compibert').html()

      expect(page.get('.compibert').attributes('data-mood')).toBe(mood)
      expectHead(page)
      expect(html).not.toContain('class="compibert-')
      expect(html.includes('#3a86ff')).toBe(tear !== undefined)
      expect(html).not.toContain('#5e1631')
    })

    it('prefixes the clip path ids of a mood head with the instance, so two never share one', async () => {
      // Both in one app: `useId` repeats between two apps.
      const Two = defineComponent({ render: () => h('div', [h(Compibert, { variant: 'head', mood: 'sad' }), h(Compibert, { variant: 'head', mood: 'sad' })]) })
      const page = await mountSuspended(Two)
      const [first, second] = page.findAll('.compibert')
      const ids = (face: typeof first) => [...face!.html().matchAll(/ id="([^"]+)"/g)].map(match => match[1]!)

      expect(ids(first).length).toBeGreaterThan(0)
      for (const id of ids(first)) expect(id).toMatch(/^cb.+_c\d+$/)
      expect(ids(first).filter(id => ids(second).includes(id))).toEqual([])
      for (const id of ids(first)) expect(first!.html()).toContain(`url(#${id})`)
    })

    it('Compibert without a mood has no data-mood and the head asset as before', async () => {
      const page = await mountSuspended(Compibert, { props: { variant: 'head' } })

      expect(page.get('.compibert').attributes('data-mood')).toBeUndefined()
      expect(page.html()).toContain('class="compibert-head"')
    })

    it('EmptyState shows the mood it is given, and none without', async () => {
      const moody = await mountSuspended(EmptyState, { props: { title: 'Nix gefunden', mood: 'confused' } })
      const plain = await mountSuspended(EmptyState, { props: { title: 'Noch keine Events' } })

      expectHead(moody)
      expect(moody.get('.compibert').attributes('data-mood')).toBe('confused')
      expect(plain.find('[data-mood]').exists()).toBe(false)
    })

    it.each([
      ['notFound', 'confused'],
      ['generic', 'confused'],
      ['invalid', 'confused'],
      ['deleted', 'sad'],
      ['noPermission', undefined],
      ['removed', undefined],
    ] as const)('FullScreenState %s shows the mood %s', async (kind, mood) => {
      const page = await mountSuspended(FullScreenState, { props: { kind } })

      expect(page.get('.compibert').attributes('data-mood')).toBe(mood)
    })
  })

  describe('accessories', () => {
    it('draws the party hat on the head crop, with its art group inside the mount', async () => {
      const page = await mountSuspended(Compibert, { props: { variant: 'head', accessory: 'partyhat' } })

      expect(page.findAll('.compibert-hat')).toHaveLength(1)
      expect(page.get('.compibert-hat').attributes('transform')).toBe(HAT_TRANSFORM)
      expect(page.findAll('.compibert-hat .compibert-hat-art')).toHaveLength(1)
      expect(page.find(`[transform="${HARD_HAT_TRANSFORM}"]`).exists()).toBe(false)
    })

    it('draws the hard hat and no party hat for the construction page', async () => {
      const page = await mountSuspended(Compibert, { props: { variant: 'head', accessory: 'hardhat' } })

      expect(page.find(`[transform="${HARD_HAT_TRANSFORM}"]`).exists()).toBe(true)
      expect(page.find('.compibert-hat').exists()).toBe(false)
    })

    it('draws neither accessory without one', async () => {
      const page = await mountSuspended(Compibert, { props: { variant: 'head' } })

      expect(page.find('.compibert-hat').exists()).toBe(false)
      expect(page.find(`[transform="${HARD_HAT_TRANSFORM}"]`).exists()).toBe(false)
    })

    it('does not pop the hat on mount', async () => {
      await mountSuspended(Compibert, { props: { variant: 'head', accessory: 'partyhat' } })

      expect(calls).toEqual([])
    })

    it('pops the hat once, from the brim, when it appears on an open page: 220 ms and the pop curve', async () => {
      const page = await mountSuspended(Compibert, { props: { variant: 'head' } })

      await page.setProps({ accessory: 'partyhat' })
      await nextTick()

      expect(calls).toHaveLength(1)
      expect(calls[0]!.el).toBe(page.get('.compibert-hat-art').element)
      expect(calls[0]!.keyframes).toEqual([{ transform: 'scale(0) rotate(-12deg)' }, { transform: 'scale(1) rotate(0deg)' }])
      expect(calls[0]!.options).toMatchObject({ duration: 220, easing: 'cubic-bezier(.34,1.56,.64,1)' })
    })

    it('does not pop under reduced motion, and the hat is there', async () => {
      motion('reduced')
      const page = await mountSuspended(Compibert, { props: { variant: 'head' } })

      await page.setProps({ accessory: 'partyhat' })
      await nextTick()

      expect(page.findAll('.compibert-hat')).toHaveLength(1)
      expect(calls).toEqual([])
    })

    it('removes the hat at once without an animation, and pops again when it returns', async () => {
      const page = await mountSuspended(Compibert, { props: { variant: 'head', accessory: 'partyhat' } })

      await page.setProps({ accessory: undefined })
      await nextTick()
      expect(page.find('.compibert-hat').exists()).toBe(false)
      expect(calls).toEqual([])

      await page.setProps({ accessory: 'partyhat' })
      await nextTick()
      expect(calls).toHaveLength(1)
    })

    it('does not pop again on a re-render that keeps the hat', async () => {
      const page = await mountSuspended(Compibert, { props: { variant: 'head', accessory: 'partyhat' } })

      await page.setProps({ size: 40 })
      await nextTick()

      expect(page.findAll('.compibert-hat')).toHaveLength(1)
      expect(calls).toEqual([])
    })
  })
})
