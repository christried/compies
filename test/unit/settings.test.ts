import { describe, expect, it } from 'vitest'
import type { Phase } from '../../shared/event'
import {
  GAME_COUNT_DEFAULT,
  LOCKED_WHEN_RUNNING,
  LOCKED_WHILE_DRAWN,
  AVAILABLE_SELECTION_MODES,
  TEAM_COUNT_MAX,
  TEAM_COUNT_MIN,
  changedKeys,
  checkSettingsChange,
  settingsEditable,
  settingsForViewer,
  settingsLocked,
  defaultSettings,
  defaultVetoAllowance,
  eventHasWheel,
  eventKnowsVetoes,
  hasWheel,
  hasWheelOptions,
  floorsAt,
  handicapFor,
  knowsVetoes,
  isFlat,
  isLosersPick,
  isPickBan,
  mergeSettings,
  poolAlwaysShown,
  TURN_SECONDS_DEFAULT,
  VETO_SECONDS_DEFAULT,
  linearPoints,
  lockedWhenRunning,
  parseSettings,
  partyVetoAllowances,
  playersPerTeam,
  poolHint,
  poolNeed,
  pointsFor,
  recommendedPoolSize,
  risingPlace,
  settingsFromRow,
  storedPoolPreview,
  storedHiddenWheel,
  tiePossible,
  type EventSettings,
  type SettingsFloors,
  TEAM_SIZE_MIN,
  teamSizeFloor,
  teamsKept,
  AVAILABLE_FORMATS,
  withTeams,
  winnerTakesAllPoints,
} from '../../shared/settings'

// The settings rules (#144): one module for the stepper and the server.

/** A valid payload (2 teams of 3, linear, Host pick) with changes. */
function payload(overrides: Record<string, unknown> = {}) {
  return {
    format: 'teams',
    teamCount: 2,
    teamSize: 3,
    gameCount: 10,
    pointsTable: { preset: 'linear', values: [1, 0] },
    selectionMode: 'admin_pick',
    ...overrides,
  }
}

function errorOf(input: unknown) {
  const result = parseSettings(input)
  return result.ok ? null : result.error
}

describe('points tables', () => {
  it('linear counts down to 0', () => {
    expect(linearPoints(2)).toEqual([1, 0])
    expect(linearPoints(4)).toEqual([3, 2, 1, 0])
  })

  it('winner takes all gives the first place what linear gives and the rest nothing', () => {
    expect(winnerTakesAllPoints(2)).toEqual([1, 0])
    expect(winnerTakesAllPoints(4)).toEqual([3, 0, 0, 0])
  })

  it('pointsFor follows the preset and the team count', () => {
    expect(pointsFor('linear', 3)).toEqual([2, 1, 0])
    expect(pointsFor('winner_takes_all', 3)).toEqual([2, 0, 0])
  })

  it('a custom table is cut or padded with 0 to the team count', () => {
    expect(pointsFor('custom', 2, [5, 3, 1])).toEqual([5, 3])
    expect(pointsFor('custom', 4, [5, 3])).toEqual([5, 3, 0, 0])
    expect(pointsFor('custom', 3)).toEqual([0, 0, 0])
  })

  it('risingPlace names the 1-based place that earns more than the one above', () => {
    expect(risingPlace([3, 2, 1, 0])).toBeNull()
    expect(risingPlace([2, 2, 2])).toBeNull()
    expect(risingPlace([5, 3, 4, 0])).toBe(3)
    expect(risingPlace([1, 2])).toBe(2)
  })

  it('isFlat is true only for two or more places that all earn what the first place earns (#175)', () => {
    expect(isFlat([3, 3, 3])).toBe(true)
    expect(isFlat([0, 0])).toBe(true)
    expect(isFlat([5, 5, 5, 4])).toBe(false)
    expect(isFlat([1, 0])).toBe(false)
    expect(isFlat([5])).toBe(false)
  })

  it('the presets never give every place the same, for 2 to 8 teams (#175)', () => {
    for (let teams = TEAM_COUNT_MIN; teams <= TEAM_COUNT_MAX; teams++) {
      for (const preset of ['linear', 'winner_takes_all'] as const) {
        const values = pointsFor(preset, teams)
        expect(isFlat(values)).toBe(false)
        expect(values[0]!).toBeGreaterThan(values[teams - 1]!)
      }
    }
  })
})

describe('withTeams', () => {
  it('a preset table follows the team count', () => {
    const base = defaultSettings()
    expect(withTeams(base, 4, 2).pointsTable).toEqual({ preset: 'linear', values: [3, 2, 1, 0] })
    expect(withTeams({ ...base, pointsTable: { preset: 'winner_takes_all', values: [1, 0] } }, 4, 2).pointsTable).toEqual({ preset: 'winner_takes_all', values: [3, 0, 0, 0] })
  })

  it('a custom table keeps its values, cut or padded with 0', () => {
    const custom = { ...defaultSettings(), teamCount: 3, pointsTable: { preset: 'custom' as const, values: [5, 3, 1] } }
    expect(withTeams(custom, 2, 3).pointsTable).toEqual({ preset: 'custom', values: [5, 3] })
    expect(withTeams(custom, 5, 3).pointsTable).toEqual({ preset: 'custom', values: [5, 3, 1, 0, 0] })
  })

  it('sets the teams and leaves the rest as it was', () => {
    expect(withTeams(defaultSettings(), 4, 2)).toMatchObject({ teamCount: 4, teamSize: 2, gameCount: 10, selectionMode: 'admin_pick' })
  })
})

describe('defaults and helpers', () => {
  it('the veto allowance defaults to at least 3, or the Team size', () => {
    expect(defaultVetoAllowance('teams', 1)).toBe(3)
    expect(defaultVetoAllowance('teams', 3)).toBe(3)
    expect(defaultVetoAllowance('teams', 5)).toBe(5)
  })

  it('the veto allowance defaults to 1 in free-for-all (#663)', () => {
    expect(defaultVetoAllowance('ffa', 1)).toBe(1)
  })

  it('a new Event is a 3v3 with 10 Games, linear points and Host pick', () => {
    expect(defaultSettings()).toEqual({
      format: 'teams',
      teamCount: 2,
      teamSize: 3,
      gameCount: GAME_COUNT_DEFAULT,
      pointsTable: { preset: 'linear', values: [1, 0] },
      selectionMode: 'admin_pick',
      hiddenWheel: false,
      loserAdvantage: false,
      vetoAllowance: null,
      handicap: null,
      poolPreview: true,
      turnSeconds: null,
      vetoSeconds: 30,
    })
    expect(GAME_COUNT_DEFAULT).toBe(10)
  })

  it('the default settings are valid: no Veto allowance chosen reads as Host pick\'s 0 (#816)', () => {
    expect(parseSettings(defaultSettings())).toEqual({ ok: true, settings: { ...defaultSettings(), vetoAllowance: 0 } })
  })

  it('a Tie is possible at an even Game count, or with more than two Parties', () => {
    expect(tiePossible(10, 2)).toBe(true)
    expect(tiePossible(9, 2)).toBe(false)
    expect(tiePossible(9, 3)).toBe(true)
    expect(tiePossible(1, 2)).toBe(false)
    expect(tiePossible(1, 3)).toBe(true)
    expect(tiePossible(2, 2)).toBe(true)
    expect(tiePossible(30, 2)).toBe(true)
    expect(tiePossible(30, 8)).toBe(true)
  })

  it('the recommended pool is the Game count, plus one for a possible Tie, plus the vetoes of all Parties on the Glücksrad', () => {
    expect(recommendedPoolSize({ gameCount: 10, teamCount: 4, selectionMode: 'admin_pick', vetoAllowance: null })).toBe(11)
    expect(recommendedPoolSize({ gameCount: 9, teamCount: 2, selectionMode: 'admin_pick', vetoAllowance: null })).toBe(9)
    expect(recommendedPoolSize({ gameCount: 9, teamCount: 3, selectionMode: 'admin_pick', vetoAllowance: null })).toBe(10)
    expect(recommendedPoolSize({ gameCount: 10, teamCount: 2, selectionMode: 'lucky_wheel', vetoAllowance: 5 })).toBe(21)
    expect(recommendedPoolSize({ gameCount: 9, teamCount: 2, selectionMode: 'lucky_wheel', vetoAllowance: 5 })).toBe(19)
    expect(recommendedPoolSize({ gameCount: 10, teamCount: 4, selectionMode: 'lucky_wheel', vetoAllowance: 3 })).toBe(23)
    expect(recommendedPoolSize({ gameCount: 6, teamCount: 2, selectionMode: 'lucky_wheel', vetoAllowance: 0 })).toBe(7)
  })

  it('counts the vetoes of all Parties under Host pick too (#816)', () => {
    expect(recommendedPoolSize({ gameCount: 10, teamCount: 2, selectionMode: 'admin_pick', vetoAllowance: 2 })).toBe(15)
    expect(recommendedPoolSize({ gameCount: 9, teamCount: 2, selectionMode: 'admin_pick', vetoAllowance: 0 })).toBe(9)
  })

  it('a Lucky Wheel without a Veto allowance counts no vetoes', () => {
    expect(recommendedPoolSize({ gameCount: 9, teamCount: 2, selectionMode: 'lucky_wheel', vetoAllowance: null })).toBe(9)
  })
})

describe('knowsVetoes (#816)', () => {
  it('is true for both built Selection modes: the Lucky Wheel and Host pick', () => {
    expect(knowsVetoes('lucky_wheel')).toBe(true)
    expect(knowsVetoes('admin_pick')).toBe(true)
  })

  it('needs an Event that is set up', () => {
    expect(eventKnowsVetoes(null)).toBe(false)
    expect(eventKnowsVetoes({ selectionMode: 'admin_pick' })).toBe(true)
  })
})

describe('eventHasWheel', () => {
  it('an Event without settings has no wheel', () => {
    expect(eventHasWheel(null)).toBe(false)
  })

  it('a Lucky Wheel Event has a wheel, a Host pick Event none (#256)', () => {
    expect(eventHasWheel({ selectionMode: 'lucky_wheel' })).toBe(true)
    expect(eventHasWheel({ selectionMode: 'admin_pick' })).toBe(false)
  })
})

describe('poolHint', () => {
  const lucky = { gameCount: 10, teamCount: 2, selectionMode: 'lucky_wheel', vetoAllowance: 3 } as const
  const admin = { gameCount: 10, teamCount: 2, selectionMode: 'admin_pick', vetoAllowance: null } as const

  it('names the worst case on the Glücksrad: Games, the vetoes of all Parties and the possible last game', () => {
    expect(poolHint(lucky, 12)).toEqual({ games: 10, vetoes: 6, bans: 0, extra: 1, needed: 17, have: 12 })
  })

  it('is null at and above the recommended size', () => {
    expect(poolHint(lucky, 17)).toBeNull()
    expect(poolHint(lucky, 30)).toBeNull()
  })

  it('has no possible last game at an odd Game count with two Parties', () => {
    expect(poolHint({ ...lucky, gameCount: 9 }, 12)).toEqual({ games: 9, vetoes: 6, bans: 0, extra: 0, needed: 15, have: 12 })
  })

  it('needs the Game count plus the possible last game with Host pick', () => {
    expect(poolHint(admin, 10)).toEqual({ games: 10, vetoes: 0, bans: 0, extra: 1, needed: 11, have: 10 })
    expect(poolHint(admin, 11)).toBeNull()
  })

  it('needs only the Game count with Host pick at an odd Game count', () => {
    expect(poolHint({ ...admin, gameCount: 9 }, 8)).toEqual({ games: 9, vetoes: 0, bans: 0, extra: 0, needed: 9, have: 8 })
    expect(poolHint({ ...admin, gameCount: 9 }, 9)).toBeNull()
  })

  it('counts an empty pool, with and without the possible last game', () => {
    expect(poolHint({ ...admin, gameCount: 1 }, 0)).toEqual({ games: 1, vetoes: 0, bans: 0, extra: 0, needed: 1, have: 0 })
    expect(poolHint({ ...admin, gameCount: 1, teamCount: 3 }, 0)).toEqual({ games: 1, vetoes: 0, bans: 0, extra: 1, needed: 2, have: 0 })
  })
})

describe('poolNeed (#288)', () => {
  // The three parts of the recommended Game pool size, the sum recommendedPoolSize returns.
  it('needs the Game count and the possible last game with Host pick', () => {
    expect(poolNeed({ gameCount: 10, teamCount: 4, selectionMode: 'admin_pick', vetoAllowance: null })).toEqual({ games: 10, vetoes: 0, bans: 0, extra: 1 })
  })

  it('needs the vetoes of all Parties under Host pick with a Veto allowance (#816)', () => {
    expect(poolNeed({ gameCount: 10, teamCount: 3, selectionMode: 'admin_pick', vetoAllowance: 2 })).toEqual({ games: 10, vetoes: 6, bans: 0, extra: 1 })
  })

  it('needs the vetoes of all Parties on the Lucky Wheel, and the possible last game', () => {
    expect(poolNeed({ gameCount: 10, teamCount: 2, selectionMode: 'lucky_wheel', vetoAllowance: 5 })).toEqual({ games: 10, vetoes: 10, bans: 0, extra: 1 })
  })

  it('needs no last game at an odd Game count with two Parties', () => {
    expect(poolNeed({ gameCount: 9, teamCount: 2, selectionMode: 'admin_pick', vetoAllowance: null })).toEqual({ games: 9, vetoes: 0, bans: 0, extra: 0 })
  })

  it('needs no vetoes on the Lucky Wheel without a Veto allowance', () => {
    expect(poolNeed({ gameCount: 9, teamCount: 2, selectionMode: 'lucky_wheel', vetoAllowance: null })).toEqual({ games: 9, vetoes: 0, bans: 0, extra: 0 })
  })
})

