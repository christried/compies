import { defineEventHandler, readBody } from 'h3'
import { parsePushRegistration, type PushDeviceState } from '../../../shared/push'
import { pushRegistrations } from '../../db/schema'
import { useDb } from '../../utils/db'
import { apiError } from '../../utils/errors'
import { assertLiveUser, requireUser } from '../../utils/user'

// Registers the device the signed-in User is on for Push messages (#672, spec #1085): the body is the browser's `PushSubscription.toJSON()`, checked by
// `parsePushRegistration` (a known push service's https address, keys of the right sizes). The same address again replaces its row, also when another User
// registered it before on this browser: a device belongs to whoever registers it last. Not an Event change, so no room message (ADR 0013).
export default defineEventHandler(async (event): Promise<PushDeviceState> => {
  const { id } = await requireUser(event)
  const registration = parsePushRegistration(await readBody(event))
  if (!registration) throw apiError('invalid_value')
  const { endpoint, keys: { p256dh, auth } } = registration

  await useDb(event).transaction(async (tx) => {
    // A User deleted since `requireUser` is told to sign in, and no row names them (#991).
    await assertLiveUser(tx, id)
    await tx.insert(pushRegistrations)
      .values({ userId: id, endpoint, p256dh, auth })
      .onConflictDoUpdate({ target: pushRegistrations.endpoint, set: { userId: id, p256dh, auth } })
  })
  return { registered: true }
})
