import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// Migration 0056 of Release 0.34 „Push“ (#1088, spec #1085): `sessions.reminded_for`, the Date whose reminder went out. It only adds a nullable column and an
// index; the code that serves while it runs writes `sessions` with explicit columns and never names it (ADR 0007).

const MIGRATION = '0056_reminded_for'

const HOST = '00000000-0000-4000-8000-0000000000a1'
const EVENT = '00000000-0000-4000-8000-0000000000e1'
const SESSION = '00000000-0000-4000-8000-0000000000c1'

describe('migration: the reminded Date of a Session (0.34)', () => {
  let client: PGlite
  let folder: string

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Kitty', 'kitty@example.com')`, [HOST])
    await client.query(`INSERT INTO events (id, slug, name, host_id, invite_token, phase) VALUES ($1, 'abc', 'Freitags-Zocken', $2, 'token', 'date_set')`, [EVENT, HOST])
    await client.query(`INSERT INTO sessions (id, event_id, starts_at) VALUES ($1, $2, '2090-10-30T19:30:00Z')`, [SESSION, EVENT])
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  it('leaves every existing Session unreminded', async () => {
    const { rows } = await client.query<{ reminded_for: Date | null }>(`SELECT reminded_for FROM sessions`)

    expect(rows).toEqual([{ reminded_for: null }])
  })

  it('keeps the inserts and Reschedules of the code that does not know the column', async () => {
    await client.query(`INSERT INTO sessions (event_id, starts_at) VALUES ($1, '2090-10-31T18:00:00Z')`, [EVENT])
    await client.query(`UPDATE sessions SET reminded_for = starts_at WHERE id = $1`, [SESSION])
    await client.query(`UPDATE sessions SET starts_at = '2090-11-01T18:00:00Z', previous_starts_at = NULL WHERE id = $1`, [SESSION])

    const { rows } = await client.query<{ due: boolean }>(`SELECT reminded_for IS DISTINCT FROM starts_at AS due FROM sessions ORDER BY starts_at`)
    expect(rows).toEqual([{ due: true }, { due: true }])
  })

  it('searches the Dates of the Sessions that have not started by an index', async () => {
    const { rows } = await client.query<{ indexdef: string }>(`SELECT indexdef FROM pg_indexes WHERE tablename = 'sessions' AND indexname = 'sessions_reminder_due_idx'`)

    expect(rows).toHaveLength(1)
    expect(rows[0]!.indexdef).toMatch(/\(starts_at\) WHERE \(\(started_at IS NULL\) AND \(removed_at IS NULL\)\)/)
  })
})
