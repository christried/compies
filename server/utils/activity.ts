import { and, desc, eq, inArray, isNotNull, lte, notInArray, or, sql } from 'drizzle-orm'
import { activity, bans, draws, eventMembers, events, games, pickbanChoices, pickbanTurns, rounds, users } from '../db/schema'
import { readPerson } from '../../shared/auth'
import { INSTANT_ACTIVITY_TYPES, activityGames, activityPeople, type ActivityEntry, type ActivityPage, type ActivityParams, type ActivityType, type InstantActivityType, type PartyPlayers, type TeamNames, type TeamNamingType } from '../../shared/activity'
import { composeTeamName, seatedPlayers } from '../../shared/board'
import type { RoomMessage } from '../../shared/realtime'
import { isFfa } from '../../shared/settings'
import type { Db } from './db'
import { stoppedDraws } from './draw-timeline'
import { apiError } from './errors'

// The Activity feed (#159, GLOSSARY: Activity feed). One home: every entry is written by recordActivity and every
// entry leaves the server through activityEntries, so the API and the room send the same shape.

type ActivityRow = typeof activity.$inferSelect

/**
 * What an entry's moment is, by its type (review 0.7, F16). An instant type (INSTANT_ACTIVITY_TYPES) takes the `at` it may be
 * read from and is not published; any other type is published at once and takes the request's clock (`now`), which decides
 * the games its message may name. The other one is refused by the compiler.
 */
type ActivityMoment<T extends ActivityType> = T extends InstantActivityType ? { at: Date, now?: never } : { at?: never, now: Date }

/**
 * The moment of an entry that has no instant of its own (review 0.8, S1, F7). A Session's start and end are the request's `now` (#259)
 * and the feed's groups compare an entry with them, so an entry is on that clock and on no other: the database's clock takes no part, or
 * an entry written less than its lead before the end of a Session would be stamped after it and land under „Nach der Session“, and one
 * written while it lags would land before the start it records. `clock_timestamp()` is the moment of the insert and `now()` the start
 * of the transaction, so their difference is the time the change has taken so far: `now` plus it grows with every insert of one change
 * and keeps their order.
 * The second term keeps the order of two changes whose `now` stands still or comes from two instances with different clocks (a test clock
 * does; a time elapsed inside a heavy request would otherwise outrun the next, light one): an entry is later than the Event's last one,
 * the entries that wait for their instant (INSTANT_ACTIVITY_TYPES) aside, whose `at` lies in the future.
 */
function stampOf(eventId: string, now: Date) {
  const instants = sql.join(INSTANT_ACTIVITY_TYPES.map(type => sql`${type}`), sql`, `)
  return sql`greatest(
    ${now.toISOString()}::timestamptz + (clock_timestamp() - now()),
    (select max(earlier.at) + interval '1 microsecond' from activity earlier where earlier.event_id = ${eventId} and earlier.type not in (${instants}))
  )`
}

/**
 * What a writer must hand over besides the params' own fields (#440): the Team names of the teams the entry names, for the
 * kinds that name one (TEAM_NAMING_TYPES). A kind that forgets them does not compile. A writer spreads what `feedParties` gives, so a
 * free-for-all entry carries its `partyPlayers` too (#1057).
 */
type NamedTeams<T extends ActivityType> = T extends TeamNamingType ? FeedParties : unknown

/** What an entry stores of the Parties it names: their Team names, and in free-for-all the Players on their Seats. */
export interface FeedParties { teamNames: TeamNames, partyPlayers?: PartyPlayers }

/**
 * What an entry stores of the Parties at these positions, to spread into its params. The Team names (#440, ADR 0016): the name each team has right now, which is the name
 * it had right before the change the entry records, as long as the caller asks before that change. `null` is a team without
 * words (the client shows its colour). Composed from the Team words with `composeTeamName`, never from `event_teams.frozen_name`: a
 * finished Event refuses every write, and the Finish itself runs on the pre-finish row. One select, none for no positions (the
 * Stands). It lives here, not in event-state.ts: settle.ts wrote entries before it could reach the state (its header names the cycle).
 * In a free-for-all Event (#1057, spec #1053 story 27) it adds `partyPlayers`: the User on each of these Seats right now, `null` for a Seat nobody
 * has, so the entry keeps the Player of its moment when the Seat changes hands later. The Format comes with the same select (the Event's row,
 * left-joined to its seated Members), so the statement budget under the lock stays as it was. A Teams Event's entry has no such key.
 */
