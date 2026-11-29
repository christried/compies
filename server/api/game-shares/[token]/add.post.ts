import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { tagsWithFreeToPlay } from '../../../../shared/game'
import type { GameShareAdded } from '../../../../shared/game-share'
import { games } from '../../../db/schema'
import { copyOfGame, gameShareBatches, parseGameShareInput } from '../../../domain/game-share'
import { useDb } from '../../../utils/db'
import { apiError } from '../../../utils/errors'
import { saveTags } from '../../../utils/game-tags'
import { isOwnGameShare, offeredGames, runningGameShare } from '../../../utils/game-shares'
import { libraryNotFound, priceOf, requireLibraryViewer } from '../../../utils/library'
import { assertLiveUser } from '../../../utils/user'

// Adds copies of a Game share's games to the receiver's own library (#1044, spec #1042 stories 29 to 33): `{ gameIds }`, the ticked games, in one
// transaction, all or none. Each copy is a new game of the receiver made from the game as it is now (`copyOfGame`), with no Tags but the automatic
// Free-to-play one the Price gives on every save; it keeps no reference to its original. A game that left the share or was Archived since the page loaded
// refuses the whole write (`share_games_gone`); an ended share answers as the read does, a missing route. The owner takes nothing from their own share (#1045: `own_game_share`). Nothing records who added.
export default defineEventHandler(async (event): Promise<GameShareAdded> => {
  const viewer = await requireLibraryViewer(event)

  const parsed = parseGameShareInput(await readBody(event))
  if (!parsed.ok) throw apiError(parsed.error)
  const { gameIds } = parsed
  const token = getRouterParam(event, 'token') ?? ''

  const added = await useDb(event).transaction(async (tx) => {
    // A User deleted since `requireLibraryViewer` gets nothing: the live check is the transaction's first statement (#991).
    await assertLiveUser(tx, viewer.id)
    const share = await runningGameShare(tx, token, { lock: true })
    if (!share) throw libraryNotFound()
    if (isOwnGameShare(share, viewer.id)) throw apiError('own_game_share')
    const wanted = new Set(gameIds)
    const offered = (await offeredGames(tx, share)).filter(row => wanted.has(row.id))
    if (offered.length !== gameIds.length) throw apiError('share_games_gone')

    let count = 0
    for (const batch of gameShareBatches(offered)) {
      const copies = await tx.insert(games).values(batch.map(row => copyOfGame(row, viewer.id))).returning()
      // A new game has no Tags to replace: only a copy the Price makes Free-to-play gets one.
      for (const copy of copies) {
        const tags = tagsWithFreeToPlay([], priceOf(copy))
        if (tags.length > 0) await saveTags(tx, copy.id, tags, viewer.id)
      }
      count += copies.length
    }
    return count
  })
  return { added }
})
