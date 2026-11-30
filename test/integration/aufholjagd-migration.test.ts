import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// The one migration of Release 0.30 „Aufholjagd“ (#666, spec #1060): the Selection mode `losers_advantage` goes (Loser's Advantage is an option of the
// Lucky Wheel, `events.loser_advantage`), the bans and the announced catch-up turns get their tables, a Draw can be a `pick` with its Party (#665), and
// the Activity enum gets the Release's six types. Every row written before stays as it is; an Event in the dropped mode stops the migration instead
// of being rewritten. The 0.29 code that serves while this runs never writes the mode and knows none of the new things (ADR 0007).

const MIGRATION = '0051_aufholjagd'

const HOST = '00000000-0000-4000-8000-0000000000a1'
const WHEEL = '00000000-0000-4000-8000-0000000000e1'
const HOST_PICK = '00000000-0000-4000-8000-0000000000e2'
const NOT_SET_UP = '00000000-0000-4000-8000-0000000000e3'
const GAME = '00000000-0000-4000-8000-0000000000b1'
const OTHER_GAME = '00000000-0000-4000-8000-0000000000b2'
const ROUND = '00000000-0000-4000-8000-0000000000c1'
const AT = '2026-11-01T20:00:00.000Z'

async function insertHost(client: PGlite) {
  await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Host', 'host@example.com')`, [HOST])
}

async function insertEvent(client: PGlite, id: string, mode: string | null) {
  await client.query(`INSERT INTO events (id, slug, invite_token, host_id, name, phase, selection_mode) VALUES ($1, $2, $3, $4, $2, 'running', $5)`, [id, `event-${id.slice(-2)}`, `token-${id.slice(-2)}`, HOST, mode])
}

