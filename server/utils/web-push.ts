import type { PushMessage } from '../domain/push'
import { base64Url, fromBase64Url } from '../../shared/crypto'
import type { PushDevice, PushOutcome, PushSender } from './push-sender'

// Web Push through Web Crypto (#1087, decision 3 of 0.34), as R2 requests are signed (server/utils/r2-store.ts), so it runs wherever Nitro does
// (ADR 0005) and needs no dependency: the payload is encrypted for the device (RFC 8291, aes128gcm, one record) and the request carries the app's
// VAPID signature (RFC 8292). The push service sees the address and the timing, never the text.

/**
 * The contact the push services may write to about the app's messages (RFC 8292 `sub`): the address of the Datenschutzerklärung's controller. A second
 * copy of it: the legal texts in de.json are prose and cannot read a constant. test/unit/copy.test.ts pins the address there, test/unit/web-push.test.ts here.
 */
const VAPID_SUBJECT = 'mailto:compies@christried.me'

/** How long a VAPID token holds; RFC 8292 allows at most 24 hours. */
const VAPID_TOKEN_SECONDS = 12 * 3600

/** How long a push service keeps a message for a device that is offline: half a day, after which a Date or a start is old news. */
const PUSH_TTL_SECONDS = 12 * 3600

/** How long a send waits for the push service before it counts as failed. */
const PUSH_SEND_TIMEOUT_MS = 5000

/** The record size the body announces (RFC 8188): one record, so any size above the message's works. */
const RECORD_SIZE = 4096

/** The app's key pair (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY): the public point and the private `d`, base64url. */
export interface VapidKeys {
  publicKey: string
  privateKey: string
}

const encoder = new TextEncoder()
const P256_ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const
const P256_ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

function decoded(text: string, what: string): Uint8Array {
  const bytes = fromBase64Url(text)
  if (!bytes) throw new Error(`${what} is not base64url`)
  return bytes
}

/** A P-256 private key from its `d` and public point, as JWK: Web Crypto imports no raw private key. */
function privateJwk(d: string, publicPoint: Uint8Array): JsonWebKey {
  return { kty: 'EC', crv: 'P-256', d, x: base64Url(publicPoint.slice(1, 33)), y: base64Url(publicPoint.slice(33, 65)) }
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, key, length * 8))
}

/**
 * The body of a Push message for one device (RFC 8291 § 3 and 4): a header (salt, record size, the server's one-time public key) and the payload
 * with its last-record delimiter, encrypted with AES-128-GCM under a key both sides derive from ECDH and the device's auth secret. Both the salt and
 * the server's key pair are new for every message. `fixed` is for the RFC 8291 test vector alone (test/unit/web-push.test.ts), which needs the RFC's salt
 * and key pair to give the RFC's body; the sender never passes it.
 */
export async function encryptPushPayload(plaintext: Uint8Array, keys: { p256dh: string, auth: string }, fixed?: { salt: Uint8Array, serverKeys: CryptoKeyPair }): Promise<Uint8Array> {
  const devicePublic = decoded(keys.p256dh, 'p256dh')
  const auth = decoded(keys.auth, 'auth')
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const server = fixed?.serverKeys ?? await crypto.subtle.generateKey(P256_ECDH, true, ['deriveBits'])
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', server.publicKey))
  const deviceKey = await crypto.subtle.importKey('raw', devicePublic as BufferSource, P256_ECDH, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: deviceKey }, server.privateKey, 256))
  const ikm = await hkdf(auth, shared, concat(encoder.encode('WebPush: info\0'), devicePublic, serverPublic), 32)
  const contentKey = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', contentKey as BufferSource, 'AES-GCM', false, ['encrypt'])
  const record = concat(plaintext, Uint8Array.of(2))
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key, record as BufferSource))
  const recordSize = new Uint8Array(4)
  new DataView(recordSize.buffer).setUint32(0, RECORD_SIZE)
  return concat(salt, recordSize, Uint8Array.of(serverPublic.length), serverPublic, ciphertext)
}

/** The `Authorization` header for a push service (RFC 8292 § 3): an ES256 JWT for the service's origin, and the app's public key. */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, now: Date): Promise<string> {
  const signingKey = await crypto.subtle.importKey('jwk', privateJwk(keys.privateKey, decoded(keys.publicKey, 'VAPID_PUBLIC_KEY')), P256_ECDSA, false, ['sign'])
  const part = (value: object) => base64Url(encoder.encode(JSON.stringify(value)))
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + VAPID_TOKEN_SECONDS, sub: VAPID_SUBJECT })}`
  // Web Crypto's ECDSA signature is r‖s, the form JWS wants for ES256.
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, encoder.encode(unsigned)))
  return `vapid t=${unsigned}.${base64Url(signature)}, k=${keys.publicKey}`
}

export interface WebPushSenderOptions {
  keys: VapidKeys
  fetch?: typeof fetch
  now?: () => Date
  timeoutMs?: number
}

/**
 * Sends Push messages through the browsers' push services. 404 and 410 mean the registration is gone (RFC 8030 § 7.3); any other refusal, a redirect
 * (not followed) and any failure is logged without the device's address, which is personal, and answers `failed`. It never throws.
 */
export function webPushSender({ keys, fetch: post = fetch, now = () => new Date(), timeoutMs = PUSH_SEND_TIMEOUT_MS }: WebPushSenderOptions): PushSender {
  return {
    async send(device: PushDevice, message: PushMessage): Promise<PushOutcome> {
      try {
        const body = await encryptPushPayload(encoder.encode(JSON.stringify(message)), device)
        const response = await post(device.endpoint, {
          method: 'POST',
          headers: {
            'authorization': await vapidAuthorization(device.endpoint, keys, now()),
            'content-encoding': 'aes128gcm',
            'content-type': 'application/octet-stream',
            'ttl': String(PUSH_TTL_SECONDS),
            'urgency': 'normal',
          },
          body: body as BufferSource,
          // A push service never redirects a send; following one would post to an address nobody checked (decision 4 of 0.34), so a 3xx is a failure.
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (response.ok) return 'sent'
        if (response.status === 404 || response.status === 410) return 'gone'
        console.error(`A push service refused a Push message: ${response.status}`)
        return 'failed'
      }
      catch (error) {
        // The name only: a fetch error's message or cause can carry the address.
        console.error(`A Push message failed: ${error instanceof Error ? error.name : 'unknown error'}`)
        return 'failed'
      }
    },
  }
}
