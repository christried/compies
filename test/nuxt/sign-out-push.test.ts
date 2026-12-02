import { registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { kitty, signInAs } from './auth'

// Signing out deletes this device's registration for Push messages (#672, spec #1085 story 24): the page knows the device's address, the server does not
// know which login session a registration belongs to. A failure never keeps the User from signing out.

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/this-device'

/** The browser's service worker with a push subscription of this device, or none. */
function deviceWith(subscription: { endpoint: string, unsubscribe: () => Promise<boolean> } | null) {
  const serviceWorker = { getRegistration: vi.fn(async () => ({ pushManager: { getSubscription: vi.fn(async () => subscription) } })) }
  Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker, configurable: true })
}

function signOutEndpoint() {
  const signOut = vi.fn(() => ({ success: true }))
  registerEndpoint('/api/auth/sign-out', { method: 'POST', handler: signOut })
  return signOut
}

describe('signing out and this device\'s Push registration', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker')
  })

  it('deletes the registration of this device and ends its subscription before the session ends', async () => {
    signInAs(kitty)
    const calls: string[] = []
    const unsubscribe = vi.fn(async () => {
      calls.push('unsubscribe')
      return true
    })
    deviceWith({ endpoint: ENDPOINT, unsubscribe })
    registerEndpoint('/api/me/push', { method: 'DELETE', handler: async (event) => {
      calls.push(`delete ${(await readBody(event)).endpoint}`)
      return { registered: false }
    } })
    const signOut = vi.fn(() => {
      calls.push('sign-out')
      return { success: true }
    })
    registerEndpoint('/api/auth/sign-out', { method: 'POST', handler: signOut })

    await useSignOut()()

    expect(calls).toEqual([`delete ${ENDPOINT}`, 'unsubscribe', 'sign-out'])
    expect(useAuthUser().value).toBeNull()
  })

  it('signs out without a request when this device has no subscription', async () => {
    signInAs(kitty)
    deviceWith(null)
    const forget = vi.fn(() => ({ registered: false }))
    registerEndpoint('/api/me/push', { method: 'DELETE', handler: forget })
    const signOut = signOutEndpoint()

    await useSignOut()()

    expect(forget).not.toHaveBeenCalled()
    expect(signOut).toHaveBeenCalled()
  })

  it('signs out in a browser without a service worker', async () => {
    signInAs(kitty)
    const signOut = signOutEndpoint()

    await useSignOut()()

    expect(signOut).toHaveBeenCalled()
    expect(useAuthUser().value).toBeNull()
  })

  it('still ends the subscription and signs out when the deletion fails', async () => {
    signInAs(kitty)
    const unsubscribe = vi.fn(async () => true)
    deviceWith({ endpoint: ENDPOINT, unsubscribe })
    registerEndpoint('/api/me/push', { method: 'DELETE', handler: () => {
      throw createError({ statusCode: 500, statusMessage: 'boom' })
    } })
    const signOut = signOutEndpoint()

    await useSignOut()()

    expect(unsubscribe).toHaveBeenCalled()
    expect(signOut).toHaveBeenCalled()
    expect(useAuthUser().value).toBeNull()
  })
})
