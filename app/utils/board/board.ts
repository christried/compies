import type { Place } from '~~/shared/board'
import type { BoardTeam, MemberView } from '~~/shared/event'
import { teamDisplayName } from '~~/shared/team-name'
import { shownPerson } from '../common/shown-person'
import type { Translate } from '../setup/settings-summary'

// The Game board's pure client parts (#160): the key a zone is known by in the DOM, and the name a team is shown with (#161).

/** The key of a place: the `data-drop-zone` of its zone, and what tells two places apart. */
export function placeKey(place: Place): string {
  return place.zone === 'team' ? `team-${place.team}` : place.zone
}

/** The place a `data-drop-zone` key stands for, or null for a key that is none. */
export function placeFromKey(key: string | undefined): Place | null {
  if (key === 'stands') return { zone: 'stands' }
  const team = /^team-(\d+)$/.exec(key ?? '')
  return team ? { zone: 'team', team: Number(team[1]) } : null
}

/**
 * The name a team is shown with (#161): its Team name when it has one (a BoardTeam from the Event read), else the Team
 * colour's name („Team Rot“), the rule of shared/team-name.ts with vue-i18n's copy. A bare position is always the colour's name. The
 * Activity feed's entries store the Team name of their moment (#440) and show that; a bare position is only the colour of a stored null
 * and of an entry from before 0.12 that never named a team by a name.
 */
export function teamName(team: BoardTeam | number, t: Translate): string {
  const [own, position] = typeof team === 'number' ? [null, team] : [team.name, team.position]
  return teamDisplayName(own, position, { defaultName: color => t('team.defaultName', { color }), colorName: at => colourName(at, t) })
}

/** The Team colour's name at `position` („Rot“, GLOSSARY: Team colour): the one spelling of `team.colors.{n}`. */
export function colourName(position: number, t: Translate): string {
  return t(`team.colors.${position}`)
}

/** The name of the team at `position`: its Team name when `teams` has it with one, else the Team colour's name (#288). */
export function teamNameAt(teams: readonly BoardTeam[], position: number, t: Translate): string {
  return teamName(teams.find(team => team.position === position) ?? position, t)
}

/**
 * The name of a free-for-all Party at `position` (#1055, spec #1053 story 28): its Player's Display name (`shownPerson`), or the Team colour's
 * name („Rot“) while its Seat is free. No Team word, no „Team“: a Player is never called a team.
 */
export function seatNameAt(members: readonly Pick<MemberView, 'name' | 'deleted' | 'zone' | 'team'>[], position: number, t: Translate): string {
  const player = members.find(member => member.zone === 'team' && member.team === position)
  return player ? shownPerson(player, t).name : colourName(position, t)
}

/** A Seat's label (#1056, GLOSSARY: Seat, UI „Slot“): „Slot Rot“, wherever a place on the free-for-all board is named. */
export function seatLabelAt(position: number, t: Translate): string {
  return t('board.seat', { color: colourName(position, t) })
}

/** A Seat as assistive technology hears it, with who sits there: „Slot Rot: Kitty“, or „Slot Rot, frei“ while `player` is null. */
export function seatStateLabel(position: number, player: string | null, t: Translate): string {
  const color = colourName(position, t)
  return player === null ? t('board.seatFree', { color }) : t('board.seatTaken', { color, name: player })
}

/**
 * The name of a place on the Game board at `position` (the Chat's place label, the board's announcements and its lost race): the Seat's label in
 * free-for-all („Slot Rot“), the team's Party name in Teams (`partyName`, from `useParties`).
 */
export function placeNameAt(position: number, ffa: boolean, partyName: (position: number) => string, t: Translate): string {
  return ffa ? seatLabelAt(position, t) : partyName(position)
}