export async function feedParties(db: Db, eventId: string, positions: readonly number[]): Promise<FeedParties> {
  const distinct = [...new Set(positions)]
  if (distinct.length === 0) return { teamNames: {} }
  const rows = await db
    .select({ format: events.format, userId: eventMembers.userId, zone: eventMembers.zone, team: eventMembers.team, teamWord: eventMembers.teamWord, teamJoinedAt: eventMembers.teamJoinedAt })
    .from(events)
    .leftJoin(eventMembers, and(eq(eventMembers.eventId, events.id), inArray(eventMembers.team, distinct)))
    .where(eq(events.id, eventId))
  // An Event without a seated Member at these positions is one row with the Member's columns null.
  const members = rows.flatMap(row => (row.userId === null || row.zone === null ? [] : [{ userId: row.userId, zone: row.zone, team: row.team, teamWord: row.teamWord, teamJoinedAt: row.teamJoinedAt }]))
  const teamNames = Object.fromEntries(distinct.map(position => [String(position), composeTeamName(members, position)]))
  if (!isFfa(rows[0])) return { teamNames }
  // The Player on each Seat is `seatedPlayers`' rule, as for the Archive and the Share image; the positions are the Event's, so the highest bounds them.
  const seated = new Map(seatedPlayers(members, Math.max(...distinct)).map(({ position, member }) => [position, member.userId]))
  return { teamNames, partyPlayers: Object.fromEntries(distinct.map(position => [String(position), seated.get(position) ?? null])) }
}

/**
 * Writes one entry in the caller's transaction and queues `activity.added` for after the commit (changeEvent's
 * `publish`), so a change that throws leaves neither the entry nor the message. The entry is never earlier than its request's `now`
 * (stampOf), and two entries of one change keep the order they were written in.
 * An entry with an `at` of its own (#229: a draw's, for its stop instant) is written with it and not published: it would
 * reach everyone before the instant, so the clients refetch the feed when the instant passes (INSTANT_ACTIVITY_TYPES).
 */
export async function recordActivity<T extends ActivityType>(
  tx: Db,
  publish: (...messages: RoomMessage[]) => void,
  eventId: string,
  { type, actorId, params, at, now }: { type: T, actorId: string | null, params: ActivityParams[T] & NamedTeams<T> } & ActivityMoment<T>,
): Promise<void> {
  const [row] = await tx
    .insert(activity)
    .values({ eventId, type, actorId, params, at: at ?? stampOf(eventId, now!) })
    .returning()
  if (at) return
  // The change that wrote the entry has just set or put back its game: a settled Round names it, whatever the clock says.
  const [entry] = await activityEntries(tx, [row!], now!)
  publish({ type: 'activity.added', entry: entry! })
}

/** One entry to write that has no instant of its own: its type, its actor and its params, with the names its type demands. */
export type ActivityWrite = { [T in Exclude<ActivityType, InstantActivityType>]: { type: T, actorId: string | null, params: ActivityParams[T] & NamedTeams<T> } }[Exclude<ActivityType, InstantActivityType>]

/**
 * Writes several entries of one change in their order, as `recordActivity` writes one, and queues their `activity.added`: the rows one by one, so
 * each is stamped after the one before (stampOf), then one read of the names for all of them. For a change that writes an entry per Party (a
 * turn's reveal, #1068), under the Event's lock.
 */
export async function recordActivities(tx: Db, publish: (...messages: RoomMessage[]) => void, eventId: string, entries: readonly ActivityWrite[], now: Date): Promise<void> {
  const rows: ActivityRow[] = []
  for (const { type, actorId, params } of entries) {
    const [row] = await tx.insert(activity).values({ eventId, type, actorId, params, at: stampOf(eventId, now) }).returning()
    rows.push(row!)
  }
  if (rows.length === 0) return
  for (const entry of await activityEntries(tx, rows, now)) publish({ type: 'activity.added', entry })
}

/** The entry types that name a game by a turn of Pick & Ban (#1068): a turn's ban and pick, and a waiting pick the Host took out (#1070). */
const TURN_GAME_TYPES: readonly ActivityType[] = ['turn_game_banned', 'turn_game_picked', 'pick_taken_out']

