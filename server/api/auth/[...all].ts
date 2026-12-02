import { createError, defineEventHandler, getRequestURL, toWebRequest } from 'h3'
import { useAuth } from '../../utils/auth'

// Only the Better Auth endpoints the app uses. The rest stay closed: get-session would return the
// email (ADR 0008), update-user would let a User overwrite the provider's name and image,
// list-accounts carries the ids at a service, and unlink-account wants a session younger than a day
// („Trennen“ has its own route). `link-social` is „Verbinden“ on Profil (#1080); its callback is the
// sign-in's. `error` is where Better Auth sends OAuth state errors.
const ALLOWED = [/^\/sign-in\/social$/, /^\/link-social$/, /^\/callback\/(discord|twitch)$/, /^\/sign-out$/, /^\/error$/]

export default defineEventHandler((event) => {
  const path = getRequestURL(event).pathname.replace(/^\/api\/auth/, '')
  if (!ALLOWED.some(pattern => pattern.test(path))) throw createError({ statusCode: 404 })
  return useAuth(event).handler(toWebRequest(event))
})
