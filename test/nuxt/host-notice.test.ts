import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import HostNoticeDialog from '~/components/profile/HostNoticeDialog.vue'
import WhatsNewDialog from '~/components/hub/WhatsNewDialog.vue'
import ImpressumPage from '~/pages/impressum.vue'
import type { AuthUser } from '~~/shared/auth'
import { TOUR_CALM_MS } from '~~/shared/tour'
import { RELEASES } from '~/utils/hub/changelog'
import { kitty, signInAs } from './auth'

// The notice „Du darfst jetzt hosten“ (#461, spec #1092 stories 1 to 8): a User the Host permission was granted to sees it once, on the next page they
// open, when the page is calm. Closing it any way clears it for good.

const closed: unknown[] = []
registerEndpoint('/api/me/host-notice', {
  method: 'POST',
  handler: () => {
    closed.push(true)
    return { hostNoticeWaiting: false }
  },
})
registerEndpoint('/api/me/news-seen', { method: 'POST', handler: () => ({ newsSeen: RELEASES[0]!.version }) })

// A part of a page that holds it, as the Event page does while a Tour, a Clip or a running stage is up.
const held = ref(false)
const Holder = defineComponent({
  setup() {
    usePageHold().hold(() => held.value)
    return () => null
  },
})

// The dialog next to a page, as app.vue mounts it, „Was ist neu“ beside it: the User has seen the newest Release unless a test says otherwise.
const App = defineComponent({ render: () => [h(ImpressumPage), h(Holder), h(WhatsNewDialog), h(HostNoticeDialog)] })

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const dialogs = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
const notice = () => dialogs().find(dialog => dialog.querySelector('h2')?.textContent?.trim() === 'Du darfst jetzt hosten') ?? null
const button = (label: string) => [...notice()?.querySelectorAll('button, a') ?? []].find(element => element.textContent?.trim() === label) as HTMLElement
const shown = () => vi.waitFor(() => expect(notice()).not.toBeNull(), { timeout: 3000, interval: 50 })
/** Longer than the calm wait, so a notice that was going to open has opened. */
async function past() {
  await sleep(TOUR_CALM_MS + 300)
  await flushPromises()
}

const mounted: { unmount: () => void }[] = []
async function visit(user: Partial<AuthUser>, route = '/impressum') {
  signInAs({ ...kitty, canHost: true, newsSeen: RELEASES[0]!.version, ...user })
  const page = await mountSuspended(App, { route })
  mounted.push(page)
  return page
}

describe('the notice „Du darfst jetzt hosten“', () => {
  beforeEach(() => {
    closed.length = 0
    held.value = false
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => setTimeout(callback, 0))
  })

  afterEach(() => {
    for (const page of mounted.splice(0)) page.unmount()
    vi.unstubAllGlobals()
  })

  it('shows once a calm page has loaded, and says what the permission means', async () => {
    await visit({ hostNoticeWaiting: true })

    await shown()

    expect(notice()!.textContent).toContain('Du kannst jetzt eigene Events erstellen und hast eine Bibliothek für deine Spiele.')
    expect(button('Event erstellen')).toBeDefined()
    expect(button('Später')).toBeDefined()
  })

  it('shows nothing to a User for whom no notice waits', async () => {
    await visit({ hostNoticeWaiting: false })

    await past()

    expect(notice()).toBeNull()
  })

  it('closes with „Später“ and counts it as seen', async () => {
    await visit({ hostNoticeWaiting: true })
    await shown()

    button('Später').click()
    await flushPromises()

    expect(notice()).toBeNull()
    expect(useAuthUser().value?.hostNoticeWaiting).toBe(false)
    expect(closed).toHaveLength(1)
  })

  it('takes the User to the setup of a new Event with „Event erstellen“, and counts it as seen', async () => {
    await visit({ hostNoticeWaiting: true })
    await shown()

    button('Event erstellen').click()
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe('/neu'))

    expect(notice()).toBeNull()
    expect(closed).toHaveLength(1)
  })

  it('counts Escape and a click beside it as seen too', async () => {
    await visit({ hostNoticeWaiting: true })
    await shown()
    notice()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(notice()).toBeNull()

    useAuthUser().value = { ...useAuthUser().value!, hostNoticeWaiting: true }
    await shown()
    notice()!.parentElement!.querySelector<HTMLElement>('[aria-hidden="true"]')!.click()
    await flushPromises()
    expect(notice()).toBeNull()
    expect(closed).toHaveLength(2)
  })

  it('waits while the page is held, and shows a calm moment after it is let go', async () => {
    held.value = true
    await visit({ hostNoticeWaiting: true })

    await past()
    expect(notice()).toBeNull()

    held.value = false
    await shown()
  })

  it('stays away from profile setup', async () => {
    await visit({ hostNoticeWaiting: true, displayName: null }, '/einrichten')

    await past()

    expect(notice()).toBeNull()
  })

  it('never stacks on „Was ist neu“: it waits until that is closed', async () => {
    await visit({ hostNoticeWaiting: true, newsSeen: null })
    await vi.waitFor(() => expect(dialogs()).toHaveLength(1), { timeout: 3000, interval: 50 })
    expect(notice()).toBeNull()

    await past()
    expect(dialogs()).toHaveLength(1)
    expect(notice()).toBeNull()

    const whatsNew = dialogs()[0]!
    ;[...whatsNew.querySelectorAll('button')].find(element => element.textContent?.includes('Schließen'))!.click()
    await flushPromises()

    await shown()
    expect(dialogs()).toHaveLength(1)
  })
})