describe('settingsFromRow', () => {
  const empty = { format: null, teamCount: null, teamSize: null, gameCount: null, pointsTable: null, selectionMode: null, hiddenWheel: null, vetoAllowance: null, poolPreview: null }

  it('an Event from before 1.3 (all null) is not set up', () => {
    expect(settingsFromRow(empty)).toBeNull()
  })

  it('any missing required column means not set up', () => {
    const full = { ...empty, format: 'teams' as const, teamCount: 2, teamSize: 3, gameCount: 10, pointsTable: { preset: 'linear' as const, values: [1, 0] }, selectionMode: 'admin_pick' as const, hiddenWheel: false }
    expect(settingsFromRow(full)).toEqual({ ...full, loserAdvantage: false, vetoAllowance: 0, handicap: null, poolPreview: true, turnSeconds: null, vetoSeconds: 30 })
    expect(settingsFromRow({ ...full, gameCount: null })).toBeNull()
    expect(settingsFromRow({ ...full, pointsTable: null })).toBeNull()
  })

  it('reads a Host pick Event with no Veto allowance stored as 0, and keeps a stored one (#816)', () => {
    const hostPick = { ...empty, format: 'teams' as const, teamCount: 2, teamSize: 3, gameCount: 10, pointsTable: { preset: 'linear' as const, values: [1, 0] }, selectionMode: 'admin_pick' as const, hiddenWheel: false }
    expect(settingsFromRow(hostPick)?.vetoAllowance).toBe(0)
    expect(settingsFromRow({ ...hostPick, vetoAllowance: 2 })?.vetoAllowance).toBe(2)
  })

  it('a null Hidden wheel on an Event with settings counts as hidden (fail-closed, N11)', () => {
    const row = { ...empty, format: 'teams' as const, teamCount: 2, teamSize: 3, gameCount: 10, pointsTable: { preset: 'linear' as const, values: [1, 0] }, selectionMode: 'lucky_wheel' as const }
    expect(settingsFromRow(row)?.hiddenWheel).toBe(true)
    expect(storedHiddenWheel(null)).toBe(true)
    expect(storedHiddenWheel(false)).toBe(false)
    expect(storedHiddenWheel(true)).toBe(true)
  })

  it('reads the Pool preview of a row: off under a Hidden wheel, else the stored value, and on when the old code left it null (#225)', () => {
    // Under a Hidden wheel the stored value does not matter, and neither does a null wheel (fail-closed).
    expect(storedPoolPreview(true, true)).toBe(false)
    expect(storedPoolPreview(null, true)).toBe(false)
    expect(storedPoolPreview(true, null)).toBe(false)
    expect(storedPoolPreview(null, null)).toBe(false)
    // A visible wheel (or Host pick) shows what the Host chose; a null is the code before 0.6, which showed the pools.
    expect(storedPoolPreview(false, false)).toBe(false)
    expect(storedPoolPreview(true, false)).toBe(true)
    expect(storedPoolPreview(null, false)).toBe(true)
  })

  it('keeps the wheel options of a Glücksrad Event', () => {
    const row = { format: 'teams' as const, teamCount: 4, teamSize: 2, gameCount: 6, pointsTable: { preset: 'linear' as const, values: [3, 2, 1, 0] }, selectionMode: 'lucky_wheel' as const, hiddenWheel: true, loserAdvantage: false, vetoAllowance: 4, handicap: null, poolPreview: false, turnSeconds: null, vetoSeconds: 30 }
    expect(settingsFromRow(row)).toEqual(row)
  })
})

describe('parseSettings', () => {
  it('accepts a valid payload', () => {
    expect(parseSettings(payload())).toEqual({
      ok: true,
      settings: {
        format: 'teams', teamCount: 2, teamSize: 3, gameCount: 10, pointsTable: { preset: 'linear', values: [1, 0] },
        selectionMode: 'admin_pick', hiddenWheel: false, loserAdvantage: false, vetoAllowance: 0, handicap: null, poolPreview: true, turnSeconds: null, vetoSeconds: 30,
      },
    })
  })

  it.each([undefined, null, 'teams', 5, []])('refuses %j as settings', (input) => {
    expect(errorOf(input)).toBe('invalid_settings')
  })

  describe('Format', () => {
    it('refuses a missing or unknown Format', () => {
      expect(errorOf(payload({ format: undefined }))).toBe('invalid_settings')
      expect(errorOf(payload({ format: 'bogus' }))).toBe('invalid_settings')
    })

    it('names free-for-all as a Format the rules accept', () => {
      expect(AVAILABLE_FORMATS).toEqual(['teams', 'ffa'])
    })
  })

  describe('free-for-all (#663, ADR 0021)', () => {
    /** A valid free-for-all payload: `parties` Players, each a Party of one, linear points. */
    function ffa(parties: number, overrides: Record<string, unknown> = {}) {
      return payload({ format: 'ffa', teamCount: parties, teamSize: 1, pointsTable: { preset: 'linear', values: linearPoints(parties) }, ...overrides })
    }

    it.each([2, 3, 4, 5, 6, 7, 8])('takes %i Parties', (parties) => {
      expect(parseSettings(ffa(parties))).toMatchObject({ ok: true, settings: { format: 'ffa', teamCount: parties, teamSize: 1 } })
    })

    it('refuses fewer than 2 and more than 8 Parties', () => {
      expect(errorOf(ffa(1))).toBe('team_count_range')
      expect(errorOf(ffa(9))).toBe('team_count_range')
    })

    it.each([0, 2, 3, 6, 7])('refuses a Team size of %i: every Party has one Seat', (teamSize) => {
      expect(errorOf(ffa(4, { teamSize }))).toBe('invalid_settings')
    })

    it('refuses a missing Team size, as Teams does', () => {
      expect(errorOf(ffa(4, { teamSize: undefined }))).toBe('invalid_settings')
    })

    it('starts the Veto allowance at 1 under the Lucky Wheel', () => {
      expect(parseSettings(ffa(8, { selectionMode: 'lucky_wheel' }))).toMatchObject({ ok: true, settings: { vetoAllowance: 1, handicap: null } })
    })

    it('starts the Veto allowance at 0 under Host pick, as in Teams (#816)', () => {
      expect(parseSettings(ffa(8))).toMatchObject({ ok: true, settings: { selectionMode: 'admin_pick', vetoAllowance: 0 } })
    })

    it.each(['lucky_wheel', 'admin_pick'])('takes a Veto allowance of 0 to 9 under %s', (selectionMode) => {
      expect(errorOf(ffa(4, { selectionMode, vetoAllowance: 0 }))).toBeNull()
      expect(errorOf(ffa(4, { selectionMode, vetoAllowance: 9 }))).toBeNull()
      expect(errorOf(ffa(4, { selectionMode, vetoAllowance: 10 }))).toBe('veto_allowance_range')
    })

    it('takes a Hidden wheel under the Lucky Wheel', () => {
      expect(parseSettings(ffa(3, { selectionMode: 'lucky_wheel', hiddenWheel: true }))).toMatchObject({ ok: true, settings: { hiddenWheel: true, poolPreview: false } })
    })

    it('has one entry per Party in the Points table', () => {
      expect(errorOf(ffa(5))).toBeNull()
      expect(errorOf(ffa(5, { pointsTable: { preset: 'linear', values: [3, 2, 1, 0] } }))).toBe('invalid_points')
      expect(errorOf(ffa(5, { pointsTable: { preset: 'linear', values: [5, 4, 3, 2, 1, 0] } }))).toBe('invalid_points')
      expect(errorOf(ffa(8, { pointsTable: { preset: 'winner_takes_all', values: [7, 0, 0, 0, 0, 0, 0, 0] } }))).toBeNull()
      expect(errorOf(ffa(3, { pointsTable: { preset: 'custom', values: [5, 2, 2] } }))).toBeNull()
    })

    it('takes a Handicap of one number per Party', () => {
      expect(parseSettings(ffa(3, { vetoAllowance: 1, handicap: [0, 1, 4] }))).toMatchObject({ ok: true, settings: { handicap: [0, 1, 4] } })
      expect(errorOf(ffa(3, { vetoAllowance: 1, handicap: [0, 1] }))).toBe('invalid_settings')
    })

    it('reads from a stored row as it was stored', () => {
      const row = { format: 'ffa' as const, teamCount: 4, teamSize: 1, gameCount: 6, pointsTable: { preset: 'linear' as const, values: [3, 2, 1, 0] }, selectionMode: 'lucky_wheel' as const, hiddenWheel: false, loserAdvantage: false, vetoAllowance: 1, handicap: null, poolPreview: true, turnSeconds: null, vetoSeconds: 30 }

      expect(settingsFromRow(row)).toEqual(row)
    })
  })

  describe('teams', () => {
    it('takes 2 to 8 teams', () => {
      expect(errorOf(payload({ teamCount: 1, pointsTable: { preset: 'custom', values: [0] } }))).toBe('team_count_range')
      expect(errorOf(payload({ teamCount: 9, teamSize: 1, pointsTable: { preset: 'linear', values: linearPoints(9) } }))).toBe('team_count_range')
      expect(errorOf(payload({ teamCount: 8, teamSize: 3, pointsTable: { preset: 'linear', values: linearPoints(8) } }))).toBeNull()
      expect(errorOf(payload({ teamCount: 2 }))).toBeNull()
    })

    it('takes a Team size from 1 to 6', () => {
      expect(errorOf(payload({ teamSize: 0 }))).toBe('team_size_range')
      expect(errorOf(payload({ teamSize: 7 }))).toBe('team_size_range')
      expect(errorOf(payload({ teamSize: 1 }))).toBeNull()
      expect(errorOf(payload({ teamSize: 6 }))).toBeNull()
    })

    it('takes at most 24 Players in teams', () => {
      const four = { teamCount: 4, teamSize: 6, pointsTable: { preset: 'linear', values: linearPoints(4) } }
      const five = { teamCount: 5, teamSize: 5, pointsTable: { preset: 'linear', values: linearPoints(5) } }
      expect(errorOf(payload(four))).toBeNull()
      expect(errorOf(payload(five))).toBe('too_many_players')
    })

    it.each([2.5, '2', null, Number.NaN])('refuses %j as a team count', (teamCount) => {
      expect(errorOf(payload({ teamCount }))).toBe('invalid_settings')
    })

    it.each([2.5, '3', null])('refuses %j as a Team size', (teamSize) => {
      expect(errorOf(payload({ teamSize }))).toBe('invalid_settings')
    })
  })

  describe('Game count', () => {
    it('takes 1 to 30', () => {
      expect(errorOf(payload({ gameCount: 0 }))).toBe('game_count_range')
      expect(errorOf(payload({ gameCount: 31 }))).toBe('game_count_range')
      expect(errorOf(payload({ gameCount: 1 }))).toBeNull()
      expect(errorOf(payload({ gameCount: 30 }))).toBeNull()
    })

    it('refuses a fraction or text', () => {
      expect(errorOf(payload({ gameCount: 2.5 }))).toBe('invalid_settings')
      expect(errorOf(payload({ gameCount: '10' }))).toBe('invalid_settings')
    })
  })

  describe('points table', () => {
    it('accepts the presets for 2 and 4 teams', () => {
      expect(errorOf(payload({ pointsTable: { preset: 'linear', values: [1, 0] } }))).toBeNull()
      expect(errorOf(payload({ teamCount: 4, teamSize: 2, pointsTable: { preset: 'linear', values: [3, 2, 1, 0] } }))).toBeNull()
      expect(errorOf(payload({ teamCount: 4, teamSize: 2, pointsTable: { preset: 'winner_takes_all', values: [3, 0, 0, 0] } }))).toBeNull()
    })

    it('refuses preset values that are not the preset', () => {
      expect(errorOf(payload({ teamCount: 4, teamSize: 2, pointsTable: { preset: 'linear', values: [5, 3, 1, 0] } }))).toBe('invalid_points')
      expect(errorOf(payload({ teamCount: 4, teamSize: 2, pointsTable: { preset: 'winner_takes_all', values: [3, 2, 1, 0] } }))).toBe('invalid_points')
    })

    it('accepts a custom table, equal places included, while the first place earns more than the last (#175)', () => {
      expect(errorOf(payload({ teamCount: 3, pointsTable: { preset: 'custom', values: [5, 3, 1] } }))).toBeNull()
      expect(errorOf(payload({ teamCount: 4, pointsTable: { preset: 'custom', values: [5, 5, 5, 4] } }))).toBeNull()
    })

    it('refuses a custom table in which every place earns the same, with points_flat (#175)', () => {
      expect(errorOf(payload({ teamCount: 3, pointsTable: { preset: 'custom', values: [3, 3, 3] } }))).toBe('points_flat')
      expect(errorOf(payload({ pointsTable: { preset: 'custom', values: [0, 0] } }))).toBe('points_flat')
    })

    it('names a rising place before a flat table, as the rule that comes first (#175)', () => {
      expect(errorOf(payload({ teamCount: 3, pointsTable: { preset: 'custom', values: [1, 1, 2] } }))).toBe('points_rising')
    })

    it('refuses a custom table in which a place earns more than the place above', () => {
      expect(errorOf(payload({ teamCount: 3, pointsTable: { preset: 'custom', values: [5, 1, 3] } }))).toBe('points_rising')
    })

    it('refuses a table of the wrong length, negative, fractional or too high values', () => {
      expect(errorOf(payload({ pointsTable: { preset: 'custom', values: [1] } }))).toBe('invalid_points')
      expect(errorOf(payload({ pointsTable: { preset: 'custom', values: [1, 0, 0] } }))).toBe('invalid_points')
      expect(errorOf(payload({ pointsTable: { preset: 'custom', values: [1, -1] } }))).toBe('invalid_points')
      expect(errorOf(payload({ pointsTable: { preset: 'custom', values: [2.5, 0] } }))).toBe('invalid_points')
      expect(errorOf(payload({ pointsTable: { preset: 'custom', values: [100, 0] } }))).toBe('invalid_points')
      expect(errorOf(payload({ pointsTable: { preset: 'custom', values: [99, 0] } }))).toBeNull()
    })

    it('refuses a missing table or an unknown preset', () => {
      expect(errorOf(payload({ pointsTable: undefined }))).toBe('invalid_settings')
      expect(errorOf(payload({ pointsTable: { preset: 'bogus', values: [1, 0] } }))).toBe('invalid_settings')
      expect(errorOf(payload({ pointsTable: { preset: 'custom' } }))).toBe('invalid_settings')
    })
  })

  describe('Selection mode', () => {
    it('refuses a missing or unknown mode', () => {
      expect(errorOf(payload({ selectionMode: undefined }))).toBe('invalid_settings')
      expect(errorOf(payload({ selectionMode: 'bogus' }))).toBe('invalid_settings')
    })

    it('Glücksrad defaults the veto allowance to max(3, Team size) and the wheel to visible', () => {
      const result = parseSettings(payload({ selectionMode: 'lucky_wheel', teamSize: 5 }))
      expect(result).toMatchObject({ ok: true, settings: { selectionMode: 'lucky_wheel', hiddenWheel: false, vetoAllowance: 5 } })
      expect(parseSettings(payload({ selectionMode: 'lucky_wheel', teamSize: 2 }))).toMatchObject({ ok: true, settings: { vetoAllowance: 3 } })
    })

    it('Glücksrad takes a hidden wheel and a veto allowance from 0 to 9', () => {
      expect(parseSettings(payload({ selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 0 })))
        .toMatchObject({ ok: true, settings: { hiddenWheel: true, vetoAllowance: 0 } })
      expect(errorOf(payload({ selectionMode: 'lucky_wheel', vetoAllowance: 9 }))).toBeNull()
      expect(errorOf(payload({ selectionMode: 'lucky_wheel', vetoAllowance: 10 }))).toBe('veto_allowance_range')
      expect(errorOf(payload({ selectionMode: 'lucky_wheel', vetoAllowance: -1 }))).toBe('veto_allowance_range')
      expect(errorOf(payload({ selectionMode: 'lucky_wheel', vetoAllowance: 2.5 }))).toBe('invalid_settings')
      expect(errorOf(payload({ selectionMode: 'lucky_wheel', hiddenWheel: 'yes' }))).toBe('invalid_settings')
    })

    describe('Pool preview (#225)', () => {
      it('is on by default for Host pick and for a visible wheel', () => {
        expect(parseSettings(payload())).toMatchObject({ ok: true, settings: { poolPreview: true } })
        expect(parseSettings(payload({ selectionMode: 'lucky_wheel' }))).toMatchObject({ ok: true, settings: { hiddenWheel: false, poolPreview: true } })
      })

      it('takes a Host choice for Host pick and for a visible wheel', () => {
        expect(parseSettings(payload({ poolPreview: false }))).toMatchObject({ ok: true, settings: { poolPreview: false } })
        expect(parseSettings(payload({ selectionMode: 'lucky_wheel', poolPreview: false }))).toMatchObject({ ok: true, settings: { poolPreview: false } })
        expect(parseSettings(payload({ selectionMode: 'lucky_wheel', poolPreview: true }))).toMatchObject({ ok: true, settings: { poolPreview: true } })
      })

      it('is off under a Hidden wheel when it is left out or off, and refused when it is on', () => {
        expect(parseSettings(payload({ selectionMode: 'lucky_wheel', hiddenWheel: true }))).toMatchObject({ ok: true, settings: { poolPreview: false } })
        expect(parseSettings(payload({ selectionMode: 'lucky_wheel', hiddenWheel: true, poolPreview: false }))).toMatchObject({ ok: true, settings: { poolPreview: false } })
        expect(errorOf(payload({ selectionMode: 'lucky_wheel', hiddenWheel: true, poolPreview: true }))).toBe('pool_preview_hidden_wheel')
      })

      it.each(['yes', 1, null])('refuses %j as a Pool preview', (poolPreview) => {
        expect(errorOf(payload({ poolPreview }))).toBe('invalid_settings')
        expect(errorOf(payload({ selectionMode: 'lucky_wheel', poolPreview }))).toBe('invalid_settings')
      })
    })

    describe('Host pick (#816)', () => {
      it('takes a Veto allowance from 0 to 9', () => {
        for (const vetoAllowance of [0, 1, 9]) {
          expect(parseSettings(payload({ vetoAllowance }))).toMatchObject({ ok: true, settings: { selectionMode: 'admin_pick', vetoAllowance } })
        }
      })

      it('starts at 0 when no allowance is chosen', () => {
        expect(parseSettings(payload())).toMatchObject({ ok: true, settings: { vetoAllowance: 0 } })
        expect(parseSettings(payload({ vetoAllowance: null }))).toMatchObject({ ok: true, settings: { vetoAllowance: 0 } })
      })

      it('refuses an allowance outside 0 to 9, and one that is no whole number', () => {
        expect(errorOf(payload({ vetoAllowance: 10 }))).toBe('veto_allowance_range')
        expect(errorOf(payload({ vetoAllowance: -1 }))).toBe('veto_allowance_range')
        expect(errorOf(payload({ vetoAllowance: 1.5 }))).toBe('invalid_settings')
        expect(errorOf(payload({ vetoAllowance: '2' }))).toBe('invalid_settings')
      })

      it('still refuses a Hidden wheel: it has no wheel to hide', () => {
        expect(errorOf(payload({ hiddenWheel: true }))).toBe('wheel_options_without_wheel')
        expect(errorOf(payload({ hiddenWheel: true, vetoAllowance: 2 }))).toBe('wheel_options_without_wheel')
        expect(errorOf(payload({ hiddenWheel: false, vetoAllowance: 2 }))).toBeNull()
      })
    })
  })

  it('names the first broken rule, in the order Format, teams, Game count, points, mode', () => {
    expect(errorOf(payload({ format: 'bogus', teamCount: 99 }))).toBe('invalid_settings')
    expect(errorOf(payload({ teamCount: 99, gameCount: 0 }))).toBe('team_count_range')
    expect(errorOf(payload({ gameCount: 0, pointsTable: undefined }))).toBe('game_count_range')
    expect(errorOf(payload({ pointsTable: undefined, selectionMode: 'pick_ban' }))).toBe('invalid_settings')
    expect(errorOf(payload({ pointsTable: { preset: 'custom', values: [0, 1] }, selectionMode: 'pick_ban' }))).toBe('points_rising')
  })
})

