import { describe, expect, it } from 'vitest'
import type { Phase } from '../../shared/event'
import { changedKeys, checkSettingsChange, defaultSettings, floorsAt, lockedWhenRunning, mergeSettings, parseSettings, poolNeed, settingsFromRow, type EventSettings } from '../../shared/settings'

// The Pairing plan among an Event's settings (#693, ADR 0022): it sits beside the Format, brings its own Game count and Points table, and refuses what a
// bracket has no use for. An Event without a plan parses, merges and reads as it did.

const TREE = { kind: 'bracket', thirdPlace: false } as const
/** What the setup sends for a bracket of six teams of two: no Game count and no Points table of the Host's. */
const BRACKET = { format: 'teams', teamCount: 6, teamSize: 2, selectionMode: 'admin_pick', pairingPlan: TREE }

function parsed(input: unknown): EventSettings {
  const result = parseSettings(input)
  if (!result.ok) throw new Error(`refused: ${result.error}`)
  return result.settings
}
const errorOf = (input: unknown) => {
  const result = parseSettings(input)
  return result.ok ? null : result.error
}

describe('parseSettings with a Pairing plan', () => {
  it('gives a bracket its Game count and one point per win', () => {
    expect(parsed(BRACKET)).toMatchObject({ pairingPlan: TREE, gameCount: 5, pointsTable: { preset: 'custom', values: [1, 0, 0, 0, 0, 0] } })
    expect(parsed({ ...BRACKET, pairingPlan: { kind: 'bracket', thirdPlace: true } })).toMatchObject({ gameCount: 6 })
  })

  it('plays a match for third place only when asked', () => {
    expect(parsed({ ...BRACKET, pairingPlan: { kind: 'bracket' } }).pairingPlan).toEqual(TREE)
  })

  it('goes with free-for-all too', () => {
    expect(parsed({ ...BRACKET, format: 'ffa', teamSize: 1 })).toMatchObject({ format: 'ffa', pairingPlan: TREE, gameCount: 5 })
  })

  it('refuses a Game count or a Points table that is not the bracket\'s', () => {
    expect(errorOf({ ...BRACKET, gameCount: 5, pointsTable: { preset: 'custom', values: [1, 0, 0, 0, 0, 0] } })).toBeNull()
    expect(errorOf({ ...BRACKET, gameCount: 10 })).toBe('invalid_settings')
    expect(errorOf({ ...BRACKET, pointsTable: { preset: 'linear', values: [5, 4, 3, 2, 1, 0] } })).toBe('invalid_settings')
  })

  it('needs three Parties, and four for a match for third place', () => {
    expect(errorOf({ ...BRACKET, teamCount: 2 })).toBe('bracket_too_small')
    expect(errorOf({ ...BRACKET, teamCount: 3 })).toBeNull()
    expect(errorOf({ ...BRACKET, teamCount: 3, pairingPlan: { kind: 'bracket', thirdPlace: true } })).toBe('invalid_settings')
    expect(errorOf({ ...BRACKET, teamCount: 9, teamSize: 1 })).toBe('team_count_range')
  })

  it('has no use for the rules about a Trailing Party', () => {
    expect(errorOf({ ...BRACKET, selectionMode: 'losers_pick' })).toBe('nobody_trails')
    expect(errorOf({ ...BRACKET, selectionMode: 'lucky_wheel', loserAdvantage: true })).toBe('nobody_trails')
    expect(['lucky_wheel', 'admin_pick', 'pick_ban'].map(selectionMode => errorOf({ ...BRACKET, selectionMode }))).toEqual([null, null, null])
    expect(errorOf({ ...BRACKET, selectionMode: 'lucky_wheel', hiddenWheel: true })).toBeNull()
  })

  it('refuses what is no plan', () => {
    expect(errorOf({ ...BRACKET, pairingPlan: { kind: 'swiss' } })).toBe('invalid_settings')
    expect(errorOf({ ...BRACKET, pairingPlan: 'bracket' })).toBe('invalid_settings')
    expect(errorOf({ ...BRACKET, pairingPlan: { kind: 'bracket', thirdPlace: 'yes' } })).toBe('invalid_settings')
  })

  it('leaves an Event without a plan as it was: its own Game count and Points table are required', () => {
    const plain = { ...BRACKET, gameCount: 10, pointsTable: { preset: 'linear', values: [5, 4, 3, 2, 1, 0] } }
    for (const pairingPlan of [undefined, null]) {
      expect(parsed({ ...plain, pairingPlan })).toMatchObject({ pairingPlan: null, gameCount: 10, pointsTable: { preset: 'linear' } })
      expect(errorOf({ ...BRACKET, pairingPlan })).toBe('invalid_settings')
    }
    expect(defaultSettings().pairingPlan).toBeNull()
  })
})

