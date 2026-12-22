// The Game board rules (GLOSSARY: Game board, Team choice, Stands; spec #153 § Game board rules module, #160).
// Pure, so the server enforces them and the board's MoveToMenu shows the same reasons. The Worker reaches this file
// through shared/realtime.ts (the `Place` in `member.moved`), so it imports nothing outside shared/. It keeps places, moves,
// seats, Team names and states; a Session's state and the start rule are in shared/session-state.ts (#226).

import { isRecord } from './record'

/** What the board needs of an Event's settings (EventSettings has it). Declared here so this file imports nothing but shared/record. */
export interface BoardSettings { teamCount: number, teamSize: number }

/**
 * The zones a Member row can stand in; the schema's `member_zone` enum, the Event read and `placeOf` spell it from here (review 1.4 A9).
 * `bench` is legacy (#437): only the deployment before 0.12 writes it, and the code reads it as the Stands.
 */
export const ZONES = ['bench', 'stands', 'team'] as const
export type Zone = (typeof ZONES)[number]

/** Where a Member stands on the Game board: the Stands (Tribüne) or a team by its position (1..team count). The board knows no Bench (#437). */
export type Place = { zone: 'stands' } | { zone: 'team', team: number }

/** The zone of a Place: what the Event read sends and the board draws. */
export type PlaceZone = Place['zone']

/**
 * The place a Member row stands for (the Event read's and the table's `zone` and `team`). `team` is set exactly when the zone
 * is `team`: the DB check `event_members_team_zone_check` makes a `team` row with a null `team` impossible, so the Stands
 * fallback for it is a defensive default and no row the table holds reaches it (A9). Everything else is the Stands, a legacy
 * `bench` row too (#437: the deployment before 0.12 may write one until the switch-over).
 */
export function placeOf(row: { zone: Zone, team: number | null }): Place {
  return row.zone === 'team' && row.team !== null ? { zone: 'team', team: row.team } : { zone: 'stands' }
}

/** Why a move is refused. `teams_locked` needs `started`: the first Session has started (#164). */
export type MoveRejection = 'host_only' | 'already_there' | 'no_such_team' | 'team_choice_closed' | 'teams_locked' | 'team_full'

/** Why a swap is refused: a move's reasons, or `seat_changed` when the board is no longer the one the Host saw (#1120), which `seatsChanged` asks for the Host's other actions. */
export type SwapRejection = MoveRejection | 'seat_changed'

/** Players per team position (missing = nobody). */
export type Seats = Readonly<Record<number, number>>

/**
 * Whether Players may move into and out of teams on their own (Team choice): the Event is set up, a Session has a
 * Date, and the first Session has not started. Reopening the only Date closes it again, and moves nobody (moveRejection
 * only gates moves).
 */
export function teamChoiceOpen({ settings, hasDatedSession, started }: { settings: BoardSettings | null, hasDatedSession: boolean, started: boolean }): boolean {
  return settings !== null && hasDatedSession && !started
}

export interface MoveCheck {
  actorId: string
  actorIsHost: boolean
  /** The Member who moves. */
  userId: string
  from: Place
  to: Place
  settings: BoardSettings | null
  teamChoiceOpen: boolean
  /** The first Session has started. */
  started: boolean
  seats: Seats
}

function samePlace(a: Place, b: Place): boolean {
  return a.zone === b.zone && (a.zone !== 'team' || (b.zone === 'team' && a.team === b.team))
}

/**
 * The reason a move is refused, or null when it may happen. A Player moves only themselves, and into or out of a team
 * only while Team choice is open (a team is the only place that is not free); the Host moves anyone at any time, within the
 * Team size.
 */
