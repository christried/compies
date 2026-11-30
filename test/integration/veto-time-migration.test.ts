import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// Migration 0054 of Release 0.31 „Pick & Ban“ (#1123, spec #1066): the Veto time, the Host's setting on `events.veto_seconds` and the time a Veto window
// was written with on `draws.veto_seconds`. Every row written before stays as it is with no time, which counts 30 s, and the code that serves while it runs
// writes both tables without naming the columns (ADR 0007).

const MIGRATION = '0054_veto_time'

const HOST = '00000000-0000-4000-8000-0000000000a1'
const WHEEL = '00000000-0000-4000-8000-0000000000e1'
const NOT_SET_UP = '00000000-0000-4000-8000-0000000000e2'
const GAME = '00000000-0000-4000-8000-0000000000b1'
const ROUND = '00000000-0000-4000-8000-0000000000c1'
const WINDOW = '00000000-0000-4000-8000-0000000000d1'
const SET = '00000000-0000-4000-8000-0000000000d2'
const AT = '2026-11-30T20:00:00.000Z'
const END = '2026-11-30T20:01:00.000Z'

describe('migration: the Veto time (0.31)', () => {
  let client: PGlite
  let folder: string

  /** A set draw of the Round as the code before writes it: with a window that ends at `end`, or settled at once without one. */
  async function insertDraw(id: string, end: string | null) {
    await client.query(
      `INSERT INTO draws (id, round_id, game_id, source, kind, committed_at, stop_at, veto_ends_at, outcome, settled_at) VALUES ($1, $2, $3, 'pool', 'set', $4, $4, $5, $6, $7)`,
      [id, ROUND, GAME, AT, end, end === null ? 'set' : null, end === null ? AT : null],
    )
  }

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Host', 'host@example.com')`, [HOST])
    await client.query(`INSERT INTO events (id, slug, invite_token, host_id, name, phase, selection_mode) VALUES ($1, 'wheel', 'token-wheel', $2, 'Rad', 'running', 'lucky_wheel'), ($3, 'empty', 'token-empty', $2, 'Leer', 'poll', NULL)`, [WHEEL, HOST, NOT_SET_UP])
    await client.query(`INSERT INTO games (id, name, created_by) VALUES ($1, 'Halo', $2)`, [GAME, HOST])
    await client.query(`INSERT INTO rounds (id, event_id, started_at) VALUES ($1, $2, $3)`, [ROUND, WHEEL, AT])
    await insertDraw(WINDOW, END)
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  it('keeps every Event with its Selection mode and no Veto time, which reads as 30 s', async () => {
    const { rows } = await client.query<{ id: string, selection_mode: string | null, veto_seconds: number | null }>(`SELECT id, selection_mode, veto_seconds FROM events ORDER BY id`)

    expect(rows).toEqual([
      { id: WHEEL, selection_mode: 'lucky_wheel', veto_seconds: null },
      { id: NOT_SET_UP, selection_mode: null, veto_seconds: null },
    ])
  })

  it('keeps a running Veto window with its end and no time of its own', async () => {
    const { rows } = await client.query<{ id: string, veto_seconds: number | null, veto_ends_at: Date }>(`SELECT id, veto_seconds, veto_ends_at FROM draws`)

    expect(rows).toEqual([{ id: WINDOW, veto_seconds: null, veto_ends_at: new Date(END) }])
  })

  it('takes a Veto time from 15 to 180 seconds in steps of 15, on an Event and on a draw with a window', async () => {
    for (const seconds of [15, 30, 180]) {
      await client.query(`UPDATE events SET veto_seconds = $2 WHERE id = $1`, [WHEEL, seconds])
      await client.query(`UPDATE draws SET veto_seconds = $2 WHERE id = $1`, [WINDOW, seconds])
      const { rows } = await client.query<{ veto_seconds: number }>(`SELECT veto_seconds FROM events WHERE id = $1 UNION ALL SELECT veto_seconds FROM draws WHERE id = $2`, [WHEEL, WINDOW])
      expect(rows).toEqual([{ veto_seconds: seconds }, { veto_seconds: seconds }])
    }
  })

  it.each([0, 10, 195, 31])('refuses %d seconds', async (seconds) => {
    await expect(client.query(`UPDATE events SET veto_seconds = $2 WHERE id = $1`, [WHEEL, seconds])).rejects.toThrow(/events_veto_seconds_check/)
    await expect(client.query(`UPDATE draws SET veto_seconds = $2 WHERE id = $1`, [WINDOW, seconds])).rejects.toThrow(/draws_veto_seconds_check/)
  })

  it('refuses a Veto time on a draw without a window', async () => {
    await insertDraw(SET, null)
    await expect(client.query(`UPDATE draws SET veto_seconds = 30 WHERE id = $1`, [SET])).rejects.toThrow(/draws_veto_seconds_check/)
    await client.query(`DELETE FROM draws WHERE id = $1`, [SET])
  })

  it('still takes what the code before writes during the switch-over: an Event, a change and a draw that do not name the columns', async () => {
    const id = '00000000-0000-4000-8000-0000000000e3'
    await client.query(`INSERT INTO events (id, slug, invite_token, host_id, name, phase, selection_mode) VALUES ($1, 'later', 'token-later', $2, 'Später', 'running', 'admin_pick')`, [id, HOST])
    await client.query(`UPDATE events SET selection_mode = 'pick_ban', game_count = 8 WHERE id = $1`, [id])
    await insertDraw(SET, END)

    const { rows } = await client.query<{ veto_seconds: number | null }>(`SELECT veto_seconds FROM events WHERE id = $1 UNION ALL SELECT veto_seconds FROM draws WHERE id = $2`, [id, SET])

    expect(rows).toEqual([{ veto_seconds: null }, { veto_seconds: null }])
  })
})
