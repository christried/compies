import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsCard from '~/components/profile/SettingsCard.vue'
import { kitty, signInAs } from './auth'

// The Theme reveal (#931, 04-motion § UI enters): the new Appearance spreads as a circle from the tapped option over the old picture,
// or cross-fades under Reduced motion and in a browser without View Transitions. happy-dom has neither `startViewTransition` nor a
// reliable `animate`, so both are fakes; pinned here is that every choice is saved and the newest tap wins.

const html = document.documentElement
const reveal = () => html.dataset.themeReveal

interface FakeTransition {
  /** Runs the held callback, as the browser does once it has taken the old picture. */
  run: () => Promise<void>
  /** Lets `finished` resolve, as the browser does when the animation is over. */
  end: () => void
  /** Lets `ready` resolve (with `holdReady`), as the browser does once both pictures are taken. */
  markReady: () => void
  /** `<html data-theme>` the moment the callback was done, undefined before. */
  themeWhenDone: string | null | undefined
  /** The `.theme-edge`s in the document the moment the callback was done, undefined before. */
  edgesWhenDone?: HTMLElement[]
}

/**
 * A `document.startViewTransition` that runs the callback a task later, as the browser takes the old picture first. With `holdCallback`
 * the callback waits for `run()`, with `holdFinish` the transition waits for `end()`, with `holdReady` `ready` waits for `markReady()`,
 * with `skip` the transition is skipped once its callback ran: `ready` and `finished` reject, as a browser's do.
 * `edgesAtStart` is the number of `.theme-edge`s in the document each time a transition starts.
 */
function viewTransitions({ holdCallback = false, holdFinish = false, holdReady = false, skip = false } = {}) {
  const transitions: FakeTransition[] = []
  const edgesAtStart: number[] = []
  const start = vi.fn((callback: () => void | Promise<void>) => {
    edgesAtStart.push(document.querySelectorAll('.theme-edge').length)
    let run!: () => Promise<void>
    const ran = new Promise<void>((resolve) => {
      run = () => {
        resolve(Promise.resolve(callback()))
        return ran
      }
    })
    let end!: () => void
    const ended = holdFinish
      ? new Promise<void>((resolve) => {
          end = resolve
        })
      : Promise.resolve()
    let markReady!: () => void
    const readied = new Promise<void>((resolve) => {
      markReady = resolve
    })
    const skipped = () => Promise.reject(new DOMException('Skipped', 'AbortError'))
    const ready = skip ? ran.then(skipped) : holdReady ? readied : ran
    const finished = skip ? ran.then(skipped) : ran.then(() => ended)
    // Handled here too: a skipped transition's promises reject before the page takes them.
    ready.catch(() => {})
    finished.catch(() => {})
    const transition: FakeTransition = { run, end: () => end(), markReady: () => markReady(), themeWhenDone: undefined }
    // What the new picture is taken of: `<html data-theme>` and the edge the moment the callback is done.
    void ran.then(() => {
      transition.themeWhenDone = html.getAttribute('data-theme')
      transition.edgesWhenDone = [...document.querySelectorAll<HTMLElement>('.theme-edge')]
    })
    transitions.push(transition)
    if (!holdCallback) setTimeout(() => void run(), 0)
    return { ready, finished }
  })
  Object.defineProperty(document, 'startViewTransition', { value: start, configurable: true, writable: true })
  return { start, transitions, edgesAtStart }
}

const realAnimate = Object.getOwnPropertyDescriptor(html, 'animate')
/** `html.animate` recording its calls; the animation ends at once. */
function recordAnimate() {
  const animate = vi.fn(() => ({ finished: Promise.resolve() }))
  Object.defineProperty(html, 'animate', { value: animate, configurable: true, writable: true })
  return animate
}

/** The tokens as the page's stylesheet sets them: the minified CSS spells 600ms as `.6s` and 140ms as `.14s` (#370). */
function tokens() {
  html.style.setProperty('--cp-dur-slower', '.6s')
  html.style.setProperty('--cp-dur-fast', '.14s')
  html.style.setProperty('--cp-ease-io', 'cubic-bezier(.1,.2,.3,.4)')
}

