import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsCard from '~/components/profile/SettingsCard.vue'
import { kitty, signInAs } from './auth'
import { device, ENDPOINT, noPushBrowser, pushBrowser, pushServer, registered } from './push-fakes'

// The Profil card's row „Push“ (#1089, spec #1085 stories 4, 5, 6, 9, 23; screen 25): a switch for this device, or a line where the browser blocks push or
// cannot do it. Checked through the switch's role and state, the texts, and the fake server's registrations.

const BLOCKED = 'Dein Browser blockiert Push für Compies.'
const UNAVAILABLE = 'Push geht in diesem Browser nicht.'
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
})
