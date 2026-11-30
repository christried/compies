import { defineEventHandler, getRouterParam } from 'h3'
import { changeEvent } from '../../../../utils/event-access'
import { takeOutWaitingPick } from '../../../../utils/pick-ban'
import type { PickTakenOut } from '../../../../../shared/stage'

// „Herausnehmen“ (#1070, spec #1066 § Playing): the Host takes a waiting pick out of the Event, no body, the game in the address. The game leaves the
// Event's Game pool, so its place is free and the pick never waits again. Refused while a turn runs and for a game that does not wait (`not_waiting`).
// The room hears `event.changed` and the feed's entry, which names the Host.
export default defineEventHandler((event): Promise<PickTakenOut> => changeEvent(event, { hostOnly: true, lock: 'update' }, change => takeOutWaitingPick(change, getRouterParam(event, 'gameId') ?? '')))
