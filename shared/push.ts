import { isRecord } from './record'

// A device's registration for Push messages (#672, spec #1085, GLOSSARY: Push message), as the browser's `PushSubscription.toJSON()` hands it over. The page
// sends it to `POST /api/me/push` and its address to `DELETE /api/me/push`; the server stores it in `push_registrations` and later sends to the address. Because
// the server sends to an address a browser handed in, only an https address at a known push service passes (decision 4 of 0.34): the parser is the one gate.

/** The longest push service address taken; the services' own are a few hundred characters. */
export const PUSH_ENDPOINT_MAX = 2048

// The push services of the browsers, written bare because an address is matched against them; the server sends to these hosts, so
// test/unit/privacy-hosts.test.ts names each one's provider. Google's serves Chrome, Android, Opera and Samsung Internet, Mozilla's Firefox, Apple's
// Safari, Microsoft's (WNS) Edge. A suffix starts with a dot, so only a subdomain matches.
const PUSH_SERVICE_HOSTS = ['fcm.googleapis.com', 'web.push.apple.com']
const PUSH_SERVICE_SUFFIXES = ['.push.services.mozilla.com', '.notify.windows.com']

// RFC 8291: the device's public key is an uncompressed P-256 point, 65 bytes starting with 0x04 (so its base64url starts with B); the secret is 16 bytes.
// Unpadded base64url, as the browser writes them.
const P256DH_PATTERN = /^B[\w-]{86}$/
const AUTH_PATTERN = /^[\w-]{22}$/

/** A device's registration for Push messages: the push service's address and the device's two keys. */
export interface PushRegistration {
  endpoint: string
  keys: { p256dh: string, auth: string }
}

/** The answer of `POST` and `DELETE /api/me/push`: whether this device is registered now. */
export interface PushDeviceState {
  registered: boolean
}

/**
 * The answer of `POST /api/push/reminders` (#1088): how many Sessions this call reminded, and when the next reminder is due (ISO, null when no Date waits
 * for one), which is when the Worker's timer calls again (ADR 0013, amendment of 2026-12-10).
 */
export interface PushRemindersSent {
  reminded: number
  next: string | null
}

function isPushServiceHost(host: string): boolean {
  return PUSH_SERVICE_HOSTS.includes(host) || PUSH_SERVICE_SUFFIXES.some(suffix => host.endsWith(suffix))
}

function pushEndpointOf(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > PUSH_ENDPOINT_MAX || !URL.canParse(value)) return null
  const url = new URL(value)
  const plain = url.protocol === 'https:' && url.port === '' && url.username === '' && url.password === ''
  return plain && isPushServiceHost(url.hostname) ? value : null
}

/** The registration in a request body (`PushSubscription.toJSON()`; other keys are ignored), or null when its address or a key is refused. */
export function parsePushRegistration(body: unknown): PushRegistration | null {
  if (!isRecord(body) || !isRecord(body.keys)) return null
  const endpoint = pushEndpointOf(body.endpoint)
  const { p256dh, auth } = body.keys
  if (!endpoint || typeof p256dh !== 'string' || !P256DH_PATTERN.test(p256dh) || typeof auth !== 'string' || !AUTH_PATTERN.test(auth)) return null
  return { endpoint, keys: { p256dh, auth } }
}

/** The address in a request body `{ endpoint }`, or null when it is no push service address. */
export function parsePushEndpoint(body: unknown): string | null {
  return isRecord(body) ? pushEndpointOf(body.endpoint) : null
}
