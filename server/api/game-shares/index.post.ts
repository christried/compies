import { and, inArray } from 'drizzle-orm'
import { defineEventHandler, readBody } from 'h3'
import { gameShareGames, gameShares, games } from '../../db/schema'
import { gameShareBatches, parseGameShareInput } from '../../domain/game-share'
import { createGameShareToken } from '../../domain/slug'
import type { GameShareSummary } from '../../../shared/game-share'
import { useClock } from '../../utils/clock'
import { useDb } from '../../utils/db'
import { apiError } from '../../utils/errors'
import { gameShareUrl } from '../../utils/game-shares'
import { notArchived, ownedBy, requireLibraryViewer } from '../../utils/library'
import { assertLiveUser } from '../../utils/user'

// Makes a Game share (#715, spec #1042 stories 14 to 18): `{ gameIds }`, the games picked, all of them the Host's own and not Archived (`invalid_share_games`
// otherwise, another Host's game answering as an unknown one, and nothing is written). It holds these ids, so a game added to the library later is not in it.
// Answered with the share as the owner's list shows it, its link included.
export default defineEventHandler(async (event): Promise<GameShareSummary> => {
  const viewer = await requireLibraryViewer(event)

  const parsed = parseGameShareInput(await readBody(event))
  if (!parsed.ok) throw apiError(parsed.error)
  const { gameIds } = parsed

  const now = useClock(event).now()
  const share = await useDb(event).transaction(async (tx) => {
    // A User deleted since `requireLibraryViewer` makes nothing: the live check is the transaction's first statement (#991).
    await assertLiveUser(tx, viewer.id)
    const offered = await tx.select({ id: games.id }).from(games).where(and(inArray(games.id, gameIds), ownedBy(viewer.id), notArchived))
    if (offered.length !== gameIds.length) throw apiError('invalid_share_games')
    const [made] = await tx.insert(gameShares).values({ ownerId: viewer.id, token: createGameShareToken(), createdAt: now }).returning()
    for (const batch of gameShareBatches(gameIds)) await tx.insert(gameShareGames).values(batch.map(gameId => ({ shareId: made!.id, gameId })))
    return made!
  })
  return { id: share.id, token: share.token, url: gameShareUrl(event, share.token), count: gameIds.length, createdAt: share.createdAt.toISOString() }
})