describe('parseSettings with a League (#694)', () => {
  const league = (points?: unknown) => ({ ...BRACKET, pairingPlan: { kind: 'league', ...(points !== undefined && { points }) } })

  it('gives it a Round per Pairing, 3 / 1 / 0 when the Host names no points, and a Points table a reader that knows no League can use', () => {
    expect(parsed(league())).toMatchObject({ pairingPlan: { kind: 'league', points: { win: 3, level: 1, lost: 0 } }, gameCount: 15, pointsTable: { preset: 'custom', values: [3, 0, 0, 0, 0, 0] } })
    expect(parsed(league({ win: 5, level: 3, lost: 2 }))).toMatchObject({ pairingPlan: { kind: 'league', points: { win: 5, level: 3, lost: 2 } }, pointsTable: { values: [5, 2, 0, 0, 0, 0] } })
    expect(parsed({ ...league(), format: 'ffa', teamCount: 8, teamSize: 1 })).toMatchObject({ gameCount: 28 })
  })

  it('refuses a Game count or a Points table that is not the League\'s', () => {
    expect(errorOf({ ...league(), gameCount: 15 })).toBeNull()
    expect(errorOf({ ...league(), gameCount: 14 })).toBe('invalid_settings')
    expect(errorOf({ ...league(), pointsTable: { preset: 'linear', values: [5, 4, 3, 2, 1, 0] } })).toBe('invalid_settings')
  })

  it('wants a win to bring more than a level game, a level game no less than a lost one, and 0 to 99 each', () => {
    for (const points of [{ win: 1, level: 0, lost: 0 }, { win: 99, level: 98, lost: 98 }]) expect(errorOf(league(points))).toBeNull()
    for (const points of [{ win: 1, level: 1, lost: 0 }, { win: 3, level: 0, lost: 1 }, { win: 3, level: 1, lost: -1 }, { win: 100, level: 1, lost: 0 }]) expect(errorOf(league(points))).toBe('league_points')
    for (const points of [null, [3, 1, 0], { win: 3, level: 1 }, { win: 3, level: 1.5, lost: 0 }, { win: '3', level: 1, lost: 0 }]) expect(errorOf(league(points))).toBe('invalid_settings')
  })

  it('needs three Parties', () => {
    expect(errorOf({ ...league(), teamCount: 2 })).toBe('league_too_small')
    expect(errorOf({ ...league(), teamCount: 3 })).toBeNull()
  })

  it('goes with every Selection mode, Loser\'s Pick and Loser\'s Advantage too', () => {
    expect(['lucky_wheel', 'admin_pick', 'pick_ban', 'losers_pick'].map(selectionMode => errorOf({ ...league(), selectionMode }))).toEqual([null, null, null, null])
    expect(errorOf({ ...league(), selectionMode: 'lucky_wheel', loserAdvantage: true })).toBeNull()
  })
})

describe('settingsFromRow with a Pairing plan', () => {
  it('reads the stored plan, and none from a row without one', () => {
    const settings = parsed(BRACKET)
    expect(settingsFromRow(settings)).toEqual(settings)
    // The Archive of a Release before 0.39 selects no such column, and the previous deployment writes none.
    const { pairingPlan: _, ...row } = settings
    expect(settingsFromRow(row)?.pairingPlan).toBeNull()
  })
})

