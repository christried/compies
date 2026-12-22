import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// Migration 0060 of Release 0.39 (#693, ADR 0022): an Event gets its Pairing plan, the seeding and the Walkovers, a Round and a turn of
// Pick & Ban their Pairing, and the Activity enum the Release's four types. Every row written before stays as it is, and the code that serves while this runs knows none of the new things (ADR 0007).

const MIGRATION = '0060_pairing_plan'

const HOST = '00000000-0000-4000-8000-0000000000a1'
const EVENT = '00000000-0000-4000-8000-0000000000e1'
const BRACKET = '00000000-0000-4000-8000-0000000000e2'
const GAME = '00000000-0000-4000-8000-0000000000b1'
const OLD_ROUND = '00000000-0000-4000-8000-0000000000c1'
const AT = '2026-12-04T20:00:00.000Z'

describe('migration: the Pairing plan (0.39)', () => {
  let client: PGlite
  let folder: string

  /** A Round of the Event, set unless `set` is false; answers its id. */
  async function round(event: string, pairing: number | null, set = true) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO rounds (event_id, started_at, game_id, set_at, pairing) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [event, AT, set ? GAME : null, set ? AT : null, pairing],
    )
    return rows[0]!.id
  }

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Host', 'host@example.com')`, [HOST])
    for (const id of [EVENT, BRACKET]) {
      await client.query(`INSERT INTO events (id, slug, invite_token, host_id, name, phase, format, team_count, game_count) VALUES ($1, $2, $3, $4, $2, 'running', 'teams', 4, 10)`, [id, `event-${id.slice(-2)}`, `token-${id.slice(-2)}`, HOST])
    }
    await client.query(`INSERT INTO games (id, name, created_by) VALUES ($1, 'Halo', $2)`, [GAME, HOST])
    await client.query(`INSERT INTO rounds (id, event_id, started_at, game_id, set_at) VALUES ($1, $2, $3, $4, $3)`, [OLD_ROUND, EVENT, AT, GAME])
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  it('keeps every Event and Round, without a plan and without a Pairing', async () => {
    const { rows } = await client.query(`SELECT e.team_count, e.game_count, e.pairing_plan, e.seeding, e.walkovers, r.id AS round, r.pairing FROM events e JOIN rounds r ON r.event_id = e.id`)
    expect(rows).toEqual([{ team_count: 4, game_count: 10, pairing_plan: null, seeding: null, walkovers: null, round: OLD_ROUND, pairing: null }])
  })

  it('still takes what the code before 0.39 writes: Rounds without a Pairing, as many as it likes, set and put back', async () => {
    await client.query(`UPDATE events SET game_count = 12 WHERE id = $1`, [EVENT])
    for (let count = 0; count < 2; count++) await client.query(`INSERT INTO rounds (event_id, started_at, game_id, set_at) VALUES ($1, $2, $3, $2)`, [EVENT, AT, GAME])
    await client.query(`UPDATE rounds SET put_back_at = $2 WHERE id = $1`, [OLD_ROUND, AT])
    // A Round in its Draw is still never put back.
    const drawn = await round(EVENT, null, false)
    await expect(client.query(`UPDATE rounds SET put_back_at = $2 WHERE id = $1`, [drawn, AT])).rejects.toThrow(/rounds_put_back_after_set_check/)
  })

  it('stores a plan with its seeding and its Walkovers', async () => {
    await client.query(`UPDATE events SET pairing_plan = $2, seeding = '{3,1,4,2}', walkovers = $3 WHERE id = $1`, [BRACKET, { kind: 'bracket', thirdPlace: true }, JSON.stringify([{ pairing: 1, winner: 3 }])])
    const { rows } = await client.query(`SELECT pairing_plan, seeding, walkovers FROM events WHERE id = $1`, [BRACKET])
    expect(rows).toEqual([{ pairing_plan: { kind: 'bracket', thirdPlace: true }, seeding: [3, 1, 4, 2], walkovers: [{ pairing: 1, winner: 3 }] }])
  })

  it('has one standing Round per Pairing, and another once it was put back, with its game or waiting for a respin', async () => {
    const first = await round(BRACKET, 1)
    await round(BRACKET, 2)
    await expect(round(BRACKET, 1)).rejects.toThrow(/rounds_one_per_pairing_idx/)

    await client.query(`UPDATE rounds SET put_back_at = $2 WHERE id = $1`, [first, AT])
    const waiting = await round(BRACKET, 1, false)
    await client.query(`UPDATE rounds SET put_back_at = $2 WHERE id = $1`, [waiting, AT])
    await round(BRACKET, 1)
    await expect(round(BRACKET, 0)).rejects.toThrow(/rounds_pairing_check/)
  })

  it('keeps the Pairing of a turn of Pick & Ban, and takes a turn without one from the code before 0.39', async () => {
    const session = await client.query<{ id: string }>(`INSERT INTO sessions (event_id, started_at) VALUES ($1, $2) RETURNING id`, [BRACKET, AT])
    const turn = (pairing?: number) => client.query(
      `INSERT INTO pickban_turns (event_id, session_id, kind, started_at, ends_at, parties, outcome, settled_at${pairing === undefined ? '' : ', pairing'}) VALUES ($1, $2, 'pick', $3, $3::timestamptz + interval '45 seconds', '{1,2}', 'cancelled', $3${pairing === undefined ? '' : `, ${pairing}`}) RETURNING pairing`,
      [BRACKET, session.rows[0]!.id, AT],
    )
    expect((await turn()).rows).toEqual([{ pairing: null }])
    expect((await turn(3)).rows).toEqual([{ pairing: 3 }])
    await expect(turn(0)).rejects.toThrow(/pickban_turns_pairing_check/)
  })

  it('takes a turn that its Pairing\'s change ended (0062, #694)', async () => {
    const dropped = (outcome: string) => client.query(`INSERT INTO pickban_turns (event_id, session_id, kind, started_at, ends_at, parties, outcome, settled_at, pairing) SELECT event_id, id, 'pick', $2, $2::timestamptz + interval '45 seconds', '{1,2}', $3, $2, 1 FROM sessions WHERE event_id = $1 LIMIT 1 RETURNING outcome`, [BRACKET, AT, outcome])
    expect((await dropped('dropped')).rows).toEqual([{ outcome: 'dropped' }])
    await expect(dropped('gone')).rejects.toThrow(/pickban_turns_outcome_check/)
  })

  it('takes the Release\'s four Activity types', async () => {
    await client.query(`INSERT INTO activity (event_id, type, params) VALUES ($1, 'pairings_drawn', '{}'::jsonb), ($1, 'walkover_given', '{}'::jsonb), ($1, 'walkover_revoked', '{}'::jsonb), ($1, 'turn_dropped', '{}'::jsonb)`, [BRACKET])
    const { rows } = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM activity WHERE event_id = $1`, [BRACKET])
    expect(rows).toEqual([{ count: 4 }])
  })
})
