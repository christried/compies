import type { BanView } from '~~/shared/stage'

// The Standings' pill after a Party's name while its catch-up turn is open (#1063, decision 1, 24-aufholjagd § Leaderboard, frames E1 and E2): „Bannt“ for
// a Party whose ban is open, „Hat gebannt“ for one that banned or passed while another Trailing Party still bans. It goes once every Party decided, so the
// Standings show it only while there is something to wait for. Loser's Pick (#1064) adds its „Sucht aus“ here.

/** What the pill says: `bans` „Bannt“, `banned` „Hat gebannt“. */
export type CatchupPill = 'bans' | 'banned'

/** The pills of the Event read's ban turn, by team; empty while no Party bans. */
export function banPills(bans: Pick<BanView, 'parties'> | null | undefined): Partial<Record<number, CatchupPill>> {
  const parties = bans?.parties ?? []
  if (!parties.some(party => party.state === 'open')) return {}
  return Object.fromEntries(parties.map(party => [party.team, party.state === 'open' ? 'bans' : 'banned']))
}
