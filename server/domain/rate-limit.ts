// The sliding-window rule behind the vote limit (#1: about 30 votes per User per minute), and the Feedback's (#1144). Pure: the
// limiter in server/utils/rate-limit.ts keeps the hits and asks this rule, also which of them it still has to keep.

export interface RateLimitOptions {
  /** Hits allowed inside one window. */
  limit: number
  windowMs: number
}

/**
 * Whether one more hit at `now` is allowed, given the earlier hits (epoch ms), and the hits to keep:
 * the ones still inside the window, plus this one when it was allowed.
 */
export function slidingWindow(hits: number[], now: Date, { limit, windowMs }: RateLimitOptions): { allowed: boolean, hits: number[] } {
  const recent = hitsInWindow(hits, now, windowMs)
  if (recent.length >= limit) return { allowed: false, hits: recent }
  return { allowed: true, hits: [...recent, now.getTime()] }
}

/**
 * How long one more hit waits at `now`, in ms: 0 while the window holds fewer than `limit` hits, else until enough of the oldest have left it
 * (a hit at `t` leaves the window at `t + windowMs`).
 */
export function windowWait(hits: number[], now: Date, { limit, windowMs }: RateLimitOptions): number {
  const recent = hitsInWindow(hits, now, windowMs).sort((a, b) => a - b)
  if (recent.length < limit) return 0
  return recent[recent.length - limit]! + windowMs - now.getTime()
}

/** The hits still inside the window at `now`: a hit at `t` counts until `t + windowMs`. None left means the key may be forgotten. */
export function hitsInWindow(hits: number[], now: Date, windowMs: number): number[] {
  const cutoff = now.getTime() - windowMs
  return hits.filter(time => time > cutoff)
}
