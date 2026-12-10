import { routePartykitRequest } from 'partyserver'
import { REMINDER_TIMER_PATH, reminderWakeOf } from '../../shared/realtime'
import { ROOM_CALL_SIGNATURE_HEADER, ROOM_CALL_TIMESTAMP_HEADER, verifyRoomCall, verifyRoomToken } from '../../shared/room-auth'
import { ROOM_HOST_HEADER, ROOM_USER_HEADER } from './room'
import { reminderTimerOf } from './reminder-timer'

export { EventRoom } from './room'
export { ReminderTimer } from './reminder-timer'

// The only way into a room (ADR 0012): the Durable Object has no route of its own, so everything a room trusts has
// passed these two checks. A socket needs an allowed Origin and a room token for this very Event; a publish needs a
// fresh signature from Nuxt. Both accept the previous key of a rotating secret. The timer of the reminders is reached
// the same way: only Nuxt's signed wake and the Worker's daily tick get to it.

const keys = (current: string | undefined, previous: string | undefined) => [current, previous].filter((key): key is string => !!key)

const refuse = (status: number) => new Response(status === 401 ? 'Unauthorized' : 'Forbidden', { status })

async function checkSocket(request: Request, room: string, env: Cloudflare.Env): Promise<Request | Response> {
  // Browsers apply no CORS to a WebSocket handshake, so the Origin allowlist is what keeps other sites out.
  const allowed = env.ALLOWED_ORIGINS.split(',').map(origin => origin.trim()).filter(Boolean)
  const origin = request.headers.get('origin')
  if (!origin || !allowed.includes(origin)) return refuse(403)

  const token = new URL(request.url).searchParams.get('token')
  if (!token) return refuse(401)
  const verified = await verifyRoomToken(token, {
    secrets: keys(env.ROOM_TOKEN_SECRET, env.ROOM_TOKEN_SECRET_PREVIOUS),
    now: Date.now(),
    eventId: room,
  })
  if (!verified.ok) return refuse(401)

  // `set` replaces whatever the client sent under these names; the room reads them as the token's claims.
  const checked = new Request(request)
  checked.headers.set(ROOM_USER_HEADER, verified.claims.sub)
  checked.headers.set(ROOM_HOST_HEADER, String(verified.claims.host))
  return checked
}

/** Whether `body` carries a fresh signature of Nuxt's internal secret, as every call of Nuxt to the Worker does. */
async function signedByNuxt(request: Request, body: string, env: Cloudflare.Env): Promise<boolean> {
  return await verifyRoomCall({
    body,
    timestamp: request.headers.get(ROOM_CALL_TIMESTAMP_HEADER),
    signature: request.headers.get(ROOM_CALL_SIGNATURE_HEADER),
    secrets: keys(env.ROOM_INTERNAL_SECRET, env.ROOM_INTERNAL_SECRET_PREVIOUS),
    now: Date.now(),
  })
}

async function checkPublish(request: Request, env: Cloudflare.Env): Promise<Response | void> {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  if (!await signedByNuxt(request, await request.clone().text(), env)) return refuse(401)
}

/** Nuxt's signed wake after a write that set a Date: the timer rings at the instant it names at the latest. */
async function wakeTimer(request: Request, env: Cloudflare.Env): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const body = await request.text()
  if (!await signedByNuxt(request, body, env)) return refuse(401)
  let wake
  try {
    wake = reminderWakeOf(JSON.parse(body))
  }
  catch {
    wake = null
  }
  if (!wake) return new Response('Bad request', { status: 400 })
  await reminderTimerOf(env).wake(wake.at)
  return new Response(null, { status: 204 })
}

export default {
  /**
   * The hourly tick (#1088, ADR 0013, amendment of 2026-12-10): the timer rings when it has not for a day, which makes up a wake that got lost and starts
   * it within the hour after its first deploy. It is the only call to the app while no reminder is due, once a day.
   */
  async scheduled(_controller: ScheduledController, env: Cloudflare.Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(reminderTimerOf(env).tick())
  },

  async fetch(request: Request, env: Cloudflare.Env): Promise<Response> {
    if (new URL(request.url).pathname === REMINDER_TIMER_PATH) return await wakeTimer(request, env)
    const response = await routePartykitRequest(request, env, {
      // Rooms live in the EU jurisdiction (spec #153, ADR 0012). Local workerd cannot restrict one, so only the
      // deployed environments set JURISDICTION.
      jurisdiction: env.JURISDICTION,
      onBeforeConnect: (req, lobby) => checkSocket(req, lobby.name, env),
      onBeforeRequest: req => checkPublish(req, env),
    })
    return response ?? new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Cloudflare.Env>
