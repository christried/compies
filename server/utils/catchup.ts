import { and, eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { bans, catchupTurns, events, games } from '../db/schema'
import { banGameRejection, banRejection, pickGameRejection, pickRejection, type TURN_KINDS } from '../../shared/catchup'
import { clipLengthOf, drawInstants, settleAt } from '../../shared/draw-timeline'
import type { RoomMessage } from '../../shared/realtime'
import { opensWindow } from '../../shared/rounds'
import type { BanMade, GamePicked } from '../../shared/stage'
import { feedParties, recordActivity } from './activity'
import type { Db } from './db'
import { apiError } from './errors'
import { afterCommit, type ChangeCore, type EventRow } from './event-access'
import { banTurnOf, gamesLeftOf, hasParts, partyOf, pickTurnOf, readEventState, roundRowsOf, vetoesLeftOf, withParts, type BaseState, type EventState, type StatePart } from './event-state'
import { insertDraw, roundForDraw } from './rounds'

// The catch-up turn on the server (spec #1060): a Trailing Party's ban or pass under Loser's Advantage (#666), the Trailing Party's pick under
// Loser's Pick (#665), and the Activity feed's entry for a turn that opened. The rules are `shared/catchup.ts`, their facts the Event state's
// (event-state.ts: banTurnOf, pickTurnOf, trailingOf). No Player is stored or named with a ban, a pass, a pick or a turn (story 37): the rows
// hold the Party, and the entries have no actor.

/** The parts a ban's rule runs on: what the spin's rule reads, and the bans made. */
export const BAN_PARTS = ['sessions', 'members', 'rounds', 'pool', 'bans'] as const satisfies readonly StatePart[]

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

/** The parts a pick's rule runs on: what the spin's rule reads. */
const PICK_PARTS = ['sessions', 'members', 'rounds', 'pool'] as const satisfies readonly StatePart[]

/**
 * A Player picks the next game for their Party, in the caller's transaction on the locked Event (#665, spec #1060 § Loser's Pick). The first
 * Player of the one Trailing Party to confirm picks for the Party: the pick opens a Draw, which closes the turn, so a teammate's second try is
 * refused by the rule. The Draw is of its own kind (`pick`) and carries its Party (`draws.team`, no Player), and is timed like a game the Host
 * set: it stops at its commit, so every Member sees the game, its Clip and its Veto window at once. The window opens when a Party other than the
 * picking one has a Veto left (opensWindow with the picker); else the Round takes the game at once. A Round that waits for a respin (the pick
 * before was vetoed) takes the Draw itself. The feed's entry names the Party by the Team name of this moment. Refused with the reason of
 * pickRejection, then pickGameRejection.
 */
export async function makePick({ tx, eventRow, user, publish, now }: ChangeCore, gameId: string): Promise<GamePicked> {
  const state = await readEventState(tx, eventRow, now, PICK_PARTS)
  const team = partyOf(state, user.id)
  const rejection = pickRejection(pickTurnOf(state), team)
  if (rejection) throw apiError(rejection)
  // No rejection: the User plays in a team.
  const party = team!
  const refused = pickGameRejection(gameId, gamesLeftOf(state))
  if (refused) throw apiError(refused)

  // The Vetoes and the game's clip are read after the refusals, the clip only for a pick that opens a window (the budget under the lock, #416).
  const windowOpens = opensWindow(vetoesLeftOf(await withParts(tx, state, ['vetoes', 'bonus'])), party)
  const [picked] = windowOpens ? await tx.select({ youtubeId: games.youtubeId, clipLength: games.clipLength }).from(games).where(eq(games.id, gameId)) : []
  // With a window the Round takes its game when the Draw settles, so it stays without one (and without `setAt`) until then.
  const roundId = await roundForDraw(tx, eventRow.id, roundRowsOf(state), state.draws, now, windowOpens ? {} : { gameId, setAt: now })
  const instants = drawInstants({ kind: 'pick', commitAt: now, windowOpens, clipLength: picked ? clipLengthOf(picked) : null })
  const timing = windowOpens
    ? { stopAt: instants.stopAt, vetoEndsAt: instants.vetoEndsAt }
    : { stopAt: instants.stopAt, outcome: 'set' as const, settledAt: settleAt(instants) }
  const drawId = await insertDraw(tx, roundId, now, { gameId, source: 'pool', kind: 'pick', team: party, ...timing })
  // A pick changes no Team word and no Seat, so the names read now are the names of its moment (ADR 0016).
  const parties = await feedParties(tx, eventRow.id, [party])
  await recordActivity(tx, publish, eventRow.id, { type: 'game_picked', actorId: null, params: { roundId, drawId, gameId, team: party, ...parties }, now })
  return { roundId, drawId, team: party }
}

/** A turn the feed tells of: its kind, the Round it is for and its Party, null for the wheel's turn. */
interface OpenTurn { kind: (typeof TURN_KINDS)[number], forRound: number, team: number | null }

/** The parts the turns of an Event are read from: the bans too, which only Loser's Advantage has. */
type TurnState = EventState<(typeof PICK_PARTS)[number]> & Partial<EventState<'bans'>>

/**
 * The turns that are open now and that the feed tells of. Under Loser's Advantage every Trailing Party whose ban is still open. Under Loser's
 * Pick the one Trailing Party that picks, or the wheel's turn while several Parties trail together: the wheel deciding the first game, or while
 * every Party is level, is no news. The two never meet: Loser's Advantage is the Lucky Wheel's option, Loser's Pick a mode of its own.
 */
function openTurns(state: TurnState): OpenTurn[] {
  if (state.settings?.loserAdvantage && hasParts(state, ['bans'])) {
    const turn = banTurnOf(state)
    return turn.parties.filter(party => party.state === 'open').map(party => ({ kind: 'ban', forRound: turn.forRound, team: party.team }))
  }
  const turn = pickTurnOf(state)
  if (turn.picker !== null) return [{ kind: 'pick', forRound: turn.forRound, team: turn.picker }]
  return turn.trailing.length > 1 ? [{ kind: 'wheel', forRound: turn.forRound, team: null }] : []
}

/** Whether the Event's settings know a catch-up turn at all: Loser's Advantage or Loser's Pick. */
function hasTurns(state: BaseState): boolean {
  return state.settings !== null && (state.settings.loserAdvantage || state.settings.selectionMode === 'losers_pick')
}

/**
 * The Event read's share of the catch-up turn (#666, #665): the Activity feed says that a Party is banning or picking, or that the wheel decides
 * because several Parties trail together, when that turn goes from closed to open, once per Party and Round. A turn is derived (the Standings, the
 * Rounds, the Session, the Game pool), so nothing writes when it opens: a Result, a settled Draw, a Seat, the settings or the pool can each open
 * it. As for a draw that is due (settleBeforeRead), the first read after it does: every change makes the pages read again, so that is at once. A
 * read with no open turn costs nothing; with one, a single select of the turns already told; only a turn not told yet takes the Event's lock,
 * asks the rule again and writes its row (`catchup_turns`, the once-only) and its entry. The room hears the entry alone, not `event.changed`:
 * nothing a page reads has changed. A Party that bans or picks before any read has no turn entry: its ban or pick is the news. A pick that was
 * vetoed sends the turn back to the same Party for the same Round, so that turn is told once.
 */
export async function announceTurns(event: H3Event, db: Db, state: BaseState, now: Date): Promise<void> {
  if (!hasTurns(state) || !hasParts(state, PICK_PARTS) || (state.settings?.loserAdvantage && !hasParts(state, ['bans']))) return
  const open = openTurns(state)
  if (open.length === 0) return
  // Every turn open at one moment is for the same Round.
  const told = await db.select({ kind: catchupTurns.kind, team: catchupTurns.team }).from(catchupTurns).where(and(eq(catchupTurns.eventId, state.eventRow.id), eq(catchupTurns.forRound, open[0]!.forRound)))
  if (open.every(turn => told.some(row => row.kind === turn.kind && row.team === turn.team))) return

  const messages: RoomMessage[] = []
  await db.transaction(async (tx) => {
    // The whole row, under its lock: the settings may have changed since the read above.
    const [eventRow] = await tx.select().from(events).where(eq(events.id, state.eventRow.id)).for('update')
    if (!eventRow || eventRow.deletedAt !== null) return
    await tellTurns(tx, eventRow, now, message => void messages.push(message))
  })
  if (messages.length > 0) afterCommit(event, state.eventRow, messages, [], false)
}

/** Writes the row and the entry of every turn that is open now and not told yet, under the Event's lock. */
async function tellTurns(tx: Db, eventRow: EventRow, now: Date, publish: (message: RoomMessage) => void): Promise<void> {
  const state = await readEventState(tx, eventRow, now, BAN_PARTS)
  if (!hasTurns(state)) return
  // The number the coming Round's game will be shown with („Spiel 3“): a turn is open only while every game drawn so far has its Result.
  const number = state.results.length + 1
  for (const { kind, forRound, team } of openTurns(state)) {
    const [opened] = await tx.insert(catchupTurns).values({ eventId: eventRow.id, forRound, kind, team, openedAt: now }).onConflictDoNothing().returning({ id: catchupTurns.id })
    if (!opened) continue
    if (team === null) {
      await recordActivity(tx, publish, eventRow.id, { type: 'wheel_decides', actorId: null, params: { number }, now })
      continue
    }
    const parties = await feedParties(tx, eventRow.id, [team])
    if (kind === 'ban') await recordActivity(tx, publish, eventRow.id, { type: 'ban_turn', actorId: null, params: { team, ...parties }, now })
    else await recordActivity(tx, publish, eventRow.id, { type: 'pick_turn', actorId: null, params: { team, number, ...parties }, now })
  }
}