describe('changing the Pairing plan', () => {
  const settings = parsed(BRACKET)
  const change = (current: EventSettings, patch: Record<string, unknown>, phase: Phase = 'date_set') => checkSettingsChange(current, patch, {
    phase, roundBeingDrawn: false, floors: kept => floorsAt({ playersPerTeam: [], roundsStarted: 0, vetoesCast: [] }, kept),
  })

  it('follows the number of Parties with its Game count, and drops a match for third place that three cannot play', () => {
    expect(change(settings, { teamCount: 8 })).toMatchObject({ ok: true, settings: { gameCount: 7, pointsTable: { values: [1, 0, 0, 0, 0, 0, 0, 0] } } })
    const third = parsed({ ...BRACKET, pairingPlan: { kind: 'bracket', thirdPlace: true } })
    expect(change(third, { teamCount: 3 })).toMatchObject({ ok: true, settings: { gameCount: 2, pairingPlan: { thirdPlace: false } } })
    expect(change(third, { teamCount: 5 })).toMatchObject({ ok: true, settings: { gameCount: 5, pairingPlan: { thirdPlace: true } } })
  })

  it('turns a plain Event into a bracket and back, with the numbers of a new Event', () => {
    const plain = { ...defaultSettings(), teamCount: 4, gameCount: 12, pointsTable: { preset: 'linear' as const, values: [3, 2, 1, 0] } }
    expect(change(plain, { pairingPlan: TREE })).toMatchObject({ ok: true, settings: { gameCount: 3, pointsTable: { values: [1, 0, 0, 0] } } })
    expect(change(settings, { pairingPlan: null })).toMatchObject({ ok: true, settings: { pairingPlan: null, gameCount: 10, pointsTable: { preset: 'linear', values: [5, 4, 3, 2, 1, 0] } } })
  })

  it('turns a bracket into a League and back, and follows its Parties and points until the first Session (#694)', () => {
    const third = parsed({ ...BRACKET, pairingPlan: { kind: 'bracket', thirdPlace: true } })
    expect(change(third, { pairingPlan: { kind: 'league' } })).toMatchObject({ ok: true, settings: { gameCount: 15, pointsTable: { values: [3, 0, 0, 0, 0, 0] } } })
    const league = parsed({ ...BRACKET, pairingPlan: { kind: 'league' } })
    expect(change(league, { pairingPlan: TREE })).toMatchObject({ ok: true, settings: { pairingPlan: TREE, gameCount: 5 } })
    expect(change(league, { teamCount: 3 })).toMatchObject({ ok: true, settings: { gameCount: 3, pairingPlan: { kind: 'league', points: { win: 3 } } } })
    const points = { win: 2, level: 1, lost: 0 }
    expect(change(league, { pairingPlan: { kind: 'league', points } })).toMatchObject({ ok: true, settings: { pairingPlan: { points }, pointsTable: { values: [2, 0, 0, 0, 0, 0] } } })
    expect(change(league, { pairingPlan: { kind: 'league', points } }, 'running')).toEqual({ ok: false, error: 'setting_locked' })
    expect(change(league, { pairingPlan: { points: { lost: 0, level: 1, win: 3 }, kind: 'league' }, teamSize: 3 }, 'running')).toMatchObject({ ok: true })
  })

  it('merges a change of an Event without a plan as before', () => {
    expect(mergeSettings(defaultSettings(), { teamCount: 3 })).toMatchObject({ teamCount: 3, gameCount: 10, pointsTable: { preset: 'linear', values: [1, 0] }, pairingPlan: null })
  })

  it('is locked once the first Session has started', () => {
    expect(change(settings, { pairingPlan: { kind: 'bracket', thirdPlace: true } }, 'running')).toEqual({ ok: false, error: 'setting_locked' })
    expect(change(settings, { pairingPlan: null }, 'running')).toEqual({ ok: false, error: 'setting_locked' })
    expect(change(settings, { pairingPlan: { thirdPlace: false, kind: 'bracket' }, teamSize: 3 }, 'running')).toMatchObject({ ok: true })
    expect(change(settings, { gameCount: 6 }, 'running')).toEqual({ ok: false, error: 'invalid_settings' })
    expect(lockedWhenRunning(['pairingPlan'])).toBe(true)
  })

  it('is named among the changed settings when a part of it changes', () => {
    expect(changedKeys(settings, parsed({ ...BRACKET, pairingPlan: { kind: 'bracket', thirdPlace: true } }))).toContain('pairingPlan')
    expect(changedKeys(settings, parsed(BRACKET))).toEqual([])
  })
})

describe('the Game pool of a League', () => {
  it('needs a game per Pairing, the Vetoes and one ban per Pairing after the first, and none for a last one (#694)', () => {
    const settings = parsed({ ...BRACKET, teamCount: 4, selectionMode: 'lucky_wheel', loserAdvantage: true, vetoAllowance: 1, pairingPlan: { kind: 'league' } })
    expect(poolNeed(settings)).toEqual({ games: 6, vetoes: 4, bans: 5, extra: 0 })
  })
})

describe('the Game pool of a bracket', () => {
  it('needs no game for a last one: a bracket has no Tie', () => {
    expect(poolNeed(parsed(BRACKET))).toEqual({ games: 5, vetoes: 0, bans: 0, extra: 0 })
  })
})