describe('Phases of the settings (#147)', () => {
  it('locks the settings once the first Session has started', () => {
    expect((['draft', 'poll', 'date_set', 'running', 'finished'] as Phase[]).map(settingsLocked))
      .toEqual([false, false, false, true, true])
  })

  it('lets the Host change settings in every Phase before the Event is finished', () => {
    expect((['draft', 'poll', 'date_set', 'running', 'finished'] as Phase[]).map(settingsEditable))
      .toEqual([true, true, true, true, false])
  })
})

describe('settingsForViewer (#453)', () => {
  const PHASES: Phase[] = ['draft', 'poll', 'date_set', 'running', 'finished']
  const wheel: EventSettings = { ...defaultSettings(), selectionMode: 'lucky_wheel', vetoAllowance: 3 }

  it('hides the Veto allowance from a Member exactly until the first Session starts, and says so', () => {
    expect(PHASES.map(phase => settingsForViewer(wheel, { isHost: false, phase }).vetoAllowanceHidden))
      .toEqual([true, true, true, false, false])
    for (const phase of PHASES.slice(0, 3)) expect(settingsForViewer(wheel, { isHost: false, phase }).settings).toEqual({ ...wheel, vetoAllowance: null })
    for (const phase of PHASES.slice(3)) expect(settingsForViewer(wheel, { isHost: false, phase }).settings).toEqual(wheel)
  })

  it('shows the Host the number in every Phase', () => {
    for (const phase of PHASES) expect(settingsForViewer(wheel, { isHost: true, phase })).toEqual({ settings: wheel, vetoAllowanceHidden: false })
  })

  it('hides an allowance of 0 like any other, so the missing number never reads as „0“', () => {
    const none = { ...wheel, vetoAllowance: 0 }
    expect(settingsForViewer(none, { isHost: false, phase: 'poll' })).toEqual({ settings: { ...none, vetoAllowance: null }, vetoAllowanceHidden: true })
  })

  it('hides the Veto allowance under Host pick too, until the first Session starts (#816)', () => {
    const pick: EventSettings = { ...defaultSettings(), vetoAllowance: 2 }
    expect(settingsForViewer(pick, { isHost: false, phase: 'poll' })).toEqual({ settings: { ...pick, vetoAllowance: null }, vetoAllowanceHidden: true })
    expect(settingsForViewer(pick, { isHost: false, phase: 'running' })).toEqual({ settings: pick, vetoAllowanceHidden: false })
  })

  it('has nothing to hide for an Event that is not set up', () => {
    expect(settingsForViewer(null, { isHost: false, phase: 'poll' })).toEqual({ settings: null, vetoAllowanceHidden: false })
  })

  it('leaves the settings it was given as they are', () => {
    const given = { ...wheel }
    settingsForViewer(given, { isHost: false, phase: 'poll' })
    expect(given).toEqual(wheel)
  })
})

describe('mergeSettings', () => {
  const wheelSettings = { ...defaultSettings(), selectionMode: 'lucky_wheel' as const, hiddenWheel: true, vetoAllowance: 4, poolPreview: false }

  it('puts the change over the current settings', () => {
    expect(mergeSettings(defaultSettings(), { gameCount: 5, teamSize: 2 })).toMatchObject({ teamCount: 2, teamSize: 2, gameCount: 5 })
  })

  it('drops the wheel values that are left over when the change switches to Host pick', () => {
    const merged = mergeSettings(wheelSettings, { selectionMode: 'admin_pick' })

    expect(merged).toEqual({ ...defaultSettings(), hiddenWheel: undefined, loserAdvantage: undefined, vetoAllowance: undefined, poolPreview: false, selectionMode: 'admin_pick' })
    expect('hiddenWheel' in merged).toBe(false)
    expect('vetoAllowance' in merged).toBe(false)
  })

  it('keeps wheel values the change itself sends, so parseSettings can refuse them with Host pick', () => {
    const merged = mergeSettings(wheelSettings, { selectionMode: 'admin_pick', hiddenWheel: true })

    expect(merged.hiddenWheel).toBe(true)
    expect('vetoAllowance' in merged).toBe(false)
  })

  it('keeps the wheel values while the Lucky Wheel stays', () => {
    expect(mergeSettings(wheelSettings, { gameCount: 5 })).toMatchObject({ hiddenWheel: true, vetoAllowance: 4 })
  })

  it('drops the Pool preview that is carried over when the change hides the wheel without saying anything about it (#225)', () => {
    const visible = { ...wheelSettings, hiddenWheel: false, poolPreview: true }

    const merged = mergeSettings(visible, { hiddenWheel: true })

    expect('poolPreview' in merged).toBe(false)
  })

  it('keeps a Pool preview the change itself sends, so parseSettings can refuse it with a Hidden wheel (#225)', () => {
    expect(mergeSettings(wheelSettings, { hiddenWheel: true, poolPreview: true }).poolPreview).toBe(true)
  })

  it('keeps the Pool preview while the wheel stays visible or is made visible again (#225)', () => {
    expect(mergeSettings({ ...wheelSettings, hiddenWheel: false, poolPreview: true }, { gameCount: 5 }).poolPreview).toBe(true)
    // Off after the Hidden wheel: the wheel turning visible leaves it off.
    expect(mergeSettings(wheelSettings, { hiddenWheel: false }).poolPreview).toBe(false)
  })
})

