import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DemoEventPage from '~/components/tour/DemoEventPage.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { DemoEvent } from '~/composables/tour/useDemoEvent'
import { eventDataKey } from '~/utils/event/event-data'
import { defaultSettings } from '~~/shared/settings'
import { DEMO_TOUR } from '~~/shared/tour'
import { kitty, signInAs } from './auth'
import { restoreScreen, serve, stubScreen, viewWithSessions } from './event-page'
import { members, team } from './event-page-states'

// The Tour's second chapter on the demo Event (#1097, spec #1095 § The chapter): opened with the demo, it walks one Round with „Weiter“, the demo
// following each step to the state it names; the header is the demo's mark on every step; the User leaves at any step, and „Fertig“ on the last one
// ends it too, back on their Event page. Each end is told (`ended`), which the offer's „seen“ (#1098) listens to.

// The real Event's room is still followed (story 16); no socket is ever opened for real here.
mockNuxtImport('createRoomSocket', () => () => ({ close: () => {}, reconnect: () => {}, send: () => {} }))

const FIRST = new Date(Date.now() + 2 * 86_400_000).toISOString()

function serveReal() {
  const served = serve(slug => viewWithSessions(slug, [{ number: null, startsAt: FIRST }], 0, {
    event: { phase: 'date_set' }, settings: defaultSettings(), teams: [team(1), team(2)], teamChoiceOpen: true, members: members(),
  }))
  registerEndpoint(`/api/e/${served.slug}/room`, { method: 'POST', handler: () => ({ url: 'https://rt.test', room: `room-${served.slug}`, token: 't' }) })
  return served
}

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mountDemo(slug: string) {
  page = await mountSuspended(EventPage, { route: `/e/${slug}?demo=1`, attachTo: document.body })
  await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(true))
  await flushPromises()
  await vi.waitFor(() => expect(bubble()).not.toBeNull())
  return page.findComponent(DemoEventPage).vm.demo as DemoEvent
}

const demoPage = () => page!.findComponent(DemoEventPage)
const bubble = () => document.querySelector<HTMLElement>('[data-tour-layer] [role="dialog"]')
const title = () => bubble()?.querySelector('h2')?.textContent?.trim()
const button = (label: string) => [...(bubble()?.querySelectorAll('button') ?? [])].find(element => element.textContent?.trim() === label)
/** The demo's mark: the header in its demo look. */
const mark = () => document.querySelector<HTMLElement>('header[data-demo-mark]')
const exit = () => mark()?.querySelector<HTMLButtonElement>('button[aria-label="Demo beenden"]')
const pressEscape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
const tr = (key: string) => useNuxtApp().$i18n.t(key)

/** „Weiter“, and the next step shown. A step in which the User acts (#691) waits for its action: here „Überspringen“ has the demo do it. */
async function next() {
  if (button('Weiter')!.getAttribute('aria-disabled') === 'true') {
    const asking = title()
    button('Überspringen')!.click()
    await flushPromises()
    await vi.waitFor(() => expect(title()).not.toBe(asking), { timeout: 3000 })
  }
  const before = title()
  button('Weiter')!.click()
  await flushPromises()
  await vi.waitFor(() => expect(title()).not.toBe(before), { timeout: 3000 })
}

const ownAnimate = Element.prototype.animate

beforeEach(() => {
  signInAs(kitty)
  useRuntimeConfig().public.realtimeUrl = 'https://rt.test'
  stubScreen(true)
  document.body.innerHTML = ''
  // The motion is pinned in tour-layer.test.ts: without `Element.animate` a step changes at once.
  Reflect.deleteProperty(Element.prototype, 'animate')
})

afterEach(() => {
  page?.unmount()
  page = undefined
  useRuntimeConfig().public.realtimeUrl = ''
  restoreScreen()
  Element.prototype.animate = ownAnimate
})

