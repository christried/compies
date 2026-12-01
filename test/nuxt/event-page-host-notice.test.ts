import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import HostNoticeDialog from '~/components/profile/HostNoticeDialog.vue'
import { HOST_NOTICE_CALM_MS } from '~/composables/profile/useHostNotice'
import EventPage from '~/pages/e/[slug]/index.vue'
import { defaultSettings } from '~~/shared/settings'
import { TOUR_CALM_MS } from '~~/shared/tour'
import type { AuthUser } from '~~/shared/auth'
import { kitty, signInAs } from './auth'
import { view, viewWithSessions } from './event-page'
import { members, team } from './event-page-states'

// The notice „Du darfst jetzt hosten“ on the Event page (#461, spec #1092 story 8): it waits while the page holds it, under the Tour and while a Session
// runs, and shows once the page is calm.

registerEndpoint('/api/me/host-notice', { method: 'POST', handler: () => ({ hostNotice: false }) })
registerEndpoint('/api/me/tour-seen', { method: 'POST', handler: () => ({ tourSeen: 1, hostTourSeen: 1 }) })

const FIRST = '2026-10-30T19:00:00.000Z'
const STARTED = '2026-10-30T19:34:00.000Z'

type Read = ReturnType<typeof view>
const poll = (slug: string): Read => view(slug, [], { inviteUrl: `https://compies.test/join/${slug}` })
const running = (slug: string): Read => viewWithSessions(slug, [{ number: 1, startsAt: FIRST, startedAt: STARTED }], 0, {
  event: { phase: 'running', isHost: false },
  settings: defaultSettings(),
  teams: [team(1), team(2)],
  members: members(),
  runningSessionId: `session-${slug}-0`,
})

let testNumber = 0
function serveEvent(build: (slug: string) => Read) {
  testNumber += 1
  const slug = `hinweis-${testNumber}`
  registerEndpoint(`/api/e/${slug}`, { method: 'GET', handler: () => build(slug) })
  registerEndpoint(`/api/e/${slug}/activity`, { method: 'GET', handler: () => ({ entries: [], next: null }) })
  registerEndpoint(`/api/e/${slug}/messages`, { method: 'GET', handler: () => ({ messages: [], next: null }) })
  return slug
}

// The Event page with the notice beside it, as app.vue mounts it.
const App = defineComponent({ render: () => [h(EventPage), h(HostNoticeDialog)] })

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const notice = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find(dialog => dialog.querySelector('h2')?.textContent?.trim() === 'Du darfst jetzt hosten') ?? null
const tour = () => document.querySelector<HTMLElement>('[data-tour-layer] [role="dialog"]')

let page: { unmount: () => void } | undefined
async function visit(slug: string, user: Partial<AuthUser> = {}) {
  signInAs({ ...kitty, canHost: true, hostNotice: true, ...user })
  page = await mountSuspended(App, { route: `/e/${slug}`, attachTo: document.body })
  await flushPromises()
}

describe('the notice „Du darfst jetzt hosten“ on the Event page', () => {
  beforeEach(() => {
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => setTimeout(callback, 0))
  })

  afterEach(() => {
    page?.unmount()
    page = undefined
    vi.unstubAllGlobals()
  })

  it('shows on a calm page', async () => {
    await visit(serveEvent(poll))

    await vi.waitFor(() => expect(notice()).not.toBeNull(), { timeout: 4000, interval: 50 })
  })

  it('waits while a Session runs', async () => {
    await visit(serveEvent(running))

    await sleep(Math.max(HOST_NOTICE_CALM_MS, TOUR_CALM_MS) + 600)
    await flushPromises()

    expect(notice()).toBeNull()
  })

  it('waits under the Tour and shows a calm moment after it is over, never both at once', async () => {
    await visit(serveEvent(poll), { tourSeen: 0 })
    await vi.waitFor(() => expect(tour()).not.toBeNull(), { timeout: 4000, interval: 50 })
    expect(notice()).toBeNull()

    await sleep(HOST_NOTICE_CALM_MS + 300)
    expect(notice()).toBeNull()
    ;[...tour()!.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Überspringen')!.click()
    await flushPromises()

    await vi.waitFor(() => expect(notice()).not.toBeNull(), { timeout: 4000, interval: 50 })
    expect(tour()).toBeNull()
  })
})
