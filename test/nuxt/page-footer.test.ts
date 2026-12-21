import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import IndexPage from '~/pages/index.vue'
import SignInPage from '~/pages/anmelden.vue'
import ImpressumPage from '~/pages/impressum.vue'
import DatenschutzPage from '~/pages/datenschutz.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import NeuigkeitenPage from '~/pages/neuigkeiten.vue'
import FeedbackDialog from '~/components/shell/FeedbackDialog.vue'
import { useHostDock } from '~/composables/event/useHostDock'
import { useStepperPill } from '~/composables/setup/useStepperPill'
import { RELEASES } from '~/utils/hub/changelog'
import { kitty, signInAs } from './auth'

registerEndpoint('/api/e', { method: 'GET', handler: () => ({ events: [] }) })

const VERSION = RELEASES[0]!.version
describe('page footer', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows the three links and the newest version on a hub page, signed in, hidden below md', async () => {
    signInAs({ ...kitty, newsSeen: VERSION })
    const page = await mountSuspended(IndexPage, { route: '/' })
    const footer = page.get('footer')

    expect(footer.findAll('a').map(a => a.attributes('href'))).toEqual(['/impressum', '/datenschutz', '/neuigkeiten'])
    expect(footer.findAll('a').map(a => a.text())).toEqual(['Impressum', 'Datenschutz', `Version ${VERSION}`])
    expect(footer.classes()).toContain('max-md:hidden')
  })

  it('shows the same footer on the sign-in page, signed out, at every width', async () => {
    signInAs(null)
    const page = await mountSuspended(SignInPage, { route: '/anmelden' })
    const footer = page.get('footer')

    expect(footer.findAll('a').map(a => a.attributes('href'))).toEqual(['/impressum', '/datenschutz', '/neuigkeiten'])
    expect(footer.findAll('a').map(a => a.text())).toEqual(['Impressum', 'Datenschutz', `Version ${VERSION}`])
    expect(footer.classes()).not.toContain('max-md:hidden')
    expect(footer.text()).not.toContain('Neu')
  })

  it('says the version link is new while this device has not seen the newest Release', async () => {
    signInAs(kitty)
    const page = await mountSuspended(IndexPage, { route: '/' })
    const link = page.get('footer a[href="/neuigkeiten"]')

    expect(link.attributes('aria-label')).toBe(`Version ${VERSION}, neu`)
    expect(link.text()).toContain('Neu')
  })

  it('shows no chip once the newest Release is seen', async () => {
    signInAs({ ...kitty, newsSeen: VERSION })
    const page = await mountSuspended(IndexPage, { route: '/' })
    const link = page.get('footer a[href="/neuigkeiten"]')

    expect(link.attributes('aria-label')).toBeUndefined()
    expect(link.text()).not.toContain('Neu')
  })

  it('never shows the chip signed out', async () => {
    signInAs(null)
    const page = await mountSuspended(SignInPage, { route: '/anmelden' })
    const link = page.get('footer a[href="/neuigkeiten"]')

    expect(link.attributes('aria-label')).toBeUndefined()
    expect(page.find('footer span.bg-primary.uppercase').exists()).toBe(false)
  })

  it('marks the current page with aria-current', async () => {
    signInAs(null)
    const page = await mountSuspended(ImpressumPage, { route: '/impressum' })
    const links = page.get('footer').findAll('a')

    expect(links.map(a => a.attributes('aria-current'))).toEqual(['page', undefined, undefined])
  })

  it('reserves room for the Host dock only while a dock is attached', async () => {
    signInAs(null)
    const detach = useHostDock().attach()
    const docked = await mountSuspended(SignInPage, { route: '/anmelden' })
    expect(docked.get('footer').find('span.h-32').exists()).toBe(true)
    detach()

    const plain = await mountSuspended(SignInPage, { route: '/anmelden' })
    expect(plain.get('footer').find('span.h-32').exists()).toBe(false)
  })

  // The stepper's pill is fixed over the window's bottom, where a short step's footer sits (#701).
  it('reserves room for the stepper\'s pill only while one is attached, and keeps the plain footer without', async () => {
    signInAs(null)
    const detach = useStepperPill().attach()
    const pilled = await mountSuspended(SignInPage, { route: '/anmelden' })
    expect(pilled.get('footer').find('span.h-40').exists()).toBe(true)
    detach()

    const plain = await mountSuspended(SignInPage, { route: '/anmelden' })
    expect(plain.get('footer').find('span.h-40').exists()).toBe(false)
  })

  // Feedback (#1144, spec #1143 stories 1 to 4): the fourth entry, after the version, opens the dialog over the page instead of a page, signed in
  // and, since #1145, signed out.
  it('ends with „Feedback“ for a signed-in User, a button that opens the Feedback dialog over the page', async () => {
    signInAs({ ...kitty, newsSeen: VERSION })
    registerEndpoint('/api/feedback', { method: 'GET', handler: () => ({ canSend: true }) })
    const page = await mountSuspended(IndexPage, { route: '/' })
    await mountSuspended(FeedbackDialog, { route: '/' })
    const footer = page.get('footer')
    const entry = footer.get('nav button')

    expect(entry.text()).toBe('Feedback')
    expect(footer.get('nav').text()).toMatch(new RegExp(`Version ${VERSION.replaceAll('.', '\\.')}\\s*Feedback$`))
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    await entry.trigger('click')

    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Feedback'))
    expect(useRoute().path).toBe('/')
  })

  it('ends with „Feedback“ signed out too, on every page a visitor reaches, and opens the dialog there', async () => {
    signInAs(null)
    registerEndpoint('/api/feedback', { method: 'GET', handler: () => ({ canSend: true }) })
    const invite = 'freitags-zocken-k7q2-Fb7kQ2mW9xY4'
    registerEndpoint(`/api/invite/${invite}`, { method: 'GET', handler: () => ({ eventName: 'Freitags-Zocken', host: { name: 'Sanne', image: null } }) })
    const pages = [
      [SignInPage, '/anmelden'],
      [EventPage, `/e/${invite}`],
      [ImpressumPage, '/impressum'],
      [DatenschutzPage, '/datenschutz'],
      [NeuigkeitenPage, '/neuigkeiten'],
    ] as const

    for (const [component, route] of pages) {
      const page = await mountSuspended(component, { route })
      const footer = page.get('footer')
      expect(footer.get('nav button').text(), route).toBe('Feedback')
      expect(footer.get('nav').text(), route).toMatch(/Feedback$/)
      page.unmount()
    }

    const page = await mountSuspended(SignInPage, { route: '/anmelden' })
    await mountSuspended(FeedbackDialog, { route: '/anmelden' })
    await page.get('footer nav button').trigger('click')
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Feedback'))
  })

  it('scrolls to the top when the version link is clicked on Neuigkeiten', async () => {
    signInAs(null)
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const page = await mountSuspended(NeuigkeitenPage, { route: '/neuigkeiten' })

    await page.get('footer a[href="/neuigkeiten"]').trigger('click')

    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }))
  })
})
