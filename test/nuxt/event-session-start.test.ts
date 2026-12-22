import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import { defaultSettings } from '~~/shared/settings'
import { kitty, signInAs } from './auth'
import { clickButton, clickHostAction, dialog, serve, shownToasts, viewWithSessions, type Mounted } from './event-page'

// Starting and ending Sessions on the Event page (#164): the Host dock's primary per state, the start's reason when it
// is blocked, the confirmation of the start and the hold that ends a Session.

const FIRST = '2026-10-30T19:00:00.000Z'
const SECOND = '2026-10-31T19:00:00.000Z'
const STARTED = '2026-10-30T19:30:00.000Z'
const ENDED = '2026-10-30T22:00:00.000Z'

const pill = (page: Mounted) => [...page.element.querySelectorAll('[role="toolbar"][aria-label="Host-Steuerung"] button')].map(button => button.textContent?.replace(/\s+/g, ' ').trim())

type Sessions = Parameters<typeof viewWithSessions>[1]

type Overrides = NonNullable<Parameters<typeof viewWithSessions>[3]> & { running?: number }

/** A Host's Event of these Sessions, set up, as the server reads it; `running` is the index of the Running Session, `start` the rule's answer. */
function hostView(slug: string, sessions: Sessions, { running, ...overrides }: Overrides = {}) {
  const missing = sessions.filter(session => session.startsAt === null).length
  return viewWithSessions(slug, sessions, missing, {
    event: { isHost: true, phase: 'date_set' },
    settings: defaultSettings(),
    slots: [],
    bestSlotId: null,
    runningSessionId: running === undefined ? null : `session-${slug}-${running}`,
    ...overrides,
  })
}

describe('starting a Session', () => {
  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    document.body.innerHTML = ''
  })

  it('asks first, says the teams lock, and posts the start only when confirmed', async () => {
    let started = 0
    const store = serve(s => hostView(s, [{ number: 1, startsAt: FIRST }, { number: 2, startsAt: SECOND }], { start: { sessionId: 'x', number: 1, rejection: null } }))
    registerEndpoint(`/api/e/${store.slug}/sessions/start`, { method: 'POST', handler: () => {
      started += 1
      return { sessionId: 'x', phase: 'running' }
    } })
    const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })

    await clickHostAction(page, 'Session 1 starten')

    expect(started).toBe(0)
    expect(dialog()?.textContent).toContain('Kann’s losgehen?')
    expect(dialog()?.textContent).toContain('Mit dem Start werden die Teams gesperrt. Nachziehen kannst du als Host weiterhin.')
    expect(dialog()?.textContent).toContain('2 Teams à 3')
    // The Team names stay open after the start (#438): the sheet no longer mentions them.
    expect(dialog()?.textContent).not.toContain('Namen')
    expect(dialog()?.textContent).not.toContain('eingefroren')

    await clickButton(dialog(), 'Session 1 starten')

    await vi.waitFor(() => expect(started).toBe(1))
    await vi.waitFor(() => expect(dialog()).toBeNull())
  })

  it('does not post when the dialog is cancelled', async () => {
    let started = 0
    const store = serve(s => hostView(s, [{ number: 1, startsAt: FIRST }], { start: { sessionId: 'x', number: null, rejection: null } }))
    registerEndpoint(`/api/e/${store.slug}/sessions/start`, { method: 'POST', handler: () => {
      started += 1
      return { sessionId: 'x', phase: 'running' }
    } })
    const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })
    await clickHostAction(page, 'Session starten')

    await clickButton(dialog(), 'Abbrechen')

    expect(dialog()).toBeNull()
    expect(started).toBe(0)
  })
})

