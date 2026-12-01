// Push messages in the service worker (#672, spec #1085, GLOSSARY: Push message). The generated service worker imports this file (nuxt.config.ts
// `pwa.workbox.importScripts`); its caching stays as it is. Plain JavaScript: no linter, type check or knip sees it, test/unit/sw-push.test.ts does.
//
// A message's payload is JSON from the server's sender (#1087): { title, body?, url, tag?, icon? }. `url` is the path of the Event's page on this origin, `tag`
// lets a newer message of the same Session replace an older one, `icon` a path on this origin (the build's icon directory). Anything else falls back to the
// app's name and Home: the browser wants a visible message for every push (userVisibleOnly).

const FALLBACK_TITLE = 'Compies'
const DEFAULT_ICON = '/icons/icon-192.png'

/** The path of an address on this origin (path, query and hash), or null for any other address. */
function pathOnOrigin(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value, self.location.origin)
    return url.origin === self.location.origin ? url.pathname + url.search + url.hash : null
  }
  catch {
    return null
  }
}

function payloadOf(data) {
  try {
    const payload = data ? data.json() : null
    return payload && typeof payload === 'object' ? payload : {}
  }
  catch {
    return {}
  }
}

function notificationOf(data) {
  const payload = payloadOf(data)
  if (typeof payload.title !== 'string' || payload.title === '') return { title: FALLBACK_TITLE, options: { icon: DEFAULT_ICON, data: { url: '/' } } }
  const options = {}
  if (typeof payload.body === 'string') options.body = payload.body
  if (typeof payload.tag === 'string') options.tag = payload.tag
  options.icon = pathOnOrigin(payload.icon) || DEFAULT_ICON
  options.data = { url: pathOnOrigin(payload.url) || '/' }
  return { title: payload.title, options }
}

self.addEventListener('push', (event) => {
  const { title, options } = notificationOf(event.data)
  event.waitUntil(self.registration.showNotification(title, options))
})

// A tap focuses a window that shows the Event's page, or opens the page (in the installed app where there is one); other windows of the app stay as they are.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(pathOnOrigin(event.notification.data && event.notification.data.url) || '/', self.location.origin)
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const open = windows.find(client => new URL(client.url).pathname === target.pathname)
    if (open) return open.focus()
    return self.clients.openWindow(target.href)
  })())
})
