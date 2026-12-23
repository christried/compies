import { and, eq, inArray, isNull, isNotNull } from 'drizzle-orm'
import { defineEventHandler } from 'h3'
import { eventMembers, events, eventTeams, roundPlaces, rounds, users } from '../db/schema'
import { archiveEntry, archiveResult, arrangeArchive } from '../domain/archive'
import { pairingsOf } from '../domain/pairings'
import { useClock } from '../utils/clock'
import { useDb } from '../utils/db'
import { requireUser } from '../utils/user'
import type { ArchiveView } from '../../shared/archive'
import { readPerson } from '../../shared/auth'
import { settingsFromRow } from '../../shared/settings'

// The Archive (#882, spec #683): every finished, not deleted Event the User is a Member of, newest Finish first. It is the viewer's own
// memberships and nothing else, the Platform admin's too (ADR 0006: an Event is opened by its link, only Members). A finished Event stays
// here for good; Home lets it go after 24 h (#282). Pure rules live in server/domain/archive.ts; this handler only loads the rows.
// The Winners and the viewer's rank (#883) are derived here from the Results, once the Award ceremony has run: the rows come in a fixed
// handful of queries (four) for the whole list, and the clock is the request's, read once (ADR 0013). The read writes nothing, so no commit,
// no room message.
export default defineEventHandler(async (event): Promise<ArchiveView> => {
  const user = await requireUser(event)
  const db = useDb(event)
  const now = useClock(event).now()

  const rows = await db
    .select({
      id: events.id,
      slug: events.slug,
      name: events.name,
      finishedAt: events.finishedAt,
      createdAt: events.createdAt,
      hostId: events.hostId,
      team: eventMembers.team,
      // The settings (`settingsFromRow`) and the ceremony, which the result is derived from; `gameCount` here is the planned count.
      format: events.format,
      teamCount: events.teamCount,
      teamSize: events.teamSize,
      gameCount: events.gameCount,
      pointsTable: events.pointsTable,
      selectionMode: events.selectionMode,
      hiddenWheel: events.hiddenWheel,
      vetoAllowance: events.vetoAllowance,
      handicap: events.handicap,
      poolPreview: events.poolPreview,
      // The Pairing plan (#693), whose Pairings the Standings of such an Event come from.
      pairingPlan: events.pairingPlan,
      seeding: events.seeding,
      walkovers: events.walkovers,
      ceremonyShown: events.ceremonyShown,
      ceremonyStartsAt: events.ceremonyStartsAt,
      ceremonyGag: events.ceremonyGag,
    })
    .from(eventMembers)
    .innerJoin(events, eq(eventMembers.eventId, events.id))
    .where(and(eq(eventMembers.userId, user.id), eq(events.phase, 'finished'), isNull(events.deletedAt)))

  if (rows.length === 0) return { events: [] }
  const eventIds = rows.map(row => row.id)

  // A game is a Round with a Result; a Round set but never played does not count. The Places come with it (a Round whose Result has no Places
  // still counts as a game), one row per Place, so a Round is counted once however many Places it has.
  const resultRows = await db
    .select({ eventId: rounds.eventId, roundId: rounds.id, pairing: rounds.pairing, team: roundPlaces.team, place: roundPlaces.place })
    .from(rounds)
    .leftJoin(roundPlaces, eq(roundPlaces.roundId, rounds.id))
    .where(and(inArray(rounds.eventId, eventIds), isNotNull(rounds.resultAt)))

  // The Members with their seat and Team word, and their shown name for a free-for-all Event's Winners (#1058, `readPerson`).
  const memberRows = await db
    .select({
      eventId: eventMembers.eventId, zone: eventMembers.zone, team: eventMembers.team, teamWord: eventMembers.teamWord, teamJoinedAt: eventMembers.teamJoinedAt,
      name: users.name, displayName: users.displayName, image: users.image, profileImageKey: users.profileImageKey, deletedAt: users.deletedAt,
    })
    .from(eventMembers)
    .innerJoin(users, eq(eventMembers.userId, users.id))
    .where(inArray(eventMembers.eventId, eventIds))

  // The stored Team names: rows exist only for an Event finished before 0.12 (the Finish deletes them since).
  const storedRows = await db
    .select({ eventId: eventTeams.eventId, position: eventTeams.position, frozenName: eventTeams.frozenName })
    .from(eventTeams)
    .where(inArray(eventTeams.eventId, eventIds))

  // Each list split by Event once, so an entry reads only its own rows.
  const resultsOf = Map.groupBy(resultRows, round => round.eventId)
  const membersOf = Map.groupBy(memberRows, member => member.eventId)
  const storedOf = Map.groupBy(storedRows, stored => stored.eventId)

  const items = rows.map((row) => {
    const results = resultsOf.get(row.id) ?? []
    // The Rounds with a Result and their Places: one list per Round, as the Event page's Standings take them.
    const played = [...Map.groupBy(results, round => round.roundId).entries()].map(([id, places]) => ({
      id,
      pairing: places[0]!.pairing,
      // Only a Round that stands has a Result (rounds_result_stands_check).
      putBackAt: null,
      places: places.flatMap(place => place.team === null || place.place === null ? [] : [{ team: place.team, place: place.place }]),
    }))
    const members = membersOf.get(row.id) ?? []
    return {
      entry: archiveEntry({
        row,
        gameCount: played.length,
        memberCount: members.length,
        viewerId: user.id,
        result: archiveResult({ row, groups: played.map(round => round.places), pairings: pairingsOf(row, settingsFromRow(row), played), members, people: row.format === 'ffa' ? members.map(member => ({ zone: member.zone, team: member.team, ...readPerson(member) })) : [], stored: storedOf.get(row.id) ?? [], now }),
      }),
      finishedAt: row.finishedAt,
      createdAt: row.createdAt,
    }
  })

  return { events: arrangeArchive(items).map(item => item.entry) }
})
