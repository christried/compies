import { describe, expect, it } from 'vitest'
import { createInviteToken, createSlug } from '../../server/domain/slug'
import { eventPathSegment, eventRequestPath, inviteRequestPath, parseEventPath } from '../../shared/links'

describe('createSlug', () => {
  it('kebab-cases the name and appends the suffix', () => {
    expect(createSlug('Freitags-Zocken', 'k7q2')).toBe('freitags-zocken-k7q2')
    expect(createSlug('  Mario Kart   Abend ', 'a1b2')).toBe('mario-kart-abend-a1b2')
  })

  it('spells umlauts and ß out, and drops other accents', () => {
    expect(createSlug('Ärger um Straße', 'x9y8')).toBe('aerger-um-strasse-x9y8')
    expect(createSlug('Café Zocken', 'x9y8')).toBe('cafe-zocken-x9y8')
  })

  it('falls back to "event" when the name has no ASCII letters or digits', () => {
    expect(createSlug('🎮🎮', 'k7q2')).toBe('event-k7q2')
  })

  it('appends four lowercase letters or digits by default', () => {
    expect(createSlug('Abend')).toMatch(/^abend-[a-z0-9]{4}$/)
  })
})

describe('createInviteToken', () => {
  it('is 12 base62 characters', () => {
    expect(createInviteToken()).toMatch(/^[A-Za-z0-9]{12}$/)
  })

  it('draws a different token each time', () => {
    expect(createInviteToken()).not.toBe(createInviteToken())
  })
})

describe('parseEventPath', () => {
  it('reads an Event link as the whole segment', () => {
    expect(parseEventPath('freitags-zocken-k7q2')).toEqual({ kind: 'event', slug: 'freitags-zocken-k7q2' })
  })

  it('splits an Invite link on its last dash', () => {
    expect(parseEventPath('freitags-zocken-k7q2-AbCdEf123456')).toEqual({
      kind: 'invite', slug: 'freitags-zocken-k7q2', token: 'AbCdEf123456',
    })
  })

  it('rejects segments that are neither an Event link nor an Invite link', () => {
    for (const segment of ['', 'Freitags-k7q2', 'a--b-k7q2', 'abc-', '-k7q2', 'abc-AbCdEf12345']) {
      expect(parseEventPath(segment)).toBeNull()
    }
  })

  // The route gives the segment decoded (#1168): what an address smuggles in as %2F, %3F or %2E%2E arrives as the character itself.
  it('rejects a segment that would lead a request elsewhere', () => {
    for (const segment of ['.', '..', '../me', 'abend-k7q2/../../me', 'abend-k7q2/room', 'abend-k7q2?x=1', 'abend-k7q2#x', 'abend-k7q2\\..', 'abend-k7q2%2Froom', 'abend k7q2', 'abend-k7q2\n', '../abend-k7q2-AbCdEf123456', 'abend-k7q2/x-AbCdEf123456', 'abend-k7q2-AbCdEf123456\n']) {
      expect(parseEventPath(segment), segment).toBeNull()
    }
  })
})

describe('eventRequestPath', () => {
  it('is the Event itself, or one of its paths', () => {
    expect(eventRequestPath('abend-k7q2')).toBe('/api/e/abend-k7q2')
    expect(eventRequestPath('abend-k7q2', 'slots/12/vote')).toBe('/api/e/abend-k7q2/slots/12/vote')
  })

  it('encodes the slug, so it stays one segment of the address', () => {
    expect(eventRequestPath('../me', 'room')).toBe('/api/e/..%2Fme/room')
    expect(eventRequestPath('a?b#c%d')).toBe('/api/e/a%3Fb%23c%25d')
    expect(new URL(eventRequestPath('x/../../me', 'room'), 'https://compies.test').pathname).toBe('/api/e/x%2F..%2F..%2Fme/room')
  })
})

describe('inviteRequestPath', () => {
  it('encodes what the Invite link carries', () => {
    expect(inviteRequestPath('abend-k7q2-AbCdEf123456')).toBe('/api/invite/abend-k7q2-AbCdEf123456')
    expect(inviteRequestPath('../me')).toBe('/api/invite/..%2Fme')
  })
})

describe('eventPathSegment', () => {
  it('returns what follows /e/', () => {
    expect(eventPathSegment('/e/abc-k7q2')).toBe('abc-k7q2')
  })

  it('returns null for any other path', () => {
    expect(eventPathSegment('/archiv')).toBeNull()
  })

  it('returns an empty segment for a bare /e/', () => {
    expect(eventPathSegment('/e/')).toBe('')
  })
})
