import { describe, expect, it } from 'vitest'
import { partiesOf, partyFace, type Parties } from '../../app/utils/board/party-face'
import type { Translate } from '../../app/utils/setup/settings-summary'
import type { MemberView } from '../../shared/event'

// The one place that decides how a Party is shown (#1057, spec #1053 § A Party's face).

const COLOURS: Record<string, string> = { 'team.colors.1': 'Rot', 'team.colors.2': 'Orange' }
const t: Translate = (key, named) => {
  if (key === 'team.defaultName') return `Team ${String(named?.color)}`
  if (key === 'common.deletedUser') return 'Gelöschtes Konto'
  return COLOURS[key] ?? key
}

const member = (overrides: Partial<MemberView> & Pick<MemberView, 'id' | 'name'>): MemberView => ({
  image: `https://example.com/${overrides.name}.png`, isHost: false, zone: 'stands', team: null, teamWord: null, ...overrides,
})

const kiki = member({ id: 'u-kiki', name: 'Kiki', zone: 'team', team: 1 })
const teams = [{ position: 1, name: 'Kuchen Gabel' }, { position: 2, name: null }]

describe('partyFace', () => {
  it('shows a team by its Team name, or by its Team colour\'s name while it has none', () => {
    const parties: Parties = { format: 'teams', teams, members: [kiki], viewerId: 'u-kiki' }
    expect(partyFace(1, parties, t)).toEqual({ kind: 'team', position: 1, name: 'Kuchen Gabel' })
    expect(partyFace(2, parties, t)).toEqual({ kind: 'team', position: 2, name: 'Team Orange' })
  })

  it('shows a free-for-all Party by its Player\'s Display name and Profile picture', () => {
    const parties: Parties = { format: 'ffa', teams: [{ position: 1, name: null }, { position: 2, name: null }], members: [kiki], viewerId: 'u-bo' }
    expect(partyFace(1, parties, t)).toEqual({ kind: 'player', position: 1, userId: 'u-kiki', name: 'Kiki', image: 'https://example.com/Kiki.png', deleted: false, own: false })
  })

  it('marks the viewer\'s own Party', () => {
    const parties: Parties = { format: 'ffa', teams: [], members: [kiki], viewerId: 'u-kiki' }
    expect(partyFace(1, parties, t)).toMatchObject({ kind: 'player', own: true })
  })

  it('shows a Deleted User as „Gelöschtes Konto“ with the neutral picture', () => {
    const gone = member({ id: 'u-gone', name: '', image: null, deleted: true, zone: 'team', team: 2 })
    const parties: Parties = { format: 'ffa', teams: [], members: [kiki, gone], viewerId: null }
    expect(partyFace(2, parties, t)).toEqual({ kind: 'player', position: 2, userId: 'u-gone', name: 'Gelöschtes Konto', image: null, deleted: true, own: false })
  })

  it('shows a free-for-all Party by its colour name while its Seat is free, never as a team', () => {
    const parties: Parties = { format: 'ffa', teams: [], members: [kiki], viewerId: null }
    expect(partyFace(2, parties, t)).toEqual({ kind: 'free', position: 2, name: 'Orange' })
  })

  it('takes no Member of the Stands for a Party\'s Player', () => {
    const watcher = member({ id: 'u-bo', name: 'Bo', zone: 'stands', team: null })
    expect(partyFace(1, { format: 'ffa', teams: [], members: [watcher], viewerId: null }, t)).toMatchObject({ kind: 'free' })
  })
})

describe('partiesOf', () => {
  it('reads the Format, the teams, the Members and the viewer off an Event read', () => {
    const view = { settings: { format: 'ffa' as const }, teams, members: [kiki], viewerId: 'u-kiki' }
    expect(partiesOf(view)).toEqual({ format: 'ffa', teams, members: [kiki], viewerId: 'u-kiki' })
  })

  it('is Teams for an Event that was never set up', () => {
    expect(partiesOf({ settings: null, teams: [], members: [], viewerId: 'u-kiki' }).format).toBe('teams')
  })
})
