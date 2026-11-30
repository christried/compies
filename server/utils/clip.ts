import { desc, eq } from 'drizzle-orm'
import { draws, games, rounds } from '../db/schema'
import { isoInstant } from '../../shared/activity'
import { clipEnded, clipWindow } from '../../shared/draw-timeline'
import type { ClipSkipped, ClipView } from '../../shared/stage'
import { runningOf } from '../../shared/session-state'
import type { Db } from './db'
import { movedVetoEnd, stoppedDraws } from './draw-timeline'
import { apiError } from './errors'
import type { EventChange } from './event-access'
import { readEventState } from './event-state'
import { roundGameView } from './library'
import type { SessionRow } from './session-rows'

// The synced clip (GLOSSARY: Clip; spec #218 § Clip, #230). A clip is a read of a draw's instants, not a row: no timer runs, and
// the only thing stored is the Host's skip (`draws.clip_skipped_at`, and with it the Veto window's earlier end, #506), so it reaches
// Members who join later. The rule is
// shared/clip.ts (the position) and shared/draw-timeline.ts (the window); every instant comes from the request's clock (ADR 0013, amended 2026-10-31).

/**
 * The latest stopped draw's clip in a Running Session, the same for every Member, from the draw's stop on until the clip's end, or null.
 * It is carried before its start too (#959: a spin's Clip starts 1.5 s after the stop), so the read at the stop already holds the start
 * and every device opens the Clip at it; the client shows nothing before it.
 */
export async function readClip(db: Db, eventId: string, sessions: readonly SessionRow[], now: Date): Promise<ClipView | null> {
  if (!runningOf(sessions)) return null
  // The latest draw that has stopped, and only that one: a draw skipped or put back does not hand its clip back to an earlier one.
  // Selecting only stopped draws (stoppedDraws, #258) keeps the game out of a read before the stop (secrecy under a Hidden wheel).
  const [latest] = await db
    .select({ draw: draws, game: games, putBackAt: rounds.putBackAt })
    .from(draws)
    .innerJoin(rounds, eq(draws.roundId, rounds.id))
    .innerJoin(games, eq(draws.gameId, games.id))
    .where(stoppedDraws([eventId], now))
    .orderBy(desc(draws.stopAt), desc(draws.committedAt), desc(draws.id))
    .limit(1)
  if (!latest || latest.draw.clipSkippedAt !== null || latest.putBackAt !== null) return null
  const window = clipWindow(latest.draw, latest.game)
  if (clipEnded(window, now)) return null
  return { drawId: latest.draw.id, startAt: isoInstant(new Date(window.startAt)), endsAt: isoInstant(new Date(window.endsAt)), game: roundGameView(latest.game) }
}

type Change = Pick<EventChange, 'tx' | 'eventRow' | 'now'>

/**
 * The Host skips the clip that runs (#230, spec #218 § Clip): for everyone, also for those who join later, because the instant is
 * stored on the draw. The same statement moves the draw's Veto window to end its own Veto time after the skip when that is sooner (#506, #1123): never
 * later, and a draw without a window stays without one (`movedVetoEnd`). A draw that stopped is settled first (`changeEvent`, #229), then the clip is the one the read would show at `now` (from the stop on, #959); none
 * is `no_clip`. `changeEvent` publishes `event.changed` after the commit, so every client refetches and closes its player.
 */
export async function skipClip({ tx, eventRow, now }: Change): Promise<ClipSkipped> {
  const clip = await readClip(tx, eventRow.id, (await readEventState(tx, eventRow, now, ['sessions'])).sessions, now)
  if (!clip) throw apiError('no_clip')
  // One statement: the skip and the Veto window's new end (#506), the request's `now` for both, no timer (ADR 0013).
  await tx.update(draws).set({ clipSkippedAt: now, vetoEndsAt: movedVetoEnd(now) }).where(eq(draws.id, clip.drawId))
  return { drawId: clip.drawId }
}
