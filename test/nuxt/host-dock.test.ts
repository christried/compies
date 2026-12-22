import { mountSuspended } from '@nuxt/test-utils/runtime'
import { Crown } from '@lucide/vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HostDock, { type DockAction } from '~/components/event/HostDock.vue'

function action(label: string, overrides: Partial<DockAction> = {}): DockAction {
  return { key: label, label, icon: Crown, group: 'Event', run: () => {}, ...overrides }
}

describe('HostDock', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('runs a hold action only after the hold, from the pill, and keeps it out of Mehr', async () => {
    vi.useFakeTimers()
    const run = vi.fn(() => Promise.resolve(true))
    const page = await mountSuspended(HostDock, { props: { actions: [
      action('Session 1 beenden', { primary: true, hold: true, run }),
      action('Einladen'),
      action('Einstellungen', { place: 'more' }),
    ] } })
    const hold = page.findAll('[role="toolbar"] button').find(button => button.text().includes('Session 1 beenden'))!

    await hold.trigger('pointerdown')
    vi.advanceTimersByTime(900)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(100)
    expect(run).toHaveBeenCalledOnce()

    await page.get('[aria-haspopup="menu"]').trigger('click')
    expect(page.findAll('[role="menuitem"]').map(item => item.text())).toEqual(['Einladen', 'Einstellungen'])
    vi.useRealTimers()
    page.unmount()
  })

  it('does not run a hold action on a plain click', async () => {
    const run = vi.fn(() => Promise.resolve(true))
    const page = await mountSuspended(HostDock, { props: { actions: [action('Session 1 beenden', { primary: true, hold: true, run })] } })

    await page.findAll('[role="toolbar"] button')[0]!.trigger('click')

    expect(run).not.toHaveBeenCalled()
    page.unmount()
  })
})
