import { defineEventHandler } from 'h3'
import { changeEvent } from '../../../utils/event-access'
import { uncoverWheel } from '../../../utils/uncover'
import type { WheelUncovered } from '../../../../shared/event'

// The Host uncovers the Hidden wheel (#957, spec #961 § Uncover): no body. One of the writes a finished Event takes (`allowFinished`, as the start of
// the Award ceremony): the Host uncovers at any time after the Finish (#1028, spec #1029), and the rule (uncoverReason) decides the rest. The change
// broadcasts `event.changed`: from now on every Member may know the games on the wheel.
export default defineEventHandler((event): Promise<WheelUncovered> => changeEvent(event, { hostOnly: true, lock: 'update', allowFinished: true }, change => uncoverWheel(change)))
