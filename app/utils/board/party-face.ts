import type { ArchiveWinner } from '~~/shared/archive'
import type { BoardTeam, EventView, MemberView } from '~~/shared/event'
import type { Format } from '~~/shared/settings'
import { shownPerson } from '../common/shown-person'
import type { Translate } from '../setup/settings-summary'
import { colourName, seatNameAt, teamName, teamNameAt } from './board'

// How a Party is shown (#1057, spec #1053 § A Party's face; GLOSSARY: Party, Team name, Team colour): the one place that decides it. In Teams a
// Party is its team, by its Team name; in free-for-all it is its Player, by their Display name and Profile picture, and the colour name while its
// Seat is free. The Team colour belongs to the position in both Formats, so every face carries its `position` for the mark, the ring and the band.
// The Standings, the Spielverlauf, the Result entry, the Veto bar and window, the Bonus Veto sheet and the early Finish ask here, through
// `useParties`; the Activity feed asks for an entry's moment (`app/utils/chat/activity.ts`).

/** What the rule reads: the Format, the teams with their Team names, the Members with their Seats, and who looks. */
export interface Parties {
  format: Format
  teams: readonly BoardTeam[]
  members: readonly Pick<MemberView, 'id' | 'name' | 'image' | 'deleted' | 'zone' | 'team'>[]
  /** The viewer's User id, for the own Party's „Du“; null where nobody's own Party is marked. */
  viewerId: string | null
}

/**
 * A Party as it is shown. `team`: a team of the Teams Format. `player`: a free-for-all Party with its Player (a Deleted User reads „Gelöschtes
 * Konto“ with the neutral picture, ADR 0020); `own` is the viewer's. `free`: a free-for-all Party whose Seat nobody has, by its colour name.
 */
export type PartyFace
  = | { kind: 'team', position: number, name: string }
    | { kind: 'player', position: number, userId: string, name: string, image: string | null, deleted: boolean, own: boolean }
    | { kind: 'free', position: number, name: string }

/** The face of the Party at `position`. */
export function partyFace(position: number, parties: Parties, t: Translate): PartyFace {
  if (parties.format !== 'ffa') return { kind: 'team', position, name: teamNameAt(parties.teams, position, t) }
  // The name is `seatNameAt`'s, the one rule for a free-for-all Party's name (the setup's Handicap list asks it too).
  const name = seatNameAt(parties.members, position, t)
  const player = parties.members.find(member => member.zone === 'team' && member.team === position)
  if (!player) return { kind: 'free', position, name }
  const { image, deleted } = shownPerson(player, t)
  return { kind: 'player', position, userId: player.id, name, image, deleted, own: player.id === parties.viewerId }
}

/** Whether a face is the viewer's own Party: only a free-for-all Player can be (its „Du“, the own row's fill, the own tile's border). */
export function isOwn(face: PartyFace | null | undefined): boolean {
  return face?.kind === 'player' && face.own
}

/**
 * The name of an Archive card's Winner (#1058), by the same rule for a card that reads no Event: its Team name in Teams; in free-for-all the Player
 * who sat on the Seat at the Finish (`shownPerson`, a Deleted User „Gelöschtes Konto“), or the colour's name while it was empty, as the Award
 * ceremony and the Share image say it.
 */
export function archiveWinnerName(winner: ArchiveWinner, ffa: boolean, t: Translate): string {
  if (!ffa) return teamName(winner, t)
  return winner.player ? shownPerson(winner.player, t).name : colourName(winner.position, t)
}

/** What the rule reads, off an Event read. An Event that was never set up has no Format and reads as Teams. */
export function partiesOf(view: Pick<EventView, 'teams' | 'members' | 'viewerId'> & { settings: { format: Format } | null }): Parties {
  return { format: view.settings?.format ?? 'teams', teams: view.teams, members: view.members, viewerId: view.viewerId }
}
