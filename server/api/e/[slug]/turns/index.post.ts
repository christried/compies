import { defineEventHandler } from 'h3'
import { parseTurnStart } from '../../../../domain/rounds'
import { apiError } from '../../../../utils/errors'
import { changeEvent } from '../../../../utils/event-access'
import { startTurn } from '../../../../utils/pick-ban'
import type { TurnStarted } from '../../../../../shared/stage'

// The Host starts a Ban turn or a Pick turn of Pick & Ban (#1068, spec #1066 § Turns): `{ kind }`. The Event row is locked, so two starts cannot
// both pass the rule (one turn at a time). The room hears `event.changed` and every page reads the running turn; the feed gets no entry.
export default defineEventHandler((event): Promise<TurnStarted> => changeEvent(event, { hostOnly: true, lock: 'update' }, async (change) => {
  const parsed = parseTurnStart(change.body)
  if (!parsed.ok) throw apiError(parsed.error)
  return await startTurn(change, parsed.kind)
}))
