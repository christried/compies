import type { H3Event } from 'h3'
import type { FeedbackRequest } from '../../shared/feedback'
import { apiError } from './errors'
import { createRateLimiter } from './rate-limit'
import { getUser, signInRequired } from './user'

// The server side of Feedback (#1144, spec #1143 § COMPIES' Feedback route): the sender's limit and the call to christried-feedback with
// COMPIES' Caller's key (FEEDBACK_KEY), which never reaches a browser (christried-feedback docs/integrating.md, its ADR 0001).

/** The body of the service's `POST /v1/feedback`: the checked request and COMPIES' version, nothing else about the sender. */
export type FeedbackBody = FeedbackRequest & { appVersion: string }

/** The service's address and COMPIES' key for it, or null while either is missing: then nothing is sent (locally, and before the key exists). */
export function feedbackService(): { url: string, key: string } | null {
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
export async function forwardFeedback(service: { url: string, key: string }, body: FeedbackBody): Promise<boolean> {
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

/** 5 Feedback an hour per User (spec #1143 § Limits), in memory per server instance like the app's other limiters. */
const userLimiter = createRateLimiter({ limit: 5, windowMs: 60 * 60_000 })

/**
 * Counts this Feedback against its sender's limit at `now`, or refuses it: 429 with the seconds until the next may go in `data.retryAfter`, and
 * nothing counted. Answers the give-back, which a Feedback that did not arrive calls, so that only what arrived counts (trying again during an
 * outage never runs into the limit). Signed in: the User's own count.
 */
export async function countFeedback(event: H3Event, now: Date): Promise<() => void> {
  const user = await getUser(event)
  // Signed out the route refuses for now; 0.36.2-2 (#1145) counts per IP address and for all signed-out senders together here.
  if (!user) throw signInRequired()
  const wait = userLimiter.wait(user.id, now)
  if (wait > 0) throw apiError('rate_limited', { retryAfter: Math.ceil(wait / 1000) })
  userLimiter.take(user.id, now)
  return () => userLimiter.giveBack(user.id, now)
}
