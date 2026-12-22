import { eq } from 'drizzle-orm'
import { roundPlaces, rounds } from '../db/schema'
import { nextRoundNumber, sameResult, winnersOf, type ResultPlace } from '../../shared/results'
import type { ResultEntered } from '../../shared/stage'
import { leadsTo } from '../../shared/pairing-plan'
import { feedParties, recordActivity } from './activity'
import { apiError } from './errors'
import type { ChangeCore } from './event-access'
import { readEventState, resultReason, roundRowsOf, type EventState } from './event-state'
import { releasePairings } from './pairings'
import type { RoundRow } from './rounds'

// The Host enters a Result on an open Round (#273, spec #272, GLOSSARY: Result): the Round gets the next number and its Result's time,
// its Places and Scores are stored once, and the feed says who won. A Round that has a Result is corrected instead (#275): its Places
// and Scores are replaced, its number and Result time stay, `correctedAt` is set, and the feed says so; a save equal to the stored
// Result writes nothing. The rules are `shared/results.ts`; the instants come from the request's clock (ADR 0013), never from the
// database's `now()`.

/** Enters the Result of a Round of the Event, or corrects it (`places` as parseResultBody read them); refused with the reason of resultReason (the Event state). */
export async function enterResult({ tx, eventRow, user, publish, now }: ChangeCore, roundId: string | undefined, places: ResultPlace[] | null): Promise<ResultEntered> {
  // One statement for the Rounds and the stored Places (the Event state's Rounds, #416): the Result's Places come from it too.
  const state = await readEventState(tx, eventRow, now, ['rounds'])
  const rows = roundRowsOf(state)
  const round = rows.find(row => row.id === roundId) ?? null
  const rejection = resultReason(state, eventRow.hostId === user.id, roundId, places)
  if (rejection) throw apiError(rejection)
  // The rules above refused an Event without settings, a Round that is not open or correctable (so it has its game) and a body without Places.
  if (round!.resultAt !== null) return correctResult({ tx, eventRow, user, publish, now }, state, round!, state.results.find(entry => entry.round.id === round!.id)?.places ?? [], places!)
  const number = nextRoundNumber(rows.map(row => row.number))
  const first = winnersOf(places!)
  // Nobody wins a League's game that ends level (#694), so the feed does not say so.
  const level = state.settings?.pairingPlan?.kind === 'league' && first.length > 1
  // The Parties on Place 1 by the Team name they have now (#440), before anything is written: a Result changes no Team word.
  const parties = await feedParties(tx, eventRow.id, first)
  await tx.insert(roundPlaces).values(places!.map(entry => ({ roundId: round!.id, team: entry.team, place: entry.place, score: entry.score })))
  await tx.update(rounds).set({ number, resultAt: now }).where(eq(rounds.id, round!.id))
  await recordActivity(tx, publish, eventRow.id, { type: 'result_entered', actorId: user.id, params: { roundId: round!.id, number, gameId: round!.gameId!, first, ...(level && { level: true as const }), ...parties }, now })
  return { roundId: round!.id, number }
}

/**
 * Replaces the Places of a Round that has a Result (#275), `stored` being the Places the state read. The Round keeps its number and `resultAt`;
 * `correctedAt` is the request's instant, and stays set after later Corrections. A save equal to the stored Result changes nothing and writes no entry.
 * Under a Pairing plan (#693) another winner takes along what the Pairings it leads to had on the way without a game (`releasePairings`).
 */
async function correctResult({ tx, eventRow, user, publish, now }: ChangeCore, state: EventState<'rounds'>, round: RoundRow, stored: readonly ResultPlace[], places: ResultPlace[]): Promise<ResultEntered> {
  const answer = { roundId: round.id, number: round.number! }
  if (sameResult(stored, places)) return answer
  // The primary key is (round, team): the old rows go first, in the same transaction as the new ones.
  await tx.delete(roundPlaces).where(eq(roundPlaces.roundId, round.id))
  await tx.insert(roundPlaces).values(places.map(entry => ({ roundId: round.id, team: entry.team, place: entry.place, score: entry.score })))
  await tx.update(rounds).set({ correctedAt: now }).where(eq(rounds.id, round.id))
  await recordActivity(tx, publish, eventRow.id, { type: 'result_corrected', actorId: user.id, params: { roundId: round.id, number: round.number!, gameId: round.gameId! }, now })
  if (state.pairings && round.pairing !== null && winnersOf(stored)[0] !== winnersOf(places)[0]) await releasePairings({ tx, eventRow, publish, now }, state, leadsTo(state.pairings, round.pairing))
  return answer
}