describe('the demo\'s chapter', () => {
  it('opens with the demo, on its first step, with the demo\'s mark in the header', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)

    expect(title()).toBe(tr('tour.demoHello.title'))
    expect(demo.state.value).toBe('teamChoice')
    expect(mark()?.textContent).toContain('Demo')
    expect(mark()?.textContent).toContain('Probe-Abend')
    expect(mark()?.textContent).toContain(`Schritt 1 von ${DEMO_TOUR.length}`)
    expect(exit()).toBeTruthy()
    // The way out is the header's: a step that only points has no „Überspringen“.
    expect(button('Überspringen')).toBeUndefined()
  })

  it('walks every step with „Weiter“, the demo following to each step\'s state, its thing on the page and the mark on every step', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)

    for (const [index, step] of DEMO_TOUR.entries()) {
      // An acting step confirms its action before it goes on (#691): with its own title once done.
      await vi.waitFor(() => expect([tr(`tour.${step.id}.title`), tr(`tour.${step.id}.doneTitle`)]).toContain(title()), { timeout: 3000 })
      expect(demo.state.value, step.id).toBe(step.demo)
      if (step.target) await vi.waitFor(() => expect(document.querySelector(`[data-tour="${step.target}"]`), step.id).not.toBeNull(), { timeout: 3000 })
      expect(mark()?.textContent, step.id).toContain(`Schritt ${index + 1} von ${DEMO_TOUR.length}`)
      expect(exit(), step.id).toBeTruthy()
      if (index < DEMO_TOUR.length - 1) await next()
    }
    expect(button('Fertig')).toBeTruthy()
  })

  it('goes back a step with „Zurück“, and the demo with it', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)
    await next()
    await next()
    await vi.waitFor(() => expect(demo.state.value).toBe('spin'))

    button('Zurück')!.click()
    await flushPromises()

    // The User sits since the spin: the Seat step is back on its confirmation (#691).
    await vi.waitFor(() => expect(title()).toBe(tr('tour.demoSeat.doneTitle')))
    expect(demo.state.value).toBe('teamChoice')
  })

  it('ends with „Fertig“ on the last step: told as finished, and back on the Event page', async () => {
    const { slug } = serveReal()
    await mountDemo(slug)
    const demoEvents = demoPage()
    for (let index = 0; index < DEMO_TOUR.length - 1; index += 1) await next()

    button('Fertig')!.click()
    await flushPromises()

    await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(false))
    expect(demoEvents.emitted('ended')).toEqual([['finished']])
    expect(useRoute().query.demo).toBeUndefined()
    await vi.waitFor(() => expect(page!.text()).toContain('Freitags-Zocken'))
    expect(mark()).toBeNull()
  })

  it('leaves in the middle with „Demo beenden“: told as left, and back on the Event page', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)
    const demoEvents = demoPage()
    await next()
    await next()
    await next()
    await vi.waitFor(() => expect(demo.state.value).toBe('clip'))

    exit()!.click()
    await flushPromises()

    await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(false))
    expect(demoEvents.emitted('ended')).toEqual([['left']])
    expect(useRoute().query.demo).toBeUndefined()
    await vi.waitFor(() => expect(page!.text()).toContain('Freitags-Zocken'))
  })

  it('leaves with Esc', async () => {
    const { slug } = serveReal()
    await mountDemo(slug)
    const demoEvents = demoPage()
    await next()

    pressEscape()
    await flushPromises()

    await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(false))
    expect(demoEvents.emitted('ended')).toEqual([['left']])
  })

  it('is told as interrupted when a Session of the real Event starts', async () => {
    const served = serveReal()
    await mountDemo(served.slug)
    const demoEvents = demoPage()

    served.set(viewWithSessions(served.slug, [{ number: null, startsAt: FIRST, startedAt: new Date().toISOString() }], 0, {
      event: { phase: 'running' }, settings: defaultSettings(), teams: [team(1), team(2)], members: members(), runningSessionId: `session-${served.slug}-0`,
    }))
    await refreshNuxtData(eventDataKey(served.slug))

    await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(false))
    expect(demoEvents.emitted('ended')).toEqual([['interrupted']])
  })
})

