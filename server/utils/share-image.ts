import { readPerson } from '../../shared/auth'
import { isFfa } from '../../shared/settings'
import { sharePlayers, type ShareImageSource } from '../../shared/share-image'
import type { Db } from './db'
import type { EventRow } from './event-access'
import { boardSection, readPollRows, sessionSection, type Viewer } from './event-read'
import { readEventState } from './event-state'
import { pairingsSection, resultsSection } from './stage-read'

/**
 * What the Share image may know of a finished Event (#313): the fields of the Event read the picture is made from, composed from the same
 * section builders the read uses, never a second query. The games come only from `resultsSection`, which applies `drawGameKnown` (#258),
 * so a game that was never played, or that this viewer may not know, is not here. In Teams no Member is here: the picture names no Player and,
 * since #510, does not count them. In free-for-all (#1058) a Party is its Player, so `players` names the Player on each Seat (`sharePlayers`) by
 * their shown name (`readPerson`), and nothing else of them: no picture. The facts are the Event state's (#416): the Sessions, teams and Rounds.
 */
export async function shareImageSource(db: Db, eventRow: EventRow, viewer: Viewer, now: Date): Promise<ShareImageSource> {
  const [state, polls] = await Promise.all([readEventState(db, eventRow, now, ['sessions', 'members', 'teams', 'rounds']), readPollRows(db, eventRow)])
  const [{ results, standings }, { pairingPlan }] = await Promise.all([resultsSection({ state, viewer, now }), pairingsSection({ state, viewer })])
  const players = isFfa(state.settings)
    ? sharePlayers(state.members.map(member => ({ zone: member.zone, team: member.team, ...readPerson(member) })), state.settings.teamCount)
    : undefined
  return {
    event: { slug: eventRow.slug, name: eventRow.name, phase: eventRow.phase, isHost: viewer.isHost },
    sessions: sessionSection(state, polls).sessions,
    teams: boardSection(state).teams,
    results,
    standings,
    pairingPlan,
    ...(players && { players }),
  }
}
