import { computed, onMounted, ref } from 'vue'
import { readDevice } from '~/utils/common/platform'
import { pushState, vapidKeyBytes, type PushFacts, type PushState } from '~/utils/common/push'
import { forgetPushDevice, pushSubscriptionOfDevice } from '~/utils/common/push-device'
import type { PushDeviceState } from '~~/shared/push'

// How long turning push on waits for the service worker: none comes in `pnpm dev` or before the first one is installed, and `ready` would wait for ever.
const WORKER_WAIT_MS = 10_000

function whenWorkerReady(): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('no service worker')), WORKER_WAIT_MS)),
  ])
}

/**
 * What the browser tells about push on this device. A device that is on is registered again (the same address replaces its row): the server may have lost
 * it (another User registered this browser, the push service reported it gone, the account was deleted), and the state says „on“ only for a device the
 * server knows. When that fails, the device counts as not subscribed, and turning it on registers it again.
 */
async function readFacts(hasKey: boolean): Promise<PushFacts> {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  const permission = 'Notification' in window ? Notification.permission : null
  const subscription = supported ? await pushSubscriptionOfDevice().catch(() => null) : null
  const facts: PushFacts = { hasKey, supported, permission, subscribed: subscription !== null, ...readDevice() }
  if (subscription && pushState(facts) === 'on') {
    facts.subscribed = await $fetch<PushDeviceState>('/api/me/push', { method: 'POST', body: subscription.toJSON() }).then(() => true, () => false)
  }
  return facts
}

/**
 * This device's Push messages (#1089, spec #1085 stories 1 to 9): its state (`pushState`; null until the page is mounted, so the server render and the first
 * client render agree), turning it on (the browser's dialog when it has not been asked, then the subscription and `POST /api/me/push`) and off (`forgetPushDevice`,
 * which deletes the registration); reading the state registers a device that is on again (`readFacts`). Shared by the Event page's question and the Profil row „Push“; a device belongs to the browser, not to the User (GLOSSARY:
 * Push message).
 */
export function usePushDevice() {
  const key = useRuntimeConfig().public.vapidPublicKey
  const facts = ref<PushFacts | null>(null)
  const state = computed<PushState | null>(() => (facts.value ? pushState(facts.value) : null))
  const permission = computed(() => facts.value?.permission ?? null)

  onMounted(async () => {
    facts.value = await readFacts(Boolean(key))
  })

  function update(change: Partial<PushFacts>) {
    if (facts.value) facts.value = { ...facts.value, ...change }
  }

  /**
   * Turns push on and answers the state it ends in: `on`, `blocked` (the browser's dialog was denied) or `off` (it was closed without an answer). A
   * subscription the server did not take is ended again, so the state never says „on“ for a device the server does not know. Throws when it fails.
   */
  async function turnOn(): Promise<PushState> {
    let asked = Notification.permission
    if (asked === 'default') asked = await Notification.requestPermission()
    update({ permission: asked })
    if (asked !== 'granted') return state.value!
    const registration = await whenWorkerReady()
    const subscription = await registration.pushManager.getSubscription()
      ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes(key) })
    try {
      await $fetch<PushDeviceState>('/api/me/push', { method: 'POST', body: subscription.toJSON() })
    }
    catch (failure) {
      await subscription.unsubscribe().catch(() => false)
      throw failure
    }
    update({ subscribed: true })
    return state.value!
  }

  /** Turns push off: the registration is deleted and the subscription ended (story 23). */
  async function turnOff() {
    await forgetPushDevice()
    update({ subscribed: false })
  }

  return { state, permission, turnOn, turnOff }
}