export function moveRejection({ actorId, actorIsHost, userId, from, to, settings, teamChoiceOpen: choiceOpen, started, seats }: MoveCheck): MoveRejection | null {
  if (!actorIsHost && actorId !== userId) return 'host_only'
  if (samePlace(from, to)) return 'already_there'
  if (to.zone === 'team' && (settings === null || !Number.isInteger(to.team) || to.team < 1 || to.team > settings.teamCount)) return 'no_such_team'
  if (!actorIsHost && (from.zone === 'team' || to.zone === 'team')) {
    if (started) return 'teams_locked'
    if (!choiceOpen) return 'team_choice_closed'
  }
  if (to.zone === 'team' && settings !== null && (seats[to.team] ?? 0) >= settings.teamSize) return 'team_full'
  return null
}

/**
 * Whether a move that `moveRejection` refuses for a taken Seat is a swap instead (#1120): the Host puts somebody onto a Seat of a free-for-all Event
 * that has its Player. From another Seat the two change places; from the Stands the Seat's Player goes there. A team in Teams is never swapped into.
 */
export function movesBySwap({ actorIsHost, ffa }: { actorIsHost: boolean, ffa: boolean }, rejection: string | null): boolean {
  return ffa && actorIsHost && rejection === 'team_full'
}

export interface SwapCheck extends MoveCheck {
  ffa: boolean
  /** Where the Host saw the Member who moves, and whom they saw on the Seat. */
  seen: { from: Place, swapWith: string }
  /** Who sits on the Seat now; null while it is free. */
  occupant: string | null
}

/**
 * The reason a swap is refused, or null when it may happen (#1120). The Host names the two people and where the one who moves stood: when either has
 * moved, left or lost the Seat meanwhile, nobody moves (`seat_changed`), since the Host decided on a board that is gone.
 */
export function swapRejection({ ffa, seen, occupant, ...move }: SwapCheck): SwapRejection | null {
  const rejection = moveRejection(move)
  if (rejection !== null && !movesBySwap({ actorIsHost: move.actorIsHost, ffa }, rejection)) return rejection
  return occupant === seen.swapWith && samePlace(move.from, seen.from) ? null : 'seat_changed'
}

/** The Players per team position of these places (the Stands count for no team). */
export function countSeats(places: readonly Place[]): Seats {
  const seats: Record<number, number> = {}
  for (const place of places) {
    if (place.zone === 'team') seats[place.team] = (seats[place.team] ?? 0) + 1
  }
  return seats
}

/** A Player's seat in a team as the Team name needs it: their Team word (if any) and when they took the seat (ms since the epoch). */
export interface TeamSeat { word: string | null, joinedAt: number }

/** The Team words of a team's seats in the order their Players joined it (#161); Players without a word add none. */
export function teamWords(seats: readonly TeamSeat[]): string[] {
  return seats
    .filter((seat): seat is { word: string, joinedAt: number } => seat.word !== null)
    .sort((a, b) => a.joinedAt - b.joinedAt)
    .map(seat => seat.word)
}

/**
 * The Team name (GLOSSARY: Team name, #161, #438). `frozen` undefined means the name is composed from its words in the
 * order given (teamWords), joined by a space. A value is what `event_teams.frozen_name` holds, read only in an Event
 * finished before 0.12 (the previous deployment may still write rows): the string, or null for the Team colour's name,
 * which stays null even when words exist. Null means the client shows the Team colour's name.
 */
export function composedTeamName({ frozen, words }: { frozen?: string | null, words: readonly string[] }): string | null {
  if (frozen !== undefined) return frozen
  return words.length === 0 ? null : words.join(' ')
}

/** A Member as the Team name needs them: their team position, Team word and the moment they took the seat (database columns). */
export interface TeamMember { team: number | null, teamWord: string | null, teamJoinedAt: Date | null }

/**
 * The Team name of one team from the Event's Members (composedTeamName of its words, teamWords): the Event read shows it
 * (#161). `frozen` is the stored name of a finished Event (#438), or undefined: then the name is composed.
 */
export function composeTeamName(members: readonly TeamMember[], position: number, frozen?: string | null): string | null {
  const seats = members
    .filter(member => member.team === position)
    .map(member => ({ word: member.teamWord, joinedAt: member.teamJoinedAt?.getTime() ?? 0 }))
  return composedTeamName({ frozen, words: teamWords(seats) })
}

