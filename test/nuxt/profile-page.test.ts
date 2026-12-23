import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProfilePage from '~/pages/profil.vue'
import { kitty, signInAs } from './auth'

// The Profil page (screen 25, shipped trimmed, #399): the picture, renaming, Abmelden.

const mount = () => mountSuspended(ProfilePage, { route: '/profil' })
// Every Discord and Twitch account has a picture, so the page is tested with one (CODING_STANDARDS § Tests).
const withPicture = { ...kitty, image: 'https://example.com/kitty_tv.png' }
// The section „Verbundene Konten“ reads the User's services (#677); its own file tests it.
registerEndpoint('/api/me/accounts', { method: 'GET', handler: () => ({ providers: ['discord'] }) })

describe('the Profil page', () => {
  beforeEach(() => {
    signInAs(withPicture)
    useState('toasts').value = []
  })

  describe('a name save and an Appearance choice on the same page (#404)', () => {
    const appearanceOf = (page: Awaited<ReturnType<typeof mount>>) => page.get('main [role="radiogroup"]').findAll('[role="radio"]')
      .filter(r => r.attributes('aria-checked') === 'true').map(r => r.text())
    const gateNamed = () => {
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      return { gate, release }
    }

    it('keeps the Appearance just chosen when the name\'s answer still carries the old one', async () => {
      const name = gateNamed()
      registerEndpoint('/api/profile/setup', {
        method: 'POST',
        handler: async (event) => {
          const { displayName } = await readBody(event)
          await name.gate
          return { user: { ...kitty, displayName } }
        },
      })
      const appearanceSaved = vi.fn()
      registerEndpoint('/api/me/appearance', {
        method: 'POST',
        handler: async (event) => {
          const { appearance } = await readBody(event)
          appearanceSaved(appearance)
          return { appearance }
        },
      })
      const page = await mount()
      await page.get('input').setValue('Kitty Kat')
      await page.get('form').trigger('submit')

      await page.get('main [role="radiogroup"]').findAll('[role="radio"]').find(r => r.text() === 'Dunkel')!.trigger('click')
      await vi.waitFor(() => expect(appearanceSaved).toHaveBeenCalledWith('dark'))
      name.release()

      await vi.waitFor(() => expect(useAuthUser().value?.displayName).toBe('Kitty Kat'))
      await flushPromises()
      expect(appearanceOf(page)).toEqual(['Dunkel'])
      expect(useAuthUser().value?.appearance).toBe('dark')
      expect(appearanceSaved).toHaveBeenCalledTimes(1)
    })

    it('keeps the Appearance as chosen when the name save fails, and shows the name\'s error', async () => {
      const name = gateNamed()
      registerEndpoint('/api/profile/setup', {
        method: 'POST',
        handler: async () => {
          await name.gate
          throw createError({ statusCode: 500 })
        },
      })
      registerEndpoint('/api/me/appearance', {
        method: 'POST',
        handler: async event => ({ appearance: (await readBody(event)).appearance }),
      })
      const page = await mount()
      await page.get('input').setValue('Kitty Kat')
      await page.get('form').trigger('submit')

      await page.get('main [role="radiogroup"]').findAll('[role="radio"]').find(r => r.text() === 'Dunkel')!.trigger('click')
      await flushPromises()
      name.release()

      await vi.waitFor(() => expect(page.find('[role="alert"]').exists()).toBe(true))
      expect(page.get('[role="alert"]').text()).toBe('Speichern hat nicht geklappt. Versuch’s nochmal.')
      expect(appearanceOf(page)).toEqual(['Dunkel'])
      expect(useAuthUser().value?.displayName).toBe('Kitty')
    })
  })
})
