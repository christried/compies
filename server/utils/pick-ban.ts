import { and, eq, exists, inArray, isNull, not, type SQL } from 'drizzle-orm'
import { eventMembers, eventPoolGames, pickbanChoices, pickbanTurns } from '../db/schema'
import { isUuid } from '../domain/uuid'
import { countSeats, placeOf } from '../../shared/board'
import { revealChoices, seatedParties, turnComplete, type ChoiceResult, type PickBanKind, type PickBanOutcome } from '../../shared/pick-ban'
import type { RoomMessage } from '../../shared/realtime'
import { runningOf } from '../../shared/session-state'
import { isPickBan, turnSecondsOf } from '../../shared/settings'
import type { PickTakenOut, TurnCancelled, TurnChoice, TurnStarted } from '../../shared/stage'
import { feedParties, recordActivities, recordActivity, type ActivityWrite } from './activity'
import type { Db } from './db'
import { apiError } from './errors'
import type { ChangeCore, EventChange, EventRow } from './event-access'
import { choiceReason, nextPairingOf, partyOf, pickBanOf, readEventState, takeOutReason, turnStartReason, type ChoiceRow, type EventState, type StatePart, type TurnRow } from './event-state'

// The turns of Pick & Ban on the server (GLOSSARY: Ban turn, Pick turn; spec #1066 § Turns, #1068): the Host starts and cancels a turn, a Player
// chooses for their Party, and the turn's end reveals every choice at once. The rules are `shared/pick-ban.ts`, their facts the Event state's
// (event-state.ts: pickBanOf, turnStartReason, choiceReason). A turn ends without anybody's action: `settleTurn` runs with every change that
// holds the Event's lock (settleDue in settle.ts) and before a read (settleBeforeRead in rounds.ts). What ends with a Session discards a running
// turn (onSessionEnded in sessions.ts).
//
// Secrecy (CODING_STANDARDS § Secrecy): before the reveal a choice reaches only the person who made it. The choice commits without
// `event.changed`, the Party's Users get the named `turn.chosen`, no entry is written, and no read sends another Party's choice, or that it
// chose. Who chose is stored only while the turn runs: the reveal sets it to null, a cancel and a discard delete the rows.
//
// settle.ts imports this module, which imports event-state.ts, which reaches `changeEvent` through sessions.ts: a cycle, harmless, since every
// side only calls the others' function declarations, never at load.

/** The parts a turn's start runs on: the Running Session, the Parties with a Player, the Rounds, the Game pool and the turns. */
const START_PARTS = ['sessions', 'members', 'rounds', 'pool', 'turns'] as const satisfies readonly StatePart[]
/** The parts a choice and a reveal run on. */
const CHOICE_PARTS = ['members', 'rounds', 'pool', 'turns'] as const satisfies readonly StatePart[]
type ChoiceState = EventState<(typeof CHOICE_PARTS)[number]>

/**
 * The Host starts a Ban turn or a Pick turn, in the caller's transaction on the locked Event: it runs from now for the Event's turn time, in the
 * Running Session, and the Parties with a Player now are the ones that count in it, under a Pairing plan for the next Pairing (#693), which it keeps
 * to its end. The commit's `event.changed` makes every page read again; the
 * feed gets no entry for a start. Refused with the reason of turnStartReason; the table's partial unique index is the backstop for one turn at a time.
 */
export async function startTurn({ tx, eventRow, user, now }: ChangeCore, kind: PickBanKind): Promise<TurnStarted> {
  const state = await readEventState(tx, eventRow, now, START_PARTS)
  const facts = pickBanOf(state)
  const rejection = turnStartReason(state, eventRow.hostId === user.id, kind, facts)
  if (rejection) throw apiError(rejection)
  // No rejection: a Session runs and the Event is set up.
  const session = runningOf(state.sessions)!
  const endsAt = new Date(now.getTime() + turnSecondsOf(state.settings!) * 1000)
  const next = nextPairingOf(state)
  const pairing = typeof next === 'object' ? next.number : null
  const [turn] = await tx.insert(pickbanTurns).values({ eventId: eventRow.id, sessionId: session.id, kind, startedAt: now, endsAt, parties: facts.counted, pairing }).returning({ id: pickbanTurns.id })
  return { turnId: turn!.id, kind, startedAt: now.toISOString(), endsAt: endsAt.toISOString() }
}

