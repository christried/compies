// The Activity feed (GLOSSARY: Activity feed, spec #153, #159): the types the table, the API and the room share.
// An entry's params hold ids, numbers, instants and places only, never a game's name, image or video, so a Hidden wheel
// stays hidden in the feed (spec stories 69, 71); ActivityParams checks that at compile time (#226, review 1.4 A6). The one wide
// string is a Team name under the key `teamNames` (#440, ADR 0016): it is composed from Team words, which every Member sees anyway.
// Beside it, in free-for-all, `partyPlayers` holds the User id of the Player on each named Seat (#1057): an id, never a name.

import type { Place } from './board'
import { isRecord } from './record'

/**
 * Every entry type. The database enum is built from this list, so a new type needs an enum migration: one per Release,
 * which adds every type the Release writes (0.7: the six after `team_size_changed`, migration 0016, #226; 0.8: the three at the end,
 * migration 0022, #273; 0.28: `vetoes_changed`, migration 0050, #1051; 0.30: the six after it, migration 0051, #666: the ban's three, and
 * Loser's Pick's three, #665; 0.31: the three at the end, migration 0053, #1068: a turn's ban and pick, and „Herausnehmen“, which #1070 writes).
 */
export const ACTIVITY_TYPES = [
  'member_joined',
  'member_moved',
  'date_set',
  'date_rescheduled',
  'date_reopened',
  'session_added',
  'session_removed',
  'session_started',
  'session_ended',
  'team_name_reset',
  'game_count_changed',
  'team_size_changed',
  'game_drawn',
  'vetoes_revealed',
  'game_set',
  'game_put_back',
  'bonus_veto_granted',
  'coin_tossed',
  'result_entered',
  'result_corrected',
  'event_finished',
  'member_removed',
  'vetoes_changed',
  'ban_turn',
  'game_banned',
  'ban_passed',
  'pick_turn',
  'game_picked',
  'wheel_decides',
  'turn_game_banned',
  'turn_game_picked',
  'pick_taken_out',
  'pairings_drawn',
  'walkover_given',
  'walkover_revoked',
  'turn_dropped',
] as const
export type ActivityType = (typeof ACTIVITY_TYPES)[number]

/**
 * The entry types whose entry waits for its instant (#229, spec #218 § Deadlines): written with `at` set to the instant they
 * may be read from, not published, and left out of the feed until then (the clients refetch it when the instant passes). The
 * others have an `at` the database stamps, which a test clock must not hide. `vetoes_revealed` (#231) waits for the end of its
 * Veto window, `coin_tossed` (#235) for the coin's landing. recordActivity takes `at` for exactly these types (review 0.7, F16).
 */
export const INSTANT_ACTIVITY_TYPES = ['game_drawn', 'vetoes_revealed', 'coin_tossed'] as const satisfies readonly ActivityType[]
export type InstantActivityType = (typeof INSTANT_ACTIVITY_TYPES)[number]

/**
 * The Team names an entry names (#440), keyed by the team's position as a string (JSON keys are strings): the name the team had
 * (the Team words in the order their Players joined), or `null` for a team without words, which the client shows by its colour.
 * It holds exactly the teams the entry's sentence names (`activityTeams`).
 */
export type TeamNames = Record<string, string | null>

/**
 * The Players of the free-for-all Parties an entry names (#1057, spec #1053 story 27, ADR 0016), keyed like `TeamNames`: the User id of the Player
 * who was on the Seat right before the change the entry records, or `null` for a Seat nobody had (the client shows its colour name). Only an
 * entry of a free-for-all Event has it, so its presence is what tells the client that the entry's Parties are Players. The read resolves each id
 * to the Display name the User has now (`activityPeople`), as the Display name's rule says.
 */
export type PartyPlayers = Record<string, string | null>

/**
 * The entry types whose sentence may name a team, and so store its Team name (#440). `recordActivity` demands `teamNames` for exactly
 * these. `result_corrected` is not one: its params hold no team position and its sentence names none. A test keeps this list in
 * step with `ACTIVITY_NAMES`.
 */
export const TEAM_NAMING_TYPES = ['member_moved', 'team_name_reset', 'bonus_veto_granted', 'vetoes_revealed', 'result_entered', 'event_finished', 'vetoes_changed', 'ban_turn', 'game_banned', 'ban_passed', 'pick_turn', 'game_picked', 'turn_game_banned', 'turn_game_picked', 'walkover_given'] as const satisfies readonly ActivityType[]
export type TeamNamingType = (typeof TEAM_NAMING_TYPES)[number]

