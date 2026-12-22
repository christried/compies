import { mount } from '@vue/test-utils'
import { Check } from '@lucide/vue'
import { describe, expect, it } from 'vitest'
import AppIcon from '~/components/common/AppIcon.vue'
import * as own from '~/utils/common/memphis-icons'

// The own icons (#1135, 30-eigene-icons.md) and Lucide's go through AppIcon alike.
const icons = Object.entries(own)

describe('AppIcon', () => {
  it.each([['Lucide', Check], ['own', own.TrophyIcon]])('draws an icon (%s) at its size, hidden from screen readers', (_name, icon) => {
    const icons = mount(AppIcon, { props: { icon, size: 22 } })
    expect(icons.attributes('aria-hidden')).toBe('true')
    expect(icons.findAll('svg')).toHaveLength(1)
    expect(icons.get('svg').attributes('width')).toBe('22')
  })

  it('prints the offset copy behind an own icon in the offset colour alone', () => {
    const [copy, front] = mount(AppIcon, { props: { icon: own.TrophyIcon, offset: 'var(--cp-hot)' } }).findAll('svg')
    const style = copy!.attributes('style')
    expect(style).toContain('color: var(--cp-hot)')
    expect(style).toContain('--cp-icon-fill: currentColor')
    expect(style).toContain('--cp-icon-mark: currentColor')
    expect(front!.attributes('style')).toBeUndefined()
  })
})

describe('the own icons', () => {
  it.each(icons)('%s has one flat fill and names no colour of its own', (_name, icon) => {
    const svg = mount(icon).get('svg')
    expect(svg.find('.icon-fill').exists()).toBe(true)
    expect(svg.html()).not.toMatch(/#[\da-f]{3,8}\b|rgb/i)
  })
})