// The steps in which the User acts (#691, spec #1095 stories 17 to 19): each asks, waits for the action on the demo's page with its real gestures,
// confirms it, and goes on; „Überspringen“ has the demo do it. Nothing of it is sent (the demo takes the page's writes, #624).
describe('the demo\'s acting steps', () => {
  /** The bubble's task row: what the step asks, and once done, that it is. */
  const task = () => bubble()?.querySelector<HTMLElement>('[data-tour-task]')
  const nextButton = () => button('Weiter')!
  const menuItem = (text: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.includes(text))
  const main = () => document.querySelector('main')

  async function hold(target: HTMLElement) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    vi.advanceTimersByTime(1000)
    target.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }))
    vi.useRealTimers()
    await new Promise(resolve => setTimeout(resolve, 100))
    await flushPromises()
  }

  it('asks for the Seat and waits: „Weiter“ is off and goes nowhere, and the board takes the User\'s gestures', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)
    await next()

    expect(title()).toBe(tr('tour.demoSeat.title'))
    expect(task()?.textContent).toContain(tr('tour.demoSeat.task'))
    expect(nextButton().getAttribute('aria-disabled')).toBe('true')
    expect(nextButton().getAttribute('aria-describedby')).toBe(task()?.id)
    expect(button('Überspringen')).toBeTruthy()
    // The page is live, and the Tour's shield keeps all but its hole out of reach.
    await vi.waitFor(() => expect(main()?.closest('[inert]')).toBeNull())
    expect(document.querySelector('[data-tour-shield]')).not.toBeNull()
    // The focus is on what the User acts on, their own place on the Stands, and Tab goes round it and the bubble.
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('data-tour-anchor')).toBe('me'))
    nextButton().focus()
    nextButton().dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    expect(document.querySelector('[data-tour="board"]')?.contains(document.activeElement)).toBe(true)

    nextButton().click()
    await flushPromises()
    expect(title()).toBe(tr('tour.demoSeat.title'))
    expect(demo.state.value).toBe('teamChoice')
  })

  it('confirms the Seat once the User took it through the board\'s menu, and goes on with „Weiter“', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)
    await next()
    await vi.waitFor(() => expect(main()?.closest('[inert]')).toBeNull())

    document.querySelector<HTMLElement>('[data-tour="board"] [data-tour-anchor="me"]')!.click()
    await vi.waitFor(() => expect(menuItem('Nudel')).toBeTruthy())
    menuItem('Nudel')!.click()
    await flushPromises()

    await vi.waitFor(() => expect(title()).toBe(tr('tour.demoSeat.doneTitle')))
    expect(demo.facts.value.place).toEqual({ zone: 'team', team: 1 })
    expect(bubble()?.textContent).toContain(tr('tour.demoSeat.doneText'))
    expect(task()?.textContent).toContain(tr('tour.demoSeat.doneTask'))
    expect(nextButton().getAttribute('aria-disabled')).toBeNull()
    expect(button('Überspringen')).toBeUndefined()
    await vi.waitFor(() => expect(main()?.closest('[inert]')).not.toBeNull())
    expect(document.querySelector('[data-tour-shield]')).toBeNull()

    await next()
    expect(title()).toBe(tr('tour.demoSpin.title'))
  })

  // 27-rundgang-2.md § Additions to 04-motion.md, „Act: done“: the task row's border and fill swap over dur-base on ease-out; under Reduced motion at once.
  it('swaps the task row\'s colours over dur-base on ease-out when the action is done, at once under reduced motion', async () => {
    const { slug } = serveReal()
    await mountDemo(slug)
    await next()

    const classes = task()!.className.split(' ')
    expect(classes).toEqual(expect.arrayContaining(['transition-colors', 'duration-(--cp-dur-base)', 'ease-(--cp-ease-out)', 'motion-reduce:transition-none', 'reduced:transition-none']))
    expect(task()!.dataset.moment).toBe('ask')
    button('Überspringen')!.click()
    await vi.waitFor(() => expect(task()!.dataset.moment).toBe('done'))
    expect(task()!.className).toContain('bg-success')
  })

  it('confirms the Veto once the User held the Veto bar\'s button, and goes on with „Weiter“', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)
    await next()
    button('Überspringen')!.click()
    await vi.waitFor(() => expect(title()).toBe(tr('tour.demoSeat.doneTitle')))
    await next()
    await next()
    await next()
    expect(title()).toBe(tr('tour.demoVeto.title'))
    expect(nextButton().getAttribute('aria-disabled')).toBe('true')

    const veto = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-tour="veto-bar"] [data-tour-anchor="veto-hold"] button, [data-tour="veto-bar"] button[data-tour-anchor="veto-hold"]')
      expect(found).not.toBeNull()
      return found!
    })
    await hold(veto)

    await vi.waitFor(() => expect(title()).toBe(tr('tour.demoVeto.doneTitle')))
    expect(demo.facts.value.vetoCast).toBe(true)
    expect(bubble()?.textContent).toContain(tr('tour.demoVeto.doneText'))
    await next()
    expect(title()).toBe(tr('tour.demoReveal.title'))
  })

  it('has the demo act for the User on „Überspringen“: confirmed as skipped, and the chapter goes on', async () => {
    const { slug } = serveReal()
    const demo = await mountDemo(slug)
    const demoEvents = demoPage()
    await next()

    button('Überspringen')!.click()
    await vi.waitFor(() => expect(title()).toBe(tr('tour.demoSeat.doneTitle')))
    expect(bubble()?.textContent).toContain(tr('tour.demoSeat.doneTextSkipped'))
    expect(demo.facts.value.place).toEqual({ zone: 'team', team: 1 })
    await next()
    await next()
    await next()

    button('Überspringen')!.click()
    await vi.waitFor(() => expect(title()).toBe(tr('tour.demoVeto.doneTitle')))
    expect(bubble()?.textContent).toContain(tr('tour.demoVeto.doneTextSkipped'))
    expect(demo.facts.value.vetoCast).toBe(true)
    expect(demoEvents.emitted('ended')).toBeUndefined()
    await next()
    expect(title()).toBe(tr('tour.demoReveal.title'))
  })
})
