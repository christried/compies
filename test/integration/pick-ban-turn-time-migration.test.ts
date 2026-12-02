import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// The migration that adds the turn time of Pick & Ban, `events.turn_seconds` (#664, spec #1066): every Event written before stays as it is with no
// turn time, the column takes 15 to 180 seconds in steps of 15, and the 0.30 code that serves while it runs writes `events` without naming it (ADR 0007).

const MIGRATION = '0052_pick_ban_turn_time'

const HOST = '00000000-0000-4000-8000-0000000000a1'
const WHEEL = '00000000-0000-4000-8000-0000000000e1'
const NOT_SET_UP = '00000000-0000-4000-8000-0000000000e2'

async function insertEvent(client: PGlite, id: string, mode: string | null) {
  await client.query(`INSERT INTO events (id, slug, invite_token, host_id, name, phase, selection_mode) VALUES ($1, $2, $3, $4, $2, 'running', $5)`, [id, `event-${id.slice(-2)}`, `token-${id.slice(-2)}`, HOST, mode])
}

describe('migration: the turn time of Pick & Ban (0.31)', () => {
  let client: PGlite
  let folder: string

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Host', 'host@example.com')`, [HOST])
    await insertEvent(client, WHEEL, 'lucky_wheel')
    await insertEvent(client, NOT_SET_UP, null)
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  it('keeps every Event with its Selection mode and no turn time', async () => {
    const { rows } = await client.query<{ id: string, selection_mode: string | null, turn_seconds: number | null }>(`SELECT id, selection_mode, turn_seconds FROM events ORDER BY id`)

    expect(rows).toEqual([
      { id: WHEEL, selection_mode: 'lucky_wheel', turn_seconds: null },
      { id: NOT_SET_UP, selection_mode: null, turn_seconds: null },
    ])
  })

  it('takes a turn time from 15 to 180 seconds in steps of 15', async () => {
    for (const seconds of [15, 60, 180]) {
      await client.query(`UPDATE events SET selection_mode = 'pick_ban', turn_seconds = $2 WHERE id = $1`, [WHEEL, seconds])
      const { rows } = await client.query<{ turn_seconds: number }>(`SELECT turn_seconds FROM events WHERE id = $1`, [WHEEL])
      expect(rows).toEqual([{ turn_seconds: seconds }])
    }
  })

  it.each([0, 10, 195, 61])('refuses %d seconds', async (seconds) => {
    await expect(client.query(`UPDATE events SET turn_seconds = $2 WHERE id = $1`, [WHEEL, seconds])).rejects.toThrow(/events_turn_seconds_check/)
  })

  it('still takes what the code before writes during the switch-over: an Event and a change that do not name the column', async () => {
    const id = '00000000-0000-4000-8000-0000000000e3'
    await insertEvent(client, id, 'admin_pick')
    await client.query(`UPDATE events SET selection_mode = 'lucky_wheel', game_count = 8 WHERE id = $1`, [id])

    const { rows } = await client.query<{ turn_seconds: number | null }>(`SELECT turn_seconds FROM events WHERE id = $1`, [id])

    expect(rows).toEqual([{ turn_seconds: null }])
  })
})
