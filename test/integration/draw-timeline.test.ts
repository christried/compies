import { and, eq, exists, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { activity, draws, events, games, rounds, users } from '../../server/db/schema'
import { readActivityPage } from '../../server/utils/activity'
import { dueDraws, movedVetoEnd, stoppedDraws } from '../../server/utils/draw-timeline'
import { SPIN_MAX_MS, SPIN_MIN_MS, clipStartAt, drawGameKnown, drawInstants, isDue, settleAt, vetoEndAfterSkip } from '../../shared/draw-timeline'
import { createTestDb } from './harness'

// The parity guard of the Draw's timeline (#414, ADR 0013 amendment 2026-10-31): the SQL twins (`stoppedDraws`, `dueDraws`) select
// exactly the Draws the JS predicates (`drawGameKnown` for a non-Host, `isDue`) accept, at every boundary millisecond. Draws are
// stored from `drawInstants`, so the test also pins what the writers store. Set equality, not counts.

const COMMIT = Date.parse('2090-10-30T10:00:00.000Z')

let testDb: Awaited<ReturnType<typeof createTestDb>>
let eventId: string

type Stored = typeof draws.$inferSelect
let stored: Stored[]

beforeAll(async () => {
  testDb = await createTestDb()
  const { db } = testDb
  const [user] = await db.insert(users).values({ name: 'Host', email: 'host@example.com' }).returning({ id: users.id })
  const [game] = await db.insert(games).values({ name: 'Halo', createdBy: user!.id }).returning({ id: games.id })
  const [event] = await db.insert(events).values({ slug: 'parity', inviteToken: 'parity-invite', hostId: user!.id, name: 'Parity', phase: 'running' }).returning({ id: events.id })
  eventId = event!.id

  const committedAt = new Date(COMMIT)
  // Each shape is stored for every clip length (#505): a window of 40, 60 and 150 s, and 30 s for a game without a video. A spin is stored at both
  // ends of its length (#520), so the probes include the stop of a 10 s spin: 3 spin shapes twice and 3 set shapes are 9 shapes of 4 clip lengths.
  const clipLengths = [10, 30, 120, null] as const
  // A shape: a spin with its length (#605: a set has none), a window or not, settled or not, at each clip length, with the default Veto time (#1123).
  type Shape = { windowOpens: boolean, settled: boolean, clipLength: number | null, vetoSeconds?: number } & ({ kind: 'spin', spinLengthMs: number } | { kind: 'set' })
  const bases = [
    { kind: 'spin', windowOpens: true, settled: false },
    { kind: 'spin', windowOpens: false, settled: false },
    { kind: 'set', windowOpens: true, settled: false },
    { kind: 'set', windowOpens: false, settled: true },
    { kind: 'spin', windowOpens: true, settled: true },
    { kind: 'set', windowOpens: true, settled: true },
  ] as const
  const shapes: Shape[] = bases.flatMap(base => clipLengths.flatMap((clipLength): Shape[] => (base.kind === 'spin'
    ? [SPIN_MIN_MS, SPIN_MAX_MS].map(spinLengthMs => ({ ...base, spinLengthMs, clipLength }))
    : [{ ...base, clipLength }])))
  // #1123: an open window with a Veto time of 15 s and of 90 s: a spin of a game with a clip, a set game with a 120 s clip and one without a video.
  for (const vetoSeconds of [15, 90]) {
    shapes.push({ kind: 'spin', spinLengthMs: SPIN_MIN_MS, windowOpens: true, settled: false, clipLength: 30, vetoSeconds }, { kind: 'set', windowOpens: true, settled: false, clipLength: 120, vetoSeconds }, { kind: 'set', windowOpens: true, settled: false, clipLength: null, vetoSeconds })
  }
  stored = []
  for (const shape of shapes) {
    const draw = shape.kind === 'spin' ? { kind: shape.kind, spinLengthMs: shape.spinLengthMs } : { kind: shape.kind }
    const instants = drawInstants({ ...draw, commitAt: COMMIT, windowOpens: shape.windowOpens, vetoSeconds: shape.vetoSeconds ?? 30, clipLength: shape.clipLength })
    // One Round per draw; each has its game set, so the one-drawn-Round-per-Event index does not apply.
    const [round] = await db.insert(rounds).values({ eventId, startedAt: committedAt, gameId: game!.id, setAt: committedAt }).returning({ id: rounds.id })
    const [row] = await db.insert(draws).values({
      roundId: round!.id,
      gameId: game!.id,
      source: 'pool',
      kind: shape.kind,
      committedAt,
      ...instants,
      ...(shape.settled ? { outcome: 'set' as const, settledAt: settleAt(instants) } : {}),
      ...(shape.kind === 'spin' ? { sliceGameIds: [game!.id], resultIndex: 0, resultOffset: 0 } : {}),
    }).returning()
    stored.push(row!)
  }
  // A window from before 0.31, or one the previous deployment writes (ADR 0007): no Veto time of its own, the fixed 30 s after a 120 s clip.
  const [round] = await db.insert(rounds).values({ eventId, startedAt: committedAt, gameId: game!.id, setAt: committedAt }).returning({ id: rounds.id })
  const old = drawInstants({ kind: 'set', commitAt: COMMIT, windowOpens: true, vetoSeconds: 30, clipLength: 120 })
  const [row] = await db.insert(draws).values({ roundId: round!.id, gameId: game!.id, source: 'pool', kind: 'set', committedAt, ...old, vetoSeconds: null }).returning()
  stored.push(row!)
})

afterAll(async () => {
  await testDb.client.close()
})

/** Every boundary millisecond of every stored Draw: stop - 1, stop, stop + 1, the same about the Clip's start (#959) and, with a window, end - 1, end, end + 1. */
function probes(): Date[] {
  const at = new Set<number>()
  for (const row of stored) {
    for (const edge of [row.stopAt, new Date(clipStartAt(row)), row.vetoEndsAt]) {
      if (edge) for (const offset of [-1, 0, 1]) at.add(edge.getTime() + offset)
    }
  }
  return [...at].sort((a, b) => a - b).map(ms => new Date(ms))
}

const ids = (rows: readonly { id: string }[]) => rows.map(row => row.id).sort()

describe('the SQL twins agree with the JS predicates (#414)', () => {
  it('stores the instants the timeline gives, for every shape of Draw', () => {
    expect(stored).toHaveLength(43)
    expect(new Set(probes().map(now => now.getTime())).size).toBeGreaterThan(8)
  })

  // #959: a spin's window ends the Veto time (#1123) after its Clip, which starts 1.5 s after the stop; a set draw's Clip starts at its stop. The stored
  // end is the writer's, so every twin below reads the shifted end without a change of its own.
  it('stores a spin\'s window end the Veto time after its Clip\'s end, the Clip starting 1.5 s after the stop, and a set draw\'s from its stop', () => {
    for (const row of stored.filter(candidate => candidate.vetoEndsAt !== null)) {
      const clipStart = clipStartAt(row)
      expect(clipStart - row.stopAt.getTime()).toBe(row.kind === 'spin' ? 1500 : 0)
      expect([0, 10_000, 30_000, 120_000]).toContain(row.vetoEndsAt!.getTime() - clipStart - (row.vetoSeconds ?? 30) * 1000)
    }
    expect(stored.filter(row => row.vetoEndsAt === null).every(row => row.vetoSeconds === null)).toBe(true)
  })

  it('dueDraws selects exactly the Draws isDue accepts', async () => {
    for (const now of probes()) {
      const found = ids(await dueDraws(testDb.db, eventId, now))
      const js = ids(stored.filter(row => isDue(row, now)))
      expect(found, `due at ${now.toISOString()}`).toEqual(js)
    }
  })

  it('stoppedDraws (an Event list) selects exactly the Draws a non-Host may know', async () => {
    for (const now of probes()) {
      const found = await testDb.db.select({ id: draws.id }).from(draws).innerJoin(rounds, eq(draws.roundId, rounds.id)).where(stoppedDraws([eventId], now))
      const js = ids(stored.filter(row => drawGameKnown({ isHost: false, draw: row, now })))
      expect(ids(found), `known at ${now.toISOString()}`).toEqual(js)
    }
  })

  // One query per Draw and probe, a few thousand: a loaded machine runs them past the default 5 s.
  it('stoppedDraws (the Event column, a correlated exists) selects the same Draws', async () => {
    for (const now of probes()) {
      const known: string[] = []
      for (const row of stored) {
        const inner = testDb.db.select({ one: sql`1` }).from(draws).innerJoin(rounds, eq(draws.roundId, rounds.id)).where(and(stoppedDraws(events.id, now), eq(draws.id, row.id)))
        const [hit] = await testDb.db.select({ id: events.id }).from(events).where(and(eq(events.id, eventId), exists(inner)))
        if (hit) known.push(row.id)
      }
      expect(known.sort(), `known at ${now.toISOString()}`).toEqual(ids(stored.filter(row => drawGameKnown({ isHost: false, draw: row, now }))))
    }
  }, 20_000)
})

describe('the SQL twin of the moved end agrees with vetoEndAfterSkip (#506)', () => {
  // The twin returns the whole new end (the stored one when nothing moves), the JS rule null for "no change": that is the `??`.
  // Skips are at or after a Draw's stop, as in production; the window's edges (end - its Veto time - 1 ... end + 1, #1123) are where the comparison flips,
  // and the edges of the default 30 s too, where a window of another time must not flip.
  function skips(row: Stored): number[] {
    const stop = row.stopAt.getTime()
    const at = [stop, stop + 1, clipStartAt(row), stop + 30_000]
    if (row.vetoEndsAt) {
      const end = row.vetoEndsAt.getTime()
      const own = (row.vetoSeconds ?? 30) * 1000
      at.push(end - 30_001, end - 30_000, end - 29_999, end - own - 1, end - own, end - own + 1, end - 1, end, end + 1)
    }
    return at.filter(instant => instant >= stop)
  }

  it('selects the end vetoEndAfterSkip moves to, and the stored one (or none) where it moves nothing', async () => {
    const instants = [...new Set(stored.flatMap(skips))].sort((a, b) => a - b)
    for (const skippedAt of instants) {
      const rows = await testDb.db.select({ id: draws.id, end: movedVetoEnd(new Date(skippedAt)).mapWith(draws.vetoEndsAt) }).from(draws)
      const found = new Map(rows.map(row => [row.id, row.end?.getTime() ?? null]))
      for (const row of stored.filter(candidate => skips(candidate).includes(skippedAt))) {
        const js = vetoEndAfterSkip(row, skippedAt)?.getTime() ?? row.vetoEndsAt?.getTime() ?? null
        expect(found.get(row.id), `end after a skip at ${new Date(skippedAt).toISOString()} of the draw stopping ${row.stopAt.toISOString()} (window ${row.vetoEndsAt?.toISOString() ?? 'none'})`).toBe(js)
      }
    }
  })

  it('moves the end at 30.001 s left and not at exactly 30 s or less, and gives a draw without a window none', async () => {
    const withWindow = stored.find(row => row.vetoEndsAt !== null && row.vetoEndsAt.getTime() - row.stopAt.getTime() === 150_000)!
    const end = withWindow.vetoEndsAt!.getTime()
    const endAt = async (skippedAt: number) => {
      const [row] = await testDb.db.select({ end: movedVetoEnd(new Date(skippedAt)).mapWith(draws.vetoEndsAt) }).from(draws).where(eq(draws.id, withWindow.id))
      return row!.end?.getTime()
    }
    expect([await endAt(end - 30_001), await endAt(end - 30_000), await endAt(end - 29_999)]).toEqual([end - 1, end, end])
    // #1123: a window of 90 s moves at 90.001 s left; the one stored without a time moves at 30.001 s, as before.
    const long = stored.find(row => row.vetoSeconds === 90 && row.kind === 'set' && row.vetoEndsAt!.getTime() - row.stopAt.getTime() === 210_000)!
    const longEnd = long.vetoEndsAt!.getTime()
    const longAt = async (skippedAt: number) => (await testDb.db.select({ end: movedVetoEnd(new Date(skippedAt)).mapWith(draws.vetoEndsAt) }).from(draws).where(eq(draws.id, long.id)))[0]!.end?.getTime()
    expect([await longAt(longEnd - 90_001), await longAt(longEnd - 90_000), await longAt(longEnd - 30_001)]).toEqual([longEnd - 1, longEnd, longEnd])
    const old = stored.at(-1)!
    expect(old.vetoSeconds).toBeNull()
    const oldEnd = old.vetoEndsAt!.getTime()
    const [oldMoved] = await testDb.db.select({ end: movedVetoEnd(new Date(oldEnd - 30_001)).mapWith(draws.vetoEndsAt) }).from(draws).where(eq(draws.id, old.id))
    expect(oldMoved!.end?.getTime()).toBe(oldEnd - 1)
    const without = stored.find(row => row.vetoEndsAt === null)!
    const [none] = await testDb.db.select({ end: movedVetoEnd(new Date(without.stopAt.getTime() + 1)).mapWith(draws.vetoEndsAt) }).from(draws).where(eq(draws.id, without.id))
    expect(none!.end).toBeNull()
  })
})

describe('the Activity feed keeps the timeline\'s stop edge (#413)', () => {
  // readActivityPage gates a `game_drawn` entry with its own `lte(activity.at, now)` (server/utils/activity.ts), not with
  // `stoppedDraws`; this pins that comparison to `drawGameKnown` for a non-Host, so the two cannot drift apart.
  it('shows a game_drawn entry, and names its game, from the stop on and not one ms before', async () => {
    const draw = stored[0]!
    await testDb.db.insert(activity).values({ eventId, type: 'game_drawn', actorId: null, params: { roundId: draw.roundId, drawId: draw.id, gameId: draw.gameId }, at: draw.stopAt })
    for (const offset of [-1, 0, 1]) {
      const now = new Date(draw.stopAt.getTime() + offset)
      const page = await readActivityPage(testDb.db, eventId, undefined, 50, now)
      const entry = page.entries.find(candidate => candidate.type === 'game_drawn')
      const known = drawGameKnown({ isHost: false, draw, now })
      expect(entry !== undefined, `entry listed at stop ${offset}`).toBe(known)
      expect(entry !== undefined && Object.keys(entry.games).length > 0, `game named at stop ${offset}`).toBe(known)
    }
  })
})
