import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import RangeSlider from '~/components/form/RangeSlider.vue'

// The reusable range slider (#516): a native input[type=range] with a label and a value text. It is tested alone, the
// form that uses it is tested with it (game-image-crop).
async function mountSlider(props: Record<string, unknown> = {}): Promise<VueWrapper> {
  return mountSuspended(RangeSlider, {
    props: {
      modelValue: 1,
      min: 1,
      max: 3,
      step: 0.1,
      label: 'Zoom',
      valueText: 'Passt',
      ...props,
    },
  })
}

const input = (page: VueWrapper) => page.get('input[type="range"]')

describe('RangeSlider (#516)', () => {
  it('renders one native range input with its bounds, step and value, named by its label', async () => {
    const page = await mountSlider()

    const range = input(page).element as HTMLInputElement
    expect(range.getAttribute('min')).toBe('1')
    expect(range.getAttribute('max')).toBe('3')
    expect(range.getAttribute('step')).toBe('0.1')
    expect(range.value).toBe('1')

    const label = page.findAll('label').find(el => el.text() === 'Zoom')
    expect(label).toBeDefined()
    expect(range.id).toBe(label!.attributes('for'))
    expect(page.text()).toContain('Passt')
  })

  it('gives the input the value text as its aria-valuetext', async () => {
    const page = await mountSlider({ modelValue: 2, valueText: '2,0×' })

    expect(input(page).attributes('aria-valuetext')).toBe('2,0×')
  })

  it('shows a new value text when the prop changes', async () => {
    const page = await mountSlider()

    await page.setProps({ modelValue: 1.5, valueText: '1,5×' })

    expect(input(page).attributes('aria-valuetext')).toBe('1,5×')
    expect(page.text()).toContain('1,5×')
    expect(page.text()).not.toContain('Passt')
  })

  it('emits the number on input, and forwards the native change with the same number', async () => {
    const page = await mountSlider()

    const range = input(page).element as HTMLInputElement
    range.value = '2'
    await input(page).trigger('input')
    expect(page.emitted('update:modelValue')).toEqual([[2]])

    await input(page).trigger('change')
    await flushPromises()
    expect(page.emitted('change')).toEqual([[2]])
  })

  it('takes the keyboard natively: no tabindex on the input', async () => {
    const page = await mountSlider()

    expect(input(page).attributes('tabindex')).toBeUndefined()
  })

  it('leaves ArrowRight, ArrowLeft, Home and End to the browser, and reports the step the browser makes after the key', async () => {
    const page = await mountSlider()
    const range = input(page).element as HTMLInputElement

    for (const name of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
      range.dispatchEvent(event)
      expect(event.defaultPrevented, name).toBe(false)
    }

    // What a browser does after the key: the value steps, then `input` and `change` follow.
    range.value = '1.1'
    await input(page).trigger('input')
    await input(page).trigger('change')
    await flushPromises()
    expect(page.emitted('update:modelValue')).toEqual([[1.1]])
    expect(page.emitted('change')).toEqual([[1.1]])
  })

  it('is disabled as a native input when asked', async () => {
    const page = await mountSlider({ disabled: true })

    expect(input(page).attributes('disabled')).toBeDefined()
  })
})

