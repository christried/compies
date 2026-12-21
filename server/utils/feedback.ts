import { getRequestHeader, getRequestIP, type H3Event } from 'h3'
import type { FeedbackRequest } from '../../shared/feedback'
import { apiError } from './errors'
import { createRateLimiter, type RateLimiter } from './rate-limit'
import { getUser } from './user'

// The server side of Feedback (#1144, spec #1143 § COMPIES' Feedback route): the sender's limit and the call to christried-feedback with
// COMPIES' Caller's key (FEEDBACK_KEY), which never reaches a browser (christried-feedback docs/integrating.md, its ADR 0001).

/** The body of the service's `POST /v1/feedback`: the checked request and COMPIES' version, nothing else about the sender. */
export type FeedbackBody = FeedbackRequest & { appVersion: string }

/** christried-feedback's address and COMPIES' Caller's key for it. */
interface FeedbackService {
  url: string
  key: string
}

/** The service's address and COMPIES' key for it, or null while either is missing: then nothing is sent (locally, and before the key exists). */
export function feedbackService(): FeedbackService | null {
  const url = process.env.FEEDBACK_URL
  const key = process.env.FEEDBACK_KEY
  return url && key ? { url, key } : null
}

/** The service answers within 10 s; COMPIES waits 12 s, and a call that has not answered by then did not arrive. */
const FEEDBACK_TIMEOUT_MS = 12_000

/**
 * Hands the Feedback to christried-feedback: one call, no retry. True only when it arrived, the service's 200; any other answer, a timeout or a
 * network error is false. The log names only the status and the field the service refused, never the text, the Reply address or the page.
 * The timeout runs on `setTimeout`, so a test moves it with a fake clock.
 */
export async function forwardFeedback(service: FeedbackService, body: FeedbackBody): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new DOMException('christried-feedback did not answer in time', 'TimeoutError')), FEEDBACK_TIMEOUT_MS)
  try {
    const response = await fetch(`${service.url.replace(/\/+$/, '')}/v1/feedback`, {
      method: 'POST',
      headers: { 'authorization': `Bearer ${service.key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (response.status === 200) return true
    const answer: unknown = await response.json().catch(() => null)
    const field = answer && typeof answer === 'object' && 'field' in answer && typeof answer.field === 'string' ? answer.field : null
    console.error('christried-feedback did not take the Feedback', { status: response.status, field })
    return false
  }
  catch (error) {
    console.error('The Feedback did not reach christried-feedback', { error: error instanceof Error ? error.name : 'unknown' })
    return false
  }
  finally {
    clearTimeout(timer)
  }
}

/**
 * Whether the request comes from a page of COMPIES itself (#1145, spec #1143 § COMPIES' Feedback route): its `Origin` is COMPIES' own, the origin of
 * BETTER_AUTH_URL, which Better Auth trusts for the same reason. A missing or foreign one is refused. It stops other sites' forms, not scripts.
 */
export function fromOwnOrigin(event: H3Event): boolean {
  const origin = getRequestHeader(event, 'origin')
  const own = process.env.BETTER_AUTH_URL
  if (!origin || !own) return false
  try {
    return new URL(own).origin === origin
  }
  catch {
    return false
  }
}

const HOUR_MS = 60 * 60_000

// The limits (spec #1143 § Limits), in memory per server instance like the app's other limiters. Signed in: 5 an hour per User. Signed out: 3 an
// hour per IP address and 20 an hour for all signed-out senders together. A signed-in User never takes from the signed-out counts.
const userLimiter = createRateLimiter({ limit: 5, windowMs: HOUR_MS })
const addressLimiter = createRateLimiter({ limit: 3, windowMs: HOUR_MS })
const signedOutLimiter = createRateLimiter({ limit: 20, windowMs: HOUR_MS })

/** The one key of the shared count of everyone signed out. */
const ALL_SIGNED_OUT = 'signed-out'

/**
 * The client's IP address as Vercel passes it: Vercel sets `x-forwarded-for` to the client's address itself, so a client can't choose it there
 * (vercel.com/docs/headers/request-headers). Only the key of the limiter in memory, which forgets it once its hour is over: never logged, stored
 * or sent on. A request without one (locally) counts as one address of its own.
 */
function clientAddress(event: H3Event): string {
  return getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
}

/**
 * Counts this Feedback against its sender's limits at `now`, or refuses it: 429 with the seconds until the next may go in `data.retryAfter`, and
 * nothing counted. Answers the give-back, which a Feedback that did not arrive calls, so that only what arrived counts (trying again during an
 * outage never runs into the limit). Signed in: the User's own count. Signed out: the IP address's count and the shared one, both taken, and refused
 * when either is used up.
 */
export async function countFeedback(event: H3Event, now: Date): Promise<() => void> {
  const user = await getUser(event)
  const counts: [RateLimiter, string][] = user
    ? [[userLimiter, user.id]]
    : [[addressLimiter, clientAddress(event)], [signedOutLimiter, ALL_SIGNED_OUT]]
  const wait = Math.max(...counts.map(([limiter, key]) => limiter.wait(key, now)))
  if (wait > 0) throw apiError('rate_limited', { retryAfter: Math.ceil(wait / 1000) })
  for (const [limiter, key] of counts) limiter.take(key, now)
  return () => {
    for (const [limiter, key] of counts) limiter.giveBack(key, now)
  }
}
