import { defineEventHandler } from 'h3'
import type { GameShareSummary } from '../../../shared/game-share'
import { useDb } from '../../utils/db'
import { readGameShares } from '../../utils/game-shares'
import { requireLibraryViewer } from '../../utils/library'

// The Host's running Game shares (#715), for the library page: each with the number of games it offers now and its link. Only the owner's own; everyone
// without the Host permission gets the library's missing route.
export default defineEventHandler(async (event): Promise<GameShareSummary[]> => {
  const viewer = await requireLibraryViewer(event)
  return await readGameShares(useDb(event), event, viewer.id)
})
