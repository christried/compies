import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsCard from '~/components/profile/SettingsCard.vue'
import { kitty, signInAs } from './auth'
import { shownToasts } from './event-page'

// The row „Weniger Bewegung“ (#680, GLOSSARY: Reduced motion): the device's switch, the second row, between Ton and Darstellung. It shows what
// is stored in the cookie `compies-motion` (a change shows at once, then the route saves it), not whether the page is calm.
describe('the Weniger Bewegung row on the Profil card', () => {
  const MOTION_FAILED = 'Das hat nicht geklappt, „Weniger Bewegung“ ist wieder wie vorher. Versuch’s nochmal.'

  const motionSwitch = (card: VueWrapper) => card.findAll('[role="switch"]')[1]!
  const calm = () => document.documentElement.getAttribute('data-motion')

  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    useState('motion-choice').value = null
    useState('motion-save').value = { saved: false, sending: false, failed: false }
  })
  afterEach(async () => {
    document.body.innerHTML = ''
    // A save still on its way would meet the next case's choice (the loop sends the newest): let it end first.
    await vi.waitFor(() => expect(useState<{ sending: boolean }>('motion-save').value.sending).toBe(false))
    await cookieStore.delete('compies-motion')
    vi.restoreAllMocks()
  })

  it('sends only the newest of quick taps once the first save is back', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const bodies: { reduced: boolean }[] = []
    registerEndpoint('/api/me/motion', {
      method: 'POST',
      handler: async (event) => {
        const body = await readBody<{ reduced: boolean }>(event)
        bodies.push(body)
        if (bodies.length === 1) await gate
        return body
      },
    })
    const card = await mountSuspended(SettingsCard)

    await motionSwitch(card).trigger('click')
    await vi.waitFor(() => expect(bodies).toHaveLength(1))
    await motionSwitch(card).trigger('click')
    expect(motionSwitch(card).attributes('aria-checked')).toBe('false')
    release()

    await vi.waitFor(() => expect(bodies).toEqual([{ reduced: true }, { reduced: false }]))
    await flushPromises()
    expect(motionSwitch(card).attributes('aria-checked')).toBe('false')
    card.unmount()
  })

  it('switches back and shows the notice, no toast, when the save fails', async () => {
    registerEndpoint('/api/me/motion', {
      method: 'POST',
      handler: () => {
        throw createError({ statusCode: 500 })
      },
    })
    const card = await mountSuspended(SettingsCard)

    await motionSwitch(card).trigger('click')

    await vi.waitFor(() => expect(card.find('[role="alert"]').text()).toBe(MOTION_FAILED))
    expect(motionSwitch(card).attributes('aria-checked')).toBe('false')
    expect(calm()).toBeNull()
    expect(shownToasts()).toEqual([])
    card.unmount()
  })
})