describe('a change of the Format (#663)', () => {
  const teams: EventSettings = { ...defaultSettings(), selectionMode: 'lucky_wheel', vetoAllowance: 4 }
  const ffa: EventSettings = { ...teams, format: 'ffa', teamCount: 4, teamSize: 1, pointsTable: { preset: 'linear', values: [3, 2, 1, 0] }, vetoAllowance: 1 }
  const noFloors: SettingsFloors = { teamSize: 1, vetoAllowance: 0, handicap: [], gameCount: 0 }

  function check(from: EventSettings, change: unknown, phase: Phase = 'date_set', floors: (teamsKept: number) => SettingsFloors = () => noFloors) {
    return checkSettingsChange(from, change, { phase, floors, roundBeingDrawn: false })
  }

  describe('mergeSettings', () => {
    it('gives a change to free-for-all that sends no Team size the one Seat per Party', () => {
      expect(mergeSettings(teams, { format: 'ffa' })).toMatchObject({ format: 'ffa', teamCount: 2, teamSize: 1 })
    })

    it('keeps a Team size the change itself sends, so parseSettings can refuse it in free-for-all', () => {
      expect(mergeSettings(teams, { format: 'ffa', teamSize: 3 }).teamSize).toBe(3)
    })

    it('carries the Team size of 1 over to Teams, and takes the one the change sends', () => {
      expect(mergeSettings(ffa, { format: 'teams' })).toMatchObject({ format: 'teams', teamSize: 1 })
      expect(mergeSettings(ffa, { format: 'teams', teamSize: 3 })).toMatchObject({ format: 'teams', teamSize: 3 })
    })

    it('drops the carried-over Veto allowance and Handicap, so the new Format starts at its own default', () => {
      const merged = mergeSettings({ ...teams, handicap: [2, 5] }, { format: 'ffa' })

      expect('vetoAllowance' in merged).toBe(false)
      expect('handicap' in merged).toBe(false)
    })

    it('keeps a Veto allowance and a Handicap the change itself sends', () => {
      expect(mergeSettings({ ...teams, handicap: [2, 5] }, { format: 'ffa', vetoAllowance: 2, handicap: [0, 2] })).toMatchObject({ vetoAllowance: 2, handicap: [0, 2] })
    })

    it('keeps the Veto allowance and the Handicap while the Format stays', () => {
      expect(mergeSettings({ ...ffa, handicap: [1, 1, 3, 0] }, { gameCount: 5 })).toMatchObject({ vetoAllowance: 1, handicap: [1, 1, 3, 0], teamSize: 1 })
    })
  })

  describe('checkSettingsChange', () => {
    it('accepts Teams to free-for-all before the first Session start: one Seat per Party, the Veto allowance at 1 under the Lucky Wheel', () => {
      expect(check(teams, { format: 'ffa' })).toEqual({ ok: true, settings: { ...teams, format: 'ffa', teamSize: 1, vetoAllowance: 1 } })
    })

    it('accepts free-for-all to Teams before the first Session start: teams of one until the change says otherwise', () => {
      expect(check(ffa, { format: 'teams' })).toEqual({ ok: true, settings: { ...ffa, format: 'teams', teamSize: 1, vetoAllowance: 3 } })
      expect(check(ffa, { format: 'teams', teamSize: 3 })).toMatchObject({ ok: true, settings: { format: 'teams', teamSize: 3 } })
    })

    it('refuses a change to free-for-all that sends another Team size', () => {
      expect(check(teams, { format: 'ffa', teamSize: 3 })).toEqual({ ok: false, error: 'invalid_settings' })
    })

    it('refuses a Team size in free-for-all, in every Phase', () => {
      expect(check(ffa, { teamSize: 2 })).toEqual({ ok: false, error: 'invalid_settings' })
      expect(check(ffa, { teamSize: 2 }, 'running')).toEqual({ ok: false, error: 'invalid_settings' })
    })

    it('takes 2 to 8 Parties before the first Session start', () => {
      expect(check(ffa, { teamCount: 8, pointsTable: { preset: 'linear', values: linearPoints(8) } })).toMatchObject({ ok: true, settings: { teamCount: 8, teamSize: 1 } })
      expect(check(ffa, { teamCount: 2, pointsTable: { preset: 'linear', values: [1, 0] } })).toMatchObject({ ok: true, settings: { teamCount: 2 } })
      expect(check(ffa, { teamCount: 9, pointsTable: { preset: 'linear', values: linearPoints(9) } })).toEqual({ ok: false, error: 'team_count_range' })
    })

    it.each(['running', 'finished'] as const)('locks the Format and the number of Parties once the Event is %s', (phase) => {
      const error = phase === 'running' ? 'setting_locked' : 'wrong_phase'

      expect(check(ffa, { format: 'teams' }, phase)).toEqual({ ok: false, error })
      expect(check(ffa, { teamCount: 3, pointsTable: { preset: 'linear', values: [2, 1, 0] } }, phase)).toEqual({ ok: false, error })
      expect(check(teams, { format: 'ffa', teamSize: 1 }, phase)).toEqual({ ok: false, error })
    })

    it('keeps the Game count and the Veto allowance changeable while a free-for-all runs', () => {
      expect(check(ffa, { gameCount: 12, vetoAllowance: 2 }, 'running')).toMatchObject({ ok: true, settings: { gameCount: 12, vetoAllowance: 2 } })
    })

    it('measures the Team size against no team: the change empties every Seat', () => {
      const full = (kept: number): SettingsFloors => ({ ...noFloors, teamSize: kept === 0 ? 1 : 3 })

      expect(check(teams, { format: 'ffa' }, 'date_set', full).ok).toBe(true)
      expect(check(teams, { teamSize: 2 }, 'date_set', full)).toEqual({ ok: false, error: 'team_size_below_fullest' })
    })
  })

  describe('teamsKept', () => {
    it('keeps the teams up to the new team count while the Format stays', () => {
      expect(teamsKept(teams, { format: 'teams', teamCount: 4 })).toBe(4)
      expect(teamsKept(ffa, { format: 'ffa', teamCount: 3 })).toBe(3)
    })

    it('keeps none when the Format changed, in both directions', () => {
      expect(teamsKept(teams, ffa)).toBe(0)
      expect(teamsKept(ffa, teams)).toBe(0)
    })

    it('keeps every team of an Event that is set up for the first time', () => {
      expect(teamsKept(null, ffa)).toBe(4)
    })
  })
})

describe('lockedWhenRunning (#225)', () => {
  it('is true when any of the settings stays fixed once the Event runs', () => {
    expect(lockedWhenRunning(['format', 'teamCount', 'teamSize'])).toBe(true)
    expect(lockedWhenRunning(['selectionMode', 'hiddenWheel', 'poolPreview'])).toBe(true)
    expect(lockedWhenRunning(['pointsTable'])).toBe(true)
  })

  it('is false for settings that stay editable', () => {
    expect(lockedWhenRunning(['gameCount'])).toBe(false)
    expect(lockedWhenRunning(['vetoAllowance'])).toBe(false)
    expect(lockedWhenRunning(['hiddenWheel', 'poolPreview'])).toBe(false)
    expect(lockedWhenRunning([])).toBe(false)
  })
})

describe('teamSizeFloor (#197)', () => {
  it('is the fullest of the teams that remain', () => {
    expect(teamSizeFloor([1, 3, 2], 3)).toBe(3)
  })

  it('leaves out the teams a lower team count removes', () => {
    expect(teamSizeFloor([1, 3, 2], 2)).toBe(3)
    expect(teamSizeFloor([1, 3, 2], 1)).toBe(TEAM_SIZE_MIN)
  })

  it('never goes below TEAM_SIZE_MIN', () => {
    expect(teamSizeFloor([], 2)).toBe(TEAM_SIZE_MIN)
  })

  it('counts every team when the count is larger than the list', () => {
    expect(teamSizeFloor([1, 3, 2], 8)).toBe(3)
  })
})

describe('playersPerTeam and floorsAt (#195, #228)', () => {
  it('counts the Players of each team, index 0 = team 1, an empty team as 0', () => {
    expect(playersPerTeam({ 1: 2, 3: 1 }, 3)).toEqual([2, 0, 1])
    expect(playersPerTeam({ 1: 2 }, 0)).toEqual([])
  })

  it('reads all three floors from the facts (the Veto allowance floor is the most Vetoes any Party has cast, #231), at the team count the change parses to', () => {
    const facts = { playersPerTeam: [1, 3, 2], roundsStarted: 5, vetoesCast: [0, 2] }

    expect(floorsAt(facts, 3)).toEqual({ teamSize: 3, vetoAllowance: 2, handicap: [0, 2, 0], gameCount: 5 })
    expect(floorsAt(facts, 1)).toEqual({ teamSize: TEAM_SIZE_MIN, vetoAllowance: 2, handicap: [0], gameCount: 5 })
  })

  it('counts every team when no team count is given: an Event that is not set up', () => {
    expect(floorsAt({ playersPerTeam: [1, 3, 2], roundsStarted: 0, vetoesCast: [] }).teamSize).toBe(3)
  })
})

