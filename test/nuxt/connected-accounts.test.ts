import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError } from 'h3'
import { beforeEach, describe, expect, it } from 'vitest'
import { h } from 'vue'
import ConnectedAccountsCard from '~/components/profile/ConnectedAccountsCard.vue'
import ProfilePage from '~/pages/profil.vue'
import { kitty, signInAs } from './auth'
import type { ProviderAccountsView, SignInProvider } from '~~/shared/auth'

// Profil's section „Verbundene Konten“ (#677, spec #1078 stories 1 and 2): Discord and Twitch, each with its mark, its name and whether the User is connected with it.
// The actions come with #1080 („Verbinden“) and #1082 („Trennen“).

const mount = async () => {
  const page = await mountSuspended(ProfilePage, { route: '/profil' })
  await flushPromises()
  return page
}
type Page = Awaited<ReturnType<typeof mount>>
const section = (page: Page) => page.get('section[aria-labelledby="connected-accounts-title"]')
const row = (page: Page, provider: SignInProvider) => section(page).get(`[data-provider="${provider}"]`)

function answer(providers: SignInProvider[]) {
  registerEndpoint('/api/me/accounts', { method: 'GET', handler: (): ProviderAccountsView => ({ providers }) })
}

describe('the section „Verbundene Konten“', () => {
  beforeEach(() => {
    // Every Discord and Twitch account has a picture, so the page is tested with one (CODING_STANDARDS § Tests).
    signInAs({ ...kitty, image: 'https://example.com/kitty_tv.png' })
    clearNuxtData('provider-accounts')
  })

  it('shows Discord connected and Twitch not, with their marks, for a User with one service', async () => {
    answer(['discord'])

    const page = await mount()

    expect(section(page).get('h2').text()).toBe('Verbundene Konten')
    expect(row(page, 'discord').find('[data-brand-mark="discord"]').exists()).toBe(true)
    expect(row(page, 'discord').text()).toContain('Discord')
    expect(row(page, 'discord').text()).toContain('Verbunden')
    expect(row(page, 'discord').text()).not.toContain('Nicht verbunden')
    expect(row(page, 'twitch').find('[data-brand-mark="twitch"]').exists()).toBe(true)
    expect(row(page, 'twitch').text()).toContain('Twitch')
    expect(row(page, 'twitch').text()).toContain('Nicht verbunden')
  })

  it('shows both connected for a User with both services, and never their name at a service', async () => {
    answer(['discord', 'twitch'])

    const page = await mount()

    for (const provider of ['discord', 'twitch'] as const) {
      expect(row(page, provider).text()).toContain('Verbunden')
      expect(row(page, provider).text()).not.toContain('Nicht verbunden')
    }
    expect(section(page).text()).not.toContain(kitty.name)
  })

  it('says so when the read fails, and claims no service connected or not', async () => {
    registerEndpoint('/api/me/accounts', { method: 'GET', handler: () => {
      throw createError({ statusCode: 500 })
    } })

    const page = await mount()

    expect(section(page).text()).toContain('Die verbundenen Konten konnten nicht geladen werden.')
    for (const provider of ['discord', 'twitch'] as const) {
      expect(row(page, provider).text()).not.toContain('erbunden')
    }
  })

  it('gives the slot `connect` the service that is not connected and `disconnect` the connected one, each with the row\'s ids', async () => {
    answer(['twitch'])
    const control = (action: string) => ({ provider, titleId }: { provider: SignInProvider, titleId: string }) => h('button', { 'aria-labelledby': titleId }, `${action} ${provider}`)

    const card = await mountSuspended(ConnectedAccountsCard, { slots: { connect: control('connect'), disconnect: control('disconnect') } })
    await flushPromises()

    expect(card.get('[data-provider="discord"] button').text()).toBe('connect discord')
    expect(card.get('[data-provider="twitch"] button').text()).toBe('disconnect twitch')
    const titleId = card.get('[data-provider="twitch"] button').attributes('aria-labelledby')!
    expect(card.get(`#${titleId}`).text()).toBe('Twitch')
  })
})
