import { defineEventHandler } from 'h3'
import { users } from '../../db/schema'
import type { SavedHostNotice } from '../../../shared/auth'
import { useDb } from '../../utils/db'
import { requireUser, signInRequired } from '../../utils/user'
import { liveUser } from '../../utils/live-user'

// The notice „Du darfst jetzt hosten“ is closed (#461, spec #1092 story 4): closing the dialog any way clears it for good, until the next grant of the Host
// permission sets it again. Closing with nothing waiting succeeds too. Not an Event change, so no room message (ADR 0013); the User's other devices find
// it gone at their next load.
export default defineEventHandler(async (event): Promise<SavedHostNotice> => {
  const { id } = await requireUser(event)
  // A User deleted since `requireUser` read them changes no row (#991).
  const [saved] = await useDb(event).update(users).set({ hostNoticeWaiting: false }).where(liveUser(id)).returning({ id: users.id })
  if (!saved) throw signInRequired()
  return { hostNoticeWaiting: false }
})