/**
 * A Player chooses a game for their Party in the turn they name, in the caller's transaction on the locked Event, with `broadcast: false`: nothing
 * tells the room that it happened. The first Player of a Party to confirm chooses for it, for good: a teammate's second try is refused by the rule
 * and, as the backstop, by the table's primary key. Only the Users of that Party get `turn.chosen` (the named send), the Host among them only when
 * they play in it. The choice that completes the turn (every counted Party with a Player has chosen) reveals it at once, which is public: then the
 * room hears `event.changed` and the reveal's entries instead. Refused with the reason of choiceReason.
 */
export async function makeChoice({ tx, eventRow, user, publish, publishTo, now }: Pick<EventChange, 'tx' | 'eventRow' | 'user' | 'publish' | 'publishTo' | 'now'>, turnId: string, gameId: string, randomInt: (n: number) => number): Promise<TurnChoice> {
  const state = await readEventState(tx, eventRow, now, CHOICE_PARTS)
  const facts = pickBanOf(state)
  const rejection = choiceReason(state, user.id, turnId, gameId, facts)
  if (rejection) throw apiError(rejection)
  // No rejection: the User plays in a Party and their turn runs.
  const team = partyOf(state, user.id)!
  const turn = facts.running!
  const [made] = await tx.insert(pickbanChoices).values({ turnId: turn.id, team, gameId, userId: user.id, chosenAt: now }).onConflictDoNothing().returning()
  if (!made) throw apiError('choice_already_made')

  if (turnComplete(turn, [...facts.chosen, team], facts.seated)) {
    await revealTurn(tx, eventRow, { ...state, choices: [...state.choices, made] }, turn, now, publish, randomInt)
    publish({ type: 'event.changed' })
    return { turnId: turn.id, team, gameId, revealed: true }
  }
  // The Users of the choosing Party come from the Members the state read: nobody changes seats under the lock.
  const party = state.members.filter(member => partyOf(state, member.id) === team)
  publishTo(party.map(member => member.id), { type: 'turn.chosen', turnId: turn.id, team })
  return { turnId: turn.id, team, gameId, revealed: false }
}

/**
 * The Host cancels the running turn they name, in the caller's transaction on the locked Event: nothing of it counts, and its choices are deleted,
 * so nobody ever learns what was chosen or by whom. A turn that has ended meanwhile (it was revealed by the settle before this ran, or cancelled
 * already) answers `turn_over`. The commit's `event.changed` makes every page read again; the feed gets no entry.
 */
export async function cancelTurn({ tx, eventRow, now }: Pick<ChangeCore, 'tx' | 'eventRow' | 'now'>, turnId: string): Promise<TurnCancelled> {
  if (!isUuid(turnId)) throw apiError('turn_over')
  const ended = await dropRunningTurn(tx, eventRow.id, 'cancelled', now, eq(pickbanTurns.id, turnId))
  if (ended === null) throw apiError('turn_over')
  return { turnId: ended.id }
}

/**
 * Ends the Event's running turn as cancelled by the Host, discarded by its Session's end or the Finish (`onSessionEnded`), or dropped with its Pairing (`dropTurnOfPairings`): nothing of it counts, and
 * its choices are deleted, so nobody ever learns what was chosen or by whom. `only` narrows it to a turn it names. Answers the turn, or null when none ran.
 * The caller holds the Event's lock.
 */
export async function dropRunningTurn(tx: Db, eventId: string, outcome: Exclude<PickBanOutcome, 'revealed'>, now: Date, only?: SQL): Promise<Pick<TurnRow, 'id' | 'kind' | 'pairing'> | null> {
  const [turn] = await tx.update(pickbanTurns).set({ outcome, settledAt: now }).where(and(eq(pickbanTurns.eventId, eventId), only, isNull(pickbanTurns.outcome))).returning({ id: pickbanTurns.id, kind: pickbanTurns.kind, pairing: pickbanTurns.pairing })
  if (!turn) return null
  await tx.delete(pickbanChoices).where(eq(pickbanChoices.turnId, turn.id))
  return turn
}

/**
 * Ends the running turn as dropped when it is for one of these Pairings, which the Host has just decided without a game or given another Party (#693): its
 * Parties would choose for a game they are not in. The feed and the stage say so, since the Host did not press „Zug abbrechen“. The caller holds the Event's lock.
 */
