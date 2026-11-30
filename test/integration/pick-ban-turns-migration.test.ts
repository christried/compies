import { rmSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDbBefore, migrateTo } from './harness'

// Migration 0053 of Release 0.31 „Pick & Ban“ (#1068, spec #1066): the turns and their choices get their tables, the Activity enum the Release's
// three types (a turn's ban and pick, and „Herausnehmen“ for #1070), and an Event the instant of its last „Letztes Spiel“ (#1070 writes it). Every
// row written before stays as it is, and the code that serves while this runs knows none of the new things (ADR 0007).

const MIGRATION = '0053_pick_ban_turns'

const HOST = '00000000-0000-4000-8000-0000000000a1'
const PLAYER = '00000000-0000-4000-8000-0000000000a2'
const EVENT = '00000000-0000-4000-8000-0000000000e1'
const OTHER_EVENT = '00000000-0000-4000-8000-0000000000e2'
const SESSION = '00000000-0000-4000-8000-0000000000d1'
const OTHER_SESSION = '00000000-0000-4000-8000-0000000000d2'
const GAME = '00000000-0000-4000-8000-0000000000b1'
const OTHER_GAME = '00000000-0000-4000-8000-0000000000b2'
const AT = '2026-11-30T20:00:00.000Z'
const END = '2026-11-30T20:01:00.000Z'

