import { and, eq } from 'drizzle-orm'
import { defineEventHandler, readBody } from 'h3'
import { parsePushEndpoint, type PushDeviceState } from '../../../shared/push'
import { pushRegistrations } from '../../db/schema'
import { useDb } from '../../utils/db'
import { apiError } from '../../utils/errors'
import { assertLiveUser, requireUser } from '../../utils/user'

// Deletes the registration of the device the signed-in User is on (#672, spec #1085 stories 23 and 24): the switch „Push“ turned off, and signing out. The body
// is `{ endpoint }`. Only the User's own row goes: another User's address, and one that has no row, answer alike, so a second call is fine.
export default defineEventHandler(async (event): Promise<PushDeviceState> => {
  const { id } = await requireUser(event)
  const endpoint = parsePushEndpoint(await readBody(event))
  if (!endpoint) throw apiError('invalid_value')

  await useDb(event).transaction(async (tx) => {
    // A User deleted since `requireUser` is told to sign in, as every write of theirs is (#991).
    await assertLiveUser(tx, id)
    await tx.delete(pushRegistrations).where(and(eq(pushRegistrations.userId, id), eq(pushRegistrations.endpoint, endpoint)))
  })
  return { registered: false }
})
