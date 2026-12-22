import { defineEventHandler } from 'h3'
import { activityTeams } from '../../../../shared/activity'
import { feedParties, recordActivity } from '../../../utils/activity'
import { assertSeatsSeen } from '../../../utils/board'
import { changeEvent } from '../../../utils/event-access'
import { applySettingsChange } from '../../../utils/settings'
import { changedKeys, changedVetoes, settingsLocked, type EventSettings } from '../../../../shared/settings'

// The Host changes an Event's settings and pools (#147), through applySettingsChange. Everything happens in one
// transaction: a refusal leaves settings and pools as they were. A change of the game count or the Team size goes into
// the Activity feed (#159); setting an Event up for the first time is not a change, and pools never appear there. A change of the
// Vetoes is there from the first start on (#1051): before it the Members do not know the numbers, so nothing is written.
// A Handicap's numbers name positions: in free-for-all the editor sends whom it showed there (`seen`), and Players who changed Seats refuse the save (`seat_changed`, #1120).
export default defineEventHandler((event): Promise<{ settings: EventSettings }> => changeEvent(event, { hostOnly: true, lock: 'update' }, async (change) => {
  const { tx, now, eventRow, user, publish, body } = change
  await assertSeatsSeen(change)
  const { before, after } = await applySettingsChange(tx, eventRow, body, { publish, hostId: user.id, now })
  if (before !== null) {
    const changed = changedKeys(before, after)
    if (changed.includes('gameCount')) await recordActivity(tx, publish, eventRow.id, { type: 'game_count_changed', actorId: user.id, params: { from: before.gameCount, to: after.gameCount }, now })
    // A changed Format is no change of the Team size (#663): free-for-all has none, and the save empties every Seat anyway.
    if (changed.includes('teamSize') && !changed.includes('format')) await recordActivity(tx, publish, eventRow.id, { type: 'team_size_changed', actorId: user.id, params: { from: before.teamSize, to: after.teamSize }, now })
    const vetoes = settingsLocked(eventRow.phase) ? changedVetoes(before, after) : null
    if (vetoes !== null) {
      // The Team names of the moment (ADR 0016): a save changes no Team word, and once running no team count, so asking after it gives the names before it.
      const parties = await feedParties(tx, eventRow.id, activityTeams('vetoes_changed', vetoes))
      await recordActivity(tx, publish, eventRow.id, { type: 'vetoes_changed', actorId: user.id, params: { ...vetoes, ...parties }, now })
    }
  }
  return { settings: after }
}))
