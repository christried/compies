import { defineEventHandler, getRouterParam } from 'h3'
import { profilePicture, shownName } from '../../../shared/auth'
import { canSeeLibrary } from '../../../shared/game'
import type { GameShareView } from '../../../shared/game-share'
import { useDb } from '../../utils/db'
import { isOwnGameShare, offeredGames, runningGameShare, sharedGameFace } from '../../utils/game-shares'
import { libraryNotFound } from '../../utils/library'
import { requireUser } from '../../utils/user'

// The page behind a Game share's link (#1044, spec #1042 stories 26 to 38). Signed out: 401, the page sends the visitor through the sign-in. An ended, unknown
// or malformed token, and a share whose owner has no Host permission now, answer alike, as a missing route. A User without the Host permission learns
// nothing of it, neither the games nor the owner's name and picture (Datenschutz, #1046). A Host gets the owner's Display name and Profile picture and the
// games it offers now as a Member may see them: no Game notes, no Tags, no archive mark. The owner gets the same, marked as their own (#1045). Nothing records who opened it.
export default defineEventHandler(async (event): Promise<GameShareView> => {
  const viewer = await requireUser(event)
  const db = useDb(event)
  const token = getRouterParam(event, 'token') ?? ''
  const share = await runningGameShare(db, token)
  if (!share) throw libraryNotFound()
  if (!canSeeLibrary(viewer)) return { kind: 'no_host', owner: null, games: null }

  const rows = await offeredGames(db, share)
  return {
    kind: isOwnGameShare(share, viewer.id) ? 'owner' : 'receiver',
    owner: { name: shownName(share.owner), image: profilePicture(share.owner) },
    games: rows.map(row => sharedGameFace(row, token)),
  }
})
