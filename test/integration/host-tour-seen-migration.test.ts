import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// The migration that adds the Host tour version a User has seen (#462, spec #1092, ADR 0007): an integer column on `users` beside the Members' Tour's,
// not null, default 0, so every existing Host gets the Host tour once. The code that serves until the switch-over inserts and updates `users` with
// explicit columns and never names it.

const MIGRATION = '0057_host_tour_seen'

const KITTY = '00000000-0000-4000-8000-0000000000b1'
const DOM = '00000000-0000-4000-8000-0000000000b2'
const NEW = '00000000-0000-4000-8000-0000000000b3'

describe('migration: a User takes a Host tour version', () => {
  let client: PGlite
  let folder: string

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(
      `INSERT INTO users (id, name, email, can_host, tour_seen_version) VALUES ($1, 'Kitty', 'kitty@example.com', true, 1), ($2, 'Dom', 'dom@example.com', false, 0)`,
      [KITTY, DOM],
    )
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  async function seenOf(id: string) {
    const { rows } = await client.query<{ tour_seen_version: number, host_tour_seen_version: number }>(
      `SELECT tour_seen_version, host_tour_seen_version FROM users WHERE id = $1`,
      [id],
    )
    return rows[0]
  }

  it('makes every existing User one who has not seen the Host tour, and keeps the Members\' Tour\'s number', async () => {
    expect(await seenOf(KITTY)).toEqual({ tour_seen_version: 1, host_tour_seen_version: 0 })
    expect(await seenOf(DOM)).toEqual({ tour_seen_version: 0, host_tour_seen_version: 0 })
  })

  it('has an integer column, not nullable, 0 by default', async () => {
    const { rows } = await client.query<{ data_type: string, is_nullable: string, column_default: string }>(
      `SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'host_tour_seen_version'`,
    )
    expect(rows).toEqual([{ data_type: 'integer', is_nullable: 'NO', column_default: '0' }])
  })

  it('lets the code before the switch-over create a User, who has not seen the Host tour, and update one, who keeps the number', async () => {
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Neu', 'neu@example.com')`, [NEW])
    expect((await seenOf(NEW))?.host_tour_seen_version).toBe(0)

    await client.query(`UPDATE users SET host_tour_seen_version = 1 WHERE id = $1`, [KITTY])
    await client.query(`UPDATE users SET tour_seen_version = greatest(tour_seen_version, 1) WHERE id = $1`, [KITTY])
    await client.query(`UPDATE users SET tour_seen_version = 0 WHERE id = $1`, [KITTY])
    await client.query(`UPDATE users SET can_host = false WHERE id = $1`, [KITTY])
    expect(await seenOf(KITTY)).toEqual({ tour_seen_version: 0, host_tour_seen_version: 1 })
  })
})
