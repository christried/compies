import { randomInt } from 'node:crypto'
import { defineEventHandler, getRouterParam } from 'h3'
import { parseGameChoice } from '../../../../../domain/rounds'
import { apiError } from '../../../../../utils/errors'
import { changeEvent } from '../../../../../utils/event-access'
import { makeChoice } from '../../../../../utils/pick-ban'
import type { TurnChoice } from '../../../../../../shared/stage'

// A Player bans or picks a game for their Party in a turn of Pick & Ban (#1068, spec #1066 § Turns): `{ gameId }`, the turn in the address, so a
// late request never counts in a later turn; any Member (the rule decides who may). The Event row is locked, so two teammates racing for the
// Party's one choice cannot both pass. The choice is secret until the reveal: `broadcast: false` keeps `event.changed` from telling every Party
// that someone chose; the Users of the choosing Party get the named `turn.chosen`, and nobody else hears anything. The choice that completes
// the turn reveals it, with the platform's random source for a draw: that change queues its own `event.changed`.
export default defineEventHandler((event): Promise<TurnChoice> => changeEvent(event, { lock: 'update', broadcast: false }, async (change) => {
  const parsed = parseGameChoice(change.body)
  if (!parsed.ok) throw apiError(parsed.error)
  return await makeChoice(change, getRouterParam(event, 'id') ?? '', parsed.gameId, randomInt)
}))
