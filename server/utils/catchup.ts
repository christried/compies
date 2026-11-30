import { and, eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { bans, catchupTurns, events } from '../db/schema'
import { banGameRejection, banRejection } from '../../shared/catchup'
import type { RoomMessage } from '../../shared/realtime'
import type { BanMade } from '../../shared/stage'
import { feedParties, recordActivity } from './activity'
import type { Db } from './db'
import { apiError } from './errors'
import { afterCommit, type ChangeCore, type EventRow } from './event-access'
import { banTurnOf, gamesLeftOf, hasParts, partyOf, readEventState, type BaseState, type EventState, type StatePart } from './event-state'

// The catch-up turn on the server (spec #1060): a Trailing Party's ban or pass under Loser's Advantage (#666), and the Activity feed's entry
// for a turn that opened. The rules are `shared/catchup.ts`, their facts the Event state's (event-state.ts: banTurnOf, trailingOf). Loser's Pick
// (#665) joins here: its pick, and its turns in `announceTurns`. No Player is stored or named with a ban, a pass or a turn (story 37): the rows
// hold the Party, and the entries have no actor.

/** The parts a ban's rule runs on: what the spin's rule reads, and the bans made. */
export const BAN_PARTS = ['sessions', 'members', 'rounds', 'pool', 'bans'] as const satisfies readonly StatePart[]
type BanState = EventState<(typeof BAN_PARTS)[number]>

/**
 * A Player bans a game for their Party, or passes (`gameId` null, „Kein Ban“), in the caller's transaction on the locked Event (#666, spec #1060
 * § Loser's Advantage). The first Player of a Trailing Party to confirm decides for the Party; a teammate's second try is refused as made, by
 * the rule and, as the backstop, by the table's unique index. A ban takes the game out of the Game pool for good (`readPool` leaves it out), a
 * pass leaves the wheel as it is; both end the Party's turn for the coming Round. The commit's `event.changed` makes every page read again, so
 * the slice leaves every wheel; the feed's entry names the Party by the Team name of this moment, and no Player. Refused with the reason of
 * banRejection, then banGameRejection.
 */
export async function makeBan({ tx, eventRow, user, publish, now }: ChangeCore, gameId: string | null): Promise<BanMade> {
  const state = await readEventState(tx, eventRow, now, BAN_PARTS)
  const turn = banTurnOf(state)
  const team = partyOf(state, user.id)
  const rejection = banRejection(turn, team)
  if (rejection) throw apiError(rejection)
  // No rejection: the User plays in a team.
  const party = team!
  if (gameId !== null) {
    const refused = banGameRejection(turn, gameId, gamesLeftOf(state))
    if (refused) throw apiError(refused)
  }

  const [made] = await tx.insert(bans).values({ eventId: eventRow.id, team: party, forRound: turn.forRound, gameId, madeAt: now }).onConflictDoNothing().returning({ id: bans.id })
  if (!made) throw apiError('ban_already_made')
  // A ban changes no Team word and no Seat, so the names read now are the names of its moment (ADR 0016).
  const parties = await feedParties(tx, eventRow.id, [party])
  if (gameId === null) await recordActivity(tx, publish, eventRow.id, { type: 'ban_passed', actorId: null, params: { team: party, ...parties }, now })
  else await recordActivity(tx, publish, eventRow.id, { type: 'game_banned', actorId: null, params: { team: party, gameId, ...parties }, now })
  return { team: party, forRound: turn.forRound, gameId }
}

/** The Parties whose ban turn is open now, with the Round it is for: the turns the feed tells of. */
function openBanTurns(state: BanState): { forRound: number, teams: number[] } {
  const turn = banTurnOf(state)
  return { forRound: turn.forRound, teams: turn.parties.filter(party => party.state === 'open').map(party => party.team) }
}

/**
 * The Event read's share of the catch-up turn (#666): the Activity feed says that a Party is banning when its turn goes from closed to open, once
 * per Party and Round. A turn is derived (the Standings, the Rounds, the Session, the Game pool), so nothing writes when it opens: a Result, a
 * settled Draw, a Seat, the settings or the pool can each open it. As for a draw that is due (settleBeforeRead), the first read after it does:
 * every change makes the pages read again, so that is at once. A read with no open turn costs nothing; with one, a single select of the turns
 * already told; only a turn not told yet takes the Event's lock, asks the rule again and writes its row (`catchup_turns`, the once-only) and its
 * entry. The room hears the entry alone, not `event.changed`: nothing a page reads has changed. A Party that bans before any read has no turn
 * entry: its ban is the news.
 */
export async function announceTurns(event: H3Event, db: Db, state: BaseState, now: Date): Promise<void> {
  if (!state.settings?.loserAdvantage || !hasParts(state, BAN_PARTS)) return
  const open = openBanTurns(state)
  if (open.teams.length === 0) return
  const told = await db.select({ team: catchupTurns.team }).from(catchupTurns).where(and(eq(catchupTurns.eventId, state.eventRow.id), eq(catchupTurns.forRound, open.forRound), eq(catchupTurns.kind, 'ban')))
  if (open.teams.every(team => told.some(row => row.team === team))) return

  const messages: RoomMessage[] = []
  await db.transaction(async (tx) => {
    // The whole row, under its lock: the settings may have changed since the read above.
    const [eventRow] = await tx.select().from(events).where(eq(events.id, state.eventRow.id)).for('update')
    if (!eventRow || eventRow.deletedAt !== null) return
    await tellBanTurns(tx, eventRow, now, message => void messages.push(message))
  })
  if (messages.length > 0) afterCommit(event, state.eventRow, messages, [], false)
}

/** Writes the row and the entry of every ban turn that is open now and not told yet, under the Event's lock. */
async function tellBanTurns(tx: Db, eventRow: EventRow, now: Date, publish: (message: RoomMessage) => void): Promise<void> {
  const { forRound, teams } = openBanTurns(await readEventState(tx, eventRow, now, BAN_PARTS))
  for (const team of teams) {
    const [opened] = await tx.insert(catchupTurns).values({ eventId: eventRow.id, forRound, kind: 'ban', team, openedAt: now }).onConflictDoNothing().returning({ id: catchupTurns.id })
    if (!opened) continue
    const parties = await feedParties(tx, eventRow.id, [team])
    await recordActivity(tx, publish, eventRow.id, { type: 'ban_turn', actorId: null, params: { team, ...parties }, now })
  }
}
