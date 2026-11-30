import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { defineEventHandler } from 'h3'
import { pollSlots, pollVotes, eventMembers, events, rounds, sessions, users } from '../../db/schema'
import { arrangeHome, hasPlayed, homeAction, homeSession, needsVote } from '../../domain/home'
import { pollStanding } from '../../domain/poll'
import { missingDates, numberedSessions, openPoll } from '../../domain/session'
import { useClock } from '../../utils/clock'
import { useDb } from '../../utils/db'
import { sessionNotRemoved } from '../../utils/session-rows'
import { requireUser } from '../../utils/user'
import { shownName } from '../../../shared/auth'
import type { HomeEvent, HomeView } from '../../../shared/event'
import { noSessionLeft } from '../../../shared/session-state'

// Home (#12, screen M1): every Event the User is a Member of, not deleted, in Home order. Each card
// carries what the card shows: the Host, the phase, the Best slot or the next Session, the Sessions
// still waiting for a Date, how many Members have voted, the User's own status and the call to action.
// Events leave Home by the rule in server/domain/home.ts (eventStaysOnHome): a finished Event 24 h after its finish (#282, after #277),
// a running Event with a Result until it is finished (#282), and otherwise once its Sessions have all ended more than 24 h ago (#199, after #54).
// Pure rules live in server/domain/home.ts and poll.ts; this handler only loads the rows.
export default defineEventHandler(async (event): Promise<HomeView> => {
  const user = await requireUser(event)
  const db = useDb(event)
  const now = useClock(event).now()

  const rows = await db
    .select({
      id: events.id,
      slug: events.slug,
      name: events.name,
      phase: events.phase,
      finishedAt: events.finishedAt,
      createdAt: events.createdAt,
      hostId: events.hostId,
      zone: eventMembers.zone,
      hostName: users.name,
      hostDisplayName: users.displayName,
    })
    .from(eventMembers)
    .innerJoin(events, eq(eventMembers.eventId, events.id))
    .innerJoin(users, eq(events.hostId, users.id))
    .where(and(eq(eventMembers.userId, user.id), isNull(events.deletedAt)))

  if (rows.length === 0) return { events: [], hasPlayed: false }
  const eventIds = rows.map(row => row.id)

  // The Events with a Result (#282): a running one with a Result stays on Home until the Host finishes it.
  const resultRows = await db
    .selectDistinct({ eventId: rounds.eventId })
    .from(rounds)
    .where(and(inArray(rounds.eventId, eventIds), isNotNull(rounds.resultAt)))
  const withResult = new Set(resultRows.map(row => row.eventId))

  const sessionRows = await db
    .select({ id: sessions.id, eventId: sessions.eventId, startsAt: sessions.startsAt, startedAt: sessions.startedAt, endedAt: sessions.endedAt, slotId: sessions.slotId })
    .from(sessions)
    .where(and(inArray(sessions.eventId, eventIds), sessionNotRemoved))

  const slots = await db
    .select({ id: pollSlots.id, eventId: pollSlots.eventId, startsAt: pollSlots.startsAt })
    .from(pollSlots)
    .where(inArray(pollSlots.eventId, eventIds))

  const votes = await db
    .select({ slotId: pollVotes.slotId, userId: pollVotes.userId, value: pollVotes.value, eventId: pollSlots.eventId })
    .from(pollVotes)
    .innerJoin(pollSlots, eq(pollVotes.slotId, pollSlots.id))
    .where(inArray(pollSlots.eventId, eventIds))

  const members = await db
    .select({ eventId: eventMembers.eventId, userId: eventMembers.userId })
    .from(eventMembers)
    .where(inArray(eventMembers.eventId, eventIds))

  // Each list split by Event once, so a card reads only its own rows.
  const sessionsOf = Map.groupBy(sessionRows, session => session.eventId)
  const slotsOf = Map.groupBy(slots, slot => slot.eventId)
  const votesOf = Map.groupBy(votes, vote => vote.eventId)
  const membersOf = Map.groupBy(members, member => member.eventId)

  // Whether the User has played (#676), from every Event they are in, before `arrangeHome` drops the ones that left Home.
  const played = hasPlayed(rows.map(row => ({ zone: row.zone, phase: row.phase, sessions: sessionsOf.get(row.id) ?? [] })))

  const cards = rows.map((row) => {
    const eventSessionRows = sessionsOf.get(row.id) ?? []
    const sessionStarts = eventSessionRows.map(session => session.startsAt)
    // The card names the number the Session is shown with (#70): none while the Event has one Session.
    const next = homeSession(numberedSessions(eventSessionRows), now)
    // Only open Slots count for the Best slot, progress and the vote call to action (#52, #54): a Slot that a Session has as its Date is closed.
    const poll = openPoll(slotsOf.get(row.id) ?? [], eventSessionRows.map(session => session.slotId), votesOf.get(row.id) ?? [])
    const standing = pollStanding({
      slots: poll.slots,
      votes: poll.votes,
      memberIds: (membersOf.get(row.id) ?? []).map(member => member.userId),
      viewerId: user.id,
      now,
    })
    const isHost = row.hostId === user.id
    const viewerNeedsVote = needsVote(row.phase, missingDates(sessionStarts), standing.votableSlotIds, poll.votes, user.id)
    const card: HomeEvent = {
      slug: row.slug,
      name: row.name,
      host: { name: shownName({ name: row.hostName, displayName: row.hostDisplayName }) },
      phase: row.phase,
      sessionCount: sessionStarts.length,
      missingDates: missingDates(sessionStarts),
      nextSession: next && { number: next.number, startsAt: next.startsAt.toISOString() },
      createdAt: row.createdAt.toISOString(),
      bestSlot: standing.bestSlot && { id: standing.bestSlot.id, startsAt: standing.bestSlot.startsAt.toISOString() },
      progress: standing.progress,
      viewerVoted: standing.viewerVoted,
      isHost,
      action: homeAction({ isHost, needsVote: viewerNeedsVote }),
      noDate: row.phase !== 'finished' && noSessionLeft(eventSessionRows, missingDates(sessionStarts)),
    }
    // Home order reads the row's own times, the Session the card shows and whether the viewer still has to vote.
    // Home keeps the Event by its finish, its Result and its Sessions' start and end times (#282, #199).
    return {
      card,
      phase: row.phase,
      finishedAt: row.finishedAt,
      hasResult: withResult.has(row.id),
      needsVote: viewerNeedsVote,
      sessions: eventSessionRows,
      homeDate: next?.startsAt ?? null,
      createdAt: row.createdAt,
    }
  })

  return { events: arrangeHome(cards, now).map(entry => entry.card), hasPlayed: played }
})
