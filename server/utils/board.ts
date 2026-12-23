import { and, desc, eq, sql, type SQL } from 'drizzle-orm'
import { bans, bonusVetoes, catchupTurns, draws, eventMembers, events, pickbanChoices, pickbanTurns, roundPlaces, rounds, vetoes } from '../db/schema'
import { activityTeams } from '../../shared/activity'
import { seatsChanged, type Place } from '../../shared/board'
import { isFfa, settingsFromRow } from '../../shared/settings'
import { parseSeenSeats } from '../domain/seen-seats'
import { feedParties, recordActivity } from './activity'
import type { Db } from './db'
import { apiError } from './errors'
import type { EventChange, EventRow } from './event-access'
import { readEventState } from './event-state'

// The seats of the Game board (#160, GLOSSARY: Game board). One home: every change of a seat goes through seatMember,
// so a rule that follows a seat change (#161: a seat change clears the Team word; #163: removed teams send their Players
// to the Stands) has one place to live. The seats are read, and the rules that ask them answered, by the Event state
// (event-state.ts, #416). The Team word handlers write the word themselves (team-word.post.ts, reset-name.post.ts).

/**
 * Puts the Member in `to`. Entering a team (or changing team) stamps `team_joined_at` with the moment of the write,
 * leaving a team clears it. The stamp is the clock, not the transaction start, so seats taken one after the other
 * keep their order even when their transactions began together (lastToJoin reads it).
 *
 * Every seat change also clears the Member's Team word (#161): a word belongs to the team it was given in, so leaving
 * a team or changing team drops it. A move to the place the Member is in never gets here (`already_there`), so a
 * Player keeps their word until they really move. Callers that send Players away (#163: removed teams) get this too.
 */
export async function seatMember(tx: Db, eventId: string, userId: string, to: Place): Promise<void> {
  const team = to.zone === 'team' ? to.team : null
  await tx
    .update(eventMembers)
    .set({ zone: to.zone, team, teamJoinedAt: team === null ? null : sql`clock_timestamp()`, teamWord: null })
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)))
}

/**
 * One Member's seat change as the Game board makes it (#160, #163): the seat, its feed entry, and `member.moved` after the
 * commit. The move endpoint and the lowering of the team count (the removed teams' Players go to the Stands, in the Host's
 * name) both end here, so a move reads the same wherever it came from. The rules that allow it are the caller's.
 */
export async function moveMember(tx: Db, publish: EventChange['publish'], now: Date, eventId: string, actorId: string, userId: string, from: Place, to: Place): Promise<void> {
  // The entry names the team the Player goes to (#440). Read before the seat changes: joining adds no word and seatMember clears the mover's own,
  // so the name is the same before and after, but the entry says the name `to` had when the move was made. None for the Stands: no statement.
  const params = { userId, from, to }
  const parties = await feedParties(tx, eventId, activityTeams('member_moved', params))
  await seatMember(tx, eventId, userId, to)
  await recordActivity(tx, publish, eventId, { type: 'member_moved', actorId, params: { ...params, ...parties }, now: now })
  publish({ type: 'member.moved', userId, from, to, by: actorId })
}

/** What a swap is about (#1120): the Member who moves, the Player on the Seat they go to, and where the first came from. */
export interface SeatSwap { userId: string, from: Place, to: Extract<Place, { zone: 'team' }>, other: string }

/** The Event of a swap, with what it keeps under a Party's position itself: the Handicap's numbers and, under a Pairing plan (#693), the seeding and the Walkovers. */
export interface SwapEvent extends Pick<EventRow, 'id' | 'seeding' | 'walkovers'> { handicap: number[] | null }

/**
 * The Host's swap in a free-for-all Event (#1120): `userId` takes `other`'s Seat and `other` goes where `userId` was. From Seat to Seat the two Parties
 * change places with their Players (`swapParties`), so nobody's points, Vetoes, bans, picks or place in a bracket change hands. From the Stands it is a Seat that changes
 * hands, as the two moves it replaces were: the new Player takes over the Party (ADR 0021). One feed entry and one `member.moved` tell of both people:
 * the entry's `partyPlayers` holds who was on the Seat. The rule that allows it is the caller's.
 */
export async function swapMembers(tx: Db, publish: EventChange['publish'], now: Date, eventRow: SwapEvent, actorId: string, { userId, from, to, other }: SeatSwap): Promise<void> {
  const params = { userId, from, to }
  const parties = await feedParties(tx, eventRow.id, activityTeams('member_moved', params))
  if (from.zone === 'team') await swapParties(tx, eventRow, from.team, to.team)
  await seatMember(tx, eventRow.id, other, from)
  await seatMember(tx, eventRow.id, userId, to)
  await recordActivity(tx, publish, eventRow.id, { type: 'member_moved', actorId, params: { ...params, ...parties }, now })
  publish({ type: 'member.moved', userId, from, to, by: actorId, swapped: { userId: other, to: from } })
}