/** An instant in the params: an ISO string, built from a `Date` by `isoInstant` (the stored rows already hold these). */
export type IsoInstant = `${number}-${number}-${number}T${string}`

/** The ISO instant of a `Date`, in the shape the params hold. */
export function isoInstant(at: Date): IsoInstant {
  return at.toISOString() as IsoInstant
}

// The rule for a param: a number, a boolean, null, an instant, a string literal (`'heads' | 'tails'`), a Place, or an
// array or object of those. A wide `string` is allowed only under a key that ends in `Id` (`userId`, `sessionId`,
// `roundId`, `drawId`, `gameId`), so a game's name has no key to sit under, and as a value of the one key `teamNames`, a
// `Record<string, string | null>` (#440): the Team names an entry names, keyed by position; the key `partyPlayers` takes the same shape, with a
// User id per position (#1057). Functions and everything else are refused.
type IsTeamNamesKey<K> = [K] extends [never] ? false : K extends 'teamNames' | 'partyPlayers' ? true : false
type SafeParam<V, K>
  = V extends null | number | boolean ? true
    : IsTeamNamesKey<K> extends true ? ([V] extends [Record<string, string | null>] ? true : false)
      : V extends string ? (string extends V ? (K extends `${string}Id` ? true : false) : true)
        : V extends (...args: never[]) => unknown ? false
          : V extends readonly (infer E)[] ? SafeParam<E, K>
            : V extends object ? { [P in keyof V]-?: SafeParam<Exclude<V[P], undefined>, P> }[keyof V]
              : false

/** `true` when the params type `P` obeys the rule above, else `false`. */
export type ParamsSafe<P> = [SafeParam<P, never>] extends [true] ? true : false

/** What `CheckedParams` demands of a table of params types: the same table, every entry obeying the rule. */
export type ParamRules<D> = { [T in keyof D]: ParamsSafe<D[T]> extends true ? D[T] : never }

/** The table itself, or a compile error naming the entry whose params break the rule. */
export type CheckedParams<D extends ParamRules<D>> = D

/**
 * What a save changed of the Vetoes (#1051): whether a Handicap is on after it, and each Party whose number changed with its number now. It lives
 * here, with the params it shapes, and `shared/settings.ts` imports it: the realtime Worker imports this file, and must not reach `settings.ts`
 * and what that imports (the deploy workflow lists the Worker's shared files).
 */
export interface VetoChange {
  handicap: boolean
  parties: { team: number, vetoes: number }[]
}

/**
 * The params of each entry type. Instants are `IsoInstant`; `number` is the number the Session was shown with; `team` is
 * the team's position (a Party's team number). A drawn game's id is fine here: 0.7-04 makes its entry readable only from
 * the stop instant on. `teamNames` (#440, TEAM_NAMING_TYPES): every entry that names a team stores the Team name that team had
 * right before the change the entry records, so old entries read as they were (ADR 0016). It sits beside the other params, never
 * inside them (`publicParams` rebuilds a Veto's `vetoes`). Optional only because a row written before 0.12, or by the previous
 * deployment during the switch-over, lacks it: the client then resolves the name as the kind did before. `partyPlayers` (#1057) sits beside it in an
 * entry of a free-for-all Event, for the same positions. Both are `NamedParties`; an entry about one Party is `OneParty`.
 */
/** What an entry that names Parties stores beside its params: their Team names (#440) and, in a free-for-all Event, their Players (#1057). */
interface NamedParties { teamNames?: TeamNames, partyPlayers?: PartyPlayers }
/** The params of an entry about one Party (`team`, its position) and nothing else, with its names. */
type OneParty = { team: number } & NamedParties

