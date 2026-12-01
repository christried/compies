import { describe, expect, it } from 'vitest'
import { PUSH_ENDPOINT_MAX, parsePushEndpoint, parsePushRegistration } from '../../shared/push'

// What the server takes as a device's registration for Push messages (#672, spec #1085): the server later sends to the address a browser handed in, so only
// an https address at a known push service passes, of bounded length, with base64url keys of the right sizes (decision 4 of 0.34).

// A P-256 public key, uncompressed (65 bytes, 87 characters), and a 16-byte secret (22 characters): the RFC 8291 § 5 example's.
const P256DH = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
const AUTH = 'BTBZMqHH6r4Tts7J_aSIgg'
const FCM = 'https://fcm.googleapis.com/fcm/send/dQw4w9WgXcQ:APA91bH-example'

const registration = (endpoint: unknown, keys: unknown = { p256dh: P256DH, auth: AUTH }) => ({ endpoint, expirationTime: null, keys })

describe('parsePushRegistration', () => {
  it('takes what PushSubscription.toJSON() hands over and keeps the address and the two keys', () => {
    expect(parsePushRegistration(registration(FCM))).toEqual({ endpoint: FCM, keys: { p256dh: P256DH, auth: AUTH } })
  })

  it.each([
    ['Chrome, Android and Opera (Google)', FCM],
    ['Firefox (Mozilla)', 'https://updates.push.services.mozilla.com/wpush/v2/gAAAAABexample'],
    ['Safari (Apple)', 'https://web.push.apple.com/QGuQyavXutnMmpUPMjWDN_example'],
    ['Edge (Microsoft)', 'https://wns2-par02p.notify.windows.com/w/?token=BQYAAAB-example'],
  ])('takes an address of %s', (_, endpoint) => {
    expect(parsePushRegistration(registration(endpoint))?.endpoint).toBe(endpoint)
  })

  it.each([
    ['plain http', 'http://fcm.googleapis.com/fcm/send/x'],
    ['another host', 'https://example.com/fcm/send/x'],
    ['a host that only ends like a push service', 'https://evilfcm.googleapis.com.example.com/x'],
    ['a look-alike suffix', 'https://notnotify.windows.com/w/x'],
    ['a port', 'https://fcm.googleapis.com:8443/fcm/send/x'],
    ['credentials', 'https://user:pass@fcm.googleapis.com/fcm/send/x'],
    ['no address', ''],
    ['no URL', 'fcm.googleapis.com/fcm/send/x'],
    ['a number', 42],
  ])('refuses an address with %s', (_, endpoint) => {
    expect(parsePushRegistration(registration(endpoint))).toBeNull()
  })

  it(`takes an address of ${PUSH_ENDPOINT_MAX} characters and refuses a longer one`, () => {
    const prefix = 'https://fcm.googleapis.com/fcm/send/'
    const longest = prefix + 'a'.repeat(PUSH_ENDPOINT_MAX - prefix.length)

    expect(parsePushRegistration(registration(longest))?.endpoint).toBe(longest)
    expect(parsePushRegistration(registration(`${longest}a`))).toBeNull()
  })

  it.each([
    ['no keys', null],
    ['a key short by one character', { p256dh: P256DH.slice(1), auth: AUTH }],
    ['a key long by one character', { p256dh: `${P256DH}A`, auth: AUTH }],
    ['a compressed public key', { p256dh: `A${P256DH.slice(1)}`, auth: AUTH }],
    ['padding', { p256dh: P256DH, auth: `${AUTH}==` }],
    ['plain base64', { p256dh: P256DH.replace('_', '/'), auth: AUTH }],
    ['a short secret', { p256dh: P256DH, auth: AUTH.slice(1) }],
    ['a secret that is no text', { p256dh: P256DH, auth: 7 }],
  ])('refuses %s', (_, keys) => {
    expect(parsePushRegistration(registration(FCM, keys))).toBeNull()
  })

  it.each([null, undefined, 'x', [], {}])('refuses the body %j', (body) => {
    expect(parsePushRegistration(body)).toBeNull()
  })
})

describe('parsePushEndpoint', () => {
  it('takes the address of a registration', () => {
    expect(parsePushEndpoint({ endpoint: FCM })).toBe(FCM)
  })

  it.each([{}, { endpoint: 'https://example.com/x' }, { endpoint: 1 }, null])('refuses %j', (body) => {
    expect(parsePushEndpoint(body)).toBeNull()
  })
})