beforeEach(() => {
  vi.stubGlobal('innerWidth', 400)
  vi.stubGlobal('innerHeight', 600)
  tokens()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete (document as { startViewTransition?: unknown }).startViewTransition
  if (realAnimate) Object.defineProperty(html, 'animate', realAnimate)
  else delete (html as { animate?: unknown }).animate
  html.removeAttribute('style')
  delete html.dataset.themeReveal
})

// ---- through the controls (the header's menu, the avatar menu's row, the Profil card) ----

const theme = () => html.getAttribute('data-theme')

/** The save's endpoint: records what it gets, and waits for `release()` when held. A `failure` answers with an error once released. */
function endpoint({ hold = false, failure = false } = {}) {
  const received: unknown[] = []
  let answered = 0
  let release!: () => void
  const gate = hold
    ? new Promise<void>((resolve) => {
        release = resolve
      })
    : Promise.resolve()
  registerEndpoint('/api/me/appearance', {
    method: 'POST',
    handler: async (event) => {
      const { appearance } = await readBody(event)
      received.push(appearance)
      await gate
      answered++
      if (failure) throw createError({ statusCode: 500 })
      return { appearance }
    },
  })
  return {
    received,
    release: () => release(),
    settled: async () => {
      await vi.waitFor(() => expect(answered).toBe(received.length))
      // The page takes the answer a few ticks later; a save still open when the next test resets the User would send again.
      await new Promise(resolve => setTimeout(resolve, 50))
    },
  }
}

const mounted: { unmount: () => void }[] = []
async function mountCard() {
  const card = await mountSuspended(SettingsCard)
  mounted.push(card)
  return card
}

describe('the Appearance controls reveal', () => {
  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
    // A save a failed case left open must not leak into the next.
    useState('appearance-save').value = undefined
    html.setAttribute('data-theme', 'light')
  })
  afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount()
    document.body.innerHTML = ''
  })

  it('and the newest tap wins: the User, <html> and the last save end on System, the mark goes with the second reveal', async () => {
    const vt = viewTransitions({ holdFinish: true })
    recordAnimate()
    const save = endpoint({ hold: true })
    const card = await mountCard()
    const pick = (label: string) => card.findAll('[role="radio"]').find(r => r.text() === label)!.trigger('click')

    await pick('Dunkel')
    await vi.waitFor(() => expect(save.received).toEqual(['dark']))
    await pick('System')
    await vi.waitFor(() => expect(vt.transitions).toHaveLength(2))
    await vi.waitFor(() => expect(theme()).toBe('system'))

    expect(useAuthUser().value?.appearance).toBe('system')
    vt.transitions[0]!.end()
    await flushPromises()
    expect(reveal()).toBe('spread')
    vt.transitions[1]!.end()
    await vi.waitFor(() => expect(reveal()).toBeUndefined())
    save.release()
    await vi.waitFor(() => expect(save.received.at(-1)).toBe('system'))
    await save.settled()
    expect(useAuthUser().value?.appearance).toBe('system')
    expect(theme()).toBe('system')
  })

  it('and a second tap before the first\'s callback ran is not dropped, and the first callback shows the second choice', async () => {
    const vt = viewTransitions({ holdCallback: true })
    recordAnimate()
    const save = endpoint({ hold: true })
    const card = await mountCard()
    const pick = (label: string) => card.findAll('[role="radio"]').find(r => r.text() === label)!.trigger('click')

    await pick('Dunkel')
    // Back to the Appearance still on screen: the User state has not changed yet, but the choice is a new one.
    await pick('Hell')
    await vi.waitFor(() => expect(vt.transitions).toHaveLength(2))
    await vt.transitions[0]!.run()

    await vi.waitFor(() => expect(useAuthUser().value?.appearance).toBe('light'))
    expect(theme()).toBe('light')
    await vt.transitions[1]!.run()
    save.release()
    await vi.waitFor(() => expect(save.received).toEqual(['dark', 'light']))
    await save.settled()
  })

  it('and a hidden tab, whose transition never calls back, still saves', async () => {
    viewTransitions({ holdCallback: true })
    recordAnimate()
    const save = endpoint()
    const card = await mountCard()

    await card.findAll('[role="radio"]')[1]!.trigger('click')

    await vi.waitFor(() => expect(save.received).toEqual(['dark']))
    await save.settled()
  })
})