/**
 * Refuses a Host's change that names Parties by position when other Players sit there by now than the body says the Host saw (`seen`, #1120): a Result, a
 * Bonus Veto or a Handicap decided on a board that is gone would reach somebody else. Only free-for-all asks: in Teams a Party is its team, whoever is in
 * it. A body without `seen` passes and reads nothing.
 */
export async function assertSeatsSeen({ tx, eventRow, now, body }: Pick<EventChange, 'tx' | 'eventRow' | 'now' | 'body'>): Promise<void> {
  const seen = parseSeenSeats(body)
  if (seen === 'invalid') throw apiError('invalid_value')
  if (seen === null || !isFfa(settingsFromRow(eventRow))) return
  const { members } = await readEventState(tx, eventRow, now, ['members'])
  if (seatsChanged(seen, members)) throw apiError('seat_changed')
}

/** Added to a Party's position while two Parties change places: far above the most Parties an Event has. */
const PARKED = 100

/**
 * Two Parties of an Event change their positions (#1120), and everything stored under a position goes with them: the Places of the Results, the Vetoes cast
 * and granted, a Handicap's numbers, the bans, the picks, the announced catch-up turns, the turns of Pick & Ban with their choices, a running one too, and a
 * bracket's seeding and Walkovers (#693).
 * A new table that names a Party by its position gets its row here; test/integration/swap-seats.test.ts reads the schema for one that is missing. The Activity
 * feed stays as it is: an entry keeps the Seat and the Player of its moment (ADR 0016). In two statements over all tables, for the budget under the lock:
 * most have a unique index on the position, so both Parties are parked above every position first and land in the second.
 */
async function swapParties(tx: Db, eventRow: SwapEvent, a: number, b: number): Promise<void> {
  const ofEvent = sql`event_id = ${eventRow.id}`
  const roundIds = sql`select ${rounds.id} from ${rounds} where ${rounds.eventId} = ${eventRow.id}`
  const byParty: [SQL, SQL][] = [
    [sql`${roundPlaces}`, sql`round_id in (${roundIds})`],
    [sql`${draws}`, sql`round_id in (${roundIds})`],
    [sql`${vetoes}`, sql`draw_id in (select ${draws.id} from ${draws} where ${draws.roundId} in (${roundIds}))`],
    [sql`${pickbanChoices}`, sql`turn_id in (select ${pickbanTurns.id} from ${pickbanTurns} where ${pickbanTurns.eventId} = ${eventRow.id})`],
    [sql`${bans}`, ofEvent],
    [sql`${catchupTurns}`, ofEvent],
    [sql`${bonusVetoes}`, ofEvent],
  ]
  const inOneStatement = (updates: SQL[]) => tx.execute(sql`with ${sql.join(updates.map((update, index) => sql`${sql.raw(`t${index}`)} as (${update})`), sql`, `)} select 1`)
  await inOneStatement([
    ...byParty.map(([table, where]) => sql`update ${table} set team = case team when ${a}::int then ${b + PARKED}::int else ${a + PARKED}::int end where team in (${a}, ${b}) and ${where}`),
    sql`update ${pickbanTurns} set parties = (select array_agg(moved order by moved) from (select case party when ${a}::int then ${b}::int when ${b}::int then ${a}::int else party end as moved from unnest(parties) as party) as parties_moved) where parties && array[${a}::int, ${b}::int] and ${ofEvent}`,
  ])
  await inOneStatement(byParty.map(([table, where]) => sql`update ${table} set team = team - ${PARKED}::int where team > ${PARKED} and ${where}`))
  const { handicap, seeding, walkovers } = eventRow
  const moved = (team: number) => team === a ? b : team === b ? a : team
  if (handicap || seeding || walkovers) {
    await tx.update(events).set({
      ...(handicap && { handicap: handicap.map((own, index) => handicap[moved(index + 1) - 1] ?? own) }),
      ...(seeding && { seeding: seeding.map(moved) }),
      ...(walkovers && { walkovers: walkovers.map(entry => ({ ...entry, winner: moved(entry.winner) })) }),
    }).where(eq(events.id, eventRow.id))
  }
}

/** The Player who took a seat in the team most recently, or null for an empty team: the winner of a lost race. */
export async function lastToJoin(tx: Db, eventId: string, team: number): Promise<string | null> {
  const [row] = await tx
    .select({ userId: eventMembers.userId })
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.team, team)))
    .orderBy(desc(eventMembers.teamJoinedAt))
    .limit(1)
  return row?.userId ?? null
}