describe('checkSettingsChange', () => {
  const floors = { teamSize: 1, vetoAllowance: 0, handicap: [], gameCount: 0 }
  const wheel = parseSettings(payload({ selectionMode: 'lucky_wheel', hiddenWheel: false, vetoAllowance: 3 }))
  const current = wheel.ok ? wheel.settings : defaultSettings()
  const admin: EventSettings = { ...defaultSettings(), vetoAllowance: 0 }

  function check(change: unknown, context: { phase?: Phase, floors?: SettingsFloors, drawing?: boolean } = {}, from = current) {
    return checkSettingsChange(from, change, { phase: context.phase ?? 'poll', floors: () => context.floors ?? floors, roundBeingDrawn: context.drawing ?? false })
  }

  const lockedChanges: Record<string, unknown> = {
    format: { format: 'ffa', teamSize: 1 },
    teamCount: { teamCount: 3, pointsTable: { preset: 'linear', values: [2, 1, 0] } },
    pointsTable: { pointsTable: { preset: 'winner_takes_all', values: [1, 0] } },
    selectionMode: { selectionMode: 'admin_pick' },
  }

  it('names the locked settings', () => {
    expect([...LOCKED_WHEN_RUNNING]).toEqual(['format', 'teamCount', 'pointsTable', 'selectionMode'])
  })

  it.each(Object.keys(lockedChanges))('accepts a new %s before the first Session and refuses it while running', (key) => {
    const change = lockedChanges[key]
    expect(check(change, { phase: 'date_set' }).ok).toBe(true)
    expect(check(change, { phase: 'running' })).toEqual({ ok: false, error: 'setting_locked' })
  })

  it('accepts locked settings that keep their value while running, even a points table of the same values', () => {
    const result = check({ ...current, pointsTable: { preset: 'linear', values: [1, 0] }, gameCount: 12 }, { phase: 'running' })
    expect(result).toEqual({ ok: true, settings: { ...current, gameCount: 12 } })
  })

  it('compares a points table by its preset and places, not by key order', () => {
    expect(check({ pointsTable: { values: [1, 0], preset: 'linear' } }, { phase: 'running' }).ok).toBe(true)
  })

  it('lets Game count, Team size, Veto allowance and Hidden wheel change while running', () => {
    const result = check({ gameCount: 5, teamSize: 4, vetoAllowance: 5, hiddenWheel: true }, { phase: 'running' })
    expect(result).toEqual({ ok: true, settings: { ...current, gameCount: 5, teamSize: 4, vetoAllowance: 5, hiddenWheel: true, poolPreview: false } })
  })

  describe('while a Round is being drawn (#231, review 1.4 A3)', () => {
    it('names the settings that stay fixed meanwhile: Pseudo-Games, the Veto allowance, the Handicap (#817) and Loser\'s Advantage (#666)', () => {
      expect([...LOCKED_WHILE_DRAWN]).toEqual(['hiddenWheel', 'vetoAllowance', 'handicap', 'loserAdvantage'])
    })

    it('refuses a changed Hidden wheel with locked_while_drawn, in a running Event too', () => {
      expect(check({ hiddenWheel: true }, { drawing: true })).toEqual({ ok: false, error: 'locked_while_drawn' })
      expect(check({ hiddenWheel: true }, { drawing: true, phase: 'running' })).toEqual({ ok: false, error: 'locked_while_drawn' })
      expect(check({ hiddenWheel: false }, { drawing: true }, { ...current, hiddenWheel: true, poolPreview: false })).toEqual({ ok: false, error: 'locked_while_drawn' })
    })

    it('refuses a changed Veto allowance with locked_while_drawn', () => {
      expect(check({ vetoAllowance: 5 }, { drawing: true })).toEqual({ ok: false, error: 'locked_while_drawn' })
      expect(check({ vetoAllowance: current.vetoAllowance }, { drawing: true }).ok).toBe(true)
    })

    it('accepts the locked settings as they are, and every other setting', () => {
      expect(check({ hiddenWheel: false, gameCount: 4, vetoAllowance: current.vetoAllowance }, { drawing: true, phase: 'running' }).ok).toBe(true)
    })

    it('lets the Hidden wheel change when no Round is being drawn', () => {
      expect(check({ hiddenWheel: true }, { drawing: false }).ok).toBe(true)
    })
  })

  describe('Pool preview (#225)', () => {
    it('is not locked: it changes while the Event runs', () => {
      expect([...LOCKED_WHEN_RUNNING]).not.toContain('poolPreview')
      expect(check({ poolPreview: false }, { phase: 'running' })).toEqual({ ok: true, settings: { ...current, poolPreview: false } })
      expect(check({ poolPreview: true }, { phase: 'running' }, { ...current, poolPreview: false })).toEqual({ ok: true, settings: { ...current, poolPreview: true } })
    })

    it('turns off when the change hides the wheel, and stays off when the wheel is made visible again', () => {
      const hidden = check({ hiddenWheel: true })
      expect(hidden).toEqual({ ok: true, settings: { ...current, hiddenWheel: true, poolPreview: false } })

      const visibleAgain = check({ hiddenWheel: false }, {}, hidden.ok ? hidden.settings : current)
      expect(visibleAgain).toEqual({ ok: true, settings: { ...current, hiddenWheel: false, poolPreview: false } })
    })

    it('refuses a change that turns it on together with a Hidden wheel, also with the wheel hidden already', () => {
      expect(check({ hiddenWheel: true, poolPreview: true })).toEqual({ ok: false, error: 'pool_preview_hidden_wheel' })
      expect(check({ poolPreview: true }, {}, { ...current, hiddenWheel: true, poolPreview: false })).toEqual({ ok: false, error: 'pool_preview_hidden_wheel' })
    })
  })

  it('refuses everything in the finished Phase', () => {
    expect(check({ gameCount: 5 }, { phase: 'finished' })).toEqual({ ok: false, error: 'wrong_phase' })
  })

  it('merges a partial change over the current settings', () => {
    expect(check({ gameCount: 7 })).toEqual({ ok: true, settings: { ...current, gameCount: 7 } })
  })

  it('validates the merged settings with the usual rules', () => {
    expect(check({ gameCount: 99 })).toEqual({ ok: false, error: 'game_count_range' })
    expect(check({ teamSize: 7 })).toEqual({ ok: false, error: 'team_size_range' })
  })

  it('keeps the Veto allowance of a Host pick Event while Host pick stays (#816)', () => {
    expect(check({ gameCount: 8 }, {}, admin)).toEqual({ ok: true, settings: { ...admin, gameCount: 8 } })
    expect(check({ gameCount: 8 }, {}, { ...admin, vetoAllowance: 2 })).toEqual({ ok: true, settings: { ...admin, gameCount: 8, vetoAllowance: 2 } })
  })

  it('changes the Veto allowance of a Host pick Event, in a running Event too (#816)', () => {
    expect(check({ vetoAllowance: 3 }, { phase: 'running' }, admin)).toEqual({ ok: true, settings: { ...admin, vetoAllowance: 3 } })
    expect(check({ vetoAllowance: 10 }, {}, admin)).toEqual({ ok: false, error: 'veto_allowance_range' })
  })

  it('drops the wheel options left over from the Glücksrad when switching to Host pick: its Veto allowance starts at 0 (#816)', () => {
    expect(check({ selectionMode: 'admin_pick' })).toEqual({
      ok: true,
      settings: { ...current, selectionMode: 'admin_pick', hiddenWheel: false, vetoAllowance: 0 },
    })
  })

  it('takes a Veto allowance the switch to Host pick sends itself (#816)', () => {
    expect(check({ selectionMode: 'admin_pick', vetoAllowance: 2 })).toEqual({
      ok: true,
      settings: { ...current, selectionMode: 'admin_pick', hiddenWheel: false, vetoAllowance: 2 },
    })
  })

  it('refuses a Hidden wheel that the change itself sends to a Host pick Event, as the create does', () => {
    expect(check({ hiddenWheel: true }, {}, admin)).toEqual({ ok: false, error: 'wheel_options_without_wheel' })
    expect(check({ selectionMode: 'admin_pick', hiddenWheel: true, vetoAllowance: 3 })).toEqual({ ok: false, error: 'wheel_options_without_wheel' })
    // A neutral value is no wheel option.
    expect(check({ hiddenWheel: false }, {}, admin).ok).toBe(true)
  })

  it('switches to the Glücksrad with its options before the first Session', () => {
    const result = check({ selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 2 }, {}, admin)
    expect(result).toEqual({ ok: true, settings: { ...admin, selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 2, poolPreview: false } })
  })

  it('gives the Glücksrad its own default allowance when the switch from Host pick sends none: Host pick\'s number is not carried over (#816)', () => {
    expect(check({ selectionMode: 'lucky_wheel' }, {}, admin)).toEqual({ ok: true, settings: { ...admin, selectionMode: 'lucky_wheel', vetoAllowance: 3 } })
  })

  describe('floors', () => {
    it('refuses a Team size below the fullest team and accepts the same size', () => {
      expect(check({ teamSize: 3 }, { floors: { teamSize: 4, vetoAllowance: 0, handicap: [], gameCount: 0 } })).toEqual({ ok: false, error: 'team_size_below_fullest' })
      expect(check({ teamSize: 4 }, { floors: { teamSize: 4, vetoAllowance: 0, handicap: [], gameCount: 0 } }).ok).toBe(true)
    })

    it('refuses a Veto allowance below the most Vetoes a Party has spent and accepts the same number', () => {
      expect(check({ vetoAllowance: 1 }, { floors: { teamSize: 1, vetoAllowance: 2, handicap: [], gameCount: 0 } })).toEqual({ ok: false, error: 'veto_allowance_below_spent' })
      expect(check({ vetoAllowance: 2 }, { floors: { teamSize: 1, vetoAllowance: 2, handicap: [], gameCount: 0 } }).ok).toBe(true)
    })

    it('refuses a Game count below the Rounds started and accepts the same number (#228)', () => {
      const started = { teamSize: 1, vetoAllowance: 0, handicap: [], gameCount: 4 }

      expect(check({ gameCount: 3 }, { floors: started })).toEqual({ ok: false, error: 'game_count_below_started' })
      expect(check({ gameCount: 4 }, { floors: started }).ok).toBe(true)
    })

    it('refuses a Veto allowance below the most Vetoes a Party has spent under Host pick too (#816)', () => {
      const spent = { teamSize: 1, vetoAllowance: 2, handicap: [], gameCount: 0 }

      expect(check({ vetoAllowance: 1 }, { floors: spent, phase: 'running' }, { ...admin, vetoAllowance: 3 })).toEqual({ ok: false, error: 'veto_allowance_below_spent' })
      expect(check({ vetoAllowance: 2 }, { floors: spent, phase: 'running' }, { ...admin, vetoAllowance: 3 }).ok).toBe(true)
    })

    it('measures the Team size against the team count the change parses to (#197)', () => {
      const fourTeams = withTeams(defaultSettings(), 4, 3)
      const floorsByCount = (count: number) => ({ teamSize: count >= 3 ? 3 : 1, vetoAllowance: 0, handicap: [], gameCount: 0 })
      const lowered = { teamCount: 2, teamSize: 1, pointsTable: { preset: 'linear', values: [1, 0] } }
      expect(checkSettingsChange(fourTeams, lowered, { phase: 'poll', floors: floorsByCount, roundBeingDrawn: false }).ok).toBe(true)
      expect(checkSettingsChange(fourTeams, { teamSize: 1 }, { phase: 'poll', floors: floorsByCount, roundBeingDrawn: false }))
        .toEqual({ ok: false, error: 'team_size_below_fullest' })
    })
  })

  describe('an Event that is not set up', () => {
    it('refuses a partial change', () => {
      expect(check({ gameCount: 5 }, {}, null as never)).toEqual({ ok: false, error: 'invalid_settings' })
    })

    it('accepts a full payload', () => {
      const result = checkSettingsChange(null, payload(), { phase: 'poll', floors: () => floors, roundBeingDrawn: false })
      expect(result).toEqual({ ok: true, settings: { ...defaultSettings(), vetoAllowance: 0 } })
    })

    it('checks the floors of a full payload too', () => {
      expect(checkSettingsChange(null, payload({ teamSize: 2 }), { phase: 'poll', floors: () => ({ teamSize: 3, vetoAllowance: 0, handicap: [], gameCount: 0 }), roundBeingDrawn: false }))
        .toEqual({ ok: false, error: 'team_size_below_fullest' })
    })

    it('can be set up while running, as nothing is locked yet', () => {
      expect(checkSettingsChange(null, payload(), { phase: 'running', floors: () => floors, roundBeingDrawn: false }).ok).toBe(true)
    })
  })
})

describe('changedKeys (#183)', () => {
  const before = defaultSettings()

  it('names nothing when nothing changed', () => {
    expect(changedKeys(before, { ...before })).toEqual([])
  })

  it('names the settings whose value differs', () => {
    expect(changedKeys(before, { ...before, gameCount: before.gameCount + 1, teamSize: before.teamSize + 1 }).sort()).toEqual(['gameCount', 'teamSize'])
  })

  it('counts a points table as the same with the same preset and places', () => {
    const same = { ...before, pointsTable: { values: [...before.pointsTable.values], preset: before.pointsTable.preset } }
    expect(changedKeys(before, same)).toEqual([])
    expect(changedKeys(before, { ...before, pointsTable: { preset: 'custom', values: before.pointsTable.values } })).toEqual(['pointsTable'])
  })

  it('names every setting for an Event that was not set up', () => {
    expect(changedKeys(null, before).sort()).toEqual(Object.keys(before).sort())
  })
})

