import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// The migration that adds the demo chapter's version a User has seen (#1098, spec #1095 § The offer, ADR 0007): an integer column on `users` beside the
// Tours', not null, default 0, so every existing Member gets the offer once and the first chapter's numbers stay. The code that serves until the
// switch-over inserts and updates `users` with explicit columns and never names it.

const MIGRATION = '0059_demo_seen'

const KITTY = '00000000-0000-4000-8000-0000000000c1'
const DOM = '00000000-0000-4000-8000-0000000000c2'
const NEW = '00000000-0000-4000-8000-0000000000c3'

describe('migration: a User takes a demo chapter version', () => {
  let client: PGlite
  let folder: string

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(
      `INSERT INTO users (id, name, email, tour_seen_version, host_tour_seen_version) VALUES ($1, 'Kitty', 'kitty@example.com', 1, 1), ($2, 'Dom', 'dom@example.com', 0, 0)`,
      [KITTY, DOM],
    )
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  async function seenOf(id: string) {
    const { rows } = await client.query<{ tour_seen_version: number, host_tour_seen_version: number, demo_seen_version: number }>(
      `SELECT tour_seen_version, host_tour_seen_version, demo_seen_version FROM users WHERE id = $1`,
      [id],
    )
    return rows[0]
  }

  it('makes every existing User one who has not seen the demo, and keeps both Tours\' numbers', async () => {
    expect(await seenOf(KITTY)).toEqual({ tour_seen_version: 1, host_tour_seen_version: 1, demo_seen_version: 0 })
    expect(await seenOf(DOM)).toEqual({ tour_seen_version: 0, host_tour_seen_version: 0, demo_seen_version: 0 })
  })

  it('has an integer column, not nullable, 0 by default', async () => {
    const { rows } = await client.query<{ data_type: string, is_nullable: string, column_default: string }>(
      `SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'demo_seen_version'`,
    )
    expect(rows).toEqual([{ data_type: 'integer', is_nullable: 'NO', column_default: '0' }])
  })

  it('lets the code before the switch-over create a User, who has not seen the demo, and update one, who keeps the number', async () => {
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Neu', 'neu@example.com')`, [NEW])
    expect((await seenOf(NEW))?.demo_seen_version).toBe(0)

    await client.query(`UPDATE users SET demo_seen_version = 1 WHERE id = $1`, [KITTY])
    await client.query(`UPDATE users SET tour_seen_version = 0 WHERE id = $1`, [KITTY])
    await client.query(`UPDATE users SET host_tour_seen_version = greatest(host_tour_seen_version, 1) WHERE id = $1`, [KITTY])
    expect(await seenOf(KITTY)).toEqual({ tour_seen_version: 0, host_tour_seen_version: 1, demo_seen_version: 1 })
  })
})
