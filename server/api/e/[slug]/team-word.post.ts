import { and, eq } from 'drizzle-orm'
import { defineEventHandler } from 'h3'
import { eventMembers } from '../../../db/schema'
import { apiError } from '../../../utils/errors'
import { changeEvent } from '../../../utils/event-access'
import { readEventState, seatOf } from '../../../utils/event-state'
import type { TeamWordSet } from '../../../../shared/event'
import { asRecord } from '../../../../shared/record'
import { parseTeamWord } from '../../../../shared/team-word'

// A Player sets their own Team word (#161, spec #153 § API contracts): `{ word }`, an empty word removes it. Only a
// Player in a team has one, in every Phase until the Finish (#438; changeEvent refuses a finished Event). The Event row is locked, so a word and a move of the same Player queue up.
// Free-for-all has no Team word (#663, ADR 0021): there the write is refused for everyone, seated or not.
export default defineEventHandler((event): Promise<TeamWordSet> => changeEvent(event, { lock: 'update' }, async ({ tx, eventRow, user, body, now }) => {
  if (eventRow.format === 'ffa') throw apiError('no_team_word')
  const state = await readEventState(tx, eventRow, now, ['members'])
  const seat = seatOf(state, user.id)
  if (seat?.zone !== 'team') throw apiError('not_in_team')

  const parsed = parseTeamWord(asRecord(body).word)
  if (!parsed.ok) throw apiError(parsed.error)

  await tx
    .update(eventMembers)
    .set({ teamWord: parsed.word })
    .where(and(eq(eventMembers.eventId, eventRow.id), eq(eventMembers.userId, user.id)))
  return { team: seat.team, word: parsed.word }
}))