/** The User ids a row's params name, whose names the client needs (`people`): what its type declares in ACTIVITY_NAMES (#226, #273). */
function paramUserIds({ type, params }: ActivityRow): string[] {
  return activityPeople(type, params)
}

/**
 * The params an entry may show (#355): a Veto names its Party, never the Player who cast it. The cut runs on every `vetoes_revealed`
 * row, not only on rows written before #355: the previous deployment serves until the switch-over and still writes `userId` into
 * the entries it settles meanwhile. Any other type goes out as stored.
 */
function publicParams(row: ActivityRow): ActivityRow['params'] {
  if (row.type !== 'vetoes_revealed') return row.params
  const params = row.params as ActivityParams['vetoes_revealed']
  return { ...params, vetoes: params.vetoes.map(({ team }) => ({ team })) }
}

/**
 * The names of the games these rows name (ACTIVITY_NAMES) that may be named yet (#228, #229), keyed by Event and game: a game a
 * draw of the Event has, from the draw's stop instant on (a set draw stops at its commit, so a set game is named at once; a
 * put-back Round's game too: everyone saw it set), or a game a Round of the Event has set (that Round settled at or after the
 * stop), or a game a Party banned in the Event (#666): a ban is made on a visible wheel, where every Member reads the slices' names, and is public
 * from the moment it is made. The bans are asked only for rows that tell of one, so no other entry costs a statement more. A game a turn of Pick & Ban
 * revealed (#1068: banned, picked, or picked and not drawn) is named from its reveal on, which is when its entry is written: the mode's Game pool is
 * every Member's, and a choice of a running turn has no result yet, so it names nothing. Asked only for the rows of TURN_GAME_TYPES. Nothing else is
 * named, so a Hidden wheel stays hidden in the feed (spec stories 69, 71, 80).
 */
async function namedGames(db: Db, rows: ActivityRow[], now: Date): Promise<Map<string, string>> {
  const named = new Map<string, string>()
  if (rows.every(row => activityGames(row.type, row.params).length === 0)) return named
  const eventIds = [...new Set(rows.map(row => row.eventId))]
  // The games a Draw or a Round names: every entry's but a turn's of Pick & Ban, whose game is named by its reveal alone (below), so a reveal's
  // entries cost neither of these two statements under the Event's lock.
  const gameIds = [...new Set(rows.flatMap(row => (TURN_GAME_TYPES.includes(row.type) ? [] : activityGames(row.type, row.params))))]
  const stopped = gameIds.length === 0
    ? []
    : await db
        .select({ eventId: rounds.eventId, gameId: games.id, name: games.name })
        .from(draws)
        .innerJoin(rounds, eq(draws.roundId, rounds.id))
        .innerJoin(games, eq(draws.gameId, games.id))
        .where(and(inArray(draws.gameId, gameIds), stoppedDraws(eventIds, now)))
  const set = gameIds.length === 0
    ? []
    : await db
        .select({ eventId: rounds.eventId, gameId: games.id, name: games.name })
        .from(rounds)
        .innerJoin(games, eq(rounds.gameId, games.id))
        .where(and(inArray(rounds.gameId, gameIds), inArray(rounds.eventId, eventIds)))
  // The row holds a type and params that were written together, as in `activityEntries`.
  const bannedIds = [...new Set(rows.flatMap(row => (row.type === 'game_banned' ? [(row.params as ActivityParams['game_banned']).gameId] : [])))]
  const banned = bannedIds.length === 0
    ? []
    : await db
        .select({ eventId: bans.eventId, gameId: games.id, name: games.name })
        .from(bans)
        .innerJoin(games, eq(bans.gameId, games.id))
        .where(and(inArray(bans.gameId, bannedIds), inArray(bans.eventId, eventIds)))
  const turnIds = [...new Set(rows.flatMap(row => (TURN_GAME_TYPES.includes(row.type) ? activityGames(row.type, row.params) : [])))]
  const revealed = turnIds.length === 0
    ? []
    : await db
        .select({ eventId: pickbanTurns.eventId, gameId: games.id, name: games.name })
        .from(pickbanChoices)
        .innerJoin(pickbanTurns, eq(pickbanChoices.turnId, pickbanTurns.id))
        .innerJoin(games, eq(pickbanChoices.gameId, games.id))
        .where(and(inArray(pickbanChoices.gameId, turnIds), inArray(pickbanTurns.eventId, eventIds), isNotNull(pickbanChoices.result)))
  for (const { eventId, gameId, name } of [...stopped, ...set, ...banned, ...revealed]) named.set(`${eventId}:${gameId}`, name)
  return named
}

