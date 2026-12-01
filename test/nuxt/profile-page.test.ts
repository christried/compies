import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProfilePage from '~/pages/profil.vue'
import { kitty, signInAs } from './auth'
import { shownToasts } from './event-page'
import de from '~~/i18n/locales/de.json'

// The Profil page (screen 25, shipped trimmed, #399): the picture, renaming, Abmelden.

const mount = () => mountSuspended(ProfilePage, { route: '/profil' })
const input = (page: Awaited<ReturnType<typeof mount>>) => page.get('input').element as HTMLInputElement
// Every Discord and Twitch account has a picture, so the page is tested with one (CODING_STANDARDS § Tests).
const withPicture = { ...kitty, image: 'https://example.com/kitty_tv.png' }
// The section „Verbundene Konten“ reads the User's services (#677); its own file tests it.
registerEndpoint('/api/me/accounts', { method: 'GET', handler: () => ({ providers: ['discord'] }) })
const cardPicture = (page: Awaited<ReturnType<typeof mount>>) => page.find('section[aria-labelledby="profile-card-title"] img')

describe('the Profil page', () => {
  beforeEach(() => {
    signInAs(withPicture)
    useState('toasts').value = []
  })

  it('shows the picture with its hint and the Display name with its counter and no help line (#807)', async () => {
    const page = await mount()

    expect(page.get('h1').text()).toBe('Profil')
    expect(page.text()).toContain('Kommt von Discord oder Twitch. Ein neues Bild siehst du nach deiner nächsten Anmeldung.')
    expect(input(page).value).toBe('Kitty')
    expect(page.text()).toContain('5/32')
    expect(page.find('#display-name-help').exists()).toBe(false)
    expect(page.text()).not.toContain('Muss nicht eindeutig sein')
    expect('displayNameHelp' in de.profile).toBe(false)
    expect(cardPicture(page).attributes('src')).toBe(withPicture.image)
  })

  it('shows the initial of the Display name when the User has no picture', async () => {
    signInAs(kitty)

    const page = await mount()

    expect(cardPicture(page).exists()).toBe(false)
    expect(page.get('section[aria-labelledby="profile-card-title"]').text()).toContain('K')
  })

  it('keeps „Speichern“ inactive for an unchanged name, also when only spaces are added', async () => {
    const save = vi.fn()
    registerEndpoint('/api/profile/setup', { method: 'POST', handler: save })
    const page = await mount()

    expect(page.get('button[type="submit"]').attributes('aria-disabled')).toBe('true')
    await page.get('input').setValue('Kitty  ')
    expect(page.get('button[type="submit"]').attributes('aria-disabled')).toBe('true')
    await page.get('form').trigger('submit')

    await flushPromises()
    expect(save).not.toHaveBeenCalled()
  })

  it('keeps „Speichern“ inactive for an empty name and says why', async () => {
    const save = vi.fn()
    registerEndpoint('/api/profile/setup', { method: 'POST', handler: save })
    const page = await mount()

    await page.get('input').setValue('   ')
    await page.get('form').trigger('submit')

    const error = page.get('#display-name-error')
    expect(error.text()).toBe('Ohne Namen geht es nicht. Wie sollen dich die anderen nennen?')
    expect(error.classes()).toContain('text-error-fg')
    expect(page.get('input').attributes('aria-invalid')).toBe('true')
    expect(page.get('input').attributes('aria-describedby')).toBe('display-name-error')
    const cta = page.get('button[type="submit"]')
    expect(cta.attributes('aria-disabled')).toBe('true')
    // The disabled button says enough (#797): it points at nothing.
    expect(cta.attributes('aria-describedby')).toBeUndefined()
    await flushPromises()
    expect(save).not.toHaveBeenCalled()
  })

  it('shows no message while the name is set, and the red one only after it was cleared (#797)', async () => {
    const page = await mount()
    expect(page.find('#display-name-error').exists()).toBe(false)
    expect(page.get('input').attributes('aria-invalid')).toBeUndefined()

    await page.get('input').setValue('')

    expect(page.get('#display-name-error').text()).toBe('Ohne Namen geht es nicht. Wie sollen dich die anderen nennen?')
    expect(page.find('#display-name-help').exists()).toBe(false)
  })

  it('never sends a too long name, it stops at 32 characters counting an emoji as one', async () => {
    const saved = vi.fn()
    registerEndpoint('/api/profile/setup', {
      method: 'POST',
      handler: async (event) => {
        const { displayName } = await readBody(event)
        saved(displayName)
        return { user: { ...kitty, displayName } }
      },
    })
    const page = await mount()

    await page.get('input').setValue('🎮'.repeat(40))
    expect(input(page).value).toBe('🎮'.repeat(32))
    expect(page.text()).toContain('32/32')
    await page.get('form').trigger('submit')

    await vi.waitFor(() => expect(saved).toHaveBeenCalledWith('🎮'.repeat(32)))
  })

  it('keeps a saved 32-character name as it is', async () => {
    signInAs({ ...kitty, displayName: '👍🏽'.repeat(32) })
    const page = await mount()

    expect(input(page).value).toBe('👍🏽'.repeat(32))
    expect(page.text()).toContain('32/32')
    expect(page.get('button[type="submit"]').attributes('aria-disabled')).toBe('true')
  })

  it('saves, toasts „Gespeichert.“ and shows the new name in the header menu at once', async () => {
    const saved = vi.fn()
    registerEndpoint('/api/profile/setup', {
      method: 'POST',
      handler: async (event) => {
        const { displayName } = await readBody(event)
        saved(displayName)
        return { user: { ...kitty, displayName } }
      },
    })
    const page = await mount()

    await page.get('input').setValue('Kitty Kat')
    expect(page.get('button[type="submit"]').attributes('aria-disabled')).toBe('false')
    await page.get('form').trigger('submit')

    await vi.waitFor(() => expect(saved).toHaveBeenCalledWith('Kitty Kat'))
    await vi.waitFor(() => expect(useAuthUser().value?.displayName).toBe('Kitty Kat'))
    expect(shownToasts()).toContainEqual(expect.objectContaining({ tone: 'success', text: 'Gespeichert.' }))
    const menu = page.get('button[aria-label="Konto von Kitty Kat"]')
    await menu.trigger('click')
    expect(page.text()).toContain('Kitty Kat')
    expect(page.get('button[type="submit"]').attributes('aria-disabled')).toBe('true')
  })

  it('keeps the input and asks to try again when saving fails', async () => {
    registerEndpoint('/api/profile/setup', {
      method: 'POST',
      handler: () => {
        throw createError({ statusCode: 500 })
      },
    })
    const page = await mount()

    await page.get('input').setValue('Kitty Kat')
    await page.get('form').trigger('submit')

    await vi.waitFor(() => expect(page.find('[role="alert"]').exists()).toBe(true))
    expect(page.get('[role="alert"]').text()).toBe('Speichern hat nicht geklappt. Versuch’s nochmal.')
    expect(input(page).value).toBe('Kitty Kat')
    expect(useAuthUser().value?.displayName).toBe('Kitty')
    expect(shownToasts()).not.toContainEqual(expect.objectContaining({ tone: 'success' }))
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

  it('signs out with Abmelden', async () => {
    const signOut = vi.fn(() => ({ success: true }))
    registerEndpoint('/api/auth/sign-out', { method: 'POST', handler: signOut })
    const page = await mount()

    await page.findAll('main button').find(b => b.text() === 'Abmelden')!.trigger('click')

    await vi.waitFor(() => expect(useRouter().currentRoute.value.fullPath).toBe('/anmelden'))
    expect(signOut).toHaveBeenCalled()
    expect(useAuthUser().value).toBeNull()
  })

  it('sends a signed-out visitor to Anmelden, keeping the target', async () => {
    signInAs(null)

    await mount()

    expect(useRoute().path).toBe('/anmelden')
    expect(useRoute().query.redirect).toBe('/profil')
  })

  describe('the card „Einstellungen“ (#400)', () => {
    type Page = Awaited<ReturnType<typeof mount>>
    const toggleIn = (page: Page) => page.get('main [role="switch"]')
    // The header's Sound button opens the Sound panel since #1032; its name carries the state.
    const headerSound = (page: Page) => page.get('header button[aria-haspopup="dialog"]')
    const ranges = (root: ParentNode) => [...root.querySelectorAll<HTMLInputElement>('input[type="range"]')]
    const resolve = (page: Page, id: string | undefined) => page.get(`[id="${id}"]`).text()

    beforeEach(() => {
      useState('sound-enabled').value = true
      useState('sound-volumes').value = { general: 100, emotes: 100, clip: 100 }
      useState('sound-volumes-loaded').value = false
      try {
        for (const key of ['compies-sound', 'compies-volume-general', 'compies-volume-emotes', 'compies-volume-clip']) localStorage.removeItem(key)
      }
      catch {
        // Storage blocked: the default (sound on) stands.
      }
    })

    it('sits between the card „Profil“ and „Abmelden“, titled „Einstellungen“, before „Verbundene Konten“', async () => {
      const page = await mount()

      expect(page.findAll('main h2').map(h => h.text())).toEqual(['Profil', 'Einstellungen', 'Verbundene Konten', 'Konto löschen'])
      const section = page.get('section[aria-labelledby="settings-card-title"]')
      const abmelden = page.findAll('main button').find(b => b.text() === 'Abmelden')!
      expect(section.element.compareDocumentPosition(abmelden.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('shows the row „Ton“ with its description, starting on', async () => {
      const page = await mount()

      const sw = toggleIn(page)
      expect(resolve(page, sw.attributes('aria-labelledby'))).toBe('Ton')
      expect(resolve(page, sw.attributes('aria-describedby'))).toBe('Rad, Fanfare, Emotes und Clip auf diesem Gerät.')
      expect(sw.attributes('aria-checked')).toBe('true')
      expect(headerSound(page).attributes('aria-label')).toBe('Ton an')
    })

    it('changes the header\'s toggle from the row\'s switch', async () => {
      const page = await mount()

      await toggleIn(page).trigger('click')

      expect(toggleIn(page).attributes('aria-checked')).toBe('false')
      expect(headerSound(page).attributes('aria-label')).toBe('Ton aus')
      expect(localStorage.getItem('compies-sound')).toBe('off')
    })

    it('changes the row\'s switch from the switch in the header\'s Sound panel', async () => {
      const page = await mountSuspended(ProfilePage, { route: '/profil', attachTo: document.body })

      await headerSound(page).trigger('click')
      await flushPromises()
      const panelSwitch = () => document.querySelector<HTMLElement>('[role="dialog"] [role="switch"]')!
      panelSwitch().click()
      await flushPromises()
      expect(toggleIn(page).attributes('aria-checked')).toBe('false')

      panelSwitch().click()
      await flushPromises()
      expect(toggleIn(page).attributes('aria-checked')).toBe('true')
      expect(localStorage.getItem('compies-sound')).toBe('on')
      page.unmount()
    })

    it('shows the three sliders under „Ton“, and reads back a level moved in the header\'s Sound panel (#1032)', async () => {
      const page = await mountSuspended(ProfilePage, { route: '/profil', attachTo: document.body })
      const card = page.get('section[aria-labelledby="settings-card-title"]').element
      const named = (input: HTMLInputElement) => document.querySelector(`label[for="${input.id}"]`)!.textContent!.trim()
      expect(ranges(card).map(named)).toEqual(['Allgemein', 'Emotes', 'Clip'])
      expect(ranges(card).map(input => input.value)).toEqual(['100', '100', '100'])
      // From md up each slider is one row, indented to the text column (21-spieleabend § SettingsCard, frame C6).
      for (const input of ranges(card)) expect(input.closest('[data-slider="volume"]')!.classList).toContain('md:grid-cols-[190px_minmax(0,1fr)_52px]')
      expect(ranges(card)[0]!.closest('[role="group"]')!.parentElement!.classList).toContain('pl-[70px]')

      await headerSound(page).trigger('click')
      await flushPromises()
      const clip = ranges(document.querySelector('[role="dialog"]')!)[2]!
      clip.value = '45'
      clip.dispatchEvent(new Event('input', { bubbles: true }))
      await flushPromises()

      expect(ranges(card)[2]!.value).toBe('45')
      expect(ranges(card)[2]!.getAttribute('aria-valuetext')).toBe('45 %')
      expect(localStorage.getItem('compies-volume-clip')).toBe('45')
      page.unmount()
    })

    it('shows the off note under „Ton“ with Sound off, and keeps the card\'s sliders movable', async () => {
      const page = await mount()

      await toggleIn(page).trigger('click')

      const card = page.get('section[aria-labelledby="settings-card-title"]')
      expect(card.text()).toContain('Ton ist aus. Die Regler gelten, sobald du ihn anmachst.')
      const general = ranges(card.element)[0]!
      expect(general.disabled).toBe(false)
      expect(general.getAttribute('aria-disabled')).toBeNull()
      general.value = '60'
      general.dispatchEvent(new Event('input', { bubbles: true }))
      await flushPromises()
      expect(localStorage.getItem('compies-volume-general')).toBe('60')
    })

    it('keeps the choice over a reload through the existing storage', async () => {
      const first = await mount()
      await toggleIn(first).trigger('click')
      first.unmount()

      // A reload: a fresh app state that has not read the storage yet.
      useState('sound-enabled').value = true
      const page = await mount()
      await flushPromises()

      expect(toggleIn(page).attributes('aria-checked')).toBe('false')
      expect(headerSound(page).attributes('aria-label')).toBe('Ton aus')
    })

    it('shows the switch off when the device stored „off“ before', async () => {
      localStorage.setItem('compies-sound', 'off')

      const page = await mount()
      await flushPromises()

      expect(toggleIn(page).attributes('aria-checked')).toBe('false')
    })

    it('names the switch „Ton“ and lets the keyboard reach it', async () => {
      const page = await mountSuspended(ProfilePage, { route: '/profil', attachTo: document.body })

      const sw = toggleIn(page)
      expect(sw.element.tagName).toBe('BUTTON')
      expect(sw.attributes('type')).toBe('button')
      expect(sw.attributes('tabindex')).toBeUndefined()
      expect(sw.attributes('aria-disabled')).toBeUndefined()
      expect(resolve(page, sw.attributes('aria-labelledby'))).toBe('Ton')
      ;(sw.element as HTMLButtonElement).focus()
      expect(document.activeElement).toBe(sw.element)
      page.unmount()
    })
  })

  describe('the row „Darstellung“ (#404)', () => {
    type Page = Awaited<ReturnType<typeof mount>>
    const theme = () => document.documentElement.getAttribute('data-theme')
    const group = (page: Page) => page.get('main [role="radiogroup"]')
    const themeColors = () => [...document.head.querySelectorAll('meta[name="theme-color"]')]
      .map(meta => ({ content: meta.getAttribute('content'), media: meta.getAttribute('media') }))
    // Hell and Dunkel give both media one colour (#404).
    const bothMedia = (content: string) => [
      { content, media: '(prefers-color-scheme: light)' },
      { content, media: '(prefers-color-scheme: dark)' },
    ]
    const option = (page: Page, label: string) => group(page).findAll('[role="radio"]').find(r => r.text() === label)!
    const checked = (page: Page) => group(page).findAll('[role="radio"]')
      .filter(r => r.attributes('aria-checked') === 'true').map(r => r.text())
    const notice = (page: Page) => page.find('section[aria-labelledby="settings-card-title"] [role="alert"]')

    // Each case starts from Kitty on light (the outer beforeEach) and sees its own change arrive: unhead writes the head on a timeout.
    beforeEach(async () => {
      await vi.waitFor(() => expect(theme()).toBe('light'))
    })

    it('shows the row with its description and the User\'s saved value', async () => {
      signInAs({ ...kitty, appearance: 'system' })
      const page = await mount()

      expect(group(page).attributes('aria-label')).toBe('Darstellung')
      const described = group(page).attributes('aria-describedby')
      expect(page.get(`[id="${described}"]`).text()).toBe('Gilt auf allen deinen Geräten.')
      expect(checked(page)).toEqual(['System'])
      expect(page.findAll('main h2').map(h => h.text())).toEqual(['Profil', 'Einstellungen', 'Verbundene Konten', 'Konto löschen'])

      signInAs(kitty)
      expect(checked(await mount())).toEqual(['Hell'])
    })

    it('names its three options', async () => {
      const page = await mount()

      const radios = group(page).findAll('[role="radio"]')
      expect(radios.map(r => r.text())).toEqual(['Hell', 'Dunkel', 'System'])
    })

    it('switches the page and the browser bar at a tap, before the save answers', async () => {
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const received: unknown[] = []
      registerEndpoint('/api/me/appearance', {
        method: 'POST',
        handler: async (event) => {
          const { appearance } = await readBody(event)
          received.push(appearance)
          await gate
          return { appearance }
        },
      })
      const page = await mount()

      await option(page, 'Dunkel').trigger('click')

      await vi.waitFor(() => expect(received).toEqual(['dark']))
      await vi.waitFor(() => expect(theme()).toBe('dark'))
      expect(themeColors()).toEqual(bothMedia('#17121d'))
      expect(checked(page)).toEqual(['Dunkel'])
      expect(useAuthUser().value?.appearance).toBe('dark')

      release()
      await flushPromises()
      expect(theme()).toBe('dark')
      expect(notice(page).exists()).toBe(false)
    })

    it('gives System both browser bar colours', async () => {
      const received: unknown[] = []
      registerEndpoint('/api/me/appearance', {
        method: 'POST',
        handler: async (event) => {
          const { appearance } = await readBody(event)
          received.push(appearance)
          return { appearance }
        },
      })
      const page = await mount()

      await option(page, 'System').trigger('click')

      await vi.waitFor(() => expect(theme()).toBe('system'))
      // The Theme reveal writes `data-theme` itself when its callback ends (#931), a moment before unhead writes the metas.
      await vi.waitFor(() => expect(themeColors()).toEqual([
        { content: '#fff3df', media: '(prefers-color-scheme: light)' },
        { content: '#17121d', media: '(prefers-color-scheme: dark)' },
      ]))
      expect(received).toEqual(['system'])
    })

    it('switches back and says so when the save fails, and hides the notice at the next tap', async () => {
      registerEndpoint('/api/me/appearance', {
        method: 'POST',
        handler: () => {
          throw createError({ statusCode: 500 })
        },
      })
      const page = await mount()

      await option(page, 'Dunkel').trigger('click')

      await vi.waitFor(() => expect(notice(page).exists()).toBe(true))
      expect(notice(page).text()).toBe('Das hat nicht geklappt, die Darstellung ist wieder wie vorher. Versuch’s nochmal.')
      await vi.waitFor(() => expect(theme()).toBe('light'))
      expect(themeColors()).toEqual(bothMedia('#fff3df'))
      expect(checked(page)).toEqual(['Hell'])
      expect(useAuthUser().value?.appearance).toBe('light')

      registerEndpoint('/api/me/appearance', {
        method: 'POST',
        handler: async event => ({ appearance: (await readBody(event)).appearance }),
      })
      await option(page, 'Dunkel').trigger('click')
      expect(notice(page).exists()).toBe(false)
      await flushPromises()
      await vi.waitFor(() => expect(theme()).toBe('dark'))
    })

    it('sends nothing for a tap on the chosen option', async () => {
      const save = vi.fn()
      registerEndpoint('/api/me/appearance', { method: 'POST', handler: save })
      const page = await mount()

      await option(page, 'Hell').trigger('click')

      await flushPromises()
      expect(save).not.toHaveBeenCalled()
      expect(theme()).toBe('light')
    })

    it('shows quick taps at once and sends only the newest once the first save is back', async () => {
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const received: unknown[] = []
      registerEndpoint('/api/me/appearance', {
        method: 'POST',
        handler: async (event) => {
          const { appearance } = await readBody(event)
          received.push(appearance)
          if (received.length === 1) await gate
          return { appearance }
        },
      })
      const page = await mount()

      await option(page, 'Dunkel').trigger('click')
      await vi.waitFor(() => expect(received).toEqual(['dark']))
      await option(page, 'Hell').trigger('click')
      await option(page, 'System').trigger('click')

      expect(checked(page)).toEqual(['System'])
      expect(received).toEqual(['dark'])

      release()
      await vi.waitFor(() => expect(received).toEqual(['dark', 'system']))
      await vi.waitFor(() => expect(theme()).toBe('system'))
      expect(useAuthUser().value?.appearance).toBe('system')
    })

    it('takes the keyboard: one tab stop, arrows move and choose', async () => {
      const received: unknown[] = []
      registerEndpoint('/api/me/appearance', {
        method: 'POST',
        handler: async (event) => {
          const { appearance } = await readBody(event)
          received.push(appearance)
          return { appearance }
        },
      })
      const page = await mountSuspended(ProfilePage, { route: '/profil', attachTo: document.body })

      const radios = group(page).findAll('[role="radio"]')
      expect(radios.map(r => r.element.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON'])
      expect(radios.map(r => r.attributes('type'))).toEqual(['button', 'button', 'button'])
      expect(radios.map(r => r.attributes('tabindex'))).toEqual(['0', '-1', '-1'])

      ;(option(page, 'Hell').element as HTMLButtonElement).focus()
      await option(page, 'Hell').trigger('keydown', { key: 'ArrowRight' })

      await vi.waitFor(() => expect(received).toEqual(['dark']))
      await vi.waitFor(() => expect(theme()).toBe('dark'))
      await flushPromises()
      expect(document.activeElement).toBe(option(page, 'Dunkel').element)
      page.unmount()
    })
  })
})
