import { describe, expect, it } from 'vitest'
import { eventPreset } from '../../shared/game'

// What the „Spiele“ step presets the game browser to (#690).
const teams = (teamCount: number, teamSize: number) => eventPreset({ format: 'teams', teamCount, teamSize })
const ffa = (players: number) => eventPreset({ format: 'ffa', teamCount: players, teamSize: 1 })

describe('eventPreset', () => {
  it('is one against one for two teams of one', () => {
    expect(teams(2, 1)).toEqual({ suitability: 'one_v_one', players: 2 })
  })

  it('is Teams with the team count times the Team size otherwise', () => {
    expect(teams(2, 2)).toEqual({ suitability: 'teams', players: 4 })
    expect(teams(2, 3)).toEqual({ suitability: 'teams', players: 6 })
    expect(teams(8, 3)).toEqual({ suitability: 'teams', players: 24 })
  })

  it('is Teams for three teams of one: one against one is only two teams of one', () => {
    expect(teams(3, 1)).toEqual({ suitability: 'teams', players: 3 })
  })

  it('does not cap the players at what the stepper offers (a pure case: 8 teams of 6)', () => {
    expect(teams(8, 6)).toEqual({ suitability: 'teams', players: 48 })
  })

  // Free-for-all (#1055, GLOSSARY: Suitability): free-for-all at the number of Players, and one against one as well with two.
  it('is free-for-all and one against one together for free-for-all with two Players', () => {
    expect(ffa(2)).toEqual({ suitability: ['ffa', 'one_v_one'], players: 2 })
  })

  it('is free-for-all alone from three Players on, up to eight', () => {
    expect(ffa(3)).toEqual({ suitability: 'ffa', players: 3 })
    expect(ffa(8)).toEqual({ suitability: 'ffa', players: 8 })
  })
})
