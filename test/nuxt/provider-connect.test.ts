import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { readBody, setResponseStatus } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProfilePage from '~/pages/profil.vue'
import { kitty, signInAs } from './auth'
import type { ProviderAccountsView, SignInProvider } from '~~/shared/auth'

// „Verbinden“ in Profil's section „Verbundene Konten“ (#1080, spec #1078 stories 3 to 6): a button at the service that is not connected, which sends the
// User off to that service, and a line on Profil for each way the link can come back without one.

const mount = async (route = '/profil') => {
  const page = await mountSuspended(ProfilePage, { route })
  await flushPromises()
  return page
}
type Page = Awaited<ReturnType<typeof mount>>
const section = (page: Page) => page.get('section[aria-labelledby="connected-accounts-title"]')
const row = (page: Page, provider: SignInProvider) => section(page).get(`[data-provider="${provider}"]`)
const connectButton = (page: Page, provider: SignInProvider) => row(page, provider).findAll('button').find(b => b.text() === 'Verbinden')

function answer(providers: SignInProvider[]) {
  registerEndpoint('/api/me/accounts', { method: 'GET', handler: (): ProviderAccountsView => ({ providers }) })
}

describe('„Verbinden“ on Profil', () => {
  beforeEach(() => {
    // Every Discord and Twitch account has a picture, so the page is tested with one (CODING_STANDARDS § Tests).
    signInAs({ ...kitty, image: 'https://example.com/kitty_tv.png' })
    clearNuxtData('provider-accounts')
    clearNuxtState(['provider-link-busy', 'provider-link-failed'])
    answer(['discord'])
  })

  it('offers „Verbinden“ at the service that is not connected, and at no other', async () => {
    const page = await mount()

    expect(connectButton(page, 'twitch')!.attributes('aria-label')).toBe('Twitch verbinden')
    expect(connectButton(page, 'discord')).toBeUndefined()
  })

  it('offers it at neither when both are connected', async () => {
    answer(['discord', 'twitch'])

    const page = await mount()

    expect(section(page).findAll('button').filter(b => b.text() === 'Verbinden')).toHaveLength(0)
  })

  it('starts the link back to Profil, and says so on Profil when the start fails', async () => {
    const started = vi.fn()
    registerEndpoint('/api/auth/link-social', {
      method: 'POST',
      handler: async (event) => {
        started(await readBody(event))
        throw new Error('stop before leaving the app')
      },
    })
    const page = await mount()

    await connectButton(page, 'twitch')!.trigger('click')
    await vi.waitFor(() => expect(started).toHaveBeenCalled())

    expect(started).toHaveBeenCalledWith({
      provider: 'twitch',
      callbackURL: '/profil',
      errorCallbackURL: '/profil?provider=twitch',
      disableRedirect: true,
    })
    await vi.waitFor(() => expect(section(page).find('[role="alert"]').text()).toContain('Verbinden hat nicht geklappt. Versuch’s nochmal.'))
    expect(connectButton(page, 'twitch')!.attributes('aria-disabled')).toBeUndefined()
  })

  it('says calmly that the service is connected already when the server refuses the start for it, and shows it connected', async () => {
    registerEndpoint('/api/auth/link-social', {
      method: 'POST',
      // Better Auth's refusal: its code and message as the body.
      handler: (event) => {
        answer(['discord', 'twitch'])
        setResponseStatus(event, 409)
        return { code: 'provider_already_connected', message: 'The User is already connected with this service' }
      },
    })
    const page = await mount()

    await connectButton(page, 'twitch')!.trigger('click')

    await vi.waitFor(() => expect(section(page).find('[role="status"]').text()).toContain('Twitch ist schon verbunden.'))
    expect(section(page).find('[role="alert"]').exists()).toBe(false)
    await vi.waitFor(() => expect(connectButton(page, 'twitch')).toBeUndefined())
  })

  it('shows no line after a plain visit or a link that worked', async () => {
    answer(['discord', 'twitch'])
    const page = await mount('/profil')

    expect(section(page).find('[role="alert"]').exists()).toBe(false)
    expect(section(page).find('[role="status"]').exists()).toBe(false)
  })

  it.each([
    ['account_already_linked_to_different_user', 'Dieses Twitch-Konto gehört schon zu einem anderen Compies-Konto.', '„Konto löschen“'],
    ['unable_to_link_account', 'Twitch ließ sich nicht verbinden. Meist fehlt eine bei Twitch bestätigte E-Mail-Adresse:', 'versuch’s nochmal'],
    ['state_mismatch', 'Das Verbinden ließ sich diesem Browser nicht zuordnen.', 'nochmal'],
    ['invalid_code', 'Verbinden hat nicht geklappt. Versuch’s nochmal.', 'nochmal'],
  ])('says what happened after a return with %s, as an alert', async (code, line, hint) => {
    const page = await mount(`/profil?provider=twitch&error=${code}&error_description=whatever`)

    const alert = section(page).get('[role="alert"]')
    expect(alert.text()).toContain(line)
    expect(alert.text()).toContain(hint)
    expect(alert.text()).not.toContain('whatever')
  })

  it('says it calmly when the User cancelled at the service', async () => {
    const page = await mount('/profil?provider=twitch&error=access_denied')

    expect(section(page).find('[role="alert"]').exists()).toBe(false)
    expect(section(page).get('[role="status"]').text()).toContain('Verbinden abgebrochen. Twitch hat uns nichts geschickt.')
  })

  it('falls back to the plain line when the return names no service it knows', async () => {
    const page = await mount('/profil?provider=myspace&error=account_already_linked_to_different_user')

    expect(section(page).get('[role="alert"]').text()).toContain('Verbinden hat nicht geklappt. Versuch’s nochmal.')
  })
})
