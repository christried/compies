import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { createError } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import { kitty, signInAs } from './auth'
import { menuItem, openSessionMenu, restoreScreen, serve, shownToasts, viewWithSessions } from './event-page'

type Page = VueWrapper
/** The row of Session n in the Sessions card. */
const rowOf = (page: Page, n: number) => page.findAll('li').filter(row => row.findAll('b')[0]?.text() === `Session ${n}`)[0]!

describe('several Sessions on the Event page', () => {
  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    document.body.innerHTML = ''
  })

  it('removes a dated Session after a one second hold on Entfernen, and does not hold a removal that is refused', async () => {
    let removed = 0
    const { slug } = serve(s => viewWithSessions(s, [
      { number: 1, startsAt: '2026-10-30T19:00:00.000Z' },
      { number: 2, startsAt: '2026-10-31T19:00:00.000Z' },
    ], 0, { event: { phase: 'date_set', isHost: true }, slots: [], bestSlotId: null }))
    registerEndpoint(`/api/e/${slug}/sessions/session-${slug}-0`, {
      method: 'DELETE',
      handler: () => {
        removed += 1
        throw createError({ statusCode: 409, statusMessage: 'wrong_phase' })
      },
    })
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    const menu = await openSessionMenu(rowOf(page, 1).element, 1)
    const holds = () => [menuItem(menu, 'Neue Terminsuche'), menuItem(menu, 'Entfernen')]
    const before = holds()
    const hold = menuItem(menu, 'Entfernen')

    hold.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 1100))

    await vi.waitFor(() => expect(removed).toBe(1))
    await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Das geht nicht mehr. Die Seite zeigt den neuen Stand.'))
    // The refused hold goes back to idle by itself and its menu stays open: no hold item is remounted (#74, #349).
    expect(document.body.contains(menu)).toBe(true)
    holds().forEach((element, index) => expect(element, `hold ${index}`).toBe(before[index]))
    hold.dispatchEvent(new Event('pointerup', { bubbles: true }))
    hold.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 1100))
    await vi.waitFor(() => expect(removed).toBe(2))
  })

  describe('the Mehr menu of a Session row (#349)', () => {
    const FIRST = '2026-10-30T19:00:00.000Z'
    const SECOND = '2026-10-31T19:00:00.000Z'
    const hostDated = (extra: { event?: object } = {}) => serve(s => viewWithSessions(s, [
      { number: 1, startsAt: FIRST },
      { number: 2, startsAt: SECOND },
    ], 0, { event: { phase: 'date_set', isHost: true, ...extra.event }, slots: [], bestSlotId: null }))
    const openMenus = () => [...document.querySelectorAll('[role="menu"]')].filter(menu => menu.getAttribute('aria-label')?.startsWith('Mehr:'))

    afterEach(() => restoreScreen())

    it('starts a new Date search after a one second hold on Neue Terminsuche, and closes the menu when the row turns into a poll', async () => {
      let reopened = 0
      const store = hostDated()
      registerEndpoint(`/api/e/${store.slug}/sessions/session-${store.slug}-1/reopen`, {
        method: 'POST',
        handler: () => {
          reopened += 1
          store.set(viewWithSessions(store.slug, [{ number: 1, startsAt: FIRST }, { number: null, startsAt: null }], 1, { event: { phase: 'poll', isHost: true } }))
          return { phase: 'poll' }
        },
      })
      const page = await mountSuspended(EventPage, { route: `/e/${store.slug}`, attachTo: document.body })
      const menu = await openSessionMenu(rowOf(page, 2).element, 2)

      menuItem(menu, 'Neue Terminsuche').dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await new Promise(resolve => setTimeout(resolve, 1100))

      await vi.waitFor(() => expect(reopened).toBe(1))
      // The trigger unmounts with the row: closing must not need it.
      await vi.waitFor(() => expect(openMenus()).toHaveLength(0))
      expect(rowOf(page, 2).text()).toContain('Terminumfrage')
      page.unmount()
    })

    it('removes the Session of the row after a one second hold on Entfernen and closes the menu', async () => {
      let removed = 0
      const store = hostDated()
      registerEndpoint(`/api/e/${store.slug}/sessions/session-${store.slug}-1`, {
        method: 'DELETE',
        handler: () => {
          removed += 1
          return { phase: 'date_set' }
        },
      })
      const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })
      const menu = await openSessionMenu(rowOf(page, 2).element, 2)

      menuItem(menu, 'Entfernen').dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await new Promise(resolve => setTimeout(resolve, 1100))

      await vi.waitFor(() => expect(removed).toBe(1))
      await vi.waitFor(() => expect(openMenus()).toHaveLength(0))
    })

    it('keeps the menu open for the same row when the Event is read again', async () => {
      const store = hostDated()
      const page = await mountSuspended(EventPage, { route: `/e/${store.slug}`, attachTo: document.body })
      const menu = await openSessionMenu(rowOf(page, 2).element, 2)

      store.set(viewWithSessions(store.slug, [{ number: 1, startsAt: FIRST }, { number: 2, startsAt: SECOND }], 0, { event: { phase: 'date_set', isHost: true }, slots: [], bestSlotId: null, progress: { voted: 3, total: 3 } }))
      await refreshNuxtData()

      expect(document.body.contains(menu)).toBe(true)
      expect(rowOf(page, 2).get('button').attributes('aria-expanded')).toBe('true')
      page.unmount()
    })

    it('closes the menu when the Event is read again and the row has started or turned into a poll (no empty menu is left open)', async () => {
      const store = hostDated()
      const page = await mountSuspended(EventPage, { route: `/e/${store.slug}`, attachTo: document.body })
      const menu = await openSessionMenu(rowOf(page, 2).element, 2)
      expect(openMenus()).toHaveLength(1)

      store.set(viewWithSessions(store.slug, [
        { number: 1, startsAt: FIRST, startedAt: '2026-10-30T19:34:00.000Z', endedAt: '2026-10-30T22:12:00.000Z' },
        { number: 2, startsAt: SECOND, startedAt: '2026-10-31T19:30:00.000Z' },
      ], 0, { event: { phase: 'running', isHost: true }, slots: [], bestSlotId: null }))
      await refreshNuxtData()

      // Any menu at all: an emptied one has no title to match `openMenus`.
      await vi.waitFor(() => expect(document.querySelectorAll('[role="menu"]')).toHaveLength(0))
      expect(document.body.contains(menu)).toBe(false)
      page.unmount()
    })
  })
})
