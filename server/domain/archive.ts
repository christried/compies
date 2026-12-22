import type { ArchiveEntry, ArchiveWinner } from '../../shared/archive'
import { composeTeamNames, seatedPlayers, type TeamMember, type Zone } from '../../shared/board'
import { ceremonyRunning } from '../../shared/ceremony'
import { leadersOf } from '../../shared/finish'
import type { Instant } from '../../shared/instant'
import type { Pairing, PairingPlan } from '../../shared/pairing-plan'
import type { ResultPlace } from '../../shared/results'
import { isFfa, settingsFromRow, type Format } from '../../shared/settings'
import { ceremonyShownOf, ceremonyViewOf, type CeremonyRow } from './ceremony'
import { standingOf } from './pairings'

// Archive rules (#882, #883, spec #683). Pure functions: the read loads the rows and passes them in, and the clock with them (ADR 0013).

/** What the list needs of one finished Event's row, with the viewer's own seat (`team` is null on the Stands). */
export interface ArchiveRow {
  slug: string
  name: string
  finishedAt: Date | null
  hostId: string
  teamCount: number | null
  teamSize: number | null
  team: number | null
  /** The Event's Format column; null for an Event whose settings were never set. */
  format?: Format | null
  /** The Event's Pairing plan column (#693); null for one in which every Party plays every Round. */
  pairingPlan?: PairingPlan | null
}

/** A Member as a free-for-all Party's Player needs them (#1058): their Seat and their name as a read shows it (`readPerson`). */
export interface ArchivePerson { zone: Zone, team: number | null, name: string, deleted?: true }

/** What a card may show of the result once it is open (#883): the Winners and the viewer's own rank. */
export interface ArchiveResult { winners: ArchiveWinner[], rank: number | null }

/**
 * The columns the result of an entry is derived from: the ceremony's and the settings' (`CeremonyRow`) and the viewer's seat. `gameCount` here is
 * the Game count the settings plan, never the Rounds played (the entry's own `gameCount`).
 */
export type ArchiveResultRow = CeremonyRow & { ceremonyShown: boolean } & Pick<ArchiveRow, 'team'>

/**
 * One entry of the Archive. `format` is set only when both settings columns are (an Event from before 1.3 has neither), and says `ffa` for a
 * free-for-all Event, whose card counts its Players (#1058), and carries the Pairing plan of one that has it (#693); `seated` is a
 * team seat, which the schema ties to the zone `team`, so the legacy zone `bench` reads as the Stands. `result` is `archiveResult`'s: null
 * is a closed entry, which gets no `winners` and no `rank` key at all (#883, CODING_STANDARDS § Secrecy).
 */
export function archiveEntry({ row, gameCount, memberCount, viewerId, result }: {
  row: ArchiveRow
  gameCount: number
  memberCount: number
  viewerId: string
  result: ArchiveResult | null
}): ArchiveEntry {
  return {
    slug: row.slug,
    name: row.name,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    format: row.teamCount !== null && row.teamSize !== null ? { ...(row.format === 'ffa' && { format: 'ffa' as const }), teamCount: row.teamCount, teamSize: row.teamSize, ...(row.pairingPlan && { pairingPlan: row.pairingPlan }) } : null,
    gameCount,
    memberCount,
    isHost: row.hostId === viewerId,
    seated: row.team !== null,
    resultOpen: result !== null,
    ...result,
  }
}

/**
 * Whether the result of a finished Event is open (#883): the Award ceremony has been started at least once (`shown`, `ceremonyShownOf`) and no
 * run is going at `now`. `endsAt` is the end of the latest run, null when no run is known (a stored flag without a start, or no settings), which
 * counts as over. The lead counts as running, and the instant `endsAt` itself is over (`ceremonyRunning`).
 */
export function resultOpen({ shown, endsAt, now }: { shown: boolean, endsAt: Instant | null, now: Date }): boolean {
  return shown && (endsAt === null || !ceremonyRunning({ endsAt }, now.getTime()))
}

/**
 * The result of one entry: null while it is closed, else the Winners (the Parties on rank 1 with their Team names) and the viewer's rank. The
 * Standings are the Event page's own (`standingOf` from the Rounds' Places, one list per Round with a Result, or from the Event's `pairings`, #693), and the run's end is
 * `ceremonyViewOf`'s, from the Winner count of those Standings, so the card opens exactly when the page's ceremony has ended (#883). Nothing is
 * worked out for an Event whose ceremony was never started. With no settings or no Round with a Result there is nothing to show: every Party would
 * lead at 0 points, as the page's `leadingTeams` guards (`hasResults`), so the result is open and empty. `members` and `stored` are the
 * Event's Member rows and `event_teams` rows, for `composeTeamNames`. In free-for-all (#1058) a Winner is also named by its `player`: the Member
 * on its Seat among `people` (`seatedPlayers`), who is whoever was in the Party at the Finish, since a finished Event's rows are frozen.
 */
export function archiveResult({ row, groups, pairings = null, members, people = [], stored, now }: {
  row: ArchiveResultRow
  groups: readonly (readonly Pick<ResultPlace, 'team' | 'place'>[])[]
  /** The Event's Pairings (`pairingsOf`); null for an Event without a Pairing plan. */
  pairings?: readonly Pairing[] | null
  members: readonly TeamMember[]
  /** The Members by their shown names, for a free-for-all Event's Winners. */
  people?: readonly ArchivePerson[]
  stored: readonly { position: number, frozenName: string | null }[]
  now: Date
}): ArchiveResult | null {
  const shown = ceremonyShownOf(row)
  if (!shown) return null
  const settings = settingsFromRow(row)
  const standings = settings === null ? [] : standingOf(settings, pairings, groups).standings
  const leaders = leadersOf(standings)
  if (!resultOpen({ shown, endsAt: ceremonyViewOf(row, leaders.length)?.endsAt ?? null, now })) return null
  // A finished bracket has its winner, even when Walkovers alone decided it.
  if (settings === null || (groups.length === 0 && pairings === null)) return { winners: [], rank: null }
  const names = composeTeamNames({ members, teamCount: settings.teamCount, stored })
  const players = isFfa(settings) ? seatedPlayers(people, settings.teamCount) : null
  return {
    winners: leaders.map((position) => {
      const winner = { position, name: names.find(team => team.position === position)?.name ?? null }
      const seated = players?.find(seat => seat.position === position)?.member
      return seated ? { ...winner, player: { name: seated.name, ...(seated.deleted && { deleted: true as const }) } } : winner
    }),
    rank: standings.find(standing => standing.team === row.team)?.rank ?? null,
  }
}

/** The list's order: the newest Finish first, an Event without one last, a tie by creation (newest first). A new array; the input stays as it was. */
export function arrangeArchive<T extends { finishedAt: Date | null, createdAt: Date }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.finishedAt && b.finishedAt) {
      const byFinish = b.finishedAt.getTime() - a.finishedAt.getTime()
      if (byFinish !== 0) return byFinish
    }
    else if (a.finishedAt || b.finishedAt) {
      return a.finishedAt ? -1 : 1
    }
    return b.createdAt.getTime() - a.createdAt.getTime()
  })
}
