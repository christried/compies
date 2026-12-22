import { eq } from 'drizzle-orm'
import { events, rounds } from '../db/schema'
import { shuffled } from '../domain/wheel'
import type { WalkoverSet } from '../../shared/stage'
import { feedParties, recordActivity } from './activity'
import { apiError } from './errors'
import type { ChangeCore } from './event-access'
import { readEventState, respinRoundOf, walkoverReason } from './event-state'
import { settingsFromRow } from '../../shared/settings'

// The writes of a Pairing plan (#693, ADR 0022): the seeding, drawn once at the first Session start, and the Walkovers the Host gives and takes back.
// Everything else about the Pairings is worked out from them and the Rounds (server/domain/pairings.ts). The rules are shared/pairing-plan.ts, their
// facts the Event state's.

/**
 * Draws the seeding of an Event with a Pairing plan that has none yet, in the caller's transaction on the locked Event: every Party's team position once,
 * in the order of the Seeds. The Session start calls it, so the first one draws it, and nothing draws it again. An Event without a plan is left alone.
 */
export async function drawSeeding({ tx, eventRow, publish, now }: Pick<ChangeCore, 'tx' | 'eventRow' | 'publish' | 'now'>, randomInt: (n: number) => number): Promise<void> {
  const settings = settingsFromRow(eventRow)
  if (!settings?.pairingPlan || eventRow.seeding !== null) return
  const seeding = shuffled(Array.from({ length: settings.teamCount }, (_, index) => index + 1), randomInt)
  await tx.update(events).set({ seeding }).where(eq(events.id, eventRow.id))
  await recordActivity(tx, publish, eventRow.id, { type: 'pairings_drawn', actorId: null, params: {}, now })
}

/**
 * The Host gives the Pairing a Walkover for the Party `winner`, gives it to the other Party, or takes it back (`null`), in the caller's transaction on the
 * locked Event. A Round of the Pairing that waits for a respin holds no game, so a Walkover puts it back: its Vetoes stay spent and its vetoed games gone.
 * A request for what stands already writes nothing. Refused with the reason of walkoverReason.
 */
export async function setWalkover({ tx, eventRow, user, publish, now }: ChangeCore, number: number, winner: number | null): Promise<WalkoverSet> {
  const state = await readEventState(tx, eventRow, now, ['rounds'])
  const rejection = walkoverReason(state, eventRow.hostId === user.id, number, winner)
  if (rejection) throw apiError(rejection)
  const answer = { pairing: number, winner }
  const stored = eventRow.walkovers ?? []
  if ((stored.find(entry => entry.pairing === number)?.winner ?? null) === winner) return answer

  // The rule let only a Round that waits for a respin pass, and there is one at most.
  const waiting = respinRoundOf(state)
  if (winner !== null && waiting?.pairing === number) await tx.update(rounds).set({ putBackAt: now }).where(eq(rounds.id, waiting.id))
  const others = stored.filter(entry => entry.pairing !== number)
  await tx.update(events).set({ walkovers: winner === null ? others : [...others, { pairing: number, winner }] }).where(eq(events.id, eventRow.id))
  await recordActivity(tx, publish, eventRow.id, winner === null
    ? { type: 'walkover_revoked', actorId: user.id, params: { pairing: number }, now }
    : { type: 'walkover_given', actorId: user.id, params: { pairing: number, team: winner, ...await feedParties(tx, eventRow.id, [winner]) }, now })
  return answer
}