describe('Handicap (#817)', () => {
  const PHASES: Phase[] = ['draft', 'poll', 'date_set', 'running', 'finished']
  const floors: SettingsFloors = { teamSize: 1, vetoAllowance: 0, handicap: [0, 0], gameCount: 0 }
  const common: EventSettings = { ...defaultSettings(), vetoAllowance: 2 }
  const uneven: EventSettings = { ...common, handicap: [1, 4] }

  function check(change: unknown, context: { phase?: Phase, floors?: SettingsFloors, drawing?: boolean } = {}, from: EventSettings = common) {
    return checkSettingsChange(from, change, { phase: context.phase ?? 'running', floors: () => context.floors ?? floors, roundBeingDrawn: context.drawing ?? false })
  }

  describe('the setting', () => {
    it('is off by default: no value, and every Party has the common number', () => {
      expect(defaultSettings().handicap).toBeNull()
      expect(parseSettings(payload({ vetoAllowance: 2 }))).toMatchObject({ ok: true, settings: { vetoAllowance: 2, handicap: null } })
      expect(parseSettings(payload({ vetoAllowance: 2, handicap: null }))).toMatchObject({ ok: true, settings: { handicap: null } })
      expect(partyVetoAllowances(common)).toEqual([2, 2])
    })

    it('takes one number per team under Host pick and the Lucky Wheel alike, and keeps the common number beside them', () => {
      expect(parseSettings(payload({ vetoAllowance: 2, handicap: [0, 9] }))).toMatchObject({ ok: true, settings: { selectionMode: 'admin_pick', vetoAllowance: 2, handicap: [0, 9] } })
      expect(parseSettings(payload({ selectionMode: 'lucky_wheel', vetoAllowance: 3, handicap: [5, 1] }))).toMatchObject({ ok: true, settings: { selectionMode: 'lucky_wheel', vetoAllowance: 3, handicap: [5, 1] } })
      expect(partyVetoAllowances(uneven)).toEqual([1, 4])
    })

    it('refuses a number outside 0 to 9', () => {
      expect(errorOf(payload({ handicap: [10, 1] }))).toBe('veto_allowance_range')
      expect(errorOf(payload({ handicap: [1, -1] }))).toBe('veto_allowance_range')
    })

    it('refuses the wrong number of entries, and anything that is no list of whole numbers', () => {
      expect(errorOf(payload({ handicap: [1] }))).toBe('invalid_settings')
      expect(errorOf(payload({ handicap: [1, 2, 3] }))).toBe('invalid_settings')
      expect(errorOf(payload({ handicap: [] }))).toBe('invalid_settings')
      expect(errorOf(payload({ handicap: [1, 1.5] }))).toBe('invalid_settings')
      expect(errorOf(payload({ handicap: [1, '2'] }))).toBe('invalid_settings')
      expect(errorOf(payload({ handicap: true }))).toBe('invalid_settings')
      expect(errorOf(payload({ handicap: 2 }))).toBe('invalid_settings')
    })
  })

  describe('turning it on and off', () => {
    it('starts every team at the common number when it is turned on', () => {
      expect(handicapFor(3, 2)).toEqual([2, 2, 2])
      expect(check({ handicap: handicapFor(common.teamCount, 2) })).toEqual({ ok: true, settings: { ...common, handicap: [2, 2] } })
    })

    it('returns every team to the common number when it is turned off', () => {
      const off = check({ handicap: null }, {}, uneven)
      expect(off).toEqual({ ok: true, settings: common })
      expect(partyVetoAllowances(off.ok ? off.settings : uneven)).toEqual([2, 2])
    })

    it('keeps the numbers while another setting changes, and lets one team\'s number change while the Event runs', () => {
      expect(check({ gameCount: 7 }, {}, uneven)).toEqual({ ok: true, settings: { ...uneven, gameCount: 7 } })
      expect(check({ handicap: [1, 5] }, {}, uneven)).toEqual({ ok: true, settings: { ...uneven, handicap: [1, 5] } })
      expect(lockedWhenRunning(['handicap'])).toBe(false)
    })

    it('lets the common number change beside the Handicap: the teams keep their own', () => {
      const changed = check({ vetoAllowance: 5 }, {}, uneven)
      expect(changed).toEqual({ ok: true, settings: { ...uneven, vetoAllowance: 5 } })
    })

    it('drops the numbers with the Selection mode they were set under, unless the change sends its own', () => {
      expect(check({ selectionMode: 'lucky_wheel' }, { phase: 'poll' }, uneven)).toMatchObject({ ok: true, settings: { vetoAllowance: 3, handicap: null } })
      expect(check({ selectionMode: 'lucky_wheel', handicap: [2, 6] }, { phase: 'poll' }, uneven)).toMatchObject({ ok: true, settings: { handicap: [2, 6] } })
    })
  })

  describe('the Vetoes cast', () => {
    const cast: SettingsFloors = { teamSize: 1, vetoAllowance: 3, handicap: [1, 3], gameCount: 0 }

    it('refuses a team\'s number below the Vetoes that Party has cast, and accepts the same number', () => {
      expect(check({ handicap: [0, 3] }, { floors: cast }, uneven)).toEqual({ ok: false, error: 'veto_allowance_below_spent' })
      expect(check({ handicap: [1, 2] }, { floors: cast }, uneven)).toEqual({ ok: false, error: 'veto_allowance_below_spent' })
      expect(check({ handicap: [1, 3] }, { floors: cast }, uneven).ok).toBe(true)
    })

    it('measures each team against its own casts, not against the most any Party has cast', () => {
      expect(check({ handicap: [1, 9] }, { floors: cast }, uneven).ok).toBe(true)
    })

    it('lets the common number stand below the casts while the Handicap is on', () => {
      expect(check({ vetoAllowance: 0 }, { floors: cast }, uneven).ok).toBe(true)
    })

    it('refuses turning the Handicap off onto a common number below the highest cast count', () => {
      expect(check({ handicap: null }, { floors: cast }, uneven)).toEqual({ ok: false, error: 'veto_allowance_below_spent' })
      expect(check({ handicap: null, vetoAllowance: 3 }, { floors: cast }, uneven)).toEqual({ ok: true, settings: { ...common, vetoAllowance: 3 } })
    })

    it('reads each team\'s floor and the highest one from the Vetoes each Party has cast', () => {
      const facts = { playersPerTeam: [1, 1, 1], roundsStarted: 2, vetoesCast: [1, 3] }
      expect(floorsAt(facts, 3)).toEqual({ teamSize: 1, vetoAllowance: 3, handicap: [1, 3, 0], gameCount: 2 })
      expect(floorsAt({ ...facts, vetoesCast: [] }, 2)).toMatchObject({ vetoAllowance: 0, handicap: [0, 0] })
    })
  })

  describe('while a game is being drawn', () => {
    it('is locked like the common number', () => {
      expect([...LOCKED_WHILE_DRAWN]).toContain('handicap')
      expect(check({ handicap: [1, 5] }, { drawing: true }, uneven)).toEqual({ ok: false, error: 'locked_while_drawn' })
      expect(check({ handicap: null }, { drawing: true }, uneven)).toEqual({ ok: false, error: 'locked_while_drawn' })
      expect(check({ handicap: [2, 2] }, { drawing: true })).toEqual({ ok: false, error: 'locked_while_drawn' })
    })

    it('accepts the numbers as they are', () => {
      expect(check({ handicap: [1, 4], gameCount: 4 }, { drawing: true }, uneven).ok).toBe(true)
      expect(check({ handicap: null }, { drawing: true }).ok).toBe(true)
    })
  })

  describe('a changed team count', () => {
    const three = { teamCount: 3, pointsTable: { preset: 'linear', values: [2, 1, 0] } }
    const threeTeams: EventSettings = { ...withTeams(common, 3, 3), handicap: [1, 4, 6] }

    it('starts a team added by a raised team count at the common number', () => {
      expect(check(three, { phase: 'poll' }, uneven)).toMatchObject({ ok: true, settings: { teamCount: 3, vetoAllowance: 2, handicap: [1, 4, 2] } })
      expect(withTeams(uneven, 4, 3).handicap).toEqual([1, 4, 2, 2])
    })

    it('starts it at the common number the change sends', () => {
      expect(check({ ...three, vetoAllowance: 5 }, { phase: 'poll' }, uneven)).toMatchObject({ ok: true, settings: { vetoAllowance: 5, handicap: [1, 4, 5] } })
    })

    it('drops the numbers of the teams a lowered team count removes', () => {
      expect(check({ teamCount: 2, pointsTable: { preset: 'linear', values: [1, 0] } }, { phase: 'poll' }, threeTeams)).toMatchObject({ ok: true, settings: { teamCount: 2, handicap: [1, 4] } })
      expect(withTeams(threeTeams, 2, 3).handicap).toEqual([1, 4])
    })

    it('leaves an Event without a Handicap without one', () => {
      expect(check(three, { phase: 'poll' })).toMatchObject({ ok: true, settings: { teamCount: 3, handicap: null } })
      expect(withTeams(common, 4, 3).handicap).toBeNull()
    })

    it('refuses numbers the change sends for another team count', () => {
      expect(check({ ...three, handicap: [1, 4] }, { phase: 'poll' }, uneven)).toEqual({ ok: false, error: 'invalid_settings' })
    })

    it('pads with the number a stepper passes, whose common number sits beside its settings', () => {
      const { vetoAllowance: _, ...draft } = uneven
      expect(withTeams(draft, 3, 3, 7).handicap).toEqual([1, 4, 7])
    })
  })

  describe('a stored row', () => {
    const row = { format: 'teams' as const, teamCount: 2, teamSize: 3, gameCount: 10, pointsTable: { preset: 'linear' as const, values: [1, 0] }, selectionMode: 'admin_pick' as const, hiddenWheel: false, vetoAllowance: 2, poolPreview: true }

    it('reads no stored Handicap as off: every Event from before 0.28', () => {
      expect(settingsFromRow({ ...row, handicap: null })?.handicap).toBeNull()
      expect(settingsFromRow(row)?.handicap).toBeNull()
    })

    it('reads the stored numbers', () => {
      expect(settingsFromRow({ ...row, handicap: [0, 5] })?.handicap).toEqual([0, 5])
    })

    it('fits stored numbers to the team count: the code before 0.28 changes a team count without them (ADR 0007)', () => {
      expect(settingsFromRow({ ...row, teamCount: 3, pointsTable: { preset: 'linear', values: [2, 1, 0] }, handicap: [0, 5] })?.handicap).toEqual([0, 5, 2])
    })
  })

  describe('the pool hint', () => {
    it('adds up the teams\' numbers', () => {
      expect(poolNeed({ gameCount: 10, teamCount: 3, selectionMode: 'admin_pick', vetoAllowance: 2, handicap: [0, 1, 4] })).toEqual({ games: 10, vetoes: 5, bans: 0, extra: 1 })
      expect(recommendedPoolSize({ gameCount: 9, teamCount: 2, selectionMode: 'lucky_wheel', vetoAllowance: 3, handicap: [1, 6] })).toBe(16)
      expect(poolHint({ gameCount: 9, teamCount: 2, selectionMode: 'lucky_wheel', vetoAllowance: 3, handicap: [1, 6] }, 12)).toEqual({ games: 9, vetoes: 7, bans: 0, extra: 0, needed: 16, have: 12 })
    })

    it('counts the common number for every team without a Handicap, as before', () => {
      expect(poolNeed({ gameCount: 10, teamCount: 3, selectionMode: 'admin_pick', vetoAllowance: 2, handicap: null }).vetoes).toBe(6)
    })
  })

  describe('what a Member reads', () => {
    it('hides every team\'s number with the common one until the first Session starts', () => {
      expect(PHASES.map(phase => settingsForViewer(uneven, { isHost: false, phase }).vetoAllowanceHidden)).toEqual([true, true, true, false, false])
      for (const phase of PHASES.slice(0, 3)) expect(settingsForViewer(uneven, { isHost: false, phase }).settings).toEqual({ ...uneven, vetoAllowance: null, handicap: null })
      for (const phase of PHASES.slice(3)) expect(settingsForViewer(uneven, { isHost: false, phase }).settings).toEqual(uneven)
    })

    it('reads the same before the first start with and without a Handicap', () => {
      expect(settingsForViewer(uneven, { isHost: false, phase: 'poll' })).toEqual(settingsForViewer(common, { isHost: false, phase: 'poll' }))
    })

    it('shows the Host the numbers in every Phase', () => {
      for (const phase of PHASES) expect(settingsForViewer(uneven, { isHost: true, phase }).settings).toEqual(uneven)
    })
  })

  it('names the Handicap as changed when a team\'s number differs, and when it is turned on or off', () => {
    expect(changedKeys(uneven, { ...uneven, handicap: [1, 4] })).toEqual([])
    expect(changedKeys(uneven, { ...uneven, handicap: [1, 5] })).toEqual(['handicap'])
    expect(changedKeys(common, uneven)).toEqual(['handicap'])
    expect(changedKeys(uneven, common)).toEqual(['handicap'])
  })
})

