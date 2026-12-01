import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsCard from '~/components/profile/SettingsCard.vue'
import { kitty, signInAs } from './auth'
import { device, ENDPOINT, IPHONE_UA, noPushBrowser, pushBrowser, pushServer, registered } from './push-fakes'

// The Profil card's row „Push“ (#1089, spec #1085 stories 4, 5, 6, 9, 23; screen 25): a switch for this device, or a line where the browser blocks push or
// cannot do it. Checked through the switch's role and state, the texts, and the fake server's registrations.

const DESCRIPTION = 'Termin, Erinnerung und Start deiner Events, nur auf diesem Gerät.'
const BLOCKED = 'Dein Browser blockiert Push für Compies.'
const UNAVAILABLE = 'Push geht in diesem Browser nicht.'
const IOS = 'Auf iPhone und iPad geht Push nur mit installierter App.'
const COMPUTER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

/** The switch the row „Push“ names. */
function pushSwitch(card: VueWrapper) {
  const title = card.findAll('b').find(b => b.text() === 'Push')!
  return card.find(`[role="switch"][aria-labelledby="${title.attributes('id')}"]`)
}

async function mountCard() {
  const card = await mountSuspended(SettingsCard)
  // The device is read after mount (a device that is on is registered again first): until then the switch is disabled.
  await flushPromises()
  await vi.waitFor(() => expect(pushSwitch(card).exists() && pushSwitch(card).attributes('aria-disabled') === 'true').toBe(false))
  return card
}

describe('the row „Push“ on the Profil card', () => {
  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    pushServer()
    device({ ua: COMPUTER_UA })
  })
  afterEach(() => {
    noPushBrowser()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('is off where the browser can push and this device is not registered', async () => {
    pushBrowser({ permission: 'default' })
    const card = await mountCard()

    expect(card.text()).toContain(DESCRIPTION)
    expect(pushSwitch(card).attributes('aria-checked')).toBe('false')
  })

  it('is on where this device is registered', async () => {
    pushBrowser({ permission: 'granted', subscribed: true })
    const card = await mountCard()

    expect(pushSwitch(card).attributes('aria-checked')).toBe('true')
  })

  it('registers a subscribed device again whose registration the server no longer holds, so the switch\'s „on“ is true', async () => {
    pushBrowser({ permission: 'granted', subscribed: true })
    // Another User registered this browser since, the push service reported it gone, or the account was deleted.
    registered.clear()
    const card = await mountCard()

    await vi.waitFor(() => expect([...registered]).toEqual([ENDPOINT]))
    expect(pushSwitch(card).attributes('aria-checked')).toBe('true')
  })

  it('turns push on through the browser\'s dialog and registers the device', async () => {
    pushBrowser({ permission: 'default', answer: 'granted' })
    const card = await mountCard()

    await pushSwitch(card).trigger('click')

    await vi.waitFor(() => expect(pushSwitch(card).attributes('aria-checked')).toBe('true'))
    expect([...registered]).toEqual([ENDPOINT])
  })

  it('turning it off deletes this device\'s registration', async () => {
    const browser = pushBrowser({ permission: 'granted', subscribed: true })
    const card = await mountCard()

    await pushSwitch(card).trigger('click')

    await vi.waitFor(() => expect(pushSwitch(card).attributes('aria-checked')).toBe('false'))
    expect(registered.size).toBe(0)
    expect(browser.subscribed()).toBe(false)
  })

  it('says the browser blocks push and how to allow it, with no switch', async () => {
    pushBrowser({ permission: 'denied' })
    const card = await mountCard()

    expect(card.text()).toContain(BLOCKED)
    expect(card.text()).toContain('Website-Einstellungen')
    expect(pushSwitch(card).exists()).toBe(false)
  })

  it('shows the blocked line once the browser\'s dialog is denied', async () => {
    pushBrowser({ permission: 'default', answer: 'denied' })
    const card = await mountCard()

    await pushSwitch(card).trigger('click')

    await vi.waitFor(() => expect(card.text()).toContain(BLOCKED))
    expect(registered.size).toBe(0)
  })

  it('says push is not available in a browser without it, and without the app\'s key', async () => {
    const card = await mountCard()
    expect(card.text()).toContain(UNAVAILABLE)
    expect(pushSwitch(card).exists()).toBe(false)
    card.unmount()

    pushBrowser({ permission: 'default' })
    useRuntimeConfig().public.vapidPublicKey = ''
    const keyless = await mountCard()
    expect(keyless.text()).toContain(UNAVAILABLE)
  })

  it('on an iPhone in the browser says push needs the installed app, and opens the guide', async () => {
    device({ ua: IPHONE_UA })
    useRuntimeConfig().public.vapidPublicKey = 'BAAA'
    const card = await mountCard()

    expect(card.text()).toContain(IOS)
    expect(pushSwitch(card).exists()).toBe(false)
    await card.findAll('button').find(button => button.text() === 'Anleitung')!.trigger('click')
    await vi.waitFor(() => expect(document.body.textContent).toContain('Tippe unten auf „Teilen“'))
  })

  it('in the installed app on an iPhone is the normal switch', async () => {
    device({ ua: IPHONE_UA, standalone: true })
    pushBrowser({ permission: 'default' })
    const card = await mountCard()

    expect(pushSwitch(card).attributes('aria-checked')).toBe('false')
  })
})
