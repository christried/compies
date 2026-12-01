import { and, desc, eq, notInArray } from 'drizzle-orm'
import { defineEventHandler, readBody } from 'h3'
import { parsePushRegistration, type PushDeviceState } from '../../../shared/push'
import { pushRegistrations } from '../../db/schema'
import { useDb } from '../../utils/db'
import { apiError } from '../../utils/errors'
import { assertLiveUser, requireUser } from '../../utils/user'

// Registers the device the signed-in User is on for Push messages (#672, spec #1085): the body is the browser's `PushSubscription.toJSON()`, checked by
// `parsePushRegistration` (a known push service's https address, keys of the right sizes). The same address again replaces its row, also when another User
// registered it before on this browser: a device belongs to whoever registers it last. A User keeps at most PUSH_DEVICES_MAX devices: a new one beyond them
// replaces the one registered first, so one account cannot make every Date write send to thousands of addresses. Not an Event change, so no room message (ADR 0013).

/** The most devices one User has registered at once. */
const PUSH_DEVICES_MAX = 10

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
    const newest = tx.select({ endpoint: pushRegistrations.endpoint }).from(pushRegistrations).where(eq(pushRegistrations.userId, id))
      .orderBy(desc(pushRegistrations.createdAt), desc(pushRegistrations.endpoint))
      .limit(PUSH_DEVICES_MAX)
    await tx.delete(pushRegistrations).where(and(eq(pushRegistrations.userId, id), notInArray(pushRegistrations.endpoint, newest)))
  })
  return { registered: true }
})
