import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

// The service worker's Push messages (#672, spec #1085 story 16): `public/sw-push.js`, which the generated service worker imports (nuxt.config.ts `pwa.workbox.
// importScripts`), shows the message it receives and opens the Event's page on a tap, or focuses it where it is open. The file is plain JavaScript that no
// linter, type check or knip sees, so these tests are its guard: they run it against a made-up worker scope.

const source = readFileSync(resolve(import.meta.dirname, '../../public/sw-push.js'), 'utf8')
const ORIGIN = 'https://compies.example'

interface FakeWindow { url: string, focus: ReturnType<typeof vi.fn> }

/** A worker scope with the given open windows; the listeners the script adds, and what it showed and opened. */
function workerWith(windows: FakeWindow[] = []) {
  const listeners = new Map<string, (event: unknown) => void>()
  const shown: { title: string, options: Record<string, unknown> }[] = []
  const opened: string[] = []
  const scope = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    registration: { showNotification: vi.fn(async (title: string, options: Record<string, unknown>) => void shown.push({ title, options })) },
    clients: {
      matchAll: vi.fn(async () => windows),
      openWindow: vi.fn(async (url: string) => void opened.push(url)),
    },
  }
  new Function('self', source)(scope)
  return { listeners, shown, opened, scope }
}

/** Dispatches an event with `waitUntil` and waits for what it was handed. */
async function dispatch(listener: ((event: unknown) => void) | undefined, fields: Record<string, unknown>) {
  const pending: Promise<unknown>[] = []
  listener!({ ...fields, waitUntil: (promise: Promise<unknown>) => pending.push(promise) })
  expect(pending).toHaveLength(1)
  await Promise.all(pending)
}

const pushOf = (payload: unknown) => ({ data: { json: () => typeof payload === 'string' ? JSON.parse(payload) : payload } })
const message = { title: 'Spieleabend', body: 'Termin steht: Fr., 5. Dez., 20:00', url: '/e/spieleabend', tag: 'session-1' }

describe('the service worker\'s push handler', () => {
  it('shows the message with its text, its tag and the Event\'s page to open', async () => {
    const worker = workerWith()

    await dispatch(worker.listeners.get('push'), pushOf(message))

    expect(worker.shown).toEqual([{
      title: 'Spieleabend',
      options: { body: 'Termin steht: Fr., 5. Dez., 20:00', tag: 'session-1', icon: '/icons/icon-192.png', data: { url: '/e/spieleabend' } },
    }])
  })

  it('takes the icon the message names, on this origin', async () => {
    const worker = workerWith()

    await dispatch(worker.listeners.get('push'), pushOf({ ...message, icon: '/icons/staging/icon-192.png' }))

    expect(worker.shown[0]!.options.icon).toBe('/icons/staging/icon-192.png')
  })

  // A push service refuses a page that receives a push and shows nothing (userVisibleOnly), so every push shows something.
  it.each([
    ['no payload', { data: null }],
    ['a payload that is no JSON', { data: { json: () => JSON.parse('nope') } }],
    ['a payload without a title', pushOf({ body: 'x', url: '/e/a' })],
  ])('shows the app\'s name and opens Home for %s', async (_, event) => {
    const worker = workerWith()

    await dispatch(worker.listeners.get('push'), event)

    expect(worker.shown).toEqual([{ title: 'Compies', options: { icon: '/icons/icon-192.png', data: { url: '/' } } }])
  })

  it.each([
    ['another site', 'https://evil.example/e/a'],
    ['a protocol-relative address', '//evil.example/e/a'],
    ['a script', 'javascript:alert(1)'],
  ])('opens Home, never %s', async (_, url) => {
    const worker = workerWith()

    await dispatch(worker.listeners.get('push'), pushOf({ ...message, url, icon: url }))

    expect(worker.shown[0]!.options).toMatchObject({ icon: '/icons/icon-192.png', data: { url: '/' } })
  })
})

describe('the service worker\'s click handler', () => {
  const clickOn = (url: unknown) => {
    const notification = { data: { url }, close: vi.fn() }
    return { notification, event: { notification } }
  }

  it('focuses the window that shows the Event\'s page and closes the message', async () => {
    const other = { url: `${ORIGIN}/archiv`, focus: vi.fn() }
    const eventPage = { url: `${ORIGIN}/e/spieleabend?tab=chat`, focus: vi.fn() }
    const worker = workerWith([other, eventPage])
    const { notification, event } = clickOn('/e/spieleabend')

    await dispatch(worker.listeners.get('notificationclick'), event)

    expect(notification.close).toHaveBeenCalled()
    expect(eventPage.focus).toHaveBeenCalled()
    expect(other.focus).not.toHaveBeenCalled()
    expect(worker.opened).toEqual([])
    expect(worker.scope.clients.matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true })
  })

  it('opens the Event\'s page when no window shows it, and leaves the other windows as they are', async () => {
    const other = { url: `${ORIGIN}/e/anderes`, focus: vi.fn() }
    const worker = workerWith([other])

    await dispatch(worker.listeners.get('notificationclick'), clickOn('/e/spieleabend').event)

    expect(worker.opened).toEqual([`${ORIGIN}/e/spieleabend`])
    expect(other.focus).not.toHaveBeenCalled()
  })

  it('opens Home for a message without a page of this origin', async () => {
    const worker = workerWith()

    await dispatch(worker.listeners.get('notificationclick'), clickOn('https://evil.example/e/a').event)

    expect(worker.opened).toEqual([`${ORIGIN}/`])
  })
})