describe('migration: the turns of Pick & Ban (0.31)', () => {
  let client: PGlite
  let folder: string

  /** A turn of the Event, running unless `columns` say otherwise; answers its id. */
  async function turn(event: string, session: string, columns = '', values = '') {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO pickban_turns (event_id, session_id, kind, started_at, ends_at, parties${columns}) VALUES ($1, $2, 'pick', $3, $4, '{1,2}'${values}) RETURNING id`,
      [event, session, AT, END],
    )
    return rows[0]!.id
  }

  beforeAll(async () => {
    const before = await createTestDbBefore(MIGRATION)
    client = before.client
    folder = before.folder
    await client.query(`INSERT INTO users (id, name, email) VALUES ($1, 'Host', 'host@example.com'), ($2, 'Gast', 'gast@example.com')`, [HOST, PLAYER])
    for (const [id, session] of [[EVENT, SESSION], [OTHER_EVENT, OTHER_SESSION]] as const) {
      await client.query(`INSERT INTO events (id, slug, invite_token, host_id, name, phase, selection_mode, turn_seconds) VALUES ($1, $2, $3, $4, $2, 'running', 'pick_ban', 60)`, [id, `event-${id.slice(-2)}`, `token-${id.slice(-2)}`, HOST])
      await client.query(`INSERT INTO sessions (id, event_id, starts_at, started_at) VALUES ($1, $2, $3, $3)`, [session, id, AT])
    }
    await client.query(`INSERT INTO games (id, name, created_by) VALUES ($1, 'Halo', $3), ($2, 'Kart', $3)`, [GAME, OTHER_GAME, HOST])
    await client.query(`INSERT INTO activity (event_id, type, actor_id, params) VALUES ($1, 'member_joined', $2, '{}'::jsonb)`, [EVENT, HOST])
    await migrateTo(before.db)
  })

  afterAll(async () => {
    await client.close()
    rmSync(folder, { recursive: true, force: true })
  })

  it('keeps every Event, with no „Letztes Spiel“ taken', async () => {
    const { rows } = await client.query<{ id: string, turn_seconds: number, last_game_at: string | null }>(`SELECT id, turn_seconds, last_game_at FROM events ORDER BY id`)

    expect(rows).toEqual([{ id: EVENT, turn_seconds: 60, last_game_at: null }, { id: OTHER_EVENT, turn_seconds: 60, last_game_at: null }])
  })

  it('still takes an Event\'s update without the new column, as the code before 0.31 writes it, and takes the instant', async () => {
    await client.query(`UPDATE events SET name = 'Abend' WHERE id = $1`, [EVENT])
    await client.query(`UPDATE events SET last_game_at = $2 WHERE id = $1`, [OTHER_EVENT, AT])

    const { rows } = await client.query<{ set: boolean }>(`SELECT last_game_at IS NOT NULL AS set FROM events ORDER BY id`)
    expect(rows).toEqual([{ set: false }, { set: true }])
  })

  it('keeps the entries written before and takes the Release\'s three types', async () => {
    await client.query(`INSERT INTO activity (event_id, type, params) VALUES ($1, 'turn_game_banned', '{}'::jsonb), ($1, 'turn_game_picked', '{}'::jsonb), ($1, 'pick_taken_out', '{}'::jsonb)`, [EVENT])

    const { rows } = await client.query<{ type: string }>(`SELECT type FROM activity WHERE event_id = $1 ORDER BY at, type`, [EVENT])
    expect(rows.map(row => row.type).sort()).toEqual(['member_joined', 'pick_taken_out', 'turn_game_banned', 'turn_game_picked'])
  })

  describe('a turn', () => {
    it('runs one at a time per Event, and another once it has ended', async () => {
      const first = await turn(EVENT, SESSION)
      await turn(OTHER_EVENT, OTHER_SESSION)

      await expect(turn(EVENT, SESSION)).rejects.toThrow(/pickban_turns_one_running_per_event_idx/)
      await client.query(`UPDATE pickban_turns SET outcome = 'cancelled', settled_at = $2 WHERE id = $1`, [first, END])
      await turn(EVENT, SESSION)
    })

    it('is a Ban turn or a Pick turn, and ends after it started', async () => {
      await expect(client.query(`INSERT INTO pickban_turns (event_id, session_id, kind, started_at, ends_at, parties, outcome, settled_at) VALUES ($1, $2, 'veto', $3, $4, '{1}', 'cancelled', $4)`, [EVENT, SESSION, AT, END])).rejects.toThrow(/pickban_turns_kind_check/)
      await expect(client.query(`INSERT INTO pickban_turns (event_id, session_id, kind, started_at, ends_at, parties, outcome, settled_at) VALUES ($1, $2, 'ban', $3, $3, '{1}', 'cancelled', $3)`, [EVENT, SESSION, AT])).rejects.toThrow(/pickban_turns_instants_check/)
    })

    it('has its outcome and its instant together, and only a known outcome', async () => {
      await expect(turn(EVENT, SESSION, ', outcome', `, 'revealed'`)).rejects.toThrow(/pickban_turns_settled_check/)
      await expect(turn(EVENT, SESSION, ', outcome, settled_at', `, 'skipped', '${END}'`)).rejects.toThrow(/pickban_turns_outcome_check/)
    })

    it('stores places and a draw only for a revealed Pick turn', async () => {
      await turn(EVENT, SESSION, ', outcome, settled_at, places, drawn', `, 'revealed', '${END}', 1, '{${GAME}}'`)

      await expect(turn(EVENT, SESSION, ', outcome, settled_at, places', `, 'cancelled', '${END}', 1`)).rejects.toThrow(/pickban_turns_places_check/)
      await expect(turn(EVENT, SESSION, ', outcome, settled_at, drawn', `, 'revealed', '${END}', '{${GAME}}'`)).rejects.toThrow(/pickban_turns_drawn_check/)
      await expect(client.query(`INSERT INTO pickban_turns (event_id, session_id, kind, started_at, ends_at, parties, outcome, settled_at, places) VALUES ($1, $2, 'ban', $3, $4, '{1}', 'revealed', $4, 2)`, [EVENT, SESSION, AT, END])).rejects.toThrow(/pickban_turns_places_check/)
    })
  })

  describe('a choice', () => {
    it('is one per Party and turn, and two Parties may choose the same game', async () => {
      const id = await turn(OTHER_EVENT, OTHER_SESSION, ', outcome, settled_at', `, 'cancelled', '${END}'`)
      await client.query(`INSERT INTO pickban_choices (turn_id, team, game_id, user_id, chosen_at) VALUES ($1, 1, $2, $3, $4), ($1, 2, $2, $3, $4)`, [id, GAME, PLAYER, AT])

      await expect(client.query(`INSERT INTO pickban_choices (turn_id, team, game_id, user_id, chosen_at) VALUES ($1, 1, $2, $3, $4)`, [id, OTHER_GAME, HOST, AT])).rejects.toThrow(/pickban_choices_turn_id_team_pk/)
      await expect(client.query(`INSERT INTO pickban_choices (turn_id, team, game_id, chosen_at) VALUES ($1, 0, $2, $3)`, [id, GAME, AT])).rejects.toThrow(/pickban_choices_team_check/)
    })

    it('keeps who chose only without a result, and takes only a known result', async () => {
      const id = await turn(OTHER_EVENT, OTHER_SESSION, ', outcome, settled_at', `, 'revealed', '${END}'`)
      await client.query(`INSERT INTO pickban_choices (turn_id, team, game_id, user_id, chosen_at) VALUES ($1, 1, $2, $3, $4)`, [id, GAME, PLAYER, AT])

      await expect(client.query(`UPDATE pickban_choices SET result = 'picked' WHERE turn_id = $1`, [id])).rejects.toThrow(/pickban_choices_chooser_check/)
      await expect(client.query(`UPDATE pickban_choices SET result = 'kept', user_id = NULL WHERE turn_id = $1`, [id])).rejects.toThrow(/pickban_choices_result_check/)
      await client.query(`UPDATE pickban_choices SET result = 'picked', user_id = NULL WHERE turn_id = $1`, [id])
    })

    it('marks only a pick as having left the Game pool', async () => {
      const id = await turn(OTHER_EVENT, OTHER_SESSION, ', outcome, settled_at', `, 'revealed', '${END}'`)
      await client.query(`INSERT INTO pickban_choices (turn_id, team, game_id, chosen_at, result) VALUES ($1, 1, $2, $3, 'picked'), ($1, 2, $2, $3, 'not_drawn')`, [id, GAME, AT])

      await client.query(`UPDATE pickban_choices SET left_pool_at = $2 WHERE turn_id = $1 AND team = 1`, [id, END])
      await expect(client.query(`UPDATE pickban_choices SET left_pool_at = $2 WHERE turn_id = $1 AND team = 2`, [id, END])).rejects.toThrow(/pickban_choices_left_pool_check/)
    })

    it('goes with its turn, and a turn with its Event', async () => {
      const id = await turn(OTHER_EVENT, OTHER_SESSION, ', outcome, settled_at', `, 'cancelled', '${END}'`)
      await client.query(`INSERT INTO pickban_choices (turn_id, team, game_id, chosen_at) VALUES ($1, 1, $2, $3)`, [id, GAME, AT])

      await client.query(`DELETE FROM events WHERE id = $1`, [OTHER_EVENT])

      const { rows } = await client.query<{ turns: number, choices: number }>(
        `SELECT (SELECT count(*)::int FROM pickban_turns WHERE event_id = $1) AS turns, (SELECT count(*)::int FROM pickban_choices c JOIN pickban_turns t ON t.id = c.turn_id WHERE t.event_id = $1) AS choices`,
        [OTHER_EVENT],
      )
      expect(rows).toEqual([{ turns: 0, choices: 0 }])
    })
  })
})