export type ActivityParams = CheckedParams<{
  member_joined: Record<string, never>
  member_moved: { userId: string, from: Place, to: Place } & NamedParties
  date_set: { sessionId: string, number: number | null, startsAt: IsoInstant }
  date_rescheduled: { sessionId: string, number: number | null, from: IsoInstant, to: IsoInstant }
  date_reopened: { sessionId: string, number: number | null, previousStartsAt: IsoInstant }
  session_added: { sessionId: string, startsAt: IsoInstant | null }
  session_removed: { sessionId: string, number: number | null, startsAt: IsoInstant | null }
  session_started: { sessionId: string, number: number | null }
  session_ended: { sessionId: string, number: number | null }
  team_name_reset: OneParty
  game_count_changed: { from: number, to: number }
  team_size_changed: { from: number, to: number }
  game_drawn: { roundId: string, drawId: string, gameId: string }
  vetoes_revealed: { roundId: string, drawId: string, gameId: string, vetoes: { team: number }[] } & NamedParties
  game_set: { roundId: string, gameId: string }
  game_put_back: { roundId: string, gameId: string }
  bonus_veto_granted: OneParty
  coin_tossed: { side: 'heads' | 'tails' }
  // 0.8 (#273): a Result names its Round's number and game; `first` is the team positions on Place 1, ascending (the sentence's winners);
  // `level` says that nobody won, since a League's game ended level (#694).
  result_entered: { roundId: string, number: number, gameId: string, first: number[], level?: true } & NamedParties
  result_corrected: { roundId: string, number: number, gameId: string }
  event_finished: { winners: number[] } & NamedParties
  // 0.22 (#697): the Host removed a Member; `userId` is the removed User. No `teamNames`: the sentence names no team.
  member_removed: { userId: string }
  // 0.28 (#1051): the Host changed the Vetoes after the first start. `handicap`: whether a Handicap is on after the save; `parties`: each Party whose
  // number changed, with its number now, ascending by team (empty when only the Handicap's switch changed). The sentence names the Party only when
  // exactly one changed, so `teamNames` holds that one or none.
  vetoes_changed: VetoChange & NamedParties
  // 0.30 (#666, spec #1060): Loser's Advantage. None of the three names a Player (story 37): the entry has no actor, and in free-for-all the Party is
  // named through `partyPlayers`, as any Party is. `ban_turn`: a ban opened for a Trailing Party, written once per Party and Round. `game_banned`: the
  // Party banned the game. `ban_passed`: the Party passed („Kein Ban“).
  ban_turn: OneParty
  game_banned: { gameId: string } & OneParty
  ban_passed: OneParty
  // 0.30 (#665): Loser's Pick. The types are in the enum with the ban's (one Activity enum migration per Release). None names a Player (story 37):
  // no actor. `number` is the number the coming Round's game will be shown with („Spiel 3“). `pick_turn`: the one Trailing Party picks, written
  // once per Party and Round (not again when its pick was vetoed and it picks anew). `game_picked`: its pick, a Draw that stops at its commit, so
  // the game is named at once. `wheel_decides`: several Parties trail together, so the Lucky Wheel decides; it names no Party, and it is not
  // written for the first game or while every Party is level.
  pick_turn: { number: number } & OneParty
  game_picked: { roundId: string, drawId: string, gameId: string } & OneParty
  wheel_decides: { number: number }
  // 0.31 (#1068, spec #1066 § The Activity feed): Pick & Ban. At a turn's reveal one entry per Party's ban or pick, none for a Party that did not choose, and
  // none for a started, cancelled or discarded turn. Neither names who chose: the entry has no actor, and in free-for-all the Party is named through
  // `partyPlayers`, which holds the Player who chose (a Party is its Player there). `turn_game_picked`: `taken` is false when there were more different picks
  // than places and the draw did not take this one, so the game stays open. `pick_taken_out` (#1070): the Host took a waiting pick out of the Event.
  turn_game_banned: { turnId: string, gameId: string } & OneParty
  turn_game_picked: { turnId: string, gameId: string, taken: boolean } & OneParty
  pick_taken_out: { gameId: string }
  // 0.39 (#693, ADR 0022): the Pairing plan. `pairings_drawn`: the first Session start drew the seeding (no actor; the League's plan will use it too).
  // `walkover_given`: the Host let `team` win the Pairing without a game; `walkover_revoked`: they took it back. `pairing` is the Pairing's number.
  pairings_drawn: Record<string, never>
  walkover_given: { pairing: number } & OneParty
  walkover_revoked: { pairing: number }
  // `turn_dropped`: a running turn of Pick & Ban ended because the Host's Walkover or Correction took its Pairing or one of its Parties away (no actor: the entry
  // beside it names the Host).
  turn_dropped: { turnId: string, kind: 'ban' | 'pick', pairing: number }
}>

/**
 * Whom an entry names, which games it names and which teams (GLOSSARY: Activity feed; #226, #228, #273, #440): the ids of the Users in
 * its params, whose names the client needs (`people`), the ids of the games, whose names the sentence needs (`games`), and the
 * positions of the teams, whose Team names the entry stores (`teams`). Only the types that name someone, a game or a team have an entry;
 * an absent type or key names nobody, no game, no team. The server resolves a game's name only for a game this viewer may know
 * (server/utils/activity.ts).
 */
