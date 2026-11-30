import { eq } from 'drizzle-orm'
import { events } from '../db/schema'
import type { LastGameAdded } from '../../shared/event'
import { runningTurn } from '../../shared/pick-ban'
import { isPickBan } from '../../shared/settings'
import { recordActivity } from './activity'
import { apiError } from './errors'
import type { ChangeCore } from './event-access'
import { gamesLeftOf, lastGameReason, readEventState, withEventRow } from './event-state'
import { spinOn } from './rounds'
import { requireSettings } from './settings'

// The Host adds the last game (#278, spec #272): while the Standings hold a Tie, the Game count goes up by one, so every Party plays one
// more Round. It runs under the Event lock (changeEvent, `lock: 'update'`): a second press that waits finds the count incomplete and is
// refused with results_missing, so a double press adds one game.
//
// Pick & Ban (#1070, spec #1066 § Playing, decision 4): „Letztes Spiel“ is one action that also spins the Glücksrad over the open and the waiting
// games, so no Party chooses the deciding game. The Event remembers the instant (`events.last_game_at`): until that game has its Result, also after it
// was put back, no turn starts and no waiting pick is offered (`tieGamePending`), and the Host spins again or sets a game. Without a game left the raise
// stands alone and the Host sets one; a running turn refuses it, as it refuses a set.

/** Raises the Game count by one when lastGameReason passes; refuses with its reason otherwise. Nothing is written before the rule passes. Under Pick & Ban it spins too, when a game is left. */
export async function addLastGame(change: ChangeCore, randomInt: (n: number) => number): Promise<LastGameAdded> {
  const { tx, eventRow, user, now } = change
  const settings = requireSettings(eventRow)
  if (!isPickBan(settings)) {
    const rejection = lastGameReason(await readEventState(tx, eventRow, now, ['rounds']), eventRow.hostId === user.id)
    if (rejection) throw apiError(rejection)
    return { gameCount: await raise(change, settings.gameCount, {}), spin: null }
  }
  const state = await readEventState(tx, eventRow, now, ['sessions', 'members', 'rounds', 'pool', 'turns'])
  const rejection = lastGameReason(state, eventRow.hostId === user.id) ?? (runningTurn(state.turns) ? 'turn_running' : null)
  if (rejection) throw apiError(rejection)
  const gameCount = await raise(change, settings.gameCount, { lastGameAt: now })
  if (gamesLeftOf(state).length === 0) return { gameCount, spin: null }
  // The spin runs on the row as it stands now: the raised count frees the place, and the stored instant makes it the Tie's game. Nothing else changed.
  const raised = { ...eventRow, gameCount, lastGameAt: now }
  return { gameCount, spin: await spinOn({ ...change, eventRow: raised }, withEventRow(state, raised), randomInt) }
}

/** Writes the Game count one higher (and what else the mode stores with it) and its feed entry; answers the new count. */
async function raise({ tx, eventRow, user, publish, now }: ChangeCore, from: number, also: { lastGameAt?: Date }): Promise<number> {
  const gameCount = from + 1
  // Not applySettingsChange: it validates a whole settings change and the pools; the rule is the whole check here.
  await tx.update(events).set({ gameCount, ...also }).where(eq(events.id, eventRow.id))
  await recordActivity(tx, publish, eventRow.id, { type: 'game_count_changed', actorId: user.id, params: { from, to: gameCount }, now })
  return gameCount
}
