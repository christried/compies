import { afterEach, describe, expect, it, vi } from 'vitest'
import { encryptPushPayload, vapidAuthorization, webPushSender } from '../../server/utils/web-push'
import { base64Url, fromBase64Url } from '../../shared/crypto'

// Web Push through Web Crypto (#1087, decision 3 of 0.34): the payload's encryption (RFC 8291, aes128gcm) checked against the RFC's own example
// and by a device's decryption, the VAPID header (RFC 8292) by verifying its signature, and the sender's answers per status.

const encoder = new TextEncoder()
const bytes = (text: string) => fromBase64Url(text)!

/** A P-256 private key from its base64url `d` and public point, as JWK (Web Crypto imports no raw private key). */
function jwkOf(d: string | null, publicKey: Uint8Array): JsonWebKey {
  const jwk: JsonWebKey = { kty: 'EC', crv: 'P-256', x: base64Url(publicKey.slice(1, 33)), y: base64Url(publicKey.slice(33, 65)), ext: true }
  return d ? { ...jwk, d } : jwk
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, key, length * 8))
}

const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** What the device does (RFC 8291 § 3, written from the RFC, independent of the sender): the plaintext of an aes128gcm body. */
async function decryptOnDevice(body: Uint8Array, device: CryptoKeyPair, auth: Uint8Array): Promise<string> {
  const salt = body.slice(0, 16)
  const idLength = body[20]!
  const serverPublic = body.slice(21, 21 + idLength)
  const ciphertext = body.slice(21 + idLength)
  const devicePublic = new Uint8Array(await crypto.subtle.exportKey('raw', device.publicKey))
  const serverKey = await crypto.subtle.importKey('raw', serverPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: serverKey }, device.privateKey, 256))
  const ikm = await hkdf(auth, ecdh, join(encoder.encode('WebPush: info\0'), devicePublic, serverPublic), 32)
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['decrypt'])
  const record = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key, ciphertext))
  const end = record.lastIndexOf(2)
  expect(record.slice(end + 1).every(byte => byte === 0)).toBe(true)
  return new TextDecoder().decode(record.slice(0, end))
}

async function aDevice() {
  const device = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const auth = crypto.getRandomValues(new Uint8Array(16))
  const p256dh = base64Url(new Uint8Array(await crypto.subtle.exportKey('raw', device.publicKey)))
  return { device, auth, keys: { p256dh, auth: base64Url(auth) } }
}

async function vapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const publicKey = base64Url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
  const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return { publicKey, privateKey: d!, verifier: pair.publicKey }
}

describe('the payload encryption (RFC 8291)', () => {
  it('gives the body of the RFC\'s example (§ 5) for its keys and salt', async () => {
    const serverPublic = bytes('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8')
    const serverKeys: CryptoKeyPair = {
      privateKey: await crypto.subtle.importKey('jwk', jwkOf('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', serverPublic), { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']),
      publicKey: await crypto.subtle.importKey('raw', serverPublic as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, true, []),
    }
    const body = await encryptPushPayload(
      encoder.encode('When I grow up, I want to be a watermelon'),
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      { salt: bytes('DGv6ra1nlYgDCS1FRnbzlw'), serverKeys },
    )
    expect(base64Url(body)).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  })

  it('is read by the device it was made for, with a fresh key and salt each time', async () => {
    const { device, auth, keys } = await aDevice()
    const text = '{"title":"Freitags-Zocken","body":"Termin steht: Sa 24.10. um 20:30 Uhr."}'
    const first = await encryptPushPayload(encoder.encode(text), keys)
    const second = await encryptPushPayload(encoder.encode(text), keys)
    expect(await decryptOnDevice(first, device, auth)).toBe(text)
    expect(base64Url(first.slice(0, 16))).not.toBe(base64Url(second.slice(0, 16)))
  })
})

describe('the VAPID header (RFC 8292)', () => {
  it('carries a JWT for the push service\'s origin, signed with the app\'s key, and the public key', async () => {
    const keys = await vapidKeys()
    const now = new Date('2026-12-01T10:00:00Z')
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc:def', keys, now)
    const [, token, publicKey] = /^vapid t=([\w-]+\.[\w-]+\.[\w-]+), k=([\w-]+)$/.exec(header)!
    expect(publicKey).toBe(keys.publicKey)
    const [head, claims, signature] = token!.split('.') as [string, string, string]
    expect(JSON.parse(new TextDecoder().decode(bytes(head)))).toEqual({ typ: 'JWT', alg: 'ES256' })
    expect(JSON.parse(new TextDecoder().decode(bytes(claims)))).toEqual({ aud: 'https://fcm.googleapis.com', exp: now.getTime() / 1000 + 12 * 3600, sub: 'mailto:compies@christried.me' })
    const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.verifier, bytes(signature) as BufferSource, encoder.encode(`${head}.${claims}`))
    expect(valid).toBe(true)
  })
})

describe('the Web Push sender', () => {
  afterEach(() => vi.restoreAllMocks())

  const message = { title: 'Freitags-Zocken', body: 'Die Session hat begonnen.', url: '/e/k7Qm2xPa', tag: 'session-1' }
  const endpoint = 'https://updates.push.services.mozilla.com/wpush/v2/gAAAAAsecret'

  async function sendWith(answer: () => Promise<Response>) {
    const { device, auth, keys } = await aDevice()
    const calls: Request[] = []
    const sender = webPushSender({
      keys: await vapidKeys(),
      now: () => new Date('2026-12-01T10:00:00Z'),
      fetch: async (input, init) => {
        calls.push(new Request(input, init))
        return answer()
      },
    })
    const outcome = await sender.send({ endpoint, ...keys }, message)
    return { outcome, calls, device, auth }
  }

  it('posts the encrypted message to the device\'s address with its headers', async () => {
    const { outcome, calls, device, auth } = await sendWith(async () => new Response(null, { status: 201 }))
    expect(outcome).toBe('sent')
    const [call] = calls
    expect(call!.method).toBe('POST')
    expect(call!.url).toBe(endpoint)
    expect(call!.headers.get('content-encoding')).toBe('aes128gcm')
    expect(call!.headers.get('content-type')).toBe('application/octet-stream')
    expect(Number(call!.headers.get('ttl'))).toBeGreaterThan(0)
    expect(call!.headers.get('authorization')).toMatch(/^vapid t=/)
    expect(JSON.parse(await decryptOnDevice(new Uint8Array(await call!.arrayBuffer()), device, auth))).toEqual(message)
  })

  it.each([404, 410])('answers gone when the push service answers %i', async (status) => {
    expect((await sendWith(async () => new Response(null, { status }))).outcome).toBe('gone')
  })

  it.each([400, 413, 429, 500])('answers failed for %i and logs it without the address', async (status) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await sendWith(async () => new Response(null, { status }))).outcome).toBe('failed')
    expect(log).toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('gAAAAAsecret')
  })

  it('never follows a redirect: a push service\'s 3xx answers failed and is logged without the address', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { outcome, calls } = await sendWith(async () => new Response(null, { status: 302, headers: { location: 'https://example.com/elsewhere' } }))
    expect(calls[0]!.redirect).toBe('manual')
    expect(outcome).toBe('failed')
    expect(log).toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('gAAAAAsecret')
  })

  it('answers failed when the push service cannot be reached, and logs it without the address', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await sendWith(async () => {
      throw new TypeError(`fetch failed for ${endpoint}`)
    })).outcome).toBe('failed')
    expect(log).toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('gAAAAAsecret')
  })
})
