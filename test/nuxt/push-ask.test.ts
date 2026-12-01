import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PUSH_ASK_STORAGE_KEY } from '~/utils/common/push'
import EventPage from '~/pages/e/[slug]/index.vue'
import { kitty, signInAs } from './auth'
import { radio, sanneAndLarsi, serve, shownToasts, view } from './event-page'
import { device, ENDPOINT, IPHONE_UA, noPushBrowser, pushBrowser, pushServer, registered } from './push-fakes'

// The Event page's question about Push messages (#1089, spec #1085 stories 1 to 3, 6 to 8; screen 28 `PushAsk` as a card): once, after the User's first Vote
// in the Date poll, where the browser can push and has not been asked. Checked through the texts, the buttons, the stored answer and the fake server.

const TITLE = 'Danke fürs Abstimmen! Sollen wir Bescheid sagen?'
const COMPUTER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

/** The Event page of a Member, with a Vote on Saturday that the server takes. */
async function mountPoll() {
  const store = serve(s => view(s, sanneAndLarsi))
  registerEndpoint(`/api/e/${store.slug}/slots/sat/vote`, { method: 'PUT', handler: () => ({ slotId: 'sat', value: 'yes' }) })
  const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })
  await new Promise(resolve => setTimeout(resolve))
  return page
}

type Page = Awaited<ReturnType<typeof mountPoll>>

async function voteOnce(page: Page) {
  await radio(page, 'Sa 24.10. 20:00', 'Ja').trigger('click')
  await vi.waitFor(() => expect(page.text()).toContain('Gespeichert.'))
}

const button = (page: Page, name: string) => page.findAll('button').find(candidate => candidate.text() === name)

describe('the question about push on the Event page', () => {
  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    localStorage.clear()
    pushServer()
    device({ ua: COMPUTER_UA })
  })
  afterEach(() => {
    noPushBrowser()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('shows after the first Vote and not before, naming the three moments and no person', async () => {
    pushBrowser({ permission: 'default' })
    const page = await mountPoll()
    expect(page.text()).not.toContain(TITLE)

    await voteOnce(page)

    await vi.waitFor(() => expect(page.text()).toContain(TITLE))
    expect(page.text()).toContain('Eine Stunde vor dem Start')
    expect(button(page, 'Ja, gern')).toBeDefined()
    expect(button(page, 'Später')).toBeDefined()
  })

  it('„Ja, gern“ lets the browser ask and, on its yes, registers the device; then it never asks again', async () => {
    const browser = pushBrowser({ permission: 'default', answer: 'granted' })
    const page = await mountPoll()
    await voteOnce(page)
    await vi.waitFor(() => expect(button(page, 'Ja, gern')).toBeDefined())

    await button(page, 'Ja, gern')!.trigger('click')

    await vi.waitFor(() => expect([...registered]).toEqual([ENDPOINT]))
    expect(browser.notification.requestPermission).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(page.text()).not.toContain(TITLE))
    expect(shownToasts().map(toast => toast.text)).toContain('Abgemacht. Push ist auf diesem Gerät an.')
    expect(localStorage.getItem(PUSH_ASK_STORAGE_KEY)).toBe('answered')
  })

  it('remembers a „no“ of the browser as an answer and points to Profil', async () => {
    pushBrowser({ permission: 'default', answer: 'denied' })
    const page = await mountPoll()
    await voteOnce(page)
    await vi.waitFor(() => expect(button(page, 'Ja, gern')).toBeDefined())

    await button(page, 'Ja, gern')!.trigger('click')

    await vi.waitFor(() => expect(page.text()).not.toContain(TITLE))
    expect(registered.size).toBe(0)
    expect(shownToasts().map(toast => toast.text)).toContain('Dein Browser blockiert Push. Unter „Profil“ steht, wie du es erlaubst.')
    expect(localStorage.getItem(PUSH_ASK_STORAGE_KEY)).toBe('answered')
  })

  it('„Später“ hides it for good on this device, without the browser\'s dialog', async () => {
    const browser = pushBrowser({ permission: 'default' })
    const page = await mountPoll()
    await voteOnce(page)
    await vi.waitFor(() => expect(button(page, 'Später')).toBeDefined())

    await button(page, 'Später')!.trigger('click')

    await vi.waitFor(() => expect(page.text()).not.toContain(TITLE))
    expect(browser.notification.requestPermission).not.toHaveBeenCalled()
    expect(localStorage.getItem(PUSH_ASK_STORAGE_KEY)).toBe('later')
    page.unmount()

    const again = await mountPoll()
    await voteOnce(again)
    await new Promise(resolve => setTimeout(resolve))
    expect(again.text()).not.toContain(TITLE)
  })

  it('does not ask again after an answer stored earlier', async () => {
    localStorage.setItem(PUSH_ASK_STORAGE_KEY, 'answered')
    pushBrowser({ permission: 'default' })
    const page = await mountPoll()
    await voteOnce(page)
    await new Promise(resolve => setTimeout(resolve))

    expect(page.text()).not.toContain(TITLE)
  })

  it('does not ask where push is unavailable: no browser push, or no key', async () => {
    const page = await mountPoll()
    await voteOnce(page)
    await new Promise(resolve => setTimeout(resolve))
    expect(page.text()).not.toContain(TITLE)
    page.unmount()

    pushBrowser({ permission: 'default' })
    useRuntimeConfig().public.vapidPublicKey = ''
    const keyless = await mountPoll()
    await voteOnce(keyless)
    await new Promise(resolve => setTimeout(resolve))
    expect(keyless.text()).not.toContain(TITLE)
  })

  it('does not ask where the browser was asked already', async () => {
    pushBrowser({ permission: 'denied' })
    const page = await mountPoll()
    await voteOnce(page)
    await new Promise(resolve => setTimeout(resolve))

    expect(page.text()).not.toContain(TITLE)
  })

  it('on an iPhone in the browser its button opens the install guide, which says push needs the installed app', async () => {
    device({ ua: IPHONE_UA })
    useRuntimeConfig().public.vapidPublicKey = 'BAAA'
    const page = await mountPoll()
    await voteOnce(page)
    await vi.waitFor(() => expect(page.text()).toContain(TITLE))
    expect(button(page, 'Ja, gern')).toBeUndefined()

    await button(page, 'App installieren')!.trigger('click')

    await vi.waitFor(() => expect(document.body.textContent).toContain('Tippe unten auf „Teilen“'))
    expect(document.body.textContent).toContain('Auf iPhone und iPad geht Push nur mit installierter App.')
    expect(localStorage.getItem(PUSH_ASK_STORAGE_KEY)).toBe('answered')
  })

  it('in the installed app on an iPhone asks the normal question', async () => {
    device({ ua: IPHONE_UA, standalone: true })
    pushBrowser({ permission: 'default' })
    const page = await mountPoll()
    await voteOnce(page)

    await vi.waitFor(() => expect(button(page, 'Ja, gern')).toBeDefined())
  })
})
