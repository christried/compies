import { defineEventHandler, getRouterParam } from 'h3'
import { apiError } from '../../../../../utils/errors'
import { changeEvent } from '../../../../../utils/event-access'
import { setWalkover } from '../../../../../utils/pairings'
import { asRecord } from '../../../../../../shared/record'
import type { WalkoverSet } from '../../../../../../shared/stage'

// The Host decides a Pairing without a game (#693, GLOSSARY: Walkover): `{ team }` goes on, the Pairing's number is in the address. A second request may
// name the other Party until a Pairing it leads to has begun. The Event row is locked, so no Round of the Pairing starts meanwhile. The room hears
// `event.changed` and the feed's entry.
export default defineEventHandler((event): Promise<WalkoverSet> => changeEvent(event, { hostOnly: true, lock: 'update' }, (change) => {
  const { team } = asRecord(change.body)
  if (typeof team !== 'number') throw apiError('invalid_value')
  return setWalkover(change, Number(getRouterParam(event, 'number')), team)
}))
