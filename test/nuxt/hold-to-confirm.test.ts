import { Check } from '@lucide/vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import type { DOMWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import HoldToConfirmButton from '~/components/common/HoldToConfirmButton.vue'
import MoveToMenuList from '~/components/common/MoveToMenuList.vue'

describe('HoldToConfirmButton', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('confirms after a one second hold, and not before', async () => {
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Erneuern' } })

    await page.get('button').trigger('pointerdown')
    vi.advanceTimersByTime(900)
    expect(page.emitted('confirm')).toBeUndefined()

    vi.advanceTimersByTime(100)
    expect(page.emitted('confirm')).toHaveLength(1)
  })

  it('cancels when released early, so nothing happens', async () => {
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Erneuern' } })

    await page.get('button').trigger('pointerdown')
    vi.advanceTimersByTime(500)
    await page.get('button').trigger('pointerup')
    vi.advanceTimersByTime(2000)

    expect(page.emitted('confirm')).toBeUndefined()
  })

  it('works from the keyboard: Space held for a second confirms, a released Space does not', async () => {
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Erneuern' } })

    await page.get('button').trigger('keydown', { key: ' ' })
    vi.advanceTimersByTime(400)
    await page.get('button').trigger('keyup', { key: ' ' })
    vi.advanceTimersByTime(1000)
    expect(page.emitted('confirm')).toBeUndefined()

    await page.get('button').trigger('keydown', { key: ' ' })
    await page.get('button').trigger('keydown', { key: ' ', repeat: true })
    vi.advanceTimersByTime(1000)
    expect(page.emitted('confirm')).toHaveLength(1)
  })

  it('runs its action after the hold and shows done once the action succeeds', async () => {
    let succeed: (saved: boolean) => void = () => {}
    const action = vi.fn(() => new Promise<boolean>(resolve => (succeed = resolve)))
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Erneuern', doneLabel: 'Erneuert', action } })

    await page.get('button').trigger('pointerdown')
    await vi.advanceTimersByTimeAsync(1000)
    expect(action).toHaveBeenCalledTimes(1)
    expect(page.emitted('confirm')).toHaveLength(1)
    expect(page.text()).not.toContain('Erneuert')

    // While the action runs, another hold starts nothing.
    await page.get('button').trigger('pointerup')
    await page.get('button').trigger('pointerdown')
    await vi.advanceTimersByTimeAsync(1000)
    expect(action).toHaveBeenCalledTimes(1)

    succeed(true)
    await flushPromises()
    expect(page.get('button').text()).toBe('Erneuert')
    expect(page.get('[role="status"]').text()).toBe('Erneuert')
  })

  it('goes back to idle when its action fails, so the next hold runs it again', async () => {
    const action = vi.fn(() => Promise.resolve(false))
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Erneuern', doneLabel: 'Erneuert', action } })

    await page.get('button').trigger('pointerdown')
    await vi.advanceTimersByTimeAsync(1000)
    await flushPromises()

    expect(page.get('button').text()).toBe('Erneuern')
    expect(page.get('[role="status"]').text()).toBe('')

    await page.get('button').trigger('pointerup')
    await page.get('button').trigger('pointerdown')
    await vi.advanceTimersByTimeAsync(1000)
    expect(action).toHaveBeenCalledTimes(2)
  })

  it('shows the hint as a line below the button by default', async () => {
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Erneuern' } })

    expect(page.get('button').text()).toBe('Erneuern')
    expect(page.text()).toContain('1 Sekunde halten')
    expect(page.find('button [aria-hidden="true"]:not(.absolute)').exists()).toBe(false)
  })

  it('shows the hint as a badge inside the button, and still tells screen readers how to use it (#164)', async () => {
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Session 1 beenden', hint: 'badge', size: 'dock' } })

    const button = page.get('button')
    expect(button.text()).toBe('Session 1 beenden 1 s halten')
    expect(button.get('[aria-hidden="true"]:not(.absolute)').text()).toBe('1 s halten')
    const description = page.get(`#${button.attributes('aria-describedby')}`)
    expect(description.text()).toBe('1 Sekunde halten')
    expect(description.classes()).toContain('sr-only')
    expect(button.element.contains(description.element)).toBe(false)
  })

  it('holds for a second in the badge variant too', async () => {
    const action = vi.fn(() => Promise.resolve(true))
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Session 1 beenden', hint: 'badge', action } })

    await page.get('button').trigger('pointerdown')
    await vi.advanceTimersByTimeAsync(900)
    expect(action).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(100)
    expect(action).toHaveBeenCalledOnce()
  })

  it.each([
    ['hot', ['bg-hot', 'text-on-hot'], ['bg-primary', 'bg-surface', 'text-ink']],
    ['primary', ['bg-primary', 'text-on-primary'], ['bg-hot', 'bg-surface', 'text-ink']],
    ['secondary', ['bg-surface', 'text-ink'], ['bg-hot', 'bg-primary', 'text-on-hot', 'text-on-primary']],
  ] as const)('colours the %s variant with its own background and a label that reads on it (#406)', async (variant, has, hasNot) => {
    // `text-ink` (cream on Dunkel) on the hot orange is 2.72:1 at rest; `text-on-hot` is 5.93:1 and 6.65:1 on the 14 % hover.
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Erneuern', variant } })

    const classes = page.get('button').classes()
    for (const name of has) expect(classes).toContain(name)
    for (const name of hasNot) expect(classes).not.toContain(name)
  })

  it('does not respond while disabled, and says why', async () => {
    const page = await mountSuspended(HoldToConfirmButton, {
      props: { label: 'Erneuern', disabled: true, disabledReason: 'Nur der Host' },
    })

    await page.get('button').trigger('pointerdown')
    vi.advanceTimersByTime(1000)

    expect(page.emitted('confirm')).toBeUndefined()
    expect(page.get('button').attributes('aria-disabled')).toBe('true')
    expect(page.text()).toContain('Nur der Host')
  })

  it('as a menu item it is a flat row, with no shadow and no thick border, and still fills while held (#607)', async () => {
    const menuItem = await mountSuspended(HoldToConfirmButton, {
      props: { label: 'Entfernen', menuitem: true, block: true, variant: 'secondary', size: 'dock', hint: 'badge' },
    })

    const row = menuItem.get('[role="menuitem"]')
    expect(row.classes()).toContain('rounded-md')
    expect(row.classes()).not.toContain('shadow-btn')
    expect(row.classes()).not.toContain('outline-memphis')
    expect(row.classes()).not.toContain('reduced:hover:shadow-btn')
    expect(row.classes()).not.toContain('motion-reduce:hover:shadow-btn')

    await row.trigger('pointerdown')
    vi.advanceTimersByTime(500)
    expect(row.get('[aria-hidden="true"].absolute').attributes('style')).toContain('scaleX(1)')
    expect(row.text()).toContain('1 s halten')
  })

  it('outside a menu the hold button keeps its shadowed pill look (#607)', async () => {
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Entfernen', size: 'dock', hint: 'badge' } })

    expect(page.get('button').classes()).toContain('shadow-btn')
    expect(page.get('button').classes()).toContain('outline-memphis')
  })

  it('outside a menu the hovered pill keeps its resting shadow under reduced motion, in the app and in the OS (#608)', async () => {
    const page = await mountSuspended(HoldToConfirmButton, { props: { label: 'Entfernen', size: 'dock', hint: 'badge' } })

    expect(page.get('button').classes()).toContain('reduced:hover:shadow-btn')
    expect(page.get('button').classes()).toContain('motion-reduce:hover:shadow-btn')
  })

  it('as a menu item it has no variant fill, even with the default variant (#659)', async () => {
    for (const variant of [undefined, 'primary', 'hot'] as const) {
      const menuItem = await mountSuspended(HoldToConfirmButton, {
        props: { label: 'Entfernen', menuitem: true, block: true, variant, size: 'dock', hint: 'badge' },
      })

      const classes = menuItem.get('[role="menuitem"]').classes()
      for (const name of ['bg-primary', 'bg-hot', 'text-on-primary', 'text-on-hot']) expect(classes, `${variant} ${name}`).not.toContain(name)
    }
  })

  it('as a menu item its icon and gap are the plain rows\' of the same menu (#659)', async () => {
    const menu = await mountSuspended(MoveToMenuList, {
      props: {
        label: 'Mehr',
        targets: [
          { key: 'plain', label: 'Neue Terminsuche', icon: Check, reason: null },
          { key: 'hold', label: 'Entfernen', icon: Check, reason: null, hold: () => Promise.resolve(true) },
        ],
      },
    })

    // The icon's size, and the class of the element that spaces it from the label: the plain row's button and the hold row's inner span.
    const iconAndGap = (row: DOMWrapper<Element>) => {
      const icon = row.get('svg')
      const gap = icon.element.parentElement!.parentElement!
      return { size: icon.attributes('width'), gap: [...gap.classList].filter(name => name.startsWith('gap-')) }
    }
    const [plain, hold] = menu.findAll('[role="menuitem"]')
    expect(iconAndGap(hold!)).toEqual(iconAndGap(plain!))
  })
})