describe('Loser\'s Advantage (#666)', () => {
  const floors: SettingsFloors = { teamSize: 1, vetoAllowance: 0, handicap: [0, 0], gameCount: 0 }
  const wheel = (overrides: Record<string, unknown> = {}) => payload({ selectionMode: 'lucky_wheel', ...overrides })
  const parsed = (input: unknown) => {
    const result = parseSettings(input)
    if (!result.ok) throw new Error(result.error)
    return result.settings
  }
  const off = parsed(wheel())
  const on = parsed(wheel({ loserAdvantage: true }))

  function check(change: unknown, from: EventSettings, context: { phase?: Phase, drawing?: boolean } = {}) {
    return checkSettingsChange(from, change, { phase: context.phase ?? 'running', floors: () => floors, roundBeingDrawn: context.drawing ?? false })
  }

  describe('the setting', () => {
    it('is off by default and for a payload that leaves it out', () => {
      expect(defaultSettings().loserAdvantage).toBe(false)
      expect(off.loserAdvantage).toBe(false)
      expect(parsed(payload()).loserAdvantage).toBe(false)
    })

    it('is an option of the Lucky Wheel', () => {
      expect(on).toMatchObject({ selectionMode: 'lucky_wheel', loserAdvantage: true, hiddenWheel: false })
    })

    it('is refused together with a Hidden wheel', () => {
      expect(errorOf(wheel({ loserAdvantage: true, hiddenWheel: true }))).toBe('loser_advantage_hidden_wheel')
    })

    it('is refused with another Selection mode, and off is fine there', () => {
      expect(errorOf(payload({ selectionMode: 'admin_pick', loserAdvantage: true }))).toBe('wheel_options_without_wheel')
      expect(errorOf(payload({ selectionMode: 'admin_pick', loserAdvantage: false }))).toBeNull()
    })

    it.each(['yes', 1, null])('refuses %j as its value', (loserAdvantage) => {
      expect(errorOf(wheel({ loserAdvantage }))).toBe('invalid_settings')
    })

    it('is no Selection mode any more', () => {
      expect(errorOf(payload({ selectionMode: 'losers_advantage' }))).toBe('invalid_settings')
    })
  })

  describe('a stored row', () => {
    const row = { format: 'teams' as const, teamCount: 2, teamSize: 3, gameCount: 10, pointsTable: { preset: 'linear' as const, values: [1, 0] }, selectionMode: 'lucky_wheel' as const, hiddenWheel: false, vetoAllowance: 3, poolPreview: true }

    it('reads a column that is not stored as off: every row from before 0.30', () => {
      expect(settingsFromRow(row)?.loserAdvantage).toBe(false)
      expect(settingsFromRow({ ...row, loserAdvantage: null })?.loserAdvantage).toBe(false)
    })

    it('reads the stored value', () => {
      expect(settingsFromRow({ ...row, loserAdvantage: true })?.loserAdvantage).toBe(true)
      expect(settingsFromRow({ ...row, loserAdvantage: false })?.loserAdvantage).toBe(false)
    })
  })

  describe('changing it', () => {
    it('turns on and off while the Event runs', () => {
      expect(check({ loserAdvantage: true }, off)).toEqual({ ok: true, settings: on })
      expect(check({ loserAdvantage: false }, on)).toEqual({ ok: true, settings: off })
    })

    it('stays fixed while a game is being drawn', () => {
      expect([...LOCKED_WHILE_DRAWN]).toContain('loserAdvantage')
      expect(check({ loserAdvantage: true }, off, { drawing: true })).toEqual({ ok: false, error: 'locked_while_drawn' })
      expect(check({ loserAdvantage: false }, on, { drawing: true })).toEqual({ ok: false, error: 'locked_while_drawn' })
      expect(check({ loserAdvantage: true, gameCount: 12 }, on, { drawing: true }).ok).toBe(true)
    })

    it('and the Hidden wheel lock each other: neither switches the other off', () => {
      expect(check({ hiddenWheel: true }, on)).toEqual({ ok: false, error: 'loser_advantage_hidden_wheel' })
      expect(check({ loserAdvantage: true }, { ...off, hiddenWheel: true, poolPreview: false })).toEqual({ ok: false, error: 'loser_advantage_hidden_wheel' })
      expect(check({ hiddenWheel: true, loserAdvantage: false }, on)).toMatchObject({ ok: true, settings: { hiddenWheel: true, loserAdvantage: false } })
    })

    it('goes with the Lucky Wheel: a change to another Selection mode drops the carried-over one', () => {
      expect(mergeSettings(on, { selectionMode: 'admin_pick' })).not.toHaveProperty('loserAdvantage')
      expect(check({ selectionMode: 'admin_pick' }, on, { phase: 'poll' })).toMatchObject({ ok: true, settings: { selectionMode: 'admin_pick', loserAdvantage: false } })
      expect(check({ selectionMode: 'admin_pick', loserAdvantage: true }, on, { phase: 'poll' })).toEqual({ ok: false, error: 'wheel_options_without_wheel' })
    })

    it('is named among the changed settings', () => {
      expect(changedKeys(off, on)).toEqual(['loserAdvantage'])
    })
  })

  describe('the pool hint', () => {
    const lucky = { gameCount: 10, teamCount: 2, selectionMode: 'lucky_wheel', vetoAllowance: 3 } as const

    it('adds one ban per Round after the first', () => {
      expect(poolNeed({ ...lucky, loserAdvantage: true })).toEqual({ games: 10, vetoes: 6, bans: 9, extra: 1 })
      expect(recommendedPoolSize({ ...lucky, loserAdvantage: true })).toBe(26)
      expect(poolHint({ ...lucky, loserAdvantage: true }, 20)).toEqual({ games: 10, vetoes: 6, bans: 9, extra: 1, needed: 26, have: 20 })
    })

    it('adds none for one game, and none without the option', () => {
      expect(poolNeed({ ...lucky, gameCount: 1, loserAdvantage: true }).bans).toBe(0)
      expect(poolNeed({ ...lucky, loserAdvantage: false }).bans).toBe(0)
      expect(poolNeed(lucky).bans).toBe(0)
    })
  })
})

describe('Loser\'s Pick (#665)', () => {
  const floors: SettingsFloors = { teamSize: 1, vetoAllowance: 0, handicap: [0, 0], gameCount: 0 }
  const pick = (overrides: Record<string, unknown> = {}) => payload({ selectionMode: 'losers_pick', ...overrides })
  const parsed = (input: unknown) => {
    const result = parseSettings(input)
    if (!result.ok) throw new Error(result.error)
    return result.settings
  }
  const check = (change: unknown, from: EventSettings) => checkSettingsChange(from, change, { phase: 'poll', floors: () => floors, roundBeingDrawn: false })

  describe('the mode', () => {
    it('is a Selection mode the rules accept', () => {
      expect(parsed(pick())).toMatchObject({ selectionMode: 'losers_pick', hiddenWheel: false, loserAdvantage: false, poolPreview: true })
      expect(AVAILABLE_SELECTION_MODES).toContain('losers_pick')
    })

    it('spins a wheel, without the Lucky Wheel\'s options', () => {
      expect(hasWheel('losers_pick')).toBe(true)
      expect(eventHasWheel({ selectionMode: 'losers_pick' })).toBe(true)
      expect(hasWheelOptions('losers_pick')).toBe(false)
      expect(hasWheelOptions('lucky_wheel')).toBe(true)
      expect(hasWheelOptions('admin_pick')).toBe(false)
    })

    it('works in both Formats and with a Handicap', () => {
      expect(parsed(pick({ format: 'ffa', teamCount: 5, teamSize: 1, pointsTable: { preset: 'linear', values: [4, 3, 2, 1, 0] } }))).toMatchObject({ format: 'ffa', selectionMode: 'losers_pick', vetoAllowance: 1 })
      expect(parsed(pick({ handicap: [0, 4] }))).toMatchObject({ handicap: [0, 4] })
    })
  })

  describe('the Game pool', () => {
    it('is open to every Member: the Pool preview is fixed to on', () => {
      expect(parsed(pick()).poolPreview).toBe(true)
      expect(parsed(pick({ poolPreview: true })).poolPreview).toBe(true)
      expect(errorOf(pick({ poolPreview: false }))).toBe('pool_preview_fixed')
    })

    it('refuses a Hidden wheel, and Loser\'s Advantage', () => {
      expect(errorOf(pick({ hiddenWheel: true }))).toBe('wheel_options_without_wheel')
      expect(errorOf(pick({ loserAdvantage: true }))).toBe('wheel_options_without_wheel')
      expect(errorOf(pick({ hiddenWheel: false, loserAdvantage: false }))).toBeNull()
    })

    it('reads back from the row as it was stored: the wheel visible, the Pool preview on', () => {
      const stored = parsed(pick())
      const row = { ...stored, vetoAllowance: stored.vetoAllowance }

      expect(settingsFromRow(row)).toEqual(stored)
    })
  })

  describe('the Veto allowance', () => {
    it('starts as the Lucky Wheel\'s: at least 3, or one per Player of a team; 1 in free-for-all', () => {
      expect(parsed(pick()).vetoAllowance).toBe(3)
      expect(parsed(pick({ teamSize: 5 })).vetoAllowance).toBe(5)
      expect(parsed(pick({ format: 'ffa', teamCount: 3, teamSize: 1, pointsTable: { preset: 'linear', values: [2, 1, 0] } })).vetoAllowance).toBe(1)
      expect(parsed(pick({ vetoAllowance: 0 })).vetoAllowance).toBe(0)
    })

    it('makes it a mode that knows Vetoes', () => {
      expect(knowsVetoes('losers_pick')).toBe(true)
      expect(poolNeed({ gameCount: 10, teamCount: 2, selectionMode: 'losers_pick', vetoAllowance: 3 })).toEqual({ games: 10, vetoes: 6, bans: 0, extra: 1 })
    })
  })

  describe('changing to it', () => {
    const hidden = parsed(payload({ selectionMode: 'lucky_wheel', hiddenWheel: true }))
    const advantage = parsed(payload({ selectionMode: 'lucky_wheel', loserAdvantage: true }))
    const quiet = parsed(payload({ selectionMode: 'admin_pick', poolPreview: false }))

    it('drops a Hidden wheel, Loser\'s Advantage and a Pool preview that was off, each carried over from the mode before', () => {
      expect(check({ selectionMode: 'losers_pick' }, hidden)).toMatchObject({ ok: true, settings: { selectionMode: 'losers_pick', hiddenWheel: false, poolPreview: true } })
      expect(check({ selectionMode: 'losers_pick' }, advantage)).toMatchObject({ ok: true, settings: { loserAdvantage: false } })
      expect(check({ selectionMode: 'losers_pick' }, quiet)).toMatchObject({ ok: true, settings: { poolPreview: true, vetoAllowance: 3 } })
    })

    it('refuses what the change itself asks against the mode', () => {
      expect(check({ selectionMode: 'losers_pick', hiddenWheel: true }, quiet)).toEqual({ ok: false, error: 'wheel_options_without_wheel' })
      expect(check({ selectionMode: 'losers_pick', poolPreview: false }, quiet)).toEqual({ ok: false, error: 'pool_preview_fixed' })
      expect(check({ poolPreview: false }, parsed(pick()))).toEqual({ ok: false, error: 'pool_preview_fixed' })
    })

    it('keeps the Selection mode fixed once the first Session has started, as every mode', () => {
      expect(checkSettingsChange(parsed(pick()), { selectionMode: 'lucky_wheel' }, { phase: 'running', floors: () => floors, roundBeingDrawn: false })).toEqual({ ok: false, error: 'setting_locked' })
    })
  })
})

