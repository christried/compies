import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import AppTooltip from '~/components/common/AppTooltip.vue'

// The app's one tooltip (#873, spec #1037 § The tooltip): placed inside the element it explains, it shows 500 ms after a mouse arrives and goes when it
// leaves, shows at once on keyboard focus, never after a touch, and goes on Esc. It is teleported to the body and fixed, so no scrolling parent clips it,
// and placed by placeTooltip (tooltip-placement.test.ts holds the edges). It is decoration: hidden from the accessibility tree, the element keeps its name.

const LABEL = 'Bearbeiten'

async function mount(options: { cut?: boolean, scroller?: boolean } = {}) {
  const Host = defineComponent({
    setup: () => () => {
      const button = h('button', { 'type': 'button', 'aria-label': LABEL }, [h(AppTooltip, { cut: options.cut }, () => LABEL)])
      return options.scroller ? h('div', { 'data-scroller': '', 'style': 'overflow: auto; height: 40px' }, [button]) : button
    },
  })
  const page = await mountSuspended(Host, { attachTo: document.body })
  await flushPromises()
  // The clock is faked once the Nuxt app is up: faked before, it holds the app's setup.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  return page
}

const button = () => document.querySelector<HTMLButtonElement>(`button[aria-label="${LABEL}"]`)!
const tooltip = () => document.querySelector<HTMLElement>('[data-tooltip]')
const pointer = async (type: string, pointerType: string, target: EventTarget = button()) => {
  target.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: type === 'pointerdown' }))
  await flushPromises()
}
// A Tab press as a browser runs it: the key, then the focus moves.
const tabTo = async () => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
  button().focus()
  await flushPromises()
}
const wait = async (ms: number) => {
  vi.advanceTimersByTime(ms)
  await flushPromises()
}

beforeEach(() => {
  document.body.innerHTML = ''
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('AppTooltip: when it shows (#873)', () => {
  it('shows 500 ms after the mouse arrives, and not before', async () => {
    await mount()
    await pointer('pointerenter', 'mouse')

    await wait(499)
    expect(tooltip()).toBeNull()
    await wait(1)
    expect(tooltip()?.textContent).toBe(LABEL)
  })

  it('goes when the mouse leaves', async () => {
    await mount()
    await pointer('pointerenter', 'mouse')
    await wait(500)

    await pointer('pointerleave', 'mouse')
    expect(tooltip()).toBeNull()
  })

  it('never shows when the mouse leaves within the 500 ms', async () => {
    await mount()
    await pointer('pointerenter', 'mouse')
    await wait(300)
    await pointer('pointerleave', 'mouse')

    await wait(1000)
    expect(tooltip()).toBeNull()
  })

  it('shows at once on keyboard focus, and goes on blur', async () => {
    await mount()
    await tabTo()
    expect(tooltip()?.textContent).toBe(LABEL)

    button().blur()
    await flushPromises()
    expect(tooltip()).toBeNull()
  })

  it('never shows after a touch: not for the press, not for the focus it brings', async () => {
    await mount()
    await pointer('pointerenter', 'touch')
    await pointer('pointerdown', 'touch')
    await pointer('pointerup', 'touch')
    button().focus()
    await flushPromises()

    await wait(1000)
    expect(tooltip()).toBeNull()
  })

  it('goes on Esc', async () => {
    await mount()
    await tabTo()

    button().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(tooltip()).toBeNull()
  })

  it('with `cut`, shows only while the text is cut', async () => {
    await mount({ cut: true })
    const width = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(100)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)

    await tabTo()
    expect(tooltip()).toBeNull()

    button().blur()
    width.mockReturnValue(160)
    await tabTo()
    expect(tooltip()?.textContent).toBe(LABEL)
  })

  // A cut label inside a link (the breadcrumb's name crumb, #815): the link is what a keyboard and a mouse reach, the label is what is cut.
  it.each([[true, LABEL], [false, null]])('with `anchor`, shows on the focus of that ancestor, measured on the element it sits in (cut: %s)', async (cut, shown) => {
    const Host = defineComponent({
      setup: () => () => h('a', { href: '/x', class: 'link' }, [h('span', { class: 'label' }, [LABEL, h(AppTooltip, { cut: true, anchor: 'a' }, () => LABEL)])]),
    })
    await mountSuspended(Host, { attachTo: document.body })
    await flushPromises()
    const label = document.querySelector<HTMLElement>('.label')!
    Object.defineProperty(label, 'scrollWidth', { value: cut ? 160 : 100, configurable: true })
    Object.defineProperty(label, 'clientWidth', { value: 100, configurable: true })
    const link = document.querySelector<HTMLElement>('.link')!
    Object.defineProperty(link, 'scrollWidth', { value: 100, configurable: true })
    Object.defineProperty(link, 'clientWidth', { value: 100, configurable: true })

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    link.focus()
    await flushPromises()

    expect(tooltip()?.textContent ?? null).toBe(shown)
  })
})

describe('AppTooltip: where it sits (#873)', () => {
  const at = (top: number, left: number, width: number, height: number) => ({ top, left, width, height, bottom: top + height, right: left + width, x: left, y: top, toJSON: () => ({}) }) as DOMRect

  function measureWith(rect: [number, number, number, number]) {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.getAttribute('aria-label') === LABEL) return at(...rect)
      if (this.hasAttribute('data-tooltip')) return at(0, 0, 120, 32)
      return at(0, 0, 0, 0)
    })
  }

  it('sits inside the window for a button at its right edge', async () => {
    measureWith([400, window.innerWidth - 40, 40, 40])
    await mount()
    await tabTo()

    expect(tooltip()!.style.left).toBe(`${window.innerWidth - 8 - 120}px`)
    expect(tooltip()!.style.top).toBe('444px')
    expect(tooltip()!.style.visibility).toBe('visible')
  })

  it('goes above a button at the bottom edge', async () => {
    measureWith([window.innerHeight - 40, 0, 40, 40])
    await mount()
    await tabTo()

    expect(tooltip()!.style.left).toBe('8px')
    expect(tooltip()!.style.top).toBe(`${window.innerHeight - 40 - 4 - 32}px`)
    expect(tooltip()!.dataset.side).toBe('above')
  })

  it('is not clipped by a scrolling container: it lives fixed at the body, outside it', async () => {
    await mount({ scroller: true })
    await tabTo()

    expect(document.querySelector('[data-scroller]')!.contains(tooltip())).toBe(false)
    expect(document.body.contains(tooltip())).toBe(true)
    expect(tooltip()!.classList).toContain('fixed')
  })
})

describe('AppTooltip: for a screen reader (#873)', () => {
  it('adds no second name: it is hidden, and the button keeps its aria-label and no description', async () => {
    await mount()
    await tabTo()

    expect(tooltip()!.getAttribute('aria-hidden')).toBe('true')
    expect(button().getAttribute('aria-label')).toBe(LABEL)
    expect(button().hasAttribute('aria-describedby')).toBe(false)
    expect(button().hasAttribute('title')).toBe(false)
  })
})
