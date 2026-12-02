import { defineEventHandler, getRouterParam } from 'h3'
import { changeEvent } from '../../../../utils/event-access'
import { cancelTurn } from '../../../../utils/pick-ban'
import type { TurnCancelled } from '../../../../../shared/stage'

// The Host cancels the running turn of Pick & Ban (#1068, spec #1066 § Turns): no body, the turn in the address. A turn that has ended meanwhile
// answers `turn_over`: the settle that runs before every change has revealed it. The room hears `event.changed`; the feed gets no entry.
export default defineEventHandler((event): Promise<TurnCancelled> => changeEvent(event, { hostOnly: true, lock: 'update' }, change => cancelTurn(change, getRouterParam(event, 'id') ?? '')))
