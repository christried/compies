import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// The migration that drops what the reminder (#1156) and Push messages (#1176) left in the database (#1157, #1178): `sessions.reminded_for` and the table
// `push_registrations`. That the table is gone is guarded in test-app.test.ts, which knows every table of the migrated database.

const MIGRATION = '0064_drop_reminded_for_and_push_registrations'

const KITTY = '00000000-0000-4000-8000-0000000000a1'
const EVENT = '00000000-0000-4000-8000-0000000000e1'
const REMINDED = '00000000-0000-4000-8000-0000000000c1'
const UNREMINDED = '00000000-0000-4000-8000-0000000000c2'

describe('migration: the leftovers of the reminder and of Push messages are dropped', () => {
  let client: PGlite
  let folder: string

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Kitty', 'kitty@example.com')`, [KITTY])
    await client.query(`INSERT INTO events (id, slug, name, host_id, invite_token, phase) VALUES ($1, 'abc', 'Freitags-Zocken', $2, 'token', 'date_set')`, [EVENT, KITTY])
    await client.query(`INSERT INTO sessions (id, event_id, starts_at, reminded_for) VALUES ($1, $3, '2090-10-30T19:30:00Z', '2090-10-30T19:30:00Z'), ($2, $3, '2090-10-31T18:00:00Z', NULL)`, [REMINDED, UNREMINDED, EVENT])
    await client.query(`INSERT INTO push_registrations (user_id, endpoint, p256dh, auth) VALUES ($1, 'https://push.example.com/device', 'key', 'secret')`, [KITTY])
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  it('keeps every Session with its Date, without the column', async () => {
    const { rows } = await client.query<{ id: string, starts_at: Date }>(`SELECT * FROM sessions ORDER BY starts_at`)

    expect(rows).toMatchObject([
      { id: REMINDED, starts_at: new Date('2090-10-30T19:30:00Z') },
      { id: UNREMINDED, starts_at: new Date('2090-10-31T18:00:00Z') },
    ])
    expect(rows[0]).not.toHaveProperty('reminded_for')
  })

  it('keeps a User whose device was still registered', async () => {
    const { rows } = await client.query(`SELECT id FROM users`)

    expect(rows).toEqual([{ id: KITTY }])
  })
})
