import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppShell from '~/components/shell/AppShell.vue'
import { kitty, signInAs } from './auth'

// The Sound panel (#1032, spec #1029 § Volume, 21-spieleabend § SoundPanel, § AppHeader): the header's Sound button opens it, a popover from md
// up and a sheet below; it holds the switch „Ton“ and the three sliders of the Volume. The levels are `useSound()`'s, so the Profil card's
// sliders read what the panel wrote (test/nuxt/settings-card-volume.test.ts covers the card). Only roles, names, values and the focus are checked.

const KEYS = ['compies-sound', 'compies-volume-general', 'compies-volume-emotes', 'compies-volume-clip']

function wide(isWide: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    matches: isWide && query === '(min-width: 61.25rem)',
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList)
}

async function mountShell() {
  const page = await mountSuspended(AppShell, { props: { kind: 'hub' }, route: '/archiv', attachTo: document.body })
  await flushPromises()
  return page
}

const soundButton = (page: VueWrapper) => page.get('header button[aria-haspopup="dialog"]')
const panel = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Ton"], [role="dialog"][aria-labelledby]')
const sliders = () => [...(panel()?.querySelectorAll<HTMLInputElement>('input[type="range"]') ?? [])]
const nameOf = (input: HTMLElement) => document.querySelector(`label[for="${input.id}"]`)?.textContent?.trim()

function reset() {
  useState('sound-enabled').value = true
  useState('sound-volumes').value = { general: 100, emotes: 100, clip: 100 }
  useState('sound-volumes-loaded').value = false
  for (const key of KEYS) localStorage.removeItem(key)
}

