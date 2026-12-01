import { describe, expect, it } from 'vitest'
import { parsePushAskEntry, pushAsk, pushState, vapidKeyBytes, type PushFacts } from '~/utils/common/push'

// What this device can do with Push messages (#1089, spec #1085 stories 1 to 9), and when the Event page asks. Pure: the facts the browser tells come in.

const COMPUTER: PushFacts = { hasKey: true, supported: true, permission: 'default', subscribed: false, platform: 'computer', installed: false }

describe('the device state of push', () => {
  it('is off on a browser that can push and has not been asked', () => {
    expect(pushState(COMPUTER)).toBe('off')
  })

  it('is on with an allowed subscription, and off when the subscription is gone', () => {
    expect(pushState({ ...COMPUTER, permission: 'granted', subscribed: true })).toBe('on')
    expect(pushState({ ...COMPUTER, permission: 'granted', subscribed: false })).toBe('off')
  })

  it('is blocked once the browser denied it', () => {
    expect(pushState({ ...COMPUTER, permission: 'denied' })).toBe('blocked')
  })

  it('is unavailable without the public key or without the browser parts', () => {
    expect(pushState({ ...COMPUTER, hasKey: false })).toBe('unavailable')
    expect(pushState({ ...COMPUTER, supported: false, permission: null })).toBe('unavailable')
  })

  it('needs the installed app on iPhone and iPad, and is the normal one there', () => {
    const tab: PushFacts = { ...COMPUTER, platform: 'ios', supported: false, permission: null }
    expect(pushState(tab)).toBe('iosBrowser')
    expect(pushState({ ...tab, installed: true, supported: true, permission: 'default' })).toBe('off')
    expect(pushState({ ...tab, hasKey: false })).toBe('unavailable')
  })
})

describe('the question on the Event page', () => {
  const asked = { state: 'off' as const, permission: 'default' as const, entry: 'none' as const, voted: true }

  it('asks after a Vote, on a browser that has not been asked', () => {
    expect(pushAsk(asked)).toBe('ask')
  })

  it('does not ask before a Vote', () => {
    expect(pushAsk({ ...asked, voted: false })).toBe('none')
  })

  it('never asks again after „Später“ or an answer', () => {
    expect(pushAsk({ ...asked, entry: 'later' })).toBe('none')
    expect(pushAsk({ ...asked, entry: 'answered' })).toBe('none')
  })

  it('does not ask where the browser was asked already, push is on, blocked or unavailable', () => {
    expect(pushAsk({ ...asked, permission: 'granted' })).toBe('none')
    expect(pushAsk({ ...asked, state: 'on', permission: 'granted' })).toBe('none')
    expect(pushAsk({ ...asked, state: 'blocked', permission: 'denied' })).toBe('none')
    expect(pushAsk({ ...asked, state: 'unavailable', permission: null })).toBe('none')
  })

  it('leads to the install guide on iPhone and iPad in the browser', () => {
    expect(pushAsk({ ...asked, state: 'iosBrowser', permission: null })).toBe('install')
    expect(pushAsk({ ...asked, state: 'iosBrowser', permission: null, entry: 'later' })).toBe('none')
  })
})

describe('the stored answer', () => {
  it('reads „later“ and „answered“, and anything else as none', () => {
    expect(parsePushAskEntry('later')).toBe('later')
    expect(parsePushAskEntry('answered')).toBe('answered')
    expect(parsePushAskEntry(null)).toBe('none')
    expect(parsePushAskEntry('yes')).toBe('none')
  })
})

describe('the public key', () => {
  it('turns unpadded base64url into its bytes', () => {
    // The URL-safe letters decode as + and / (62 and 63): „-_-_“ is the bits 111110 111111 111110 111111.
    expect([...vapidKeyBytes('AQID')]).toEqual([1, 2, 3])
    expect([...vapidKeyBytes('-_-_')]).toEqual([0xFB, 0xFF, 0xBF])
  })

  it('refuses a key that is not base64url', () => {
    expect(() => vapidKeyBytes('not a key')).toThrow()
  })
})
