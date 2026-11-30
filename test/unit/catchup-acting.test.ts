import { describe, expect, it } from 'vitest'
import { banActing, catchupBarDue, pickActing } from '~/utils/rounds/catchup-acting'
import type { BanView, PickView, VetoView } from '~~/shared/stage'

// Whether the viewer's Party acts in a catch-up turn now (24-aufholjagd § LoserBanPanel, § LoserPickPanel): the panel then offers its hold, and on a
// phone the action bar holds it, so the stage leaves room for the bar under its last block (§ EventPage).

type Party = BanView['parties'][number]
const open = (team: number): Party => ({ team, state: 'open', game: null })
const banned = (team: number): Party => ({ team, state: 'banned', game: { id: 'g1', name: 'Halo' } })
const bans = (parties: Party[], own: BanView['own']): BanView => ({ forRound: 4, closed: null, parties, own })

const picks = (fields: Partial<PickView> = {}): PickView => ({ forRound: 4, number: 4, closed: null, trailing: [3], picker: 3, vetoed: 0, own: null, ...fields })
const window = (team: number | null): VetoView => ({
  left: [1, 1, 1],
  own: null,
  revealed: null,
  draw: { drawId: 'd4', kind: 'pick', team, stopAt: '2090-10-30T20:10:00.000Z', vetoEndsAt: '2090-10-30T20:11:00.000Z', game: null },
} as unknown as VetoView)

describe('banActing', () => {
  it('is true for a Player whose Party trails, may ban now and has not decided', () => {
    expect(banActing(bans([open(3)], { team: 3, rejection: null }))).toBe(true)
  })

  it('is false once the Party decided, for another Party, on the Stands and without a turn', () => {
    expect(banActing(bans([banned(3)], { team: 3, rejection: 'ban_already_made' }))).toBe(false)
    expect(banActing(bans([open(3)], { team: 2, rejection: 'not_trailing' }))).toBe(false)
    expect(banActing(bans([open(3)], null))).toBe(false)
    expect(banActing(bans([], { team: 3, rejection: null }))).toBe(false)
    expect(banActing(null)).toBe(false)
  })
})

describe('pickActing', () => {
  it('is true for a Player of the Party that picks while it picks', () => {
    expect(pickActing(picks({ own: { team: 3, rejection: null } }), null)).toBe(true)
  })

  it('is false while the pick’s Veto window runs, for another Party, on the Stands, while the wheel decides and without a turn', () => {
    expect(pickActing(picks({ closed: 'round_being_drawn', own: { team: 3, rejection: 'round_being_drawn' } }), window(3))).toBe(false)
    expect(pickActing(picks({ own: { team: 2, rejection: 'not_picking' } }), null)).toBe(false)
    expect(pickActing(picks(), null)).toBe(false)
    expect(pickActing(picks({ picker: null, trailing: [], own: { team: 3, rejection: 'wheel_decides' } }), null)).toBe(false)
    expect(pickActing(null, null)).toBe(false)
  })
})

describe('catchupBarDue', () => {
  const wheel = { slices: [{ id: 'g1', name: 'Halo' }] }

  it('is due while the viewer bans on a wheel with slices, or picks', () => {
    expect(catchupBarDue({ bans: bans([open(3)], { team: 3, rejection: null }), picks: null, vetoes: null, wheel })).toBe(true)
    expect(catchupBarDue({ bans: null, picks: picks({ own: { team: 3, rejection: null } }), vetoes: null, wheel })).toBe(true)
  })

  it('is not due when the viewer only watches, nor for a ban on a wheel without slices (the panel is not there)', () => {
    expect(catchupBarDue({ bans: bans([open(3)], { team: 2, rejection: 'not_trailing' }), picks: null, vetoes: null, wheel })).toBe(false)
    expect(catchupBarDue({ bans: bans([open(3)], { team: 3, rejection: null }), picks: null, vetoes: null, wheel: null })).toBe(false)
    expect(catchupBarDue({ bans: null, picks: null, vetoes: null, wheel })).toBe(false)
  })
})
