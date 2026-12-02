// This device's registration for Push messages (#672, spec #1085), as far as signing out needs it: the page knows the device's address, the server cannot tell
// which login session a registration belongs to. #1089's switch „Push“ on Profil turns it off the same way, and `usePushDevice` reads the subscription here.

/** The push subscription of this device, or null: no service worker (a browser without one, `pnpm dev`), no push, or none subscribed. */
export async function pushSubscriptionOfDevice(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null
  const registration = await navigator.serviceWorker.getRegistration()
  return await registration?.pushManager?.getSubscription() ?? null
}

/**
 * Deletes this device's registration (`DELETE /api/me/push`, while the session still lasts) and ends its subscription, so the browser gets nothing more for
 * this User (story 24). Each step's failure is swallowed: it never keeps a User from signing out, and an address the push service reports as gone is deleted
 * by the sender.
 */
export async function forgetPushDevice(): Promise<void> {
  const subscription = await pushSubscriptionOfDevice().catch(() => null)
  if (!subscription) return
  await $fetch('/api/me/push', { method: 'DELETE', body: { endpoint: subscription.endpoint } }).catch(() => {})
  await subscription.unsubscribe().catch(() => false)
}
