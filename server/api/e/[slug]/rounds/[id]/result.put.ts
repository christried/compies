import { defineEventHandler, getRouterParam } from 'h3'
import { parseResultBody } from '../../../../../domain/results'
import { assertSeatsSeen } from '../../../../../utils/board'
import { changeEvent } from '../../../../../utils/event-access'
import { enterResult } from '../../../../../utils/results'
import type { ResultEntered } from '../../../../../../shared/stage'

// The Host enters the Result of an open Round (#273, spec #272): `{ places: [{ team, place, score? }] }`, one entry per Party. The Round
// gets the next number („Spiel 3“) and leaves the open Rounds. A Round with a Result is corrected (#275): its Places are replaced and it
// is marked „korrigiert“, unless the body equals the stored Result (then nothing is written). The Event row is locked, so two Results
// cannot both get the same number. The room hears `event.changed` and, for a change, the feed entry.
// In free-for-all the sheet sends whom it showed on each position (`seen`), and Players who changed Seats meanwhile refuse it (`seat_changed`, #1120).
export default defineEventHandler((event): Promise<ResultEntered> => changeEvent(event, { hostOnly: true, lock: 'update' }, async (change) => {
  await assertSeatsSeen(change)
  return await enterResult(change, getRouterParam(event, 'id'), parseResultBody(change.body))
}))
