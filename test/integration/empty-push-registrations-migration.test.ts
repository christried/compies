import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// Migration 0063 of Release 0.42.0 „Nicht stören“ (#1176): the devices' registrations for Push messages go, while their table stays for the deployment that
// serves during the migration and still reads it (ADR 0007).

const MIGRATION = '0063_empty_push_registrations'

const KITTY = '00000000-0000-4000-8000-0000000000a1'

describe('migration: the registrations for Push messages go (0.42)', () => {
  let client: PGlite
  let folder: string

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Kitty', 'kitty@example.com')`, [KITTY])
    await client.query(`INSERT INTO push_registrations (user_id, endpoint, p256dh, auth) VALUES ($1, 'https://push.example.com/device', 'key', 'secret')`, [KITTY])
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  it('deletes every registration, keeps the User, and leaves the table for the code that still reads it', async () => {
    const registrations = await client.query(`SELECT user_id, endpoint, p256dh, auth FROM push_registrations`)
    const users = await client.query(`SELECT id FROM users`)

    expect(registrations.rows).toEqual([])
    expect(users.rows).toEqual([{ id: KITTY }])
  })
})
