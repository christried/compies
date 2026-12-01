import { sql } from 'drizzle-orm'
import { defineEventHandler, readBody } from 'h3'
import { users } from '../../db/schema'
import { asRecord } from '../../../shared/record'
import type { SavedTourSeen } from '../../../shared/auth'
import { parseTourKind, parseTourVersion } from '../../../shared/tour'
import { useDb } from '../../utils/db'
import { apiError } from '../../utils/errors'
import { requireUser, signInRequired } from '../../utils/user'
import { liveUser } from '../../utils/live-user'

// A Tour was shown and finished or skipped (#646, GLOSSARY: Tour, Host tour): the User has seen this version, on every device. The body names
// the Tour (`tour: 'host'` for the Host tour, #462; `tour: 'demo'` for the demo chapter, finished, left or its offer dismissed, #1098); without one it is the Members' Tour, which is what a client before the Host tour sends. The
// number only ever goes up, in SQL, so two devices saving at once keep the larger without a lock. Not an Event change, so no room message (ADR 0013).
export default defineEventHandler(async (event): Promise<SavedTourSeen> => {
  const { id } = await requireUser(event)
  const body = asRecord(await readBody(event))
  const kind = parseTourKind(body.tour)
  const version = kind === null ? null : parseTourVersion(body.version, kind)
  if (kind === null || version === null) throw apiError('invalid_value')

  const column = kind === 'host' ? users.hostTourSeen : kind === 'demo' ? users.demoSeen : users.tourSeen
  const raised = sql`greatest(${column}, ${version})`
  const [saved] = await useDb(event).update(users)
    .set(kind === 'host' ? { hostTourSeen: raised } : kind === 'demo' ? { demoSeen: raised } : { tourSeen: raised })
    .where(liveUser(id))
    .returning({ tourSeen: users.tourSeen, hostTourSeen: users.hostTourSeen, demoSeen: users.demoSeen })
  // A User deleted since `requireUser` read them changes no row (#991).
  if (!saved) throw signInRequired()
  return saved
})
