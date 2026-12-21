import { hitsInWindow, slidingWindow, windowWait, type RateLimitOptions } from '../domain/rate-limit'

// A rate limit kept in memory, per key. It lives in one server instance, so the limit is per
// instance; Better Auth's own limiter covers sign-in. The window rule is in server/domain/rate-limit.ts.

export interface RateLimiter {
  /** Records a hit for `key` and returns false when the key is over its limit. */
  take(key: string, now: Date): boolean
  /** How long `key`'s next hit waits at `now`, in ms; 0 when it may hit now. Records nothing. */
  wait(key: string, now: Date): number
  /** Takes back one hit that `take` recorded for `key` at `at` (#1144: only a Feedback that arrived counts); nothing when there is none. */
  giveBack(key: string, at: Date): void
  /** How many keys it holds. A key is forgotten once none of its hits is in the window, at the latest a tenth of the window later (#1145: an IP address is held about its hour). */
  readonly size: number
}

export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const hitsByKey = new Map<string, number[]>()
  // The keys nobody touches are swept at most once per tenth of the window, so a busy limiter (the Votes') does not walk every key on every hit,
  // and a key is gone at most a tenth of its window after its last hit left it, once any key is touched again.
  const sweepEveryMs = options.windowMs / 10
  let lastSweep = Number.NEGATIVE_INFINITY

  /** The key's hits still in the window at `now` (server/domain/rate-limit.ts), kept; the key is forgotten when none is left. */
  function current(key: string, now: Date): number[] {
    const hits = hitsInWindow(hitsByKey.get(key) ?? [], now, options.windowMs)
    if (hits.length > 0) hitsByKey.set(key, hits)
    else hitsByKey.delete(key)
    return hits
  }

  function sweep(now: Date) {
    const time = now.getTime()
    if (time >= lastSweep && time - lastSweep < sweepEveryMs) return
    lastSweep = time
    for (const key of hitsByKey.keys()) current(key, now)
  }

  return {
    take(key, now) {
      sweep(now)
      const { allowed, hits } = slidingWindow(current(key, now), now, options)
      if (hits.length > 0) hitsByKey.set(key, hits)
      return allowed
    },
    wait(key, now) {
      sweep(now)
      return windowWait(current(key, now), now, options)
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
