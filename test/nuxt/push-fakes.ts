import { registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import { vi } from 'vitest'

// A browser that can push, and the server's registrations of this device (#1089): the Event page's question and the Profil row „Push“ are tested against
// them. happy-dom has no `Notification`, no `PushManager` and no service worker, so a test that wants push calls `pushBrowser`; one that does not leaves them out.

export const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1'
export const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

/** The addresses the fake server holds: what `POST` and `DELETE /api/me/push` left. */
export const registered = new Set<string>()

/** The fake server's `/api/me/push`. Call it in `beforeEach`; it empties `registered`. */
export function pushServer() {
  registered.clear()
  registerEndpoint('/api/me/push', {
    method: 'POST',
    handler: async (event) => {
      registered.add((await readBody<{ endpoint: string }>(event)).endpoint)
      return { registered: true }
    },
  })
  registerEndpoint('/api/me/push', {
    method: 'DELETE',
    handler: async (event) => {
      registered.delete((await readBody<{ endpoint: string }>(event)).endpoint)
      return { registered: false }
    },
  })
}

/**
 * A browser with push: the permission it holds, the answer its dialog will give, and whether it is subscribed already (and registered, as a subscription
 * of this app is). Its key is the app's public one, set here too.
 */
export function pushBrowser(facts: { permission: NotificationPermission, answer?: NotificationPermission, subscribed?: boolean }) {
  useRuntimeConfig().public.vapidPublicKey = 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  const notification = {
    permission: facts.permission,
    requestPermission: vi.fn(async () => {
      notification.permission = facts.answer ?? 'default'
      return notification.permission
    }),
  }
  let subscription: { endpoint: string, toJSON: () => unknown, unsubscribe: () => Promise<boolean> } | null = null
  const subscribe = () => {
    subscription = {
      endpoint: ENDPOINT,
      toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'B'.padEnd(87, 'A'), auth: 'A'.repeat(22) } }),
      unsubscribe: async () => {
        subscription = null
        return true
      },
    }
    return subscription
  }
  if (facts.subscribed) {
    subscribe()
    registered.add(ENDPOINT)
  }
  const registration = { pushManager: { getSubscription: async () => subscription, subscribe: async () => subscribe() } }
  vi.stubGlobal('Notification', notification)
  vi.stubGlobal('PushManager', function PushManager() {})
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve(registration), getRegistration: async () => registration },
  })
  return { notification, subscribed: () => subscription !== null }
}

/** Takes the browser's push parts away again and the key with them. Call it in `afterEach`. */
export function noPushBrowser() {
  useRuntimeConfig().public.vapidPublicKey = ''
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
}

/** The device's user agent and whether the page runs as the installed app. */
export function device(facts: { ua: string, standalone?: boolean }) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(facts.ua)
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    matches: query === '(display-mode: standalone)' && facts.standalone === true,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList)
}
