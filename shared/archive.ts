import type { PairingPlan } from './pairing-plan'

/**
 * A Party on rank 1 of a finished Event (#883). `name` is the Team name (BoardTeam's): null = the Team colour's name, which the client shows. In
 * free-for-all only (#1058), `player` is the Party's Player, by the name a read shows (`readPerson`: empty with `deleted` for a Deleted User).
 */
export interface ArchiveWinner { position: number, name: string | null, player?: { name: string, deleted?: true } }

/** One finished Event in the Archive (`GET /api/archive`, #882). Times are UTC ISO strings. */
export interface ArchiveEntry {
  slug: string
  name: string
  /** When the Host finished the Event; null only for a hand-edited row (it is listed last and shows no date). */
  finishedAt: string | null
  /** The Event's team count and size, with `format: 'ffa'` for a free-for-all Event (#1058) and the Pairing plan of a bracket (#693); null for an Event from before 1.3 whose settings were never set. */
  format: { format?: 'ffa', teamCount: number, teamSize: number, pairingPlan?: PairingPlan } | null
  /** Rounds with a Result (`rounds.resultAt` not null). */
  gameCount: number
  memberCount: number
  isHost: boolean
  /** The viewer has a team seat (`event_members.team` is not null); false = on the Stands. */
  seated: boolean
  /** The Award ceremony has been started at least once and no run is going at the moment of the read (#883). The same for every viewer. */
  resultOpen: boolean
  /**
   * Only when `resultOpen`: the Parties on rank 1 (`leadersOf`), ascending by `position`; more than one is „Unentschieden“. Empty when there is
   * nothing to show (no settings, no Result). A closed entry does not carry the key, nor anything derived from it (CODING_STANDARDS § Secrecy).
   */
  winners?: ArchiveWinner[]
  /** Only when `resultOpen`: the viewer's rank (`Standing.rank`, shared as it is), null for a Member on the Stands. Absent on a closed entry. */
  rank?: number | null
}

export interface ArchiveView { events: ArchiveEntry[] }

/** The Archive's chips (#885): „Alle“, „Gewonnen“ (`won`), „Als Host“ (`host`). */
export type ArchiveChip = 'all' | 'won' | 'host'
export const ARCHIVE_CHIPS: readonly ArchiveChip[] = ['all', 'won', 'host']
export interface ArchiveFilters { chip: ArchiveChip, q: string }

/** „Als Host“ for a User who hosts none of the entries reads as „Alle“ (#885): an old address or a refetch never leaves a chip that is not offered. */
export function archiveChip(chip: ArchiveChip, entries: ArchiveEntry[]): ArchiveChip {
  return chip === 'host' && !entries.some(entry => entry.isHost) ? 'all' : chip
}

/**
 * The entries the chip and the search leave, in the server's order (#885). „Gewonnen“: the result is open and the viewer's rank is the first (an „Unentschieden“
 * shares it; a closed entry has no `rank`, a Member on the Stands has null). The search is a part of the name, case and outer spaces ignored (`filterGames`' rule).
 */
export function filterArchive(entries: ArchiveEntry[], filters: ArchiveFilters): ArchiveEntry[] {
  const chip = archiveChip(filters.chip, entries)
  const term = filters.q.trim().toLocaleLowerCase('de')
  return entries.filter((entry) => {
    if (chip === 'won' && !(entry.resultOpen && entry.rank === 1)) return false
    if (chip === 'host' && !entry.isHost) return false
    return !term || entry.name.toLocaleLowerCase('de').includes(term)
  })
}
