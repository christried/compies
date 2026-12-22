import { defineEventHandler } from 'h3'
import { parseGrantBonusVeto } from '../../../domain/bonus-vetoes'
import { assertSeatsSeen } from '../../../utils/board'
import { changeEvent } from '../../../utils/event-access'
import { apiError } from '../../../utils/errors'
import { grantBonusVeto } from '../../../utils/vetoes'
import type { BonusVetoGranted } from '../../../../shared/stage'

// The Host grants a Party a Bonus Veto (#233, spec #218 § Bonus Vetoes): `{ team }`. The Event row is locked, so two grants cannot both
// pass the limit of 9. The change broadcasts `event.changed` (everyone may know) and its feed entry, which names the Party.
// In free-for-all the sheet sends whom it showed on the position (`seen`), and another Player there refuses the grant (`seat_changed`, #1120).
export default defineEventHandler((event): Promise<BonusVetoGranted> => changeEvent(event, { hostOnly: true, lock: 'update' }, async (change) => {
  const parsed = parseGrantBonusVeto(change.body)
  if (!parsed.ok) throw apiError(parsed.error)
  await assertSeatsSeen(change)
  return await grantBonusVeto(change, parsed.team)
}))