describe('ending a Session', () => {
  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    document.body.innerHTML = ''
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('posts the end only after the one second hold', async () => {
    let ended = 0
    const store = serve(s => hostView(s, [{ number: 1, startsAt: FIRST, startedAt: STARTED }, { number: 2, startsAt: SECOND }], {
      event: { isHost: true, phase: 'running' },
      running: 0,
    }))
    registerEndpoint(`/api/e/${store.slug}/sessions/end`, { method: 'POST', handler: () => {
      ended += 1
      return { sessionId: 'session-running', phase: 'running' }
    } })
    const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })
    const hold = page.findAll('[role="toolbar"][aria-label="Host-Steuerung"] button').find(button => button.text().startsWith('Session 1 beenden'))!

    await hold.trigger('click')
    expect(ended).toBe(0)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await hold.trigger('pointerdown')
    vi.advanceTimersByTime(900)
    await flushPromises()
    expect(ended).toBe(0)

    vi.advanceTimersByTime(100)
    vi.useRealTimers()
    await vi.waitFor(() => expect(ended).toBe(1))
  })
})

// Finishing the Event (#277): once the Rounds with a Result reach the Game count and first place is not shared, „Event abschließen“ is the
// dock's primary, a hold like „Session beenden“; a Tie has its own dock (#278, below).
describe('finishing the Event', () => {
  const complete = { played: 3, gameCount: 3, complete: true, tie: null, decided: true, finish: { rejection: null }, lastGame: null }
  const sole = [{ team: 1, rank: 1, points: 3 }, { team: 2, rank: 2, points: 1 }]
  const level = [{ team: 1, rank: 1, points: 2 }, { team: 2, rank: 1, points: 2 }]
  const RUNNING_ONE = [{ number: null, startsAt: FIRST, startedAt: STARTED }]
  const ENDED_ONE = [{ number: null, startsAt: FIRST, startedAt: STARTED, endedAt: ENDED }]

  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    document.body.innerHTML = ''
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /** Holds the button for the full second and lets the request go out. */
  async function hold(button: { trigger: (event: string) => Promise<unknown> }) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await button.trigger('pointerdown')
    vi.advanceTimersByTime(1000)
    vi.useRealTimers()
    await flushPromises()
  }

  it('sends the outcome the Host held, not what the Standings call for when the hold ends: a Tie that came in meanwhile is refused', async () => {
    const posted: unknown[] = []
    const store = serve(s => hostView(s, RUNNING_ONE, { event: { isHost: true, phase: 'running' }, running: 0, standings: sole, end: complete }))
    registerEndpoint(`/api/e/${store.slug}/finish`, { method: 'POST', handler: async (event) => {
      posted.push(await readBody(event))
      throw createError({ statusCode: 409, statusMessage: 'standings_changed' })
    } })
    const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })
    const button = page.findAll('[role="toolbar"][aria-label="Host-Steuerung"] button').find(item => item.text().startsWith('Event abschließen'))!

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await button.trigger('pointerdown')
    // A Correction in the second of the hold makes the Standings a Tie; the page reads it.
    store.set(hostView(store.slug, RUNNING_ONE, { event: { isHost: true, phase: 'running' }, running: 0, standings: level, end: { ...complete, tie: [1, 2] } }))
    await refreshNuxtData()
    vi.advanceTimersByTime(1000)
    vi.useRealTimers()
    await flushPromises()

    await vi.waitFor(() => expect(posted).toEqual([{ outcome: 'winner', winners: [1] }]))
    await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toEqual(['Die Tabelle hat sich geändert. Schau sie dir nochmal an.']))
  })

  it('takes a finish whose first answer was lost as done: the retry answers wrong_phase, shows no toast, and the page reads finished', async () => {
    // The first press finished the Event; its answer never reached the page, so the hold is sent again.
    const store = serve(s => hostView(s, RUNNING_ONE, { event: { isHost: true, phase: 'running' }, running: 0, end: complete }))
    registerEndpoint(`/api/e/${store.slug}/finish`, { method: 'POST', handler: () => {
      store.set(hostView(store.slug, ENDED_ONE, { event: { isHost: true, phase: 'finished' }, end: complete }))
      throw createError({ statusCode: 409, statusMessage: 'wrong_phase' })
    } })
    const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })
    const button = page.findAll('[role="toolbar"][aria-label="Host-Steuerung"] button').find(item => item.text().startsWith('Event abschließen'))!

    await hold(button)

    await vi.waitFor(() => expect(page.get('header').text()).toContain('Beendet'))
    expect(pill(page)).toEqual(['Siegerehrung starten', 'Einladen', 'Mehr'])
    expect(shownToasts()).toEqual([])
  })
})

