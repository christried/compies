import type { EventSettings } from '../../shared/settings'

/** A valid settings payload for POST /api/e (#144): 2 teams of 3, linear points, Host pick, 10 Games. The Pool preview is left out, as a payload may (#225): it defaults to on, and to off under a Hidden wheel. So are the Handicap (#817) and Loser's Advantage (#666): they default to off. And the Veto time (#1123): it defaults to 30 s in a mode with Vetoes. */
export const TEST_SETTINGS: Omit<EventSettings, 'poolPreview' | 'handicap' | 'loserAdvantage' | 'vetoSeconds' | 'pairingPlan'> = {
  format: 'teams',
  teamCount: 2,
  teamSize: 3,
  gameCount: 10,
  pointsTable: { preset: 'linear', values: [1, 0] },
  selectionMode: 'admin_pick',
  hiddenWheel: false,
  vetoAllowance: null,
  turnSeconds: null,
}
