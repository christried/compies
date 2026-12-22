import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { createError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ArchivePage from '~/pages/archiv.vue'
import type { ArchiveEntry } from '~~/shared/archive'
import { kitty, signInAs } from './auth'

// The Archive page (#882): the list of finished Events, its states and the card. One endpoint for the file (a second registration on
// the same path is not replaced); each test sets what it returns, whether it fails and whether it hangs.
let entries: ArchiveEntry[] = []
let mode: 'ok' | 'fail' | 'hang' = 'ok'
const requests = vi.fn()

registerEndpoint('/api/archive', {
  method: 'GET',
  handler: () => {
    requests()
    if (mode === 'fail') throw createError({ statusCode: 500, statusMessage: 'boom' })
    if (mode === 'hang') return new Promise(() => {})
    return { events: entries }
  },
})

function entry(overrides: Partial<ArchiveEntry> = {}): ArchiveEntry {
  return {
    slug: 'freitags-zocken-k7q2',
    name: 'Freitags-Zocken',
    finishedAt: '2026-10-25T21:00:00.000Z',
    format: { teamCount: 4, teamSize: 2 },
    gameCount: 7,
    memberCount: 9,
    isHost: false,
    seated: true,
    resultOpen: false,
    ...overrides,
  }
}

async function settle(page: VueWrapper) {
  await vi.waitFor(() => expect(page.find('[aria-busy="true"]').exists()).toBe(false))
}

async function mountPage(list: ArchiveEntry[], route = '/archiv', options: { attachTo?: HTMLElement } = {}) {
  entries = list
  const page = await mountSuspended(ArchivePage, { route, ...options })
  await settle(page)
  return page
}

describe('archive page', () => {
  beforeEach(async () => {
    signInAs(kitty)
    entries = []
    mode = 'ok'
    requests.mockClear()
    await clearNuxtData('archive')
    // The filters live in the address (#885): each test starts on a plain Archive, and the history of the one before stays behind.
    await useRouter().push('/archiv')
  })

  describe('coming back to the page', () => {
    it('shows no kept list after the Archive\'s data was cleared (a deleted Event, a sign-out)', async () => {
      const page = await mountPage([entry()])
      page.unmount()
      await clearNuxtData('archive')
      mode = 'hang'

      const back = await mountSuspended(ArchivePage)

      expect(back.find('[aria-busy="true"]').exists()).toBe(true)
      expect(back.findAll('li').length).toBe(0)
    })
  })
  describe('the chips, the search and the address (#885)', () => {
    const chip = (page: VueWrapper, text: string) => page.findAll('main button').find(button => button.text() === text)
    const pressed = (page: VueWrapper) => page.findAll('main button[aria-pressed="true"]').map(button => button.text())
    const query = () => useRouter().currentRoute.value.query
    const cards = (page: VueWrapper) => page.findAll('li a b').map(name => name.text())
    const field = (page: VueWrapper) => page.get('input[type="search"]')
    const typeInto = (page: VueWrapper, text: string) => field(page).setValue(text)

    const win = entry({ slug: 'win', name: 'Sieg-Abend', resultOpen: true, rank: 1 })
    const tie = entry({ slug: 'tie', name: 'Unentschieden-Abend', resultOpen: true, rank: 1, winners: [{ position: 1, name: null }, { position: 2, name: null }] })
    const second = entry({ slug: 'second', name: 'Zweiter-Abend', resultOpen: true, rank: 2 })
    const closed = entry({ slug: 'closed', name: 'Offener-Abend', resultOpen: false })
    const stands = entry({ slug: 'stands', name: 'Tribünen-Abend', resultOpen: true, rank: null, seated: false })
    const hosted = entry({ slug: 'hosted', name: 'Halo-Abend', isHost: true })
    const mixed = [win, tie, second, closed, stands, hosted]

    describe('the address', () => {
      it('adds one history entry and sets ?filter for a chip, and takes it out again for „Alle“', async () => {
        const page = await mountPage(mixed)
        const before = window.history.length

        await chip(page, 'Gewonnen')!.trigger('click')
        await vi.waitFor(() => expect(query().filter).toBe('won'))
        expect(window.history.length).toBe(before + 1)

        await chip(page, 'Alle')!.trigger('click')
        await vi.waitFor(() => expect(query().filter).toBeUndefined())
      })

      it('adds no history entry for typing', async () => {
        const page = await mountPage(mixed)
        const before = window.history.length

        await typeInto(page, 'h')
        await typeInto(page, 'ha')
        await typeInto(page, 'halo')
        await vi.waitFor(() => expect(query().q).toBe('halo'), { timeout: 5000 })

        expect(window.history.length).toBe(before)
      })

      it('shows both from ?filter=won&q=kart in the controls', async () => {
        const page = await mountPage([entry({ slug: 'a', name: 'Kart A', resultOpen: true, rank: 1 }), win], '/archiv?filter=won&q=kart')

        expect(pressed(page)).toEqual(['Gewonnen'])
        expect((field(page).element as HTMLInputElement).value).toBe('kart')
        expect(cards(page)).toEqual(['Kart A'])
      })

      it('follows the address when it changes under the page', async () => {
        const page = await mountPage(mixed)

        await useRouter().push('/archiv?filter=host')

        await vi.waitFor(() => expect(pressed(page)).toEqual(['Als Host']))
        expect(cards(page)).toEqual(['Halo-Abend'])
      })

      it('returns to „Alle“ on back after a chip', async () => {
        const page = await mountPage(mixed)
        await chip(page, 'Gewonnen')!.trigger('click')
        await vi.waitFor(() => expect(query().filter).toBe('won'))

        useRouter().back()

        await vi.waitFor(() => expect(pressed(page)).toEqual(['Alle']))
        expect(cards(page)).toHaveLength(mixed.length)
      })

      it('keeps a foreign parameter of the address through a chip', async () => {
        const page = await mountPage(mixed, '/archiv?utm=x')

        await chip(page, 'Gewonnen')!.trigger('click')

        await vi.waitFor(() => expect(query()).toEqual({ utm: 'x', filter: 'won' }))
      })
    })
  })
})
