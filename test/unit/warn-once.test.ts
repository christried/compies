import { afterEach, describe, expect, it, vi } from 'vitest'
import { warnOnce } from '../../server/utils/warn-once'

// A warning said once per server instance (decision 1 of 0.34: a missing variable of push is said, not repeated on every request).

describe('warnOnce', () => {
  afterEach(() => vi.restoreAllMocks())

  it('logs its message on the first call only', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tell = warnOnce('The key is not set')

    tell()
    tell()

    expect(warn.mock.calls).toEqual([['The key is not set']])
  })
})
