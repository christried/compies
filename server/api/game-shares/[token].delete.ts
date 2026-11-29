import { and, eq } from 'drizzle-orm'
import { defineEventHandler, getRouterParam, setResponseStatus } from 'h3'
import { isGameShareToken } from '../../../shared/game-share'
import { gameShares } from '../../db/schema'
import { useDb } from '../../utils/db'
import { libraryNotFound, requireLibraryViewer } from '../../utils/library'
import { assertLiveUser } from '../../utils/user'

// Ends a Game share (#715, story 20): the row goes with its games, so its link leads nowhere at once and for good. Only the owner may; another Host's share
// and an unknown or malformed token answer as a missing route, a malformed one without reaching the database. Nothing else is written.
export default defineEventHandler(async (event) => {
  const viewer = await requireLibraryViewer(event)
  const token = getRouterParam(event, 'token') ?? ''
  if (!isGameShareToken(token)) throw libraryNotFound()
  const ended = await useDb(event).transaction(async (tx) => {
    // A User deleted since `requireLibraryViewer` is told to sign in: the live check is the transaction's first statement (#991).
    await assertLiveUser(tx, viewer.id)
    return await tx.delete(gameShares).where(and(eq(gameShares.token, token), eq(gameShares.ownerId, viewer.id))).returning({ id: gameShares.id })
  })
  if (ended.length === 0) throw libraryNotFound()
  setResponseStatus(event, 204)
  return null
})