/** The entries for these rows, in the same order, with the shown name of every actor and every User in the params, and the name of every game that may be named at `now`. */
export async function activityEntries(db: Db, rows: ActivityRow[], now: Date): Promise<ActivityEntry[]> {
  const named = await namedGames(db, rows, now)
  const ids = [...new Set(rows.flatMap(row => [...(row.actorId ? [row.actorId] : []), ...paramUserIds(row)]))]
  const people = new Map<string, string>()
  const deletedIds = new Set<string>()
  if (ids.length > 0) {
    // The feed carries no picture (#678); `readPerson` takes the key so that a read cannot forget it.
    const found = await db.select({ id: users.id, name: users.name, displayName: users.displayName, profileImageKey: users.profileImageKey, deletedAt: users.deletedAt }).from(users).where(inArray(users.id, ids))
    for (const user of found) {
      const person = readPerson(user)
      people.set(user.id, person.name)
      if (person.deleted) deletedIds.add(user.id)
    }
  }
  // The row holds a type and params that were written together (recordActivity types them per type), but the table
  // only knows the unions apart, so the pairing is asserted here, once.
  return rows.map((row) => {
    // The Deleted Users among the actor and the Users in the params (#915); the key is there only when there are some.
    const deleted = [...new Set([...(row.actorId ? [row.actorId] : []), ...paramUserIds(row)])].filter(id => deletedIds.has(id))
    return {
      id: row.id,
      at: row.at.toISOString(),
      actor: row.actorId ? { id: row.actorId, name: people.get(row.actorId) ?? '' } : null,
      people: Object.fromEntries(paramUserIds(row).map(id => [id, people.get(id) ?? ''])),
      ...(deleted.length > 0 ? { deleted } : {}),
      games: Object.fromEntries(activityGames(row.type, row.params).flatMap((id) => {
        const name = named.get(`${row.eventId}:${id}`)
        return name === undefined ? [] : [[id, name]]
      })),
      type: row.type,
      params: publicParams(row),
    } as ActivityEntry
  })
}

/**
 * One page of an Event's feed, newest first (keyset by `(at, id)`). `before` is the id of the oldest entry the
 * caller already has; the page holds the entries older than it. `next` is that cursor for the page after this one,
 * null when this page reaches the oldest entry. A `before` that is no entry of this Event is a 400. The entries of the types
 * that wait for their instant (INSTANT_ACTIVITY_TYPES) are left out until `now` has reached their `at` (#229).
 */
export async function readActivityPage(db: Db, eventId: string, before: string | undefined, limit: number, now: Date): Promise<ActivityPage> {
  if (before !== undefined) {
    const [known] = await db.select({ id: activity.id }).from(activity).where(and(eq(activity.id, before), eq(activity.eventId, eventId)))
    if (!known) throw apiError('invalid_cursor')
  }
  // The comparison runs on the stored values: a JS Date would cut the microseconds `at` has.
  const older = before === undefined ? undefined : sql`(${activity.at}, ${activity.id}) < (select c.at, c.id from activity c where c.id = ${before})`
  // `lte` is the timeline's stop edge, inclusive: a `game_drawn` entry's `at` is its draw's stopAt, so it shows from the stop on, as
  // `drawGameKnown` and `stoppedDraws` say (shared/draw-timeline.ts); pinned against them in test/integration/draw-timeline.test.ts (#413).
  const rows = await db
    .select()
    .from(activity)
    .where(and(eq(activity.eventId, eventId), older, or(notInArray(activity.type, [...INSTANT_ACTIVITY_TYPES]), lte(activity.at, now))))
    .orderBy(desc(activity.at), desc(activity.id))
    .limit(limit + 1)
  const page = rows.slice(0, limit)
  return { entries: await activityEntries(db, page, now), next: rows.length > limit ? page[page.length - 1]!.id : null }
}
