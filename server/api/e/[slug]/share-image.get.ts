import { createError, defineEventHandler, getQuery, getRouterParam, setHeader } from 'h3'
import de from '../../../../i18n/locales/de.json'
import { ceremonyShownOf } from '../../../domain/ceremony'
import { beforeFinish } from '../../../../shared/phase'
import { parseShareFormat, parseShareLook, shareImageModel } from '../../../../shared/share-image'
import { useClock } from '../../../utils/clock'
import { useDb } from '../../../utils/db'
import { apiError } from '../../../utils/errors'
import { loadEvent } from '../../../utils/event-access'
import { useShareAssets } from '../../../utils/share-assets'
import { shareImageSource } from '../../../utils/share-image'
import { renderShareImage } from '../../../utils/share-render'
import { requireUser } from '../../../utils/user'

// The Share image of a finished Event (#313, spec #308): a PNG of the Winner, the Standings and the played games, `?format=wide|square`,
// in the light or the dark version, `&look=light|dark` (#686; absent is light).
// Members only, and refused exactly as the Event read refuses (ADR 0006): a non-Member and an unknown slug get the same 404, a former
// Member of a deleted Event the 410. Every Member may have it, a Member on the Stands too; no Host check. Before the Finish it answers
// `wrong_phase`, and before the Host first started the Award ceremony `ceremony_pending` (#445: the result waits for it); the format and the version
// are checked after both, so a non-Member never learns whether they were valid.
// The picture is made on every request from the Event read's own section builders and stores nothing: no file, no cache of finished PNGs
// or SVGs, nothing in the room or the Activity feed. `Cache-Control: private`. It shows the Event's name, the Dates, the Standings, the
// played games and a count of Players, and no Player's picture, Vote or Note; a Player's Display name only in free-for-all, where it names their
// Party in place of a Team name (#1058). The fonts, pictures and WebAssembly ship with the server, so nothing leaves it on the way.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const db = useDb(event)
  const eventRow = await loadEvent(db, getRouterParam(event, 'slug') ?? '', user.id)
  if (beforeFinish(eventRow.phase)) throw apiError('wrong_phase')
  if (!ceremonyShownOf(eventRow)) throw apiError('ceremony_pending')
  const format = parseShareFormat(getQuery(event).format)
  if (format === null) throw apiError('invalid_value')
  const look = parseShareLook(getQuery(event).look)
  if (look === null) throw apiError('invalid_value')

  const source = await shareImageSource(db, eventRow, { id: user.id, isHost: eventRow.hostId === user.id }, useClock(event).now())
  const model = shareImageModel(source, format, { share: de.share, team: de.team, common: { deletedUser: de.common.deletedUser } }, look)
  // A finished Event always has Standings; this only guards an Event that was never set up.
  if (!model) throw createError({ statusCode: 404, statusMessage: 'No result to show' })
  const png = await renderShareImage(model, useShareAssets(event))

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'private')
  return png
})