// A Tie (#278): with the Rounds that have a Result at the Game count and more than one Party on rank 1, the Host holds „Unentschieden“ or adds a last game.
describe('a Tie at the end', () => {
  const tied = { played: 2, gameCount: 2, complete: true, tie: [1, 2], decided: false, finish: { rejection: null }, lastGame: { rejection: null } }
  const RUNNING_ONE = [{ number: null, startsAt: FIRST, startedAt: STARTED }]
  const ENDED_ONE = [{ number: null, startsAt: FIRST, startedAt: STARTED, endedAt: ENDED }]
  const running = (slug: string, end: NonNullable<Overrides['end']> = tied) => hostView(slug, RUNNING_ONE, { event: { isHost: true, phase: 'running' }, running: 0, standings: [{ team: 1, rank: 1, points: 2 }, { team: 2, rank: 1, points: 2 }], end })
  const teams = [{ position: 1, name: 'Wilde Gurken' }, { position: 2, name: null }]
  const button = (page: Awaited<ReturnType<typeof mountSuspended>>, label: string) => page.findAll('[role="toolbar"][aria-label="Host-Steuerung"] button').find((item: { text: () => string }) => item.text().startsWith(label))!

  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    document.body.innerHTML = ''
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function hold(target: { trigger: (event: string) => Promise<unknown> }) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await target.trigger('pointerdown')
    vi.advanceTimersByTime(1000)
    vi.useRealTimers()
    await flushPromises()
  }

  it('posts the outcome „tie“ with every Party of the Tie after the hold and reads the Event again: the page then reads finished, Unentschieden', async () => {
    const posted: unknown[] = []
    const store = serve(s => running(s))
    registerEndpoint(`/api/e/${store.slug}/finish`, { method: 'POST', handler: async (event) => {
      posted.push(await readBody(event))
      store.set(hostView(store.slug, ENDED_ONE, {
        event: { isHost: true, phase: 'finished' },
        teams,
        standings: [{ team: 1, rank: 1, points: 1 }, { team: 2, rank: 1, points: 1 }],
        end: { ...tied, finish: { rejection: 'wrong_phase' }, lastGame: { rejection: 'wrong_phase' } },
      }))
      return { phase: 'finished', winners: [1, 2] }
    } })
    const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })

    await button(page, 'Unentschieden').trigger('click')
    expect(posted).toEqual([])
    await hold(button(page, 'Unentschieden'))

    await vi.waitFor(() => expect(posted).toEqual([{ outcome: 'tie', winners: [1, 2] }]))
    await vi.waitFor(() => expect(page.get('header').text()).toContain('Beendet'))
    expect(page.get('h1').text()).toBe('Unentschieden')
    expect(pill(page)).toEqual(['Siegerehrung starten', 'Einladen', 'Mehr'])
  })

  it('takes a double press as done: the second answers results_missing and shows no toast', async () => {
    let calls = 0
    const store = serve(s => running(s))
    registerEndpoint(`/api/e/${store.slug}/last-game`, { method: 'POST', handler: () => {
      calls += 1
      if (calls > 1) throw createError({ statusCode: 409, statusMessage: 'results_missing' })
      store.set(running(store.slug, { played: 2, gameCount: 3, complete: false, tie: null, decided: false, finish: { rejection: 'results_missing' }, lastGame: { rejection: 'results_missing' } }))
      return { gameCount: 3 }
    } })
    const page = await mountSuspended(EventPage, { route: `/e/${store.slug}` })
    const last = button(page, 'Letztes Spiel')

    await last.trigger('click')
    await last.trigger('click')

    await vi.waitFor(() => expect(calls).toBe(2))
    await flushPromises()
    expect(shownToasts()).toEqual([])
  })
})
