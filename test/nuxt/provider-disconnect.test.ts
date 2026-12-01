import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProfilePage from '~/pages/profil.vue'
import type { RemainingProviderAccounts, ProviderAccountsView, SignInProvider } from '~~/shared/auth'
import { kitty, signInAs } from './auth'
import { shownToasts } from './event-page'

// „Trennen“ in Profil's section „Verbundene Konten“ (#1082, spec #1078 stories 11 to 15): at each service while two are connected, none and a line that one
// has to stay with one; it asks first, and after the disconnect the row and the Profile picture follow without a reload.
let providers: SignInProvider[] = []
let refusal: { statusCode: number, statusMessage: string } | null = null
const disconnects = vi.fn()

registerEndpoint('/api/me/accounts', { method: 'GET', handler: (): ProviderAccountsView => ({ providers }) })
for (const provider of ['discord', 'twitch'] as const) {
  registerEndpoint(`/api/me/accounts/${provider}`, { method: 'DELETE', handler: (): RemainingProviderAccounts => {
    disconnects(provider)
    if (refusal) throw createError(refusal)
    providers = providers.filter(other => other !== provider)
    return { providers, image: null }
  } })
}

const lastOne = 'Ein Dienst muss verbunden bleiben, sonst kannst du dich nicht mehr anmelden.'

async function mount(connected: SignInProvider[]) {
  providers = connected
  const page = await mountSuspended(ProfilePage, { route: '/profil', attachTo: document.body })
  await flushPromises()
  return page
}
const section = (page: VueWrapper) => page.get('section[aria-labelledby="connected-accounts-title"]')
const row = (page: VueWrapper, provider: SignInProvider) => section(page).get(`[data-provider="${provider}"]`)
const disconnectButton = (page: VueWrapper, provider: SignInProvider) => row(page, provider).findAll('button').find(button => button.text() === 'Trennen')
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const dialogButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(button => button.textContent?.trim() === label)!

describe('„Trennen“ in „Verbundene Konten“', () => {
  beforeEach(() => {
    // Every Discord and Twitch account has a picture, so the page is tested with one (CODING_STANDARDS § Tests).
    signInAs({ ...kitty, image: 'https://example.com/kitty_tv.png' })
    clearNuxtData('provider-accounts')
    useState('toasts').value = []
    document.body.innerHTML = ''
    refusal = null
    disconnects.mockClear()
  })

  it('shows „Trennen“ at each service while two are connected, named for its service, and no line that one has to stay', async () => {
    const page = await mount(['discord', 'twitch'])

    for (const provider of ['discord', 'twitch'] as const) {
      const button = disconnectButton(page, provider)!
      const name = button.attributes('aria-labelledby')!.split(' ').map(id => document.getElementById(id)!.textContent!.trim()).join(' ')
      expect(name).toBe(`Trennen ${provider === 'discord' ? 'Discord' : 'Twitch'}`)
    }
    expect(section(page).text()).not.toContain(lastOne)
  })

  it('shows no „Trennen“ with one service, and the line that one has to stay', async () => {
    const page = await mount(['twitch'])

    expect(disconnectButton(page, 'twitch')).toBeUndefined()
    expect(disconnectButton(page, 'discord')).toBeUndefined()
    expect(section(page).get('[role="status"]').text()).toBe(lastOne)
  })

  it('asks first, says what follows, and sends nothing when cancelled', async () => {
    const page = await mount(['discord', 'twitch'])

    await disconnectButton(page, 'discord')!.trigger('click')

    expect(dialog()!.textContent).toContain('Discord trennen?')
    expect(dialog()!.textContent).toContain('Danach meldest du dich nur noch mit dem anderen Dienst an.')
    expect(dialog()!.textContent).toContain('Meldest du dich später wieder mit Discord an, fängst du bei Compies von vorn an, außer Discord meldet dieselbe bestätigte E-Mail-Adresse, die wir für dich gespeichert haben.')
    dialogButton('Abbrechen').click()
    await flushPromises()
    expect(dialog()).toBeNull()
    expect(disconnects).not.toHaveBeenCalled()
  })

  it('disconnects on confirm: the row says not connected, the line that one has to stay shows, and the Profile picture follows', async () => {
    const page = await mount(['discord', 'twitch'])

    await disconnectButton(page, 'twitch')!.trigger('click')
    dialogButton('Trennen').click()
    await vi.waitFor(() => expect(row(page, 'twitch').text()).toContain('Nicht verbunden'))

    expect(disconnects).toHaveBeenCalledWith('twitch')
    expect(dialog()).toBeNull()
    expect(disconnectButton(page, 'discord')).toBeUndefined()
    expect(section(page).text()).toContain(lastOne)
    expect(useAuthUser().value!.image).toBeNull()
    expect(shownToasts()).toEqual([expect.objectContaining({ tone: 'success', text: 'Twitch ist getrennt.' })])
  })

  it('says why when the server refuses the last service, and shows what it holds now', async () => {
    const page = await mount(['discord', 'twitch'])
    await disconnectButton(page, 'twitch')!.trigger('click')
    refusal = { statusCode: 409, statusMessage: 'last_provider_account' }
    providers = ['twitch']

    dialogButton('Trennen').click()
    await vi.waitFor(() => expect(shownToasts()).toHaveLength(1))

    expect(shownToasts()[0]).toMatchObject({ tone: 'error', text: lastOne })
    await vi.waitFor(() => expect(row(page, 'discord').text()).toContain('Nicht verbunden'))
    expect(useAuthUser().value!.image).toBe('https://example.com/kitty_tv.png')
  })

  it('says it failed on any other failure', async () => {
    const page = await mount(['discord', 'twitch'])
    await disconnectButton(page, 'discord')!.trigger('click')
    refusal = { statusCode: 500, statusMessage: 'boom' }

    dialogButton('Trennen').click()
    await vi.waitFor(() => expect(shownToasts()).toHaveLength(1))

    expect(shownToasts()[0]).toMatchObject({ tone: 'error', text: 'Das Trennen hat nicht geklappt. Versuch’s nochmal.' })
  })
})
