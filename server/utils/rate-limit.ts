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
}

export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const hitsByKey = new Map<string, number[]>()

  return {
    take(key, now) {
      const { allowed, hits } = slidingWindow(hitsByKey.get(key) ?? [], now, options)
      hitsByKey.set(key, hits)
      return allowed
    },
    wait(key, now) {
      return windowWait(hitsByKey.get(key) ?? [], now, options)
    },
    giveBack(key, at) {
      const hits = hitsByKey.get(key)
      const index = hits?.indexOf(at.getTime()) ?? -1
      if (index >= 0) hits!.splice(index, 1)
    },
  }
}
