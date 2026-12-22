import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { EventView } from '~~/shared/event'
import { kitty, signInAs } from './auth'
import { bracketRead } from './bracket-view'
import { serve, viewWithSessions, type EventOverrides } from './event-page'

// The Tournament bracket on the Event page (#693, docs/design_handoff_compies/31-turnierbaum-und-liga.md): the tree with its places, the running Pairing in place of all Parties, the
// Result for exactly two, the Host's Walkover, and the Standings that count games won. jsdom lays nothing out, so the tree and the list of a phone are both in
// the page; `data-view` tells them apart.

const FOUR = ['Rot', 'Blau', 'Grün', 'Gelb']
const STARTED = '2026-10-30T19:30:00.000Z'

let page: VueWrapper | undefined

type Options = EventOverrides & { host?: boolean, phase?: string, started?: boolean, ended?: boolean }
async function mount(read: ReturnType<typeof bracketRead>, { host = false, phase = 'running', started = true, ended = false, ...overrides }: Options = {}) {
  const served = serve(slug => viewWithSessions(slug, [{ number: null, startsAt: '2026-10-30T19:00:00.000Z', startedAt: started ? STARTED : null, endedAt: ended ? STARTED : null }], 0, {
    event: { isHost: host, phase },
    runningSessionId: started && !ended ? `session-${slug}-0` : null,
    ...read,
    ...overrides,
  }))
  page = await mountSuspended(EventPage, { route: `/e/${served.slug}`, attachTo: document.body })
  return served
}

const block = (name: string) => page!.find(`[data-block="${name}"]`)

beforeEach(() => {
  signInAs(kitty)
  useState('toasts').value = []
  document.body.innerHTML = ''
})
afterEach(() => {
  page?.unmount()
  page = undefined
})

describe('the finished bracket', () => {
  const read = (): Partial<EventView> => bracketRead({ names: FOUR, rounds: [[1, 4], [2, 2], [3, 4]] })

  it('keeps the tree away until the Award ceremony has been shown: it names the winner', async () => {
    await mount(read() as ReturnType<typeof bracketRead>, { phase: 'finished', ended: true, ceremonyShown: false })

    expect(block('pairings').exists()).toBe(false)
  })
})
