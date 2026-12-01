import { defineEventHandler, readBody } from 'h3'
import { users } from '../../db/schema'
import { asRecord } from '../../../shared/record'
import type { SavedTourSeen } from '../../../shared/auth'
import { parseTourRole, TOUR_SEEN_FIELDS } from '../../../shared/tour'
import { useDb } from '../../utils/db'
import { apiError } from '../../utils/errors'
import { requireUser, signInRequired } from '../../utils/user'
import { liveUser } from '../../utils/live-user'

// The Profil row „Rundgang“ (#646, GLOSSARY: Tour, Host tour): sets the User's own number of one Tour back to 0, so that Tour shows again and the
// others stay seen. The body names the Tour (`tour: 'host'` for the Host tour, #462); without one it is the Members' Tour, which is what a client
// before the Host tour sends (with an empty body). The demo has no reset (`tour: 'demo'` is refused, #1098): the Profil row „Proberunde“ runs it at
// any time. Not an Event change, so no room message (ADR 0013).
export default defineEventHandler(async (event): Promise<SavedTourSeen> => {
  const { id } = await requireUser(event)
  const kind = parseTourRole(asRecord(await readBody(event)).tour)
  if (kind === null) throw apiError('invalid_value')

  // A User deleted since `requireUser` read them changes no row (#991).
  const [saved] = await useDb(event).update(users)
    .set({ [TOUR_SEEN_FIELDS[kind]]: 0 })
    .where(liveUser(id))
    .returning({ tourSeen: users.tourSeen, hostTourSeen: users.hostTourSeen, demoSeen: users.demoSeen })
  if (!saved) throw signInRequired()
  return saved
})
