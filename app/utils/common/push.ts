import type { Platform } from '~/utils/common/platform'
import { fromBase64Url } from '~~/shared/crypto'

// What this device can do with Push messages, and when the Event page asks (#1089, spec #1085 stories 1 to 9). Pure: `usePushDevice` reads the facts from
// the browser; the Profil row „Push“ draws the state, the card `PushAsk` on the Event page draws the question.

/** The local-storage key of the answer to the Event page's question: `later` („Später“) or `answered` (its button). Named in the Datenschutzerklärung. */
export const PUSH_ASK_STORAGE_KEY = 'compies-push-ask'

export type PushAskEntry = 'none' | 'later' | 'answered'

/** What the browser tells about push on this device. `permission` is null where the browser has no `Notification` (an iPhone's Safari tab). */
export interface PushFacts {
  /** The app has its public key (decision 1 of 0.34: without it push is unavailable, nothing fails). */
  hasKey: boolean
  /** The browser has a service worker, `PushManager` and `Notification`. */
  supported: boolean
  permission: NotificationPermission | null
  /** The browser holds a push subscription for this site. */
  subscribed: boolean
  platform: Platform
  installed: boolean
}

/**
 * This device's push: `on` (subscribed and allowed), `off`, `blocked` (the browser denied it), `unavailable` (no key, or a browser without push), or
 * `iosBrowser`: an iPhone or iPad outside the installed app, where push works only in the installed app (story 7).
 */
export type PushState = 'on' | 'off' | 'blocked' | 'unavailable' | 'iosBrowser'

export function pushState(facts: PushFacts): PushState {
  if (!facts.hasKey) return 'unavailable'
  if (facts.platform === 'ios' && !facts.installed) return 'iosBrowser'
  if (!facts.supported) return 'unavailable'
  if (facts.permission === 'denied') return 'blocked'
  return facts.permission === 'granted' && facts.subscribed ? 'on' : 'off'
}

/**
 * What the Event page's card shows: nothing before this device's first Vote on the page, once „Später“ or an answer is stored, or where the browser
 * was asked already or cannot push; the guide to install the app on an iPhone or iPad in the browser (story 7); else the question (stories 1, 2, 6, 8).
 */
export function pushAsk(input: { state: PushState, permission: NotificationPermission | null, entry: PushAskEntry, voted: boolean }): 'none' | 'ask' | 'install' {
  if (!input.voted || input.entry !== 'none') return 'none'
  if (input.state === 'iosBrowser') return 'install'
  return input.state === 'off' && input.permission === 'default' ? 'ask' : 'none'
}

/** Reads the stored answer; anything unexpected, `null` included, is none. */
export function parsePushAskEntry(raw: string | null): PushAskEntry {
  return raw === 'later' || raw === 'answered' ? raw : 'none'
}

/** The public key (unpadded base64url, as `VAPID_PUBLIC_KEY` holds it) as the bytes `pushManager.subscribe` takes. Throws for a key that is not base64url. */
export function vapidKeyBytes(key: string): Uint8Array<ArrayBuffer> {
  const bytes = fromBase64Url(key)
  if (!bytes) throw new Error('The app\'s public key for Push messages is not base64url')
  return bytes
}
