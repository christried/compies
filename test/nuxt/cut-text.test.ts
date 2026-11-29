import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import CutText from '~/components/common/CutText.vue'
import { tooltipOf } from './tooltip'

// Text that may be cut with „…“ (#873, #1039): the one home of `{{ text }}<AppTooltip cut>{{ text }}</AppTooltip>`. It draws its element with the
// text, and while the text is cut the app's tooltip shows it in full.

const NAME = 'Ein sehr langer Spielname'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('CutText', () => {
  it('draws its element with the text, and passes its attributes on', async () => {
    const page = await mountSuspended(CutText, { props: { text: NAME, as: 'b' }, attrs: { 'class': 'truncate', 'data-name': '' }, attachTo: document.body })

    const element = page.get('b[data-name]')
    expect(element.classes()).toContain('truncate')
    expect(element.text()).toBe(NAME)
  })

  it('is a span unless told otherwise', async () => {
    const page = await mountSuspended(CutText, { props: { text: NAME }, attachTo: document.body })

    expect(page.get('span').text()).toBe(NAME)
  })

  it('shows the text in full while it is cut, and no tooltip while it fits', async () => {
    const page = await mountSuspended(CutText, { props: { text: NAME }, attachTo: document.body })
    await flushPromises()

    expect(await tooltipOf(page.get('span'), { cut: true })).toBe(NAME)
    expect(await tooltipOf(page.get('span'))).toBeNull()
  })

  it('shows no tooltip when it is plain', async () => {
    const page = await mountSuspended(CutText, { props: { text: NAME, plain: true }, attachTo: document.body })
    await flushPromises()

    expect(await tooltipOf(page.get('span'), { cut: true })).toBeNull()
  })

  it('takes the anchor of its tooltip from `anchor`', async () => {
    const Host = defineComponent({ setup: () => () => h('a', { href: '/x' }, [h(CutText, { text: NAME, anchor: 'a', class: 'label' })]) })
    await mountSuspended(Host, { attachTo: document.body })
    await flushPromises()
    const label = document.querySelector<HTMLElement>('.label')!
    Object.defineProperty(label, 'scrollWidth', { value: 240, configurable: true })
    Object.defineProperty(label, 'clientWidth', { value: 120, configurable: true })

    expect(await tooltipOf(document.querySelector('a')!)).toBe(NAME)
  })
})