describe('the header’s Sound button and its panel', () => {
  beforeEach(() => {
    signInAs(kitty)
    document.body.innerHTML = ''
    reset()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    reset()
  })

  it('opens a popover from md up with the switch „Ton“ and the three sliders at 100 %', async () => {
    wide(true)
    const page = await mountShell()

    expect(soundButton(page).attributes('aria-expanded')).toBe('false')
    await soundButton(page).trigger('click')
    await flushPromises()

    expect(soundButton(page).attributes('aria-expanded')).toBe('true')
    const dialog = panel()!
    expect(dialog.getAttribute('aria-label')).toBe('Ton')
    expect(dialog.getAttribute('aria-modal')).toBeNull()
    expect(dialog.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('true')
    expect(sliders().map(nameOf)).toEqual(['Allgemein', 'Emotes', 'Clip'])
    expect(sliders().map(input => input.value)).toEqual(['100', '100', '100'])
    expect(sliders().map(input => input.getAttribute('aria-valuetext'))).toEqual(['100 %', '100 %', '100 %'])
    expect(dialog.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Lautstärke')
  })

  it('moves the focus to the switch on open, and closes on Esc with the focus back on the button', async () => {
    wide(true)
    const page = await mountShell()

    await soundButton(page).trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(panel()!.querySelector('[role="switch"]'))

    panel()!.querySelector('[role="switch"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(panel()).toBeNull()
    expect(soundButton(page).attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(soundButton(page).element)
  })

  it('closes on a click outside, with the focus back on the button, and stays open for a click inside', async () => {
    wide(true)
    const page = await mountShell()
    await soundButton(page).trigger('click')
    await flushPromises()

    sliders()[0]!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await flushPromises()
    expect(panel()).not.toBeNull()

    page.get('main').element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await flushPromises()

    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(soundButton(page).element)
  })

  it('shows the same switch and sliders in a sheet „Ton“ below md', async () => {
    wide(false)
    const page = await mountShell()

    await soundButton(page).trigger('click')
    await flushPromises()

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent).toBe('Ton')
    expect(dialog.querySelector('[role="switch"]')).not.toBeNull()
    expect(sliders().map(nameOf)).toEqual(['Allgemein', 'Emotes', 'Clip'])
  })

  it('names each slider with its help, as a native range that drags in whole numbers', async () => {
    wide(true)
    const page = await mountShell()
    await soundButton(page).trigger('click')
    await flushPromises()

    const helps = sliders().map(input => input.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent).join(' '))
    expect(helps).toEqual(['Alles, was die App abspielt', 'Deine und die der anderen', 'Der Ausschnitt zum Spiel'])
    for (const input of sliders()) {
      expect([input.min, input.max, input.step]).toEqual(['0', '100', '1'])
      expect(input.disabled).toBe(false)
      input.focus()
      expect(document.activeElement).toBe(input)
    }
  })

  it('stores a moved level and shows it at once', async () => {
    wide(true)
    const page = await mountShell()
    await soundButton(page).trigger('click')
    await flushPromises()

    const emotes = sliders()[1]!
    emotes.value = '35'
    emotes.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()

    expect(localStorage.getItem('compies-volume-emotes')).toBe('35')
    expect(sliders()[1]!.getAttribute('aria-valuetext')).toBe('35 %')
    expect(useSound().volumes.value.emotes).toBe(35)
  })

  it('moves a dragged slider in whole numbers', async () => {
    wide(true)
    const page = await mountShell()
    await soundButton(page).trigger('click')
    await flushPromises()

    const clip = sliders()[2]!
    clip.value = '37'
    clip.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()

    expect(useSound().volumes.value.clip).toBe(37)
    expect(clip.getAttribute('aria-valuetext')).toBe('37 %')
  })

  it('steps by 5 with the arrow keys, by 10 with PageUp and PageDown, and to 0 and 100 with Home and End', async () => {
    wide(true)
    const page = await mountShell()
    await soundButton(page).trigger('click')
    await flushPromises()

    const general = sliders()[0]!
    const press = async (key: string) => {
      general.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await flushPromises()
      return useSound().volumes.value.general
    }
    expect(await press('ArrowLeft')).toBe(95)
    expect(await press('ArrowDown')).toBe(90)
    expect(await press('PageDown')).toBe(80)
    expect(await press('ArrowRight')).toBe(85)
    expect(await press('ArrowUp')).toBe(90)
    expect(await press('PageUp')).toBe(100)
    expect(await press('ArrowRight')).toBe(100)
    expect(await press('Home')).toBe(0)
    expect(await press('ArrowLeft')).toBe(0)
    expect(await press('End')).toBe(100)
    expect(general.getAttribute('aria-valuetext')).toBe('100 %')
  })

  it('keeps the sliders movable with Ton off, without aria-disabled, and describes them by the off note', async () => {
    wide(true)
    const page = await mountShell()
    await soundButton(page).trigger('click')
    await flushPromises()

    ;(panel()!.querySelector('[role="switch"]') as HTMLElement).click()
    await flushPromises()

    const note = 'Ton ist aus. Die Regler gelten, sobald du ihn anmachst.'
    expect(panel()!.textContent).toContain(note)
    for (const input of sliders()) {
      expect(input.disabled).toBe(false)
      expect(input.getAttribute('aria-disabled')).toBeNull()
      expect(input.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent!.trim())).toContain(note)
    }
    const general = sliders()[0]!
    general.value = '20'
    general.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    expect(localStorage.getItem('compies-volume-general')).toBe('20')
  })
})

describe('the header’s Sound icon', () => {
  beforeEach(() => {
    signInAs(kitty)
    document.body.innerHTML = ''
    reset()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    reset()
  })

  const icon = (page: VueWrapper) => soundButton(page).get('svg').classes().find(name => /^lucide-volume/.test(name))

  it('shows „on“ and the name „Ton an“ with Sound on and a general level above 0', async () => {
    const page = await mountShell()

    expect(icon(page)).toMatch(/^lucide-volume-2/)
    expect(soundButton(page).attributes('aria-label')).toBe('Ton an')
    expect(soundButton(page).attributes('aria-pressed')).toBeUndefined()
  })

  it('shows „off“ and the name „Ton aus“ with Sound off', async () => {
    localStorage.setItem('compies-sound', 'off')
    const page = await mountShell()

    expect(icon(page)).toMatch(/^lucide-volume-x/)
    expect(soundButton(page).attributes('aria-label')).toBe('Ton aus')
  })

  it('shows „off“ with Sound on and the general level at 0', async () => {
    localStorage.setItem('compies-volume-general', '0')
    const page = await mountShell()

    expect(icon(page)).toMatch(/^lucide-volume-x/)
    expect(soundButton(page).attributes('aria-label')).toBe('Ton an')
  })
})
