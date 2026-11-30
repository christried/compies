import { and, eq, isNull } from 'drizzle-orm'
import { sessions } from '../db/schema'
import type { Db } from './db'

// The read of an Event's Sessions, a leaf: the Event state (event-state.ts) reads its Sessions here, so the settle, which reads the state for a turn of
// Pick & Ban, never reaches `changeEvent` through sessions.ts (settle.ts).

export type SessionRow = typeof sessions.$inferSelect

/**
 * A Session the Host has not removed (#65). A removed Session only lives on in its notice, so it counts
 * nowhere else: every read of an Event's Sessions (sessions.ts and Home) filters with this.
 */
export const sessionNotRemoved = isNull(sessions.removedAt)

/** The Sessions of an Event. A removed Session is not one of them (#65). */
export function eventSessions(db: Db, eventId: string): Promise<SessionRow[]> {
  return db.select().from(sessions).where(and(eq(sessions.eventId, eventId), sessionNotRemoved))
}
