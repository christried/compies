import { slidingWindow, windowWait, type RateLimitOptions } from '../domain/rate-limit'

// A rate limit kept in memory, per key. It lives in one server instance, so the limit is per
// instance; Better Auth's own limiter covers sign-in. The window rule is in server/domain/rate-limit.ts.

export interface RateLimiter {
  /** Records a hit for `key` and returns false when the key is over its limit. */
  take(key: string, now: Date): boolean
  /** How long `key`'s next hit waits at `now`, in ms; 0 when it may hit now. Records nothing. */
  wait(key: string, now: Date): number
  /** Takes back one hit that `take` recorded for `key` at `at` (#1144: only a Feedback that arrived counts); nothing when there is none. */
  giveBack(key: string, at: Date): void
  /** How many keys it holds. A key is forgotten once none of its hits is in the window (#1145: an IP address is held no longer than its hour). */
  readonly size: number
}

export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const hitsByKey = new Map<string, number[]>()

  /** Drops every key whose hits have all left the window at `now`. */
  function forget(now: Date) {
    const cutoff = now.getTime() - options.windowMs
    for (const [key, hits] of hitsByKey) {
      if (hits.every(time => time <= cutoff)) hitsByKey.delete(key)
    }
  }

  return {
    take(key, now) {
      forget(now)
      const { allowed, hits } = slidingWindow(hitsByKey.get(key) ?? [], now, options)
      hitsByKey.set(key, hits)
      return allowed
    },
    wait(key, now) {
      forget(now)
      return windowWait(hitsByKey.get(key) ?? [], now, options)
    },
    giveBack(key, at) {
      const hits = hitsByKey.get(key)
      const index = hits?.indexOf(at.getTime()) ?? -1
      if (index >= 0) hits!.splice(index, 1)
      if (hits?.length === 0) hitsByKey.delete(key)
    },
    get size() {
      return hitsByKey.size
    },
  }
}
