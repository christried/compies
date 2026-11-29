import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import { kitty, signInAs } from './auth'
import { clickButton, clickHostAction, dialog, openSessionMenu, sanneAndLarsi, serve, shownToasts, view } from './event-page'

describe('setting the Date', () => {
  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    document.body.innerHTML = ''
  })

  /** The label of the chosen option in the dialog, without its vote counts. */
  function selectedOption(): string | undefined {
    return dialog()?.querySelector('[role="radio"][aria-checked="true"] b')?.textContent?.trim()
  }

  it('lets the Host pick a Slot card and opens the confirm dialog with that Slot preselected', async () => {
    const { slug } = serve(s => view(s, sanneAndLarsi, { event: { isHost: true } }))
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })

    await clickButton(page.get('[data-slot="fri"]').element, 'Termin fixieren')

    expect(dialog()?.textContent).toContain('Termin fixieren?')
    expect(selectedOption()).toBe('Fr 23.10., 20:00 Uhr')
  })

  it('says nothing about who sees the Date at once: the confirm dialog has no line on it (#799)', async () => {
    const { slug } = serve(s => view(s, sanneAndLarsi, { event: { isHost: true } }))
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })

    await clickButton(page.get('[data-slot="fri"]').element, 'Termin fixieren')

    expect(dialog()?.textContent).toContain('Termin fixieren?')
    expect(dialog()?.textContent).not.toContain('Alle sehen den Termin sofort hier.')
  })

  it('gives every option the hover tint and the vote counts the Dunkel hover colour, selected or not (#406)', async () => {
    const { slug } = serve(s => view(s, sanneAndLarsi, { event: { isHost: true } }))
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    await clickHostAction(page, 'Termin fixieren')

    const options = [...dialog()!.querySelectorAll<HTMLElement>('[role="radio"]')]
    expect(options.length).toBeGreaterThan(1)
    expect(options.filter(o => o.getAttribute('aria-checked') === 'true')).toHaveLength(1)
    for (const option of options) {
      expect(option.classList.contains('hover:tint'), option.textContent ?? '').toBe(true)
      expect(option.classList.contains('group'), option.textContent ?? '').toBe(true)
      // The counts sit on the hover tint: ink-2 on the selected option's 14 % hover is 3.84:1 on Dunkel, ink is 7.41:1.
      const counts = option.querySelector<HTMLElement>('span.text-ink-2:last-child')
      expect(counts?.classList.contains('dark:group-hover:text-ink'), option.textContent ?? '').toBe(true)
    }
  })

  it('preselects the Best slot when the Host opens the dialog from the dock', async () => {
    const { slug } = serve(s => view(s, sanneAndLarsi, { event: { isHost: true } }))
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })

    await clickHostAction(page, 'Termin fixieren')

    expect(selectedOption()).toBe('Sa 24.10., 20:00 Uhr')
  })

  it('preselects the earliest future Slot when nobody has voted yet', async () => {
    const { slug } = serve(s => view(s, [], { event: { isHost: true }, bestSlotId: null }))
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })

    await clickHostAction(page, 'Termin fixieren')

    expect(selectedOption()).toBe('Fr 23.10., 20:00 Uhr')
  })

  it('confirms the chosen Slot, then shows the Date in the Sessions card to everyone', async () => {
    let sent: unknown = null
    const store = serve(s => view(s, sanneAndLarsi, { event: { isHost: true } }))
    registerEndpoint(`/api/e/${store.slug}/confirm`, {
      method: 'POST',
      handler: async (event) => {
        sent = await readBody(event)
        store.set(view(store.slug, sanneAndLarsi, {
          event: { phase: 'date_set', startsAt: '2026-10-24T18:00:00.000Z', isHost: true },
          bestSlotId: null,
        }))
        return { startsAt: '2026-10-24T18:00:00.000Z' }
      },
    })
    const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })
    await clickHostAction(page, 'Termin fixieren')

    await clickButton(dialog(), 'Fixieren')

    await vi.waitFor(() => expect(sent).toEqual({ slotId: 'sat' }))
    await vi.waitFor(() => expect(page.text()).toContain('Sa 24.10., 20:00'))
    expect(page.findAll('[role="radiogroup"]')).toHaveLength(0)
    expect(dialog()).toBeNull()
  })

  it('shows the calendar entry of the Session to every Member, and Verschieben only to the Host', async () => {
    const member = serve(s => view(s, [], {
      event: { phase: 'date_set', startsAt: '2026-10-24T18:00:00.000Z' },
      slots: [],
      bestSlotId: null,
    }))
    const memberPage = await mountSuspended(EventPage, { route: `/e/${member.slug}` })
    // The control is about the Date, so it is labelled as a calendar entry, not as a file download. It opens the
    // calendar sheet (#81, event-calendar.test.ts).
    // The Member's menu would hold only this entry, so it is the entry's own button (#872).
    expect(memberPage.find('button[aria-label="Session in den Kalender"]').exists()).toBe(true)
    expect(memberPage.find('button[aria-haspopup="menu"][aria-label^="Mehr:"]').exists()).toBe(false)
    expect(memberPage.text()).not.toContain('Verschieben')

    const hostStore = serve(s => view(s, [], {
      event: { phase: 'date_set', startsAt: '2026-10-24T18:00:00.000Z', isHost: true },
      slots: [],
      bestSlotId: null,
    }))
    const hostPage = await mountSuspended(EventPage, { route: `/e/${hostStore.slug}` })
    expect((await openSessionMenu(hostPage.element)).textContent).toContain('Verschieben')
    expect(hostPage.text()).toContain('Einladen')
  })

  it('tells the Host when no Slot lies in the future, and opens no dialog', async () => {
    const { slug } = serve(s => view(s, [], {
      event: { isHost: true },
      slots: [{ id: 'old', startsAt: '2026-10-20T18:00:00.000Z', past: true }],
      bestSlotId: null,
    }))
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })

    await clickHostAction(page, 'Termin fixieren')

    expect(dialog()).toBeNull()
    expect(shownToasts().map(toast => toast.text)).toContain('Kein Termin liegt mehr in der Zukunft.')
  })

  it('shows the server refusal as a toast and keeps the dialog closed on success only', async () => {
    const { slug } = serve(s => view(s, sanneAndLarsi, { event: { isHost: true } }))
    registerEndpoint(`/api/e/${slug}/confirm`, {
      method: 'POST',
      handler: () => {
        throw createError({ statusCode: 400, statusMessage: 'in_past' })
      },
    })
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    await clickHostAction(page, 'Termin fixieren')

    await clickButton(dialog(), 'Fixieren')

    await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Der Termin liegt in der Vergangenheit.'))
    expect(dialog()).not.toBeNull()
  })

  it('does not call every 400 a past Slot: a time the server cannot read is a failed save', async () => {
    const { slug } = serve(s => view(s, sanneAndLarsi, { event: { isHost: true } }))
    registerEndpoint(`/api/e/${slug}/confirm`, {
      method: 'POST',
      handler: () => {
        throw createError({ statusCode: 400, statusMessage: 'invalid_time' })
      },
    })
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    await clickHostAction(page, 'Termin fixieren')

    await clickButton(dialog(), 'Fixieren')

    await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Konnte nicht speichern. Nochmal versuchen?'))
    expect(shownToasts().map(toast => toast.text)).not.toContain('Der Termin liegt in der Vergangenheit.')
  })
})
