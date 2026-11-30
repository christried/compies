import { defineEventHandler } from 'h3'
import { makeBan } from '../../../../utils/catchup'
import { changeEvent } from '../../../../utils/event-access'
import type { BanMade } from '../../../../../shared/stage'

// A Player passes their Party's ban („Kein Ban“, #666, spec #1060 story 10): no body, any Member (the rule decides who may, as for a ban).
// A pass is a write too: it ends the Party's turn for the coming Round, so the Host is not kept waiting, and the feed says so.
export default defineEventHandler((event): Promise<BanMade> => changeEvent(event, { lock: 'update' }, change => makeBan(change, null)))
