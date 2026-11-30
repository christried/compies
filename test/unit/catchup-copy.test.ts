import { describe, expect, it } from 'vitest'
import { catchupForm, thinkingOf } from '../../app/utils/rounds/catchup-copy'
import type { MemberView } from '../../shared/event'

// The copy both catch-up panels share (review of 0.30, standards findings 1, 5 and 8): a Party's „überlegen“ line with its Players' shown names, and
// the free-for-all form of a key.

const t = (key: string, named?: Record<string, unknown>, plural?: number) => `${key}|${JSON.stringify(named ?? {})}|${plural ?? ''}`
const member = (id: string, name: string, team: number | null, deleted?: true): MemberView => ({ id, name, image: deleted ? null : `${name}.png`, isHost: false, zone: team === null ? 'stands' : 'team', team, teamWord: null, ...(deleted ? { deleted } : {}) })
const members = [member('a', 'Mats', 3), member('b', '', 3, true), member('c', 'Bo', 2), member('d', 'Ole', null)]

describe('thinkingOf', () => {
  it('names the Players of a team by their shown names, a Deleted User as „Gelöschtes Konto“', () => {
    const { players, line } = thinkingOf(3, members, { ffa: false, partyName: 'Wilde Gurken' }, t)

    expect(players).toEqual([{ id: 'a', name: 'Mats', image: 'Mats.png' }, { id: 'b', name: 'common.deletedUser|{}|', image: null }])
    expect(line).toBe('catchup.thinking|{"names":"Mats und common.deletedUser|{}|"}|2')
  })

  it('names the Party itself in free-for-all, and for a team without Players', () => {
    expect(thinkingOf(3, members, { ffa: true, partyName: 'Pia' }, t)).toEqual({ players: [], line: 'catchup.thinking|{"names":"Pia"}|1' })
    expect(thinkingOf(1, members, { ffa: false, partyName: 'Nacht Eulen' }, t)).toEqual({ players: [], line: 'catchup.thinking|{"names":"Nacht Eulen"}|1' })
  })
})

describe('catchupForm', () => {
  it('is the free-for-all form of a key in free-for-all, else the key', () => {
    expect(catchupForm('catchup.ban.weTitle', true)).toBe('catchup.ban.weTitleFfa')
    expect(catchupForm('catchup.ban.weTitle', false)).toBe('catchup.ban.weTitle')
  })
})