export async function dropTurnOfPairings({ tx, eventRow, publish, now }: Pick<ChangeCore, 'tx' | 'eventRow' | 'publish' | 'now'>, pairings: number[]): Promise<void> {
  if (!isPickBan(eventRow) || pairings.length === 0) return
  const turn = await dropRunningTurn(tx, eventRow.id, 'dropped', now, inArray(pickbanTurns.pairing, pairings))
  if (turn) await recordActivity(tx, publish, eventRow.id, { type: 'turn_dropped', actorId: null, params: { turnId: turn.id, kind: turn.kind, pairing: turn.pairing! }, now })
}

/**
 * The one rule for a waiting pick whose game left the Event's Game pool (decision 10 on #1066): it is gone for good. Every pick of the Event whose
 * game has no pool row now gets the instant; from then on it never waits again (`waitingPicks`), whatever the pool holds later. Its result stays
 * `picked`, so the reveal and the feed keep saying what happened. One statement, and nothing changes for a pick whose game is in the pool, so every
 * writer of the pool calls it after its write: the settings' save (`applySettingsChange`) and `takeOutOfPool`. An Archived game keeps its pool
 * row, so its pick only pauses. The caller holds the Event's lock.
 */
export async function endWaitingPicks(tx: Db, eventId: string, now: Date): Promise<void> {
  const turnsOfEvent = tx.select({ id: pickbanTurns.id }).from(pickbanTurns).where(eq(pickbanTurns.eventId, eventId))
  const inPool = exists(tx.select({ gameId: eventPoolGames.gameId }).from(eventPoolGames).where(and(eq(eventPoolGames.eventId, eventId), eq(eventPoolGames.gameId, pickbanChoices.gameId))))
  await tx.update(pickbanChoices).set({ leftPoolAt: now }).where(and(inArray(pickbanChoices.turnId, turnsOfEvent), eq(pickbanChoices.result, 'picked'), isNull(pickbanChoices.leftPoolAt), not(inPool)))
}

/**
 * Takes a game out of the Event's Game pool, in the caller's transaction on the locked Event: its pool row goes, and a pick of it that waited is
 * gone for good (`endWaitingPicks`). What „Herausnehmen“ calls (`takeOutWaitingPick`); whether the game waits and whether the Host may is the caller's rule.
 */
export async function takeOutOfPool(tx: Db, eventId: string, gameId: string, now: Date): Promise<void> {
  await tx.delete(eventPoolGames).where(and(eq(eventPoolGames.eventId, eventId), eq(eventPoolGames.gameId, gameId)))
  await endWaitingPicks(tx, eventId, now)
}

/**
 * „Herausnehmen“ (#1070, spec #1066 § Playing): the Host takes a waiting pick out of the Event, in the caller's transaction on the locked Event. The
 * game leaves the Event's Game pool (`takeOutOfPool`), so the pick is gone for good and its place is free, and the feed names the Host. Refused with
 * the reason of takeOutReason: while a turn runs, and for a game that does not wait. The commit's `event.changed` makes every page read again.
 */
export async function takeOutWaitingPick({ tx, eventRow, user, publish, now }: ChangeCore, gameId: string): Promise<PickTakenOut> {
  const state = await readEventState(tx, eventRow, now, CHOICE_PARTS)
  const rejection = takeOutReason(state, eventRow.hostId === user.id, gameId)
  if (rejection) throw apiError(rejection)
  await takeOutOfPool(tx, eventRow.id, gameId, now)
  await recordActivity(tx, publish, eventRow.id, { type: 'pick_taken_out', actorId: user.id, params: { gameId }, now })
  return { gameId }
}

/**
 * Whether the Event's running turn has ended and waits to be revealed: its end time has passed (`timedOut`), or every counted Party that still has
 * a Player has chosen. Null without a running turn, or while it still runs. One statement for an Event without a running turn; the seats are read
 * only for a turn that has not reached its end.
 */
export async function turnToSettle(db: Db, eventId: string, now: Date): Promise<{ timedOut: boolean } | null> {
  const rows = await db
    .select({ turn: pickbanTurns, team: pickbanChoices.team })
    .from(pickbanTurns)
    .leftJoin(pickbanChoices, eq(pickbanChoices.turnId, pickbanTurns.id))
    .where(and(eq(pickbanTurns.eventId, eventId), isNull(pickbanTurns.outcome)))
  const turn = rows[0]?.turn
  if (!turn) return null
  if (turn.endsAt.getTime() <= now.getTime()) return { timedOut: true }
  const members = await db.select({ zone: eventMembers.zone, team: eventMembers.team }).from(eventMembers).where(eq(eventMembers.eventId, eventId))
  // The Parties with a Player, counted as pickBanOf counts them.
  const seated = seatedParties(countSeats(members.map(placeOf)))
  const chosen = rows.flatMap(row => (row.team === null ? [] : [row.team]))
  return turnComplete(turn, chosen, seated) ? { timedOut: false } : null
}

