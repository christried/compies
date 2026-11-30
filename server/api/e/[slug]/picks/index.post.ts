import { defineEventHandler } from 'h3'
import { parseGameChoice } from '../../../../domain/rounds'
import { makePick } from '../../../../utils/catchup'
import { apiError } from '../../../../utils/errors'
import { changeEvent } from '../../../../utils/event-access'
import type { GamePicked } from '../../../../../shared/stage'

// A Player picks the next game for their Party (#665, spec #1060 § Loser's Pick): `{ gameId }`, any Member (the rule decides who may: a Player
// of the one Trailing Party, while its turn is open). The Event row is locked, so two teammates racing for the Party's pick cannot both pass,
// and neither can a pick and the Host's set. The room hears `event.changed`, so every page reads the Draw, its Clip and its Veto window, and
// the feed's entry.
export default defineEventHandler((event): Promise<GamePicked> => changeEvent(event, { lock: 'update' }, async (change) => {
  const parsed = parseGameChoice(change.body)
  if (!parsed.ok) throw apiError(parsed.error)
  return await makePick(change, parsed.gameId)
}))
