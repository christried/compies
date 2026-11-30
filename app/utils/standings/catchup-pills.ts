import type { BanView, PickView } from '~~/shared/stage'

// The Standings' pill after a Party's name while its catch-up turn is open (#1063, #1064, decision 1, 24-aufholjagd § Leaderboard, frames E1 to E3): „Bannt“
// for a Party whose ban is open, „Hat gebannt“ for one that banned or passed while another Trailing Party still bans, „Sucht aus“ for the one Party that picks
// under Loser's Pick. It goes once every Party decided, so the Standings show it only while there is something to wait for; the wheel's turn has none.

/** What the pill says: `bans` „Bannt“, `banned` „Hat gebannt“, `picks` „Sucht aus“. */
export type CatchupPill = 'bans' | 'banned' | 'picks'

type Pills = Partial<Record<number, CatchupPill>>

/** The pills of the Event read's ban turn, by team; empty while no Party bans. */
export function banPills(bans: Pick<BanView, 'parties'> | null | undefined): Pills {
  const parties = bans?.parties ?? []
  if (!parties.some(party => party.state === 'open')) return {}
  return Object.fromEntries(parties.map(party => [party.team, party.state === 'open' ? 'bans' : 'banned']))
}

/** The pills of both rules, by team (an Event has at most one of them): what the Leaderboard takes as `catchup`. */
export function catchupPills({ bans, picks }: { bans?: Pick<BanView, 'parties'> | null, picks?: Pick<PickView, 'closed' | 'picker'> | null }): Pills {
  const picking = picks && picks.closed === null && picks.picker !== null ? { [picks.picker]: 'picks' as const } : {}
  return { ...banPills(bans), ...picking }
}