/**
 * Settles the Event's running turn when it has ended (spec #1066 § Turns: the end needs nobody's action), in the caller's transaction under the
 * Event's lock: the reveal, stamped with the turn's end time when that has passed, else with `now` (every Party has chosen, or the last one that
 * had not lost its last Player). The reveal's entries go to `publish`. An early end is told to the room with `event.changed`: no page knew that
 * instant. A turn that timed out is not: every page reads again at the end time it knows, as for a draw's stop. Idempotent: a revealed turn does not run.
 */
export async function settleTurn(tx: Db, eventRow: EventRow, now: Date, publish: (...messages: RoomMessage[]) => void, randomInt: (n: number) => number): Promise<void> {
  const ended = await turnToSettle(tx, eventRow.id, now)
  if (!ended) return
  const state = await readEventState(tx, eventRow, now, CHOICE_PARTS)
  const turn = pickBanOf(state).running
  if (!turn) return
  await revealTurn(tx, eventRow, state, turn, ended.timedOut ? turn.endsAt : now, publish, randomInt)
  if (!ended.timedOut) publish({ type: 'event.changed' })
}

/**
 * The reveal of a turn (spec #1066 § Turns), under the Event's lock: every choice gets its result (`revealChoices`: the open games and the places
 * are counted now), who chose is deleted, and the turn stores the places it counted and the games a draw took, so every device shows the same draw.
 * The Activity feed gets one entry per Party's ban or pick, in Party order, the pick's saying when the draw did not take it; none for a Party that
 * did not choose or whose game was no longer open. An entry names the Party by its Team name of this moment and never who chose; in free-for-all,
 * where a Party is its Player, it keeps that Player (`partyPlayers`), as a Veto's does. Everything is stamped with `settledAt`, the instant that
 * ended the turn.
 */
async function revealTurn(tx: Db, eventRow: EventRow, state: ChoiceState, turn: TurnRow, settledAt: Date, publish: (...messages: RoomMessage[]) => void, randomInt: (n: number) => number): Promise<void> {
  const facts = pickBanOf(state)
  const choices = state.choices.filter(choice => choice.turnId === turn.id)
  const reveal = revealChoices({ kind: turn.kind, choices, open: facts.open, places: facts.places }, randomInt)
  const [revealed] = await tx
    .update(pickbanTurns)
    .set({ outcome: 'revealed', settledAt, places: reveal.places, drawn: reveal.drawn })
    .where(and(eq(pickbanTurns.id, turn.id), isNull(pickbanTurns.outcome)))
    .returning({ id: pickbanTurns.id })
  if (!revealed) return
  for (const result of new Set(reveal.results.map(entry => entry.result))) {
    const teams = reveal.results.filter(entry => entry.result === result).map(entry => entry.team)
    await tx.update(pickbanChoices).set({ result, userId: null }).where(and(eq(pickbanChoices.turnId, turn.id), inArray(pickbanChoices.team, teams)))
  }

  const counted = reveal.results.filter(entry => entry.result !== 'void')
  if (counted.length === 0) return
  // A reveal changes no Team word and no Seat, so the names read now are the names of its moment (ADR 0016).
  const parties = await feedParties(tx, eventRow.id, counted.map(entry => entry.team))
  const entries = counted.map(({ team, result }) => entryOf(turn, choices.find(choice => choice.team === team)!, result, {
    teamNames: { [String(team)]: parties.teamNames[String(team)] ?? null },
    // In free-for-all the Party is the Player who chose, read from the choice's own row: the Seat may have changed hands since.
    ...(parties.partyPlayers && { partyPlayers: { [String(team)]: choices.find(choice => choice.team === team)!.userId } }),
  }))
  await recordActivities(tx, publish, eventRow.id, entries, settledAt)
}

/** The entry of one Party's counted choice: a ban, or a pick with whether it was taken. */
function entryOf(turn: TurnRow, choice: ChoiceRow, result: ChoiceResult, parties: Awaited<ReturnType<typeof feedParties>>): ActivityWrite {
  const params = { turnId: turn.id, gameId: choice.gameId, team: choice.team, ...parties }
  return turn.kind === 'ban'
    ? { type: 'turn_game_banned', actorId: null, params }
    : { type: 'turn_game_picked', actorId: null, params: { ...params, taken: result === 'picked' } }
}
