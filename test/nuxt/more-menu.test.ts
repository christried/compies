import { CalendarClock, Download } from '@lucide/vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import MoreMenu from '~/components/common/MoreMenu.vue'
import type { MoveTarget } from '~/components/common/MoveToMenuList.vue'

// The „…“ trigger (#872): it derives button or menu from its entries at every render, so a Realtime update switches it while it is
// mounted, and an open menu that shrinks to one entry closes. The rule's edges are in test/unit/more-menu.test.ts.
const calendar: MoveTarget = { key: 'calendar', label: 'Session 1 in den Kalender', icon: Download, reason: null }
const reschedule: MoveTarget = { key: 'reschedule', label: 'Verschieben', icon: CalendarClock, reason: null }
const LABEL = 'Mehr: Session 1'
const menus = () => document.querySelectorAll('[role="menu"]')

describe('MoreMenu (#872)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('switches from the entry\'s button to the menu and back while mounted, and closes the open menu that shrinks to one entry', async () => {
    const wrapper = await mountSuspended(MoreMenu, { props: { label: LABEL, targets: [calendar] }, attachTo: document.body })

    expect(wrapper.findAll('button').map(button => button.attributes('aria-label'))).toEqual(['Session 1 in den Kalender'])
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('pick')).toEqual([['calendar']])
    expect(menus()).toHaveLength(0)

    await wrapper.setProps({ targets: [calendar, reschedule] })
    const trigger = wrapper.get('button')
    expect(trigger.attributes('aria-label')).toBe(LABEL)
    expect(trigger.attributes('aria-haspopup')).toBe('menu')
    await trigger.trigger('click')
    await flushPromises()
    expect(menus()).toHaveLength(1)
    expect(trigger.attributes('aria-expanded')).toBe('true')

    await wrapper.setProps({ targets: [calendar] })
    await flushPromises()
    expect(menus()).toHaveLength(0)
    expect(wrapper.findAll('button').map(button => button.attributes('aria-label'))).toEqual(['Session 1 in den Kalender'])

    // Back to two entries: the menu is there again, closed.
    await wrapper.setProps({ targets: [calendar, reschedule] })
    expect(wrapper.get('button').attributes('aria-expanded')).toBe('false')
    expect(menus()).toHaveLength(0)
  })

  it('shows nothing without an entry', async () => {
    const wrapper = await mountSuspended(MoreMenu, { props: { label: LABEL, targets: [] } })
    expect(wrapper.findAll('button')).toHaveLength(0)
  })
})