// The look `volume` (#1032, 21-spieleabend § SoundPanel, VolumeSlider, frames C2a–C2e): the Volume's sliders. jsdom draws nothing, so the states are
// asserted on the drawn parts' classes; the native input stays the control.
describe('RangeSlider, the look „volume“ (#1032)', () => {
  async function mountVolume(props: Record<string, unknown> = {}) {
    return mountSuspended(RangeSlider, {
      props: { modelValue: 50, min: 0, max: 100, step: 5, label: 'Allgemein', help: 'Alles, was die App abspielt', valueText: '50 %', look: 'volume', ...props },
      attachTo: document.body,
    })
  }
  const part = (page: VueWrapper, name: 'track' | 'fill' | 'thumb' | 'value') => page.get(`[data-slider-part="${name}"]`)

  it('at rest: a solid `line` track on `paper-2`, the `primary` fill with its right edge, a `surface` thumb with its shadow, inset 13 px', async () => {
    const page = await mountVolume()

    expect(part(page, 'track').classes()).toEqual(expect.arrayContaining(['h-2.5', 'rounded-pill', 'border-2', 'border-line', 'bg-paper-2']))
    expect(part(page, 'track').classes()).not.toContain('border-dashed')
    expect(part(page, 'fill').classes()).toEqual(expect.arrayContaining(['bg-primary', 'border-r-2', 'border-line']))
    expect(part(page, 'fill').attributes('style')).toContain('calc(11px + (100% - 22px) * 0.5)')
    expect(part(page, 'thumb').classes()).toEqual(expect.arrayContaining(['size-[26px]', 'border-line', 'bg-surface', 'shadow-sm', 'peer-focus-visible:focus-ring']))
    expect(part(page, 'thumb').attributes('style')).toContain('calc(13px + (100% - 26px) * 0.5)')
    expect(input(page).element.parentElement!.classList).toContain('h-11')
    expect(part(page, 'value').classes()).toContain('text-ink')
  })

  it('pressed: the thumb grows to 1.12 and loses its shadow, until the pointer is let go', async () => {
    const page = await mountVolume()

    await input(page).trigger('pointerdown')
    expect(part(page, 'thumb').classes()).toEqual(expect.arrayContaining(['scale-[1.12]', 'shadow-none']))

    document.dispatchEvent(new PointerEvent('pointerup'))
    await flushPromises()
    expect(part(page, 'thumb').classes()).not.toContain('scale-[1.12]')
    expect(part(page, 'thumb').classes()).toContain('shadow-sm')
  })

  it('off: dashed `ink-3` track and thumb, a `paper-2` thumb, a hatched fill and `ink-2` texts, still movable', async () => {
    const page = await mountVolume({ off: true })

    expect(part(page, 'track').classes()).toEqual(expect.arrayContaining(['border-dashed', 'border-ink-3']))
    expect(part(page, 'fill').classes()).toContain('bg-[repeating-linear-gradient(-45deg,transparent_0_5px,var(--cp-line-soft)_5px_10px)]')
    expect(part(page, 'fill').classes()).not.toContain('bg-primary')
    expect(part(page, 'fill').classes()).not.toContain('border-r-2')
    expect(part(page, 'thumb').classes()).toEqual(expect.arrayContaining(['border-dashed', 'border-ink-3', 'bg-paper-2', 'shadow-none']))
    expect(part(page, 'value').classes()).toContain('text-ink-2')
    expect(page.get('label').classes()).toContain('text-ink-2')
    expect(input(page).attributes('disabled')).toBeUndefined()
    expect(input(page).attributes('aria-disabled')).toBeUndefined()
  })

  it('at 0 and at 100: the fill has no right edge', async () => {
    for (const modelValue of [0, 100]) {
      const page = await mountVolume({ modelValue, valueText: `${modelValue} %` })

      expect(part(page, 'fill').classes(), String(modelValue)).not.toContain('border-r-2')
      expect(part(page, 'fill').classes(), String(modelValue)).toContain('bg-primary')
      page.unmount()
    }
  })

  it('`wide` lays label, slider and value in one row from md up', async () => {
    const page = await mountVolume({ wide: true })

    expect(page.get('[data-slider="volume"]').classes()).toEqual(expect.arrayContaining(['md:grid-cols-[190px_minmax(0,1fr)_52px]', 'md:[grid-template-areas:"l_s_v"]']))
  })

  it('leaves the plain look as it was', async () => {
    const page = await mountSlider()

    expect(page.find('[data-slider="volume"]').exists()).toBe(false)
    expect(input(page).classes()).toEqual(expect.arrayContaining(['h-11', 'w-full', 'appearance-none']))
  })
})