/**
 * The Team names of the teams the settings call for (#161, #438; the Archive's too, #883): the one composition, so the Event read and the
 * Archive agree. `stored` are the rows of `event_teams`, read only in a finished Event (`null`: the Event is not finished, so no stored name counts): a
 * stored name counts only for a team that has a row, and null there is the Team colour's name even when words exist.
 */
export function composeTeamNames({ members, teamCount, stored }: {
  members: readonly TeamMember[]
  teamCount: number
  stored: readonly { position: number, frozenName: string | null }[] | null
}): { position: number, name: string | null }[] {
  return Array.from({ length: teamCount }, (_, index) => {
    const position = index + 1
    const row = stored?.find(team => team.position === position)
    return { position, name: composeTeamName(members, position, row?.frozenName) }
  })
}

/**
 * The Players of a free-for-all Event's Parties (#1058, spec #1053 § A Party's face): for each position up to `teamCount` whose Seat is taken, the
 * Member on it, in position order. A finished Event's rows are frozen, so at the Finish this is who won (GLOSSARY: Winner, whoever is in the Party
 * at the Finish). Beside `composeTeamNames`, the Teams rule: the Share image and the Archive's Winners name a free-for-all Party by it. Generic over
 * the row, so a caller keeps the name fields its read selected; a legacy `bench` row sits on no Seat (`placeOf`).
 */
export function seatedPlayers<M extends { zone: Zone, team: number | null }>(members: readonly M[], teamCount: number): { position: number, member: M }[] {
  return Array.from({ length: teamCount }, (_, index) => index + 1).flatMap((position) => {
    const member = members.find((row) => {
      const place = placeOf(row)
      return place.zone === 'team' && place.team === position
    })
    return member ? [{ position, member }] : []
  })
}

/** Who sat on a position when the Host decided something about its Party (#1120); null while the Seat was free. */
export interface SeenSeat { team: number, userId: string | null }

/** Every Seat up to `teamCount` with its Player, as the Host's page shows them: what it sends along with an action that names Parties by position. */
export function seatsNow(members: readonly { id: string, zone: Zone, team: number | null }[], teamCount: number): SeenSeat[] {
  const seated = new Map(seatedPlayers(members, teamCount).map(({ position, member }) => [position, member.id]))
  return Array.from({ length: teamCount }, (_, index) => ({ team: index + 1, userId: seated.get(index + 1) ?? null }))
}

/**
 * Whether one of the Seats the Host saw has another Player by now, or none (#1120). In free-for-all a swap carries a Party to another position, so a Result
 * or a Bonus Veto that names positions would reach somebody the Host did not mean: it is refused with `seat_changed`.
 */
export function seatsChanged(seen: readonly SeenSeat[], members: readonly { id: string, zone: Zone, team: number | null }[]): boolean {
  const onSeat = new Map(members.flatMap((member) => {
    const place = placeOf(member)
    return place.zone === 'team' ? [[place.team, member.id] as const] : []
  }))
  return seen.some(({ team, userId }) => (onSeat.get(team) ?? null) !== userId)
}

/** The team position a request names in its path (N5): a whole number from 1, or null. Its range is the Event's team count, checked by the caller. */
export function parseTeamPosition(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null
  const position = Number(raw)
  return position >= 1 ? position : null
}

/** The place a request names, or null when it is none: the Stands, and for `team` a whole position (its range is moveRejection's). */
export function parsePlace(value: unknown): Place | null {
  if (!isRecord(value)) return null
  const { zone, team } = value
  // `bench` is what an old browser tab still sends (#437): the Stands.
  if (zone === 'stands' || zone === 'bench') return { zone: 'stands' }
  if (zone === 'team' && typeof team === 'number' && Number.isInteger(team)) return { zone, team }
  return null
}
