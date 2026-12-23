import { defineEventHandler, getRouterParam } from 'h3'
import { changeEvent } from '../../../../../utils/event-access'
import { setWalkover } from '../../../../../utils/pairings'
import type { WalkoverSet } from '../../../../../../shared/stage'

// The Host takes a Walkover back (#693), no body, the Pairing's number in the address: the Pairing can be played again. Refused once a Pairing it leads to
// has begun. A Pairing without one stays as it is. The room hears `event.changed` and the feed's entry.
export default defineEventHandler((event): Promise<WalkoverSet> => changeEvent(event, { hostOnly: true, lock: 'update' }, change => setWalkover(change, Number(getRouterParam(event, 'number')), null)))
