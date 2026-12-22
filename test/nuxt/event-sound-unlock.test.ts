import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import { NOTICE_RETURN_MS, NOTICE_SETTLE_MS } from '~/composables/sound/useSoundUnlock'
import { defaultSettings } from '~~/shared/settings'
import { FakeAudioContext } from '../fake-audio'
import { kitty, signInAs } from './auth'
import { context, HeldContext } from './cue-harness'
import { serve, viewWithSessions } from './event-page'

// „Ton aktivieren“ on the Event page (#533, spec #504 § Ton and „Ton aktivieren“): a page-wide listener lets sound through on the first
// gesture while the audio context is held back, with Ton on and a Session running. The
// cue player's own rules are in test/unit/cue-player.test.ts; a browser that holds the context back is a fake whose state starts suspended
// (its `resume()` runs it, as a real one does).

const FIRST = '2026-10-30T19:00:00.000Z'
const STARTED = '2026-10-30T19:30:00.000Z'

/** A browser that does not count the first gesture: its first `resume()` stays pending and the context stays suspended, the second runs it. */
class StuckContext extends HeldContext {
  override resume() {
    this.resumeCalls += 1
    if (this.resumeCalls === 1) return new Promise<void>(() => {})
    this.setState('running')
    return Promise.resolve()
  }
}

function serveRunning() {
  return serve(slug => viewWithSessions(slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
    event: { isHost: false, phase: 'running' }, settings: defaultSettings(), runningSessionId: `session-${slug}-0`,
  })).slug
}

const gesture = {
  pointer: () => document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })),
  key: (key = 'a') => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })),
  click: () => document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })),
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
/** Time enough for the settle delay to have passed: a notice that is not there now is not coming. */
const settle = async () => {
  await wait(NOTICE_SETTLE_MS + 100)
  await flushPromises()
}

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

async function mount(slug: string) {
  page = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body })
  await flushPromises()
  return page
}
const notice = () => [...document.querySelectorAll('[role="status"]')].find(element => element.textContent?.includes('Ton aktivieren')) ?? null
const shown = () => vi.waitFor(() => expect(notice()).not.toBeNull())

beforeEach(() => {
  signInAs(kitty)
  document.body.innerHTML = ''
  FakeAudioContext.instances = []
  vi.stubGlobal('AudioContext', HeldContext)
})

afterEach(() => {
  page?.unmount()
  page = undefined
  vi.unstubAllGlobals()
  localStorage.removeItem('compies-sound')
})

describe('the notice', () => {
  describe('with a gesture the browser does not count', () => {
    beforeEach(() => {
      vi.stubGlobal('AudioContext', StuckContext)
    })

    it('resumes again on the next gesture, because the first resume never settled', async () => {
      await mount(serveRunning())
      await shown()

      gesture.pointer()
      await flushPromises()
      expect(context()!.resumeCalls).toBe(1)
      expect(context()!.state).toBe('suspended')

      gesture.click()
      await flushPromises()

      expect(context()!.resumeCalls).toBe(2)
      expect(context()!.state).toBe('running')
    })

    it('shows the notice again when the context is still held back after NOTICE_RETURN_MS, and goes for good once a gesture runs it', async () => {
      await mount(serveRunning())
      await shown()

      gesture.pointer()
      await flushPromises()
      expect(notice()).toBeNull()

      await vi.waitFor(() => expect(notice()).not.toBeNull(), { timeout: NOTICE_RETURN_MS + NOTICE_SETTLE_MS + 1500 })

      gesture.pointer()
      await flushPromises()
      expect(context()!.state).toBe('running')
      expect(notice()).toBeNull()
      await wait(NOTICE_RETURN_MS + NOTICE_SETTLE_MS + 100)
      expect(notice()).toBeNull()
    })
  })
})

describe('the listener', () => {
  it('resumes no more once the context runs, and again after an interruption', async () => {
    await mount(serveRunning())
    await shown()
    gesture.pointer()
    await flushPromises()
    expect(context()!.resumeCalls).toBe(1)

    gesture.pointer()
    gesture.key('b')
    await flushPromises()
    expect(context()!.resumeCalls).toBe(1)

    context()!.setState('suspended')
    await shown()
    gesture.pointer()
    await flushPromises()
    expect(context()!.resumeCalls).toBe(2)
    expect(notice()).toBeNull()
  })

  it('resumes no more after the page is gone', async () => {
    await mount(serveRunning())
    await shown()
    const held = context()!

    page!.unmount()
    page = undefined
    gesture.pointer()
    await flushPromises()

    expect(held.resumeCalls).toBe(0)
  })

  it('lets Ton switched on after mount start the context inside that click', async () => {
    localStorage.setItem('compies-sound', 'off')
    await mount(serveRunning())
    await settle()
    expect(FakeAudioContext.instances).toHaveLength(0)

    // The header's Sound button opens the Sound panel (#1032); Ton is its switch.
    ;(document.querySelector('header button[aria-haspopup="dialog"]') as HTMLButtonElement).click()
    await flushPromises()
    expect(FakeAudioContext.instances).toHaveLength(0)
    ;(document.querySelector('[role="dialog"] [role="switch"]') as HTMLButtonElement).click()

    expect(context()).toBeDefined()
    expect(context()!.resumeCalls).toBe(1)
    await flushPromises()
    await settle()
    expect(notice()).toBeNull()
  })
})