export const ACTIVITY_NAMES: { [T in ActivityType]?: { people?: (params: ActivityParams[T]) => string[], games?: (params: ActivityParams[T]) => string[], teams?: (params: ActivityParams[T]) => number[] } } = {
  // A move names the team it goes to, never the one it leaves (#440); a move to the Stands names none.
  member_moved: { people: params => [params.userId], teams: params => (params.to.zone === 'team' ? [params.to.team] : []) },
  team_name_reset: { teams: params => [params.team] },
  bonus_veto_granted: { teams: params => [params.team] },
  // A Veto names its Party, never its caster (#355): no `people`. In free-for-all the Party's Player is named through `partyPlayers`, as for any Party.
  vetoes_revealed: { games: params => [params.gameId], teams: params => params.vetoes.map(veto => veto.team) },
  game_drawn: { games: params => [params.gameId] },
  game_set: { games: params => [params.gameId] },
  game_put_back: { games: params => [params.gameId] },
  result_entered: { games: params => [params.gameId], teams: params => params.first },
  result_corrected: { games: params => [params.gameId] },
  event_finished: { teams: params => params.winners },
  // The removed User may be no Member any more; the feed's read resolves their name from `users` (#697).
  member_removed: { people: params => [params.userId] },
  // Changed Vetoes name their Party only when exactly one Party's number changed (#1051).
  vetoes_changed: { teams: params => (params.parties.length === 1 ? [params.parties[0]!.team] : []) },
  // A ban, a pass and a pick name their Party, never the Player who pressed (spec #1060 story 37): no `people`.
  ban_turn: { teams: params => [params.team] },
  game_banned: { games: params => [params.gameId], teams: params => [params.team] },
  ban_passed: { teams: params => [params.team] },
  pick_turn: { teams: params => [params.team] },
  game_picked: { games: params => [params.gameId], teams: params => [params.team] },
  // A turn's ban and pick name their Party, never who chose (spec #1066 § The Activity feed): no `people`.
  turn_game_banned: { games: params => [params.gameId], teams: params => [params.team] },
  turn_game_picked: { games: params => [params.gameId], teams: params => [params.team] },
  pick_taken_out: { games: params => [params.gameId] },
  walkover_given: { teams: params => [params.team] },
}

/**
 * The User ids an entry's params name, for one entry of this type: the ones its type declares (ACTIVITY_NAMES) and, in free-for-all, the Players
 * of the Parties it names (`partyPlayers`, #1057), each id once.
 */
export function activityPeople<T extends ActivityType>(type: T, params: ActivityParams[T]): string[] {
  const players = partyPlayerIds(params)
  return [...new Set([...(ACTIVITY_NAMES[type]?.people?.(params) ?? []), ...players])]
}

/** The User ids of the Players a free-for-all entry stores (`partyPlayers`, a free Seat's null left out); none for any other entry. */
function partyPlayerIds(params: object): string[] {
  const stored = 'partyPlayers' in params ? params.partyPlayers : undefined
  return isRecord(stored) ? Object.values(stored).filter((id): id is string => typeof id === 'string') : []
}

/** The game ids an entry's params name (ACTIVITY_NAMES), for one entry of this type. */
export function activityGames<T extends ActivityType>(type: T, params: ActivityParams[T]): string[] {
  return ACTIVITY_NAMES[type]?.games?.(params) ?? []
}

/** The team positions an entry's params name (ACTIVITY_NAMES), for one entry of this type: the teams whose Team names it stores (#440). */
export function activityTeams<T extends ActivityType>(type: T, params: ActivityParams[T]): number[] {
  return ACTIVITY_NAMES[type]?.teams?.(params) ?? []
}

interface EntryBase {
  id: string
  /** ISO instant. */
  at: string
  /** Who did it; null when the app did (no one acted). */
  actor: { id: string, name: string } | null
  /** The name of every User id inside `params`, so the client never needs the members list (`shownName`). */
  people: Record<string, string>
  /**
   * The ids among `actor.id` and the keys of `people` that belong to a Deleted User (#915, ADR 0020): their names above are empty, the client shows
   * `shownPerson`. Absent when there are none. It lists ids already named, so it adds no Player to an entry that hides them (a Veto names its Party, #355).
   */
  deleted?: string[]
  /**
   * The name of every game id inside `params` that this viewer may know yet (#228): a game that was set, from the moment it
   * was set. An id that is missing here is a game nobody may name yet, and the sentence is left out. Never a game's picture or notes.
   */
  games: Record<string, string>
}

/** One entry as the feed endpoint and the room send it: the type decides the shape of the params. */
export type ActivityEntry = { [T in ActivityType]: EntryBase & { type: T, params: ActivityParams[T] } }[ActivityType]

/** What the feed endpoint answers: newest first; `next` is the cursor for the page before these, null at the end. */
export interface ActivityPage {
  entries: ActivityEntry[]
  next: string | null
}

export const ACTIVITY_PAGE_DEFAULT = 50
export const ACTIVITY_PAGE_MAX = 100