describe('migration: Aufholjagd (0.30)', () => {
  let client: PGlite
  let folder: string

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await insertHost(client)
    await insertEvent(client, WHEEL, 'lucky_wheel')
    await insertEvent(client, HOST_PICK, 'admin_pick')
    await insertEvent(client, NOT_SET_UP, null)
    await client.query(`INSERT INTO games (id, name, created_by) VALUES ($1, 'Halo', $3), ($2, 'Kart', $3)`, [GAME, OTHER_GAME, HOST])
    await client.query(`INSERT INTO rounds (id, event_id, game_id, started_at, set_at) VALUES ($1, $2, $3, $4, $4)`, [ROUND, WHEEL, GAME, AT])
    await client.query(`INSERT INTO draws (round_id, game_id, source, kind, committed_at, stop_at, outcome, settled_at) VALUES ($1, $2, 'pool', 'set', $3, $3, 'set', $3)`, [ROUND, GAME, AT])
    await client.query(`INSERT INTO activity (event_id, type, actor_id, params) VALUES ($1, 'member_joined', $2, '{}'::jsonb)`, [WHEEL, HOST])
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  it('keeps every Event with its Selection mode, and Loser\'s Advantage off', async () => {
    const { rows } = await client.query<{ id: string, selection_mode: string | null, loser_advantage: boolean | null }>(`SELECT id, selection_mode, loser_advantage FROM events ORDER BY id`)

    expect(rows).toEqual([
      { id: WHEEL, selection_mode: 'lucky_wheel', loser_advantage: null },
      { id: HOST_PICK, selection_mode: 'admin_pick', loser_advantage: null },
      { id: NOT_SET_UP, selection_mode: null, loser_advantage: null },
    ])
  })

  it('leaves four Selection modes in the type and refuses the dropped one', async () => {
    const { rows } = await client.query<{ modes: string[] }>(`SELECT enum_range(NULL::selection_mode)::text[] AS modes`)

    expect(rows[0]!.modes).toEqual(['lucky_wheel', 'admin_pick', 'pick_ban', 'losers_pick'])
    await expect(client.query(`UPDATE events SET selection_mode = 'losers_advantage' WHERE id = $1`, [HOST_PICK])).rejects.toThrow(/invalid input value for enum selection_mode/)
  })

  it('takes the option on an Event, as the code before 0.30 leaves it out', async () => {
    await client.query(`UPDATE events SET loser_advantage = true WHERE id = $1`, [WHEEL])
    await client.query(`UPDATE events SET name = 'Abend' WHERE id = $1`, [WHEEL])

    const { rows } = await client.query<{ loser_advantage: boolean | null }>(`SELECT loser_advantage FROM events WHERE id = $1`, [WHEEL])
    expect(rows).toEqual([{ loser_advantage: true }])
  })

  describe('bans', () => {
    it('takes a ban and a pass, one per Party and Round', async () => {
      await client.query(`INSERT INTO bans (event_id, team, for_round, game_id, made_at) VALUES ($1, 2, 2, $2, $3), ($1, 1, 2, NULL, $3), ($1, 2, 3, $2, $3)`, [WHEEL, OTHER_GAME, AT])

      await expect(client.query(`INSERT INTO bans (event_id, team, for_round, game_id, made_at) VALUES ($1, 2, 2, NULL, $2)`, [WHEEL, AT])).rejects.toThrow(/bans_event_id_for_round_team_idx/)
    })

    it('lets two Parties ban the same game for one Round', async () => {
      await client.query(`INSERT INTO bans (event_id, team, for_round, game_id, made_at) VALUES ($1, 3, 2, $2, $3)`, [WHEEL, OTHER_GAME, AT])
    })

    it('refuses a ban for the first Round and a team below 1', async () => {
      await expect(client.query(`INSERT INTO bans (event_id, team, for_round, made_at) VALUES ($1, 1, 1, $2)`, [HOST_PICK, AT])).rejects.toThrow(/bans_for_round_check/)
      await expect(client.query(`INSERT INTO bans (event_id, team, for_round, made_at) VALUES ($1, 0, 2, $2)`, [HOST_PICK, AT])).rejects.toThrow(/bans_team_check/)
    })

    it('stores no Player with a ban', async () => {
      const { rows } = await client.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'bans' ORDER BY column_name`)

      expect(rows.map(row => row.column_name)).toEqual(['event_id', 'for_round', 'game_id', 'id', 'made_at', 'team'])
    })
  })

  describe('announced turns', () => {
    it('takes a turn once per Party, kind and Round', async () => {
      await client.query(`INSERT INTO catchup_turns (event_id, for_round, kind, team, opened_at) VALUES ($1, 2, 'ban', 1, $2), ($1, 2, 'ban', 2, $2), ($1, 2, 'pick', 1, $2), ($1, 3, 'ban', 1, $2)`, [WHEEL, AT])

      await expect(client.query(`INSERT INTO catchup_turns (event_id, for_round, kind, team, opened_at) VALUES ($1, 2, 'ban', 1, $2)`, [WHEEL, AT])).rejects.toThrow(/catchup_turns_party_idx/)
    })

    it('takes the wheel\'s turn once per Round, without a Party', async () => {
      await client.query(`INSERT INTO catchup_turns (event_id, for_round, kind, opened_at) VALUES ($1, 2, 'wheel', $2)`, [WHEEL, AT])

      await expect(client.query(`INSERT INTO catchup_turns (event_id, for_round, kind, opened_at) VALUES ($1, 2, 'wheel', $2)`, [WHEEL, AT])).rejects.toThrow(/catchup_turns_wheel_idx/)
      await expect(client.query(`INSERT INTO catchup_turns (event_id, for_round, kind, team, opened_at) VALUES ($1, 4, 'wheel', 1, $2)`, [WHEEL, AT])).rejects.toThrow(/catchup_turns_team_check/)
      await expect(client.query(`INSERT INTO catchup_turns (event_id, for_round, kind, opened_at) VALUES ($1, 4, 'ban', $2)`, [WHEEL, AT])).rejects.toThrow(/catchup_turns_team_check/)
    })

    it('refuses a kind it does not know', async () => {
      await expect(client.query(`INSERT INTO catchup_turns (event_id, for_round, kind, team, opened_at) VALUES ($1, 5, 'veto', 1, $2)`, [WHEEL, AT])).rejects.toThrow(/catchup_turns_kind_check/)
    })
  })

  describe('a Draw', () => {
    it('keeps the draws written before, without a Party', async () => {
      const { rows } = await client.query<{ kind: string, team: number | null }>(`SELECT kind, team FROM draws WHERE round_id = $1`, [ROUND])

      expect(rows).toEqual([{ kind: 'set', team: null }])
    })

    it('can be a pick, which names its Party; a spin and a set name none', async () => {
      await client.query(`INSERT INTO draws (round_id, game_id, source, kind, committed_at, stop_at, team) VALUES ($1, $2, 'pool', 'pick', $3, $3, 2)`, [ROUND, OTHER_GAME, AT])

      await expect(client.query(`INSERT INTO draws (round_id, game_id, source, kind, committed_at, stop_at) VALUES ($1, $2, 'pool', 'pick', $3, $3)`, [ROUND, OTHER_GAME, AT])).rejects.toThrow(/draws_pick_team_check/)
      await expect(client.query(`INSERT INTO draws (round_id, game_id, source, kind, committed_at, stop_at, team) VALUES ($1, $2, 'pool', 'set', $3, $3, 2)`, [ROUND, OTHER_GAME, AT])).rejects.toThrow(/draws_pick_team_check/)
      await expect(client.query(`INSERT INTO draws (round_id, game_id, source, kind, committed_at, stop_at, team) VALUES ($1, $2, 'pool', 'pick', $3, $3, 0)`, [ROUND, OTHER_GAME, AT])).rejects.toThrow(/draws_team_check/)
    })

    it('still takes a set without the new column, as the code before 0.30 writes it', async () => {
      await client.query(`INSERT INTO draws (round_id, game_id, source, kind, committed_at, stop_at, outcome, settled_at) VALUES ($1, $2, 'library', 'set', $3, $3, 'set', $3)`, [ROUND, OTHER_GAME, AT])
    })
  })

  describe('the Activity feed', () => {
    it('keeps the entries that were written before', async () => {
      const { rows } = await client.query<{ type: string }>(`SELECT type FROM activity WHERE event_id = $1`, [WHEEL])

      expect(rows).toEqual([{ type: 'member_joined' }])
    })

    it.each(['ban_turn', 'game_banned', 'ban_passed', 'pick_turn', 'game_picked', 'wheel_decides'])('takes an entry of the type %s', async (type) => {
      await client.query(`INSERT INTO activity (event_id, type, params) VALUES ($1, $2, '{"team":2}'::jsonb)`, [HOST_PICK, type])

      const { rows } = await client.query(`SELECT 1 FROM activity WHERE event_id = $1 AND type = $2`, [HOST_PICK, type])
      expect(rows).toHaveLength(1)
    })
  })

  it('takes the bans and the turns away with their Event', async () => {
    await client.query(`DELETE FROM events WHERE id = $1`, [HOST_PICK])
    await client.query(`INSERT INTO bans (event_id, team, for_round, made_at) VALUES ($1, 1, 2, $2)`, [NOT_SET_UP, AT])
    await client.query(`INSERT INTO catchup_turns (event_id, for_round, kind, team, opened_at) VALUES ($1, 2, 'ban', 1, $2)`, [NOT_SET_UP, AT])
    await client.query(`DELETE FROM events WHERE id = $1`, [NOT_SET_UP])

    const left = await client.query(`SELECT 1 FROM bans WHERE event_id = $1 UNION ALL SELECT 1 FROM catchup_turns WHERE event_id = $1`, [NOT_SET_UP])
    expect(left.rows).toEqual([])
  })
})

describe('migration: an Event in the Selection mode losers_advantage stops it', () => {
  let client: PGlite
  let folder: string
  let db: Awaited<ReturnType<typeof createTestDbBefore>>['db']

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    db = before.db
    await insertHost(client)
    await insertEvent(client, WHEEL, 'losers_advantage')
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  it('names the reason and changes nothing', async () => {
    await expect(migrateTo(db)).rejects.toThrow(/Selection mode losers_advantage/)

    const { rows } = await client.query<{ selection_mode: string }>(`SELECT selection_mode FROM events WHERE id = $1`, [WHEEL])
    expect(rows).toEqual([{ selection_mode: 'losers_advantage' }])
    const tables = await client.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'bans'`)
    expect(tables.rows).toEqual([])
  })
})
