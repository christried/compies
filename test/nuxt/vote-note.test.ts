import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import { kitty, signInAs } from './auth'
import { radio, serve, shownToasts, view, type Vote, type Wrapper } from './event-page'

// The Note on a Vote (#102) on the Event page: the Slot card's field, when it opens and closes by itself, and a save that fails.

const NOTE = 'kann maximal bis 20:30'
const kittyMaybe: Vote = { slotId: 'fri', userId: kitty.id, value: 'maybe', note: null }

type Page = Awaited<ReturnType<typeof mountSuspended>>

describe('Notes on Votes', () => {
  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    document.body.innerHTML = ''
  })

  const card = (page: Page, slotId: string) => page.get(`[data-slot="${slotId}"]`)
  const buttonLabelled = (page: Page, slotId: string, label: string) => card(page, slotId).findAll('button').find((button: Wrapper) => button.text() === label || button.attributes('aria-label') === label)

  describe('the Slot card', () => {
    it('opens the field by itself when Meh is chosen, without focusing it', async () => {
      const store = serve(s => view(s, []))
      registerEndpoint(`/api/e/${store.slug}/slots/sat/vote`, {
        method: 'PUT',
        handler: () => ({ slotId: 'sat', value: 'maybe', note: null }),
      })
      const page = await mountSuspended(EventPage, { route: `/e/${store.slug}`, attachTo: document.body })

      await radio(page, 'Sa 24.10. 20:00', 'Meh').trigger('click')

      await vi.waitFor(() => expect(card(page, 'sat').find('textarea').exists()).toBe(true))
      expect(document.activeElement).not.toBe(card(page, 'sat').get('textarea').element)
    })

    it('closes the field Meh opened when the Vote moves on to Nein, if nothing was typed into it', async () => {
      const store = serve(s => view(s, []))
      registerEndpoint(`/api/e/${store.slug}/slots/sat/vote`, {
        method: 'PUT',
        handler: async (event) => {
          const { value } = await readBody<{ value: Vote['value'] }>(event)
          store.set(view(store.slug, [{ slotId: 'sat', userId: kitty.id, value }]))
          return { slotId: 'sat', value, note: null }
        },
      })
      const page = await mountSuspended(EventPage, { route: `/e/${store.slug}`, attachTo: document.body })

      await radio(page, 'Sa 24.10. 20:00', 'Meh').trigger('click')
      await vi.waitFor(() => expect(card(page, 'sat').find('textarea').exists()).toBe(true))

      await radio(page, 'Sa 24.10. 20:00', 'Nein').trigger('click')
      await vi.waitFor(() => expect(card(page, 'sat').find('textarea').exists()).toBe(false))
    })

    it('leaves the field Meh opened open once something was typed into it', async () => {
      const sent: string[] = []
      const store = serve(s => view(s, []))
      registerEndpoint(`/api/e/${store.slug}/slots/sat/vote`, {
        method: 'PUT',
        handler: async (event) => {
          const { value } = await readBody<{ value: Vote['value'] }>(event)
          sent.push(value)
          store.set(view(store.slug, [{ slotId: 'sat', userId: kitty.id, value }]))
          return { slotId: 'sat', value, note: null }
        },
      })
      const page = await mountSuspended(EventPage, { route: `/e/${store.slug}`, attachTo: document.body })

      await radio(page, 'Sa 24.10. 20:00', 'Meh').trigger('click')
      await vi.waitFor(() => expect(card(page, 'sat').find('textarea').exists()).toBe(true))
      await card(page, 'sat').get('textarea').setValue('halb')

      await radio(page, 'Sa 24.10. 20:00', 'Nein').trigger('click')
      await vi.waitFor(() => expect(sent).toEqual(['maybe', 'no']))
      expect(card(page, 'sat').get('textarea').element.value).toBe('halb')
    })

    it('keeps a field opened with the Anmerkung button open when the Vote changes', async () => {
      const sent: string[] = []
      const store = serve(s => view(s, [kittyMaybe]))
      registerEndpoint(`/api/e/${store.slug}/slots/fri/vote`, {
        method: 'PUT',
        handler: async (event) => {
          const { value } = await readBody<{ value: Vote['value'] }>(event)
          sent.push(value)
          store.set(view(store.slug, [{ slotId: 'fri', userId: kitty.id, value }]))
          return { slotId: 'fri', value, note: null }
        },
      })
      const page = await mountSuspended(EventPage, { route: `/e/${store.slug}`, attachTo: document.body })

      await buttonLabelled(page, 'fri', 'Anmerkung')!.trigger('click')
      await radio(page, 'Fr 23.10. 20:00', 'Nein').trigger('click')

      await vi.waitFor(() => expect(sent).toEqual(['no']))
      expect(card(page, 'fri').find('textarea').exists()).toBe(true)
    })

    it('rolls a Note back with the failed-vote toast', async () => {
      const store = serve(s => view(s, [kittyMaybe]))
      registerEndpoint(`/api/e/${store.slug}/slots/fri/vote`, {
        method: 'PUT',
        handler: () => {
          throw createError({ statusCode: 500, statusMessage: 'boom' })
        },
      })
      const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })

      await buttonLabelled(page, 'fri', 'Anmerkung')!.trigger('click')
      await card(page, 'fri').get('textarea').setValue(NOTE)
      await buttonLabelled(page, 'fri', 'Anmerkung speichern')!.trigger('click')

      await vi.waitFor(() => expect(shownToasts()).toEqual([expect.objectContaining({ tone: 'error', text: 'Deine Stimme ist nicht angekommen' })]))
      expect(card(page, 'fri').text()).not.toContain(NOTE)
    })
  })
})
