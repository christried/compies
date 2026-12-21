import { describe, expect, it } from 'vitest'
import { createRateLimiter } from '../../server/utils/rate-limit'

const start = new Date('2026-10-22T10:00:00Z')

describe('createRateLimiter', () => {
  it('allows up to the limit within the window, then refuses', () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 })

    expect(limiter.take('user-a', start)).toBe(true)
    expect(limiter.take('user-a', start)).toBe(true)
    expect(limiter.take('user-a', start)).toBe(false)
  })

  it('allows again once the oldest hit has left the window', () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 })
    limiter.take('user-a', start)
    limiter.take('user-a', new Date(start.getTime() + 30_000))

    expect(limiter.take('user-a', new Date(start.getTime() + 59_000))).toBe(false)
    expect(limiter.take('user-a', new Date(start.getTime() + 60_000))).toBe(true)
  })

  it('says how long the key waits for its next hit: none under the limit, then until the oldest counted hit leaves the window', () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 })
    expect(limiter.wait('user-a', start)).toBe(0)
    limiter.take('user-a', start)
    limiter.take('user-a', new Date(start.getTime() + 20_000))

    expect(limiter.wait('user-a', new Date(start.getTime() + 25_000))).toBe(35_000)
    expect(limiter.wait('user-a', new Date(start.getTime() + 60_000))).toBe(0)
    expect(limiter.wait('user-b', new Date(start.getTime() + 25_000))).toBe(0)
  })

  it('takes nothing when it only says the wait', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 })
    limiter.wait('user-a', start)
    limiter.wait('user-a', start)

    expect(limiter.take('user-a', start)).toBe(true)
  })

  it('gives a hit back, so the key may hit again (#1144: a Feedback that did not arrive does not count)', () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 })
    const later = new Date(start.getTime() + 10_000)
    limiter.take('user-a', start)
    limiter.take('user-a', later)
    expect(limiter.wait('user-a', later)).toBe(50_000)

    limiter.giveBack('user-a', later)

    expect(limiter.wait('user-a', later)).toBe(0)
    expect(limiter.take('user-a', later)).toBe(true)
    expect(limiter.take('user-a', later)).toBe(false)
  })

  it('gives back one hit of that moment only, and nothing for a hit it never took', () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 })
    limiter.take('user-a', start)
    limiter.take('user-a', start)

    limiter.giveBack('user-a', new Date(start.getTime() + 1))
    limiter.giveBack('user-b', start)
    expect(limiter.take('user-a', start)).toBe(false)

    limiter.giveBack('user-a', start)
    expect(limiter.take('user-a', start)).toBe(true)
    expect(limiter.take('user-a', start)).toBe(false)
  })

  it('counts each key separately', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 })

    expect(limiter.take('user-a', start)).toBe(true)
    expect(limiter.take('user-b', start)).toBe(true)
    expect(limiter.take('user-a', start)).toBe(false)
  })
  // An IP address is a key (#1145, spec #1143 § Limits): held in memory only while it has a hit in the window.
  it('forgets a key once none of its hits is in the window, or its last hit is given back', () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 })
    limiter.take('198.51.100.1', start)
    limiter.take('198.51.100.2', new Date(start.getTime() + 30_000))
    expect(limiter.size).toBe(2)

    limiter.take('198.51.100.3', new Date(start.getTime() + 60_000))
    expect(limiter.size).toBe(2)

    limiter.giveBack('198.51.100.3', new Date(start.getTime() + 60_000))
    expect(limiter.size).toBe(1)
    limiter.wait('198.51.100.2', new Date(start.getTime() + 90_000))
    expect(limiter.size).toBe(0)
  })

  it('forgets a key nobody touches again within a tenth of its window after its last hit left it, while other keys are used', () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 })
    const at = (ms: number) => new Date(start.getTime() + ms)
    limiter.take('198.51.100.1', start)
    for (let ms = 1_000; ms < 60_000; ms += 1_000) limiter.wait('198.51.100.2', at(ms))
    expect(limiter.size).toBe(1)

    // Its hit left the window at 60 s; others keep hitting, and by 66 s it is gone.
    for (let ms = 60_000; ms <= 66_000; ms += 500) limiter.take('198.51.100.2', at(ms))

    expect(limiter.size).toBe(1)
    expect(limiter.take('198.51.100.1', at(66_000))).toBe(true)
  })
})