describe('Pick & Ban (#664)', () => {
  const floors: SettingsFloors = { teamSize: 1, vetoAllowance: 0, handicap: [0, 0], gameCount: 0 }
  const pickBan = (overrides: Record<string, unknown> = {}) => payload({ selectionMode: 'pick_ban', ...overrides })
  const parsed = (input: unknown) => {
    const result = parseSettings(input)
    if (!result.ok) throw new Error(result.error)
    return result.settings
  }
  const check = (change: unknown, from: EventSettings, phase: Phase = 'poll') => checkSettingsChange(from, change, { phase, floors: () => floors, roundBeingDrawn: false })
  const ffa = (teamCount: number) => ({ format: 'ffa', teamCount, teamSize: 1, pointsTable: { preset: 'linear', values: linearPoints(teamCount) } })

  describe('the mode', () => {
    it('is a Selection mode the rules accept, with no Vetoes, no wheel options and the Pool preview on', () => {
      expect(parsed(pickBan())).toEqual({
        format: 'teams', teamCount: 2, teamSize: 3, gameCount: 10, pointsTable: { preset: 'linear', values: [1, 0] },
        selectionMode: 'pick_ban', hiddenWheel: false, loserAdvantage: false, vetoAllowance: null, handicap: null, poolPreview: true, turnSeconds: 60, vetoSeconds: null,
      })
    })

    it('works with 2 and with 8 Parties, in Teams and in free-for-all', () => {
      expect(parsed(pickBan({ teamCount: 2, teamSize: 6, pointsTable: { preset: 'linear', values: [1, 0] } }))).toMatchObject({ format: 'teams', teamCount: 2, selectionMode: 'pick_ban' })
      expect(parsed(pickBan({ teamCount: 8, teamSize: 3, pointsTable: { preset: 'linear', values: linearPoints(8) } }))).toMatchObject({ format: 'teams', teamCount: 8, selectionMode: 'pick_ban' })
      expect(parsed(pickBan(ffa(2)))).toMatchObject({ format: 'ffa', teamCount: 2, selectionMode: 'pick_ban', vetoAllowance: null })
      expect(parsed(pickBan(ffa(8)))).toMatchObject({ format: 'ffa', teamCount: 8, selectionMode: 'pick_ban', vetoAllowance: null })
    })

    it('is offered in the setup since its screens came (#1071)', () => {
      expect(AVAILABLE_SELECTION_MODES).toContain('pick_ban')
    })

    it('spins no wheel and knows no Vetoes', () => {
      expect(hasWheel('pick_ban')).toBe(false)
      expect(hasWheelOptions('pick_ban')).toBe(false)
      expect(knowsVetoes('pick_ban')).toBe(false)
      expect(eventKnowsVetoes({ selectionMode: 'pick_ban' })).toBe(false)
    })

    it('is told by isPickBan, and no other mode is', () => {
      expect(isPickBan({ selectionMode: 'pick_ban' })).toBe(true)
      expect(isPickBan({ selectionMode: 'losers_pick' })).toBe(false)
      expect(isPickBan({ selectionMode: 'admin_pick' })).toBe(false)
      expect(isPickBan(null)).toBe(false)
      expect(isPickBan(undefined)).toBe(false)
    })
  })

  describe('the turn time', () => {
    it('starts at 60 seconds when none is sent', () => {
      expect(TURN_SECONDS_DEFAULT).toBe(60)
      expect(parsed(pickBan()).turnSeconds).toBe(60)
      expect(parsed(pickBan({ turnSeconds: null })).turnSeconds).toBe(60)
    })

    it('takes whole seconds from 15 to 180 in steps of 15', () => {
      for (const turnSeconds of [15, 30, 45, 90, 165, 180]) expect(parsed(pickBan({ turnSeconds })).turnSeconds).toBe(turnSeconds)
    })

    it('refuses a time below 15, above 180 or off the step', () => {
      for (const turnSeconds of [0, 14, 195, 20, 61, -15]) expect(errorOf(pickBan({ turnSeconds }))).toBe('turn_time_range')
    })

    it.each([7.5, '60', true])('refuses %j as its value', (turnSeconds) => {
      expect(errorOf(pickBan({ turnSeconds }))).toBe('invalid_settings')
    })

    it('belongs to Pick & Ban alone: another mode has none, and a sent one is refused', () => {
      for (const selectionMode of ['lucky_wheel', 'admin_pick', 'losers_pick']) {
        expect(parsed(payload({ selectionMode })).turnSeconds).toBeNull()
        expect(parsed(payload({ selectionMode, turnSeconds: null })).turnSeconds).toBeNull()
        expect(errorOf(payload({ selectionMode, turnSeconds: 60 }))).toBe('turn_time_without_turns')
      }
      expect(defaultSettings().turnSeconds).toBeNull()
    })

    it('changes until the Finish, during a Running Session and while a game is being drawn', () => {
      const current = parsed(pickBan())
      expect(LOCKED_WHEN_RUNNING).not.toContain('turnSeconds')
      expect(LOCKED_WHILE_DRAWN).not.toContain('turnSeconds')
      expect(check({ turnSeconds: 120 }, current, 'running')).toEqual({ ok: true, settings: { ...current, turnSeconds: 120 } })
      expect(checkSettingsChange(current, { turnSeconds: 15 }, { phase: 'running', floors: () => floors, roundBeingDrawn: true })).toMatchObject({ ok: true, settings: { turnSeconds: 15 } })
      expect(check({ turnSeconds: 120 }, current, 'finished')).toEqual({ ok: false, error: 'wrong_phase' })
      expect(changedKeys(current, { ...current, turnSeconds: 120 })).toEqual(['turnSeconds'])
    })

    it('stays when the Host changes something else', () => {
      const current = parsed(pickBan({ turnSeconds: 90 }))
      expect(check({ gameCount: 12 }, current, 'running')).toMatchObject({ ok: true, settings: { gameCount: 12, turnSeconds: 90, vetoAllowance: null } })
    })

    it('is dropped by a change to another mode, and a sent one is refused there', () => {
      const current = parsed(pickBan({ turnSeconds: 90 }))
      expect(check({ selectionMode: 'admin_pick' }, current)).toMatchObject({ ok: true, settings: { selectionMode: 'admin_pick', turnSeconds: null, vetoAllowance: 0 } })
      expect(check({ selectionMode: 'lucky_wheel', turnSeconds: 90 }, current)).toEqual({ ok: false, error: 'turn_time_without_turns' })
    })

    it('starts at 60 after a change to the mode', () => {
      expect(check({ selectionMode: 'pick_ban' }, parsed(payload()))).toMatchObject({ ok: true, settings: { selectionMode: 'pick_ban', turnSeconds: 60 } })
      expect(check({ selectionMode: 'pick_ban', turnSeconds: 30 }, parsed(payload()))).toMatchObject({ ok: true, settings: { turnSeconds: 30 } })
    })

    describe('a stored row', () => {
      const stored = parsed(pickBan({ turnSeconds: 90 }))

      it('reads back as it was stored', () => {
        expect(settingsFromRow(stored)).toEqual(stored)
      })

      it('reads a time that is not stored as 60 under Pick & Ban, and none under another mode', () => {
        expect(settingsFromRow({ ...stored, turnSeconds: null })?.turnSeconds).toBe(60)
        expect(settingsFromRow({ ...stored, turnSeconds: undefined })?.turnSeconds).toBe(60)
        expect(settingsFromRow({ ...parsed(payload()), turnSeconds: 90 })?.turnSeconds).toBeNull()
      })
    })
  })

  describe('the Vetoes', () => {
    it('refuses a sent Veto allowance and a sent Handicap', () => {
      expect(errorOf(pickBan({ vetoAllowance: 0 }))).toBe('veto_allowance_without_vetoes')
      expect(errorOf(pickBan({ vetoAllowance: 3 }))).toBe('veto_allowance_without_vetoes')
      expect(errorOf(pickBan({ handicap: [1, 2] }))).toBe('veto_allowance_without_vetoes')
      expect(errorOf(pickBan({ vetoAllowance: null, handicap: null }))).toBeNull()
    })

    it('drops the ones a change of mode carries over', () => {
      const vetoes = parsed(payload({ selectionMode: 'lucky_wheel', vetoAllowance: 4, handicap: [2, 5] }))
      expect(check({ selectionMode: 'pick_ban' }, vetoes)).toMatchObject({ ok: true, settings: { selectionMode: 'pick_ban', vetoAllowance: null, handicap: null } })
      expect(check({ selectionMode: 'pick_ban', vetoAllowance: 2 }, vetoes)).toEqual({ ok: false, error: 'veto_allowance_without_vetoes' })
    })

    it('refuses one a change of an Event in the mode sends', () => {
      expect(check({ vetoAllowance: 2 }, parsed(pickBan()), 'running')).toEqual({ ok: false, error: 'veto_allowance_without_vetoes' })
      expect(check({ handicap: [1, 1] }, parsed(pickBan()), 'running')).toEqual({ ok: false, error: 'veto_allowance_without_vetoes' })
    })

    it('counts none in the pool hint, and hides nothing from a Member', () => {
      expect(poolNeed({ gameCount: 10, teamCount: 2, selectionMode: 'pick_ban', vetoAllowance: null })).toEqual({ games: 10, vetoes: 0, bans: 0, extra: 1 })
      expect(settingsForViewer(parsed(pickBan()), { isHost: false, phase: 'poll' })).toEqual({ settings: parsed(pickBan()), vetoAllowanceHidden: false })
    })

    it('reads none from a stored row that holds some', () => {
      expect(settingsFromRow({ ...parsed(pickBan()), vetoAllowance: 3, handicap: [1, 2] })).toMatchObject({ vetoAllowance: null, handicap: null })
    })
  })

  describe('the wheel options and the Pool preview', () => {
    it('refuses a Hidden wheel and Loser\'s Advantage', () => {
      expect(errorOf(pickBan({ hiddenWheel: true }))).toBe('wheel_options_without_wheel')
      expect(errorOf(pickBan({ loserAdvantage: true }))).toBe('wheel_options_without_wheel')
      expect(errorOf(pickBan({ hiddenWheel: false, loserAdvantage: false }))).toBeNull()
    })

    it('fixes the Pool preview to on', () => {
      expect(poolAlwaysShown('pick_ban')).toBe(true)
      expect(parsed(pickBan({ poolPreview: true })).poolPreview).toBe(true)
      expect(errorOf(pickBan({ poolPreview: false }))).toBe('pool_preview_fixed')
      expect(check({ poolPreview: false }, parsed(pickBan()))).toEqual({ ok: false, error: 'pool_preview_fixed' })
    })

    it('drops a Hidden wheel, Loser\'s Advantage and a Pool preview that was off, each carried over from the mode before', () => {
      const hidden = parsed(payload({ selectionMode: 'lucky_wheel', hiddenWheel: true }))
      const advantage = parsed(payload({ selectionMode: 'lucky_wheel', loserAdvantage: true }))
      const quiet = parsed(payload({ poolPreview: false }))
      expect(check({ selectionMode: 'pick_ban' }, hidden)).toMatchObject({ ok: true, settings: { hiddenWheel: false, poolPreview: true } })
      expect(check({ selectionMode: 'pick_ban' }, advantage)).toMatchObject({ ok: true, settings: { loserAdvantage: false } })
      expect(check({ selectionMode: 'pick_ban' }, quiet)).toMatchObject({ ok: true, settings: { poolPreview: true } })
    })
  })
})

describe('isLosersPick', () => {
  it('is true for settings of Loser’s Pick only, and false without settings', () => {
    expect(isLosersPick({ selectionMode: 'losers_pick' })).toBe(true)
    expect(isLosersPick({ selectionMode: 'lucky_wheel' })).toBe(false)
    expect(isLosersPick({ selectionMode: 'admin_pick' })).toBe(false)
    expect(isLosersPick(null)).toBe(false)
    expect(isLosersPick(undefined)).toBe(false)
  })
})

describe('Veto time (#1123)', () => {
  const floors: SettingsFloors = { teamSize: 1, vetoAllowance: 0, handicap: [0, 0], gameCount: 0 }
  const parsed = (input: unknown) => {
    const result = parseSettings(input)
    if (!result.ok) throw new Error(result.error)
    return result.settings
  }
  const check = (change: unknown, from: EventSettings, phase: Phase = 'poll', roundBeingDrawn = false) => checkSettingsChange(from, change, { phase, floors: () => floors, roundBeingDrawn })
  const VETO_MODES = ['lucky_wheel', 'admin_pick', 'losers_pick'] as const

  it('starts at 30 seconds in every mode with Vetoes, Host pick too, so an Event that exists behaves as before', () => {
    expect(VETO_SECONDS_DEFAULT).toBe(30)
    for (const selectionMode of VETO_MODES) {
      expect(parsed(payload({ selectionMode })).vetoSeconds).toBe(30)
      expect(parsed(payload({ selectionMode, vetoSeconds: null })).vetoSeconds).toBe(30)
    }
    expect(defaultSettings().vetoSeconds).toBe(30)
  })

  it('takes whole seconds from 15 to 180 in steps of 15', () => {
    for (const vetoSeconds of [15, 30, 45, 90, 165, 180]) expect(parsed(payload({ selectionMode: 'lucky_wheel', vetoSeconds })).vetoSeconds).toBe(vetoSeconds)
  })

  it('refuses a time below 15, above 180 or off the step', () => {
    for (const vetoSeconds of [0, 14, 195, 20, 31, -15]) expect(errorOf(payload({ vetoSeconds }))).toBe('veto_time_range')
  })

  it.each([7.5, '30', true])('refuses %j as its value', (vetoSeconds) => {
    expect(errorOf(payload({ vetoSeconds }))).toBe('invalid_settings')
  })

  it('is none in a mode without Vetoes: Pick & Ban has none, and a sent one is refused', () => {
    expect(parsed(payload({ selectionMode: 'pick_ban' })).vetoSeconds).toBeNull()
    expect(parsed(payload({ selectionMode: 'pick_ban', vetoSeconds: null })).vetoSeconds).toBeNull()
    expect(errorOf(payload({ selectionMode: 'pick_ban', vetoSeconds: 30 }))).toBe('veto_time_without_vetoes')
  })

  it('changes until the Finish, during a Running Session and while a Veto window runs', () => {
    const current = parsed(payload({ selectionMode: 'lucky_wheel' }))
    expect(LOCKED_WHEN_RUNNING).not.toContain('vetoSeconds')
    expect(LOCKED_WHILE_DRAWN).not.toContain('vetoSeconds')
    expect(check({ vetoSeconds: 120 }, current, 'running')).toEqual({ ok: true, settings: { ...current, vetoSeconds: 120 } })
    expect(check({ vetoSeconds: 15 }, current, 'running', true)).toMatchObject({ ok: true, settings: { vetoSeconds: 15 } })
    expect(check({ vetoSeconds: 120 }, current, 'finished')).toEqual({ ok: false, error: 'wrong_phase' })
    expect(changedKeys(current, { ...current, vetoSeconds: 120 })).toEqual(['vetoSeconds'])
  })

  it('stays when the Host changes something else, the mode between two modes with Vetoes too', () => {
    const current = parsed(payload({ selectionMode: 'lucky_wheel', vetoSeconds: 90 }))
    expect(check({ gameCount: 12 }, current, 'running')).toMatchObject({ ok: true, settings: { gameCount: 12, vetoSeconds: 90 } })
    expect(check({ selectionMode: 'admin_pick' }, current)).toMatchObject({ ok: true, settings: { selectionMode: 'admin_pick', vetoSeconds: 90 } })
  })

  it('is dropped by a change to Pick & Ban, a sent one is refused there, and a change back starts at 30', () => {
    const current = parsed(payload({ selectionMode: 'lucky_wheel', vetoSeconds: 90 }))
    expect(check({ selectionMode: 'pick_ban' }, current)).toMatchObject({ ok: true, settings: { selectionMode: 'pick_ban', vetoSeconds: null } })
    expect(check({ selectionMode: 'pick_ban', vetoSeconds: 90 }, current)).toEqual({ ok: false, error: 'veto_time_without_vetoes' })
    const pickBan = parsed(payload({ selectionMode: 'pick_ban' }))
    expect(check({ vetoSeconds: 45 }, pickBan)).toEqual({ ok: false, error: 'veto_time_without_vetoes' })
    expect(check({ selectionMode: 'lucky_wheel' }, pickBan)).toMatchObject({ ok: true, settings: { selectionMode: 'lucky_wheel', vetoSeconds: 30 } })
  })

  describe('a stored row', () => {
    const stored = parsed(payload({ selectionMode: 'lucky_wheel', vetoSeconds: 90 }))

    it('reads back as it was stored', () => {
      expect(settingsFromRow(stored)).toEqual(stored)
    })

    it('reads a time that is not stored as 30 in a mode with Vetoes, and none under Pick & Ban', () => {
      expect(settingsFromRow({ ...stored, vetoSeconds: null })?.vetoSeconds).toBe(30)
      expect(settingsFromRow({ ...stored, vetoSeconds: undefined })?.vetoSeconds).toBe(30)
      expect(settingsFromRow({ ...parsed(payload({ selectionMode: 'pick_ban' })), vetoSeconds: 90 })?.vetoSeconds).toBeNull()
    })
  })
})
