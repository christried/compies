import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// The migration that adds the notice „Du darfst jetzt hosten“ (#461, spec #1092, ADR 0007): a boolean column on `users`, not null, default false, so nobody
// who has the Host permission today sees the dialog. The code that serves until the switch-over inserts and updates `users` with explicit columns and
// never names it.

const MIGRATION = '0058_host_notice'

const KITTY = '00000000-0000-4000-8000-0000000000c1'
const DOM = '00000000-0000-4000-8000-0000000000c2'
const NEW = '00000000-0000-4000-8000-0000000000c3'

describe('migration: a User takes the notice about the Host permission', () => {
  let client: PGlite
  let folder: string

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(
      `INSERT INTO users (id, name, email, can_host, is_admin) VALUES ($1, 'Kitty', 'kitty@example.com', true, false), ($2, 'Dom', 'dom@example.com', true, true)`,
      [KITTY, DOM],
    )
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  async function waitingOf(id: string) {
    const { rows } = await client.query<{ host_notice_waiting: boolean }>(`SELECT host_notice_waiting FROM users WHERE id = $1`, [id])
    return rows[0]?.host_notice_waiting
  }

  it('leaves the notice cleared for every existing User, a Host and the Platform admin included', async () => {
    const { rows } = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE host_notice_waiting`)
    expect(rows[0]!.n).toBe(0)
    expect(await waitingOf(KITTY)).toBe(false)
    expect(await waitingOf(DOM)).toBe(false)
  })

  it('has a boolean column, not nullable, false by default', async () => {
    const { rows } = await client.query<{ data_type: string, is_nullable: string, column_default: string }>(
      `SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'host_notice_waiting'`,
    )
    expect(rows).toEqual([{ data_type: 'boolean', is_nullable: 'NO', column_default: 'false' }])
  })

  it('lets the code before the switch-over create a User, who has no notice, and grant one the permission, which keeps the value', async () => {
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Neu', 'neu@example.com')`, [NEW])
    expect(await waitingOf(NEW)).toBe(false)

    await client.query(`UPDATE users SET host_notice_waiting = true WHERE id = $1`, [KITTY])
    await client.query(`UPDATE users SET can_host = false WHERE id = $1`, [KITTY])
    expect(await waitingOf(KITTY)).toBe(true)
  })
})
