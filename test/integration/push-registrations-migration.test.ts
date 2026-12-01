import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// Migration 0055 of Release 0.34 „Push“ (#672, spec #1085): the table of a device's registration for Push messages. It only adds a table, which the code
// that serves while it runs never names (ADR 0007).

const MIGRATION = '0055_push_registrations'

const KITTY = '00000000-0000-4000-8000-0000000000a1'
const QUOKKA = '00000000-0000-4000-8000-0000000000a2'
const UNKNOWN = '00000000-0000-4000-8000-0000000000a9'
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-one'

describe('migration: the registrations for Push messages (0.34)', () => {
  let client: PGlite
  let folder: string

  const register = (userId: string, endpoint: string) =>
    client.query(`INSERT INTO push_registrations (user_id, endpoint, p256dh, auth) VALUES ($1, $2, 'key', 'secret')`, [userId, endpoint])

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Kitty', 'kitty@example.com'), ($2, 'Quokka', 'quokka@example.com')`, [KITTY, QUOKKA])
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  it('adds the table with the User, the address and the two keys, and nothing else about the device', async () => {
    const { rows } = await client.query<{ column_name: string, is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'push_registrations' ORDER BY ordinal_position`,
    )

    expect(rows).toEqual([
      { column_name: 'id', is_nullable: 'NO' },
      { column_name: 'user_id', is_nullable: 'NO' },
      { column_name: 'endpoint', is_nullable: 'NO' },
      { column_name: 'p256dh', is_nullable: 'NO' },
      { column_name: 'auth', is_nullable: 'NO' },
      { column_name: 'created_at', is_nullable: 'NO' },
    ])
  })

  it('keeps the Users as they were, with no registration', async () => {
    const { rows } = await client.query<{ id: string }>(`SELECT id FROM users ORDER BY id`)
    const registrations = await client.query(`SELECT * FROM push_registrations`)

    expect(rows.map(row => row.id)).toEqual([KITTY, QUOKKA])
    expect(registrations.rows).toEqual([])
  })

  it('holds one row per address, and a User can have two devices', async () => {
    await register(KITTY, ENDPOINT)
    await register(KITTY, `${ENDPOINT}-two`)

    await expect(register(QUOKKA, ENDPOINT)).rejects.toThrow(/push_registrations_endpoint_unique/)
    const { rows } = await client.query<{ endpoint: string }>(`SELECT endpoint FROM push_registrations WHERE user_id = $1 ORDER BY endpoint`, [KITTY])
    expect(rows.map(row => row.endpoint)).toEqual([ENDPOINT, `${ENDPOINT}-two`])
  })

  it('refuses a registration of no User', async () => {
    await expect(register(UNKNOWN, `${ENDPOINT}-unknown`)).rejects.toThrow(/push_registrations_user_id_users_id_fk/)
  })

  it('looks the registrations up by their User', async () => {
    const { rows } = await client.query<{ indexdef: string }>(`SELECT indexdef FROM pg_indexes WHERE tablename = 'push_registrations' AND indexname = 'push_registrations_user_id_idx'`)

    expect(rows).toHaveLength(1)
  })
})
