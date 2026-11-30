import { defineEventHandler } from 'h3'
import { parseGameChoice } from '../../../../domain/rounds'
import { makeBan } from '../../../../utils/catchup'
import { apiError } from '../../../../utils/errors'
import { changeEvent } from '../../../../utils/event-access'
import type { BanMade } from '../../../../../shared/stage'

// A Player bans a game from the wheel for their Party (#666, spec #1060 § Loser's Advantage): `{ gameId }`, any Member (the rule decides who
// may: a Player of a Trailing Party whose ban is open). The Event row is locked, so two teammates racing for the Party's one ban cannot both
// pass, and neither can a ban and the Host's spin. The room hears `event.changed`, so the game leaves every wheel, and the feed's entry.
export default defineEventHandler((event): Promise<BanMade> => changeEvent(event, { lock: 'update' }, async (change) => {
  const parsed = parseGameChoice(change.body)
  if (!parsed.ok) throw apiError(parsed.error)
  return await makeBan(change, parsed.gameId)
}))
