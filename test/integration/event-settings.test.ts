import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { eventMembers, eventPoolGames, events, users } from '../../server/db/schema'
import type { CreatedEvent, EventView } from '../../shared/event'
import type { GameView } from '../../shared/game'
import { settingsFromRow, type EventSettings } from '../../shared/settings'
import { createTestApp, type TestRequest } from './app'
import { TEST_SETTINGS } from './fixtures'
import { createTestDb, resetDatabase } from './harness'
import { setAllowlist, signIn, stubAuthEnv } from './sign-in'

// The Host changes an Event's settings and pools after creating it (#147).

const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const member = { provider: 'discord', id: '2', name: 'Gast', email: 'member@example.com', image: undefined } as const
const otherHost = { provider: 'discord', id: '3', name: 'Zweiter', email: 'host2@example.com', image: undefined } as const
const outsider = { provider: 'discord', id: '4', name: 'Fremd', email: 'outsider@example.com', image: undefined } as const

describe('changing the settings of an Event (#147)', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  let hostCookie: string
  let memberCookie: string
  let otherCookie: string

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db)
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    setAllowlist({ hosts: 'discord:1,discord:3', admins: 'discord:9' })
    await resetDatabase(testDb.db)
    hostCookie = (await signIn(testDb.db, host)).cookie
    otherCookie = (await signIn(testDb.db, otherHost)).cookie
    memberCookie = (await signIn(testDb.db, member)).cookie
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const json = (cookie: string) => ({ 'content-type': 'application/json', cookie })

  async function newGame(name: string, cookie = hostCookie) {
    const response = await request('/api/games', { method: 'POST', headers: json(cookie), body: JSON.stringify({ name }) })
    expect(response.status).toBe(200)
    return await response.json() as GameView
  }

  async function createdEvent(body: Record<string, unknown> = {}) {
    const response = await request('/api/e', {
      method: 'POST',
      headers: json(hostCookie),
      body: JSON.stringify({ name: 'Freitags-Zocken', dateMode: 'poll', sessions: 1, slots: ['2090-10-30T20:30'], settings: TEST_SETTINGS, ...body }),
    })
    expect(response.status).toBe(200)
    const { slug, inviteUrl } = await response.json() as CreatedEvent
    const joined = await request(`/api/invite/${new URL(inviteUrl).pathname.slice('/e/'.length)}`, { method: 'POST', headers: { cookie: memberCookie } })
    expect(joined.status).toBe(200)
    return slug
  }

  function patch(slug: string, body: unknown, cookie = hostCookie) {
    return request(`/api/e/${slug}/settings`, { method: 'PATCH', headers: json(cookie), body: JSON.stringify(body) })
  }

  async function read(slug: string, cookie = hostCookie) {
    const response = await request(`/api/e/${slug}`, { headers: { cookie } })
    expect(response.status).toBe(200)
    return await response.json() as EventView
  }

  async function row(slug: string) {
    const [found] = await testDb.db.select().from(events).where(eq(events.slug, slug))
    return found!
  }

  async function setPhase(slug: string, phase: 'draft' | 'date_set' | 'running' | 'finished') {
    await testDb.db.update(events).set({ phase }).where(eq(events.slug, slug))
  }

  /** The Game pool's game ids. */
  async function poolOf(slug: string) {
    const { id } = await row(slug)
    return (await testDb.db.select().from(eventPoolGames).where(eq(eventPoolGames.eventId, id))).map(entry => entry.gameId)
  }

  // The Handicap is off, as every case here leaves it (#817: its own cases are in vetoes.test.ts), and so is Loser's Advantage outside its own cases (#666).
  const luckyWheel: Omit<EventSettings, 'poolPreview'> = { ...TEST_SETTINGS, selectionMode: 'lucky_wheel', hiddenWheel: false, loserAdvantage: false, vetoAllowance: 3, handicap: null, vetoSeconds: 30, pairingPlan: null }
  /** What a Host pick Event created from TEST_SETTINGS stores: the Pool preview defaults to on (#225). */
  // The payload leaves the Veto allowance unchosen: Host pick stores its 0 (#816).
  const STORED_SETTINGS: EventSettings = { ...TEST_SETTINGS, loserAdvantage: false, vetoAllowance: 0, handicap: null, poolPreview: true, vetoSeconds: 30, pairingPlan: null }

  describe('before the first Session', () => {
    it('stores a new Game count, Team size, Veto allowance and Hidden wheel, and answers with the new settings', async () => {
      const slug = await createdEvent({ settings: luckyWheel })

      const response = await patch(slug, { settings: { gameCount: 6, teamSize: 4, vetoAllowance: 5, hiddenWheel: true } })

      const expected = { ...luckyWheel, gameCount: 6, teamSize: 4, vetoAllowance: 5, hiddenWheel: true, poolPreview: false }
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ settings: expected })
      expect(settingsFromRow(await row(slug))).toEqual(expected)
      expect((await read(slug)).settings).toEqual(expected)
    })

    it('lets the Host change teams, points and Selection mode too', async () => {
      const slug = await createdEvent()

      const response = await patch(slug, {
        settings: { teamCount: 3, pointsTable: { preset: 'linear', values: [2, 1, 0] }, selectionMode: 'lucky_wheel', hiddenWheel: true },
      })

      expect(response.status).toBe(200)
      expect(settingsFromRow(await row(slug))).toMatchObject({ teamCount: 3, selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 3 })
    })

    it('refuses a Hidden wheel sent to a Host pick Event instead of answering 200 and storing false', async () => {
      const slug = await createdEvent()

      const response = await patch(slug, { settings: { hiddenWheel: true } })
      expect(response.status).toBe(400)
      expect(response.statusText).toBe('wheel_options_without_wheel')
      expect(settingsFromRow(await row(slug))).toEqual(STORED_SETTINGS)
    })

    it('changes the Veto allowance of a Host pick Event, and refuses one outside 0 to 9 (#816)', async () => {
      const slug = await createdEvent()

      expect((await patch(slug, { settings: { vetoAllowance: 3 } })).status).toBe(200)
      expect(settingsFromRow(await row(slug))).toEqual({ ...STORED_SETTINGS, vetoAllowance: 3 })

      const response = await patch(slug, { settings: { vetoAllowance: 10 } })
      expect(response.status).toBe(400)
      expect(response.statusText).toBe('veto_allowance_range')
      expect((await row(slug)).vetoAllowance).toBe(3)
    })

    it('switches a Glücksrad Event to Host pick without wheel keys and drops its wheel options', async () => {
      const slug = await createdEvent({ settings: { ...luckyWheel, hiddenWheel: true } })

      const response = await patch(slug, { settings: { selectionMode: 'admin_pick' } })

      expect(response.status).toBe(200)
      expect(settingsFromRow(await row(slug))).toEqual({ ...luckyWheel, selectionMode: 'admin_pick', hiddenWheel: false, vetoAllowance: 0, poolPreview: false })
    })

    it('refuses a change that breaks a settings rule and keeps the row', async () => {
      const slug = await createdEvent()

      const response = await patch(slug, { settings: { gameCount: 99 } })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('game_count_range')
      expect(settingsFromRow(await row(slug))).toEqual(STORED_SETTINGS)
    })

    it('refuses a flat points table with points_flat and keeps the row, and takes 5/5/5/4 (#175)', async () => {
      const slug = await createdEvent()

      const flat = await patch(slug, { settings: { pointsTable: { preset: 'custom', values: [2, 2] } } })
      expect(flat.status).toBe(400)
      expect(flat.statusText).toBe('points_flat')
      expect(settingsFromRow(await row(slug))).toEqual(STORED_SETTINGS)

      const valid = await patch(slug, { settings: { teamCount: 4, pointsTable: { preset: 'custom', values: [5, 5, 5, 4] } } })
      expect(valid.status).toBe(200)
      expect(settingsFromRow(await row(slug))).toMatchObject({ teamCount: 4, pointsTable: { preset: 'custom', values: [5, 5, 5, 4] } })
    })

    it('also works in the date_set Phase and while the Event is a draft', async () => {
      const slug = await createdEvent()
      for (const phase of ['date_set', 'draft'] as const) {
        await setPhase(slug, phase)
        expect((await patch(slug, { settings: { gameCount: 4 } })).status).toBe(200)
      }
    })
  })

  describe('pools', () => {
    it('replaces the Game pool with the list under `pool` and reads it back as a list (#286)', async () => {
      const kart = await newGame('Mario Kart')
      const pong = await newGame('Pong')
      const chess = await newGame('Schach')
      const slug = await createdEvent({ pool: [kart.id] })

      const response = await patch(slug, { pool: [chess.id, pong.id] })

      expect(response.status).toBe(200)
      expect((await read(slug)).pool?.map(game => game.id)).toEqual([pong.id, chess.id])
    })

    it('replaces the Game pool that is given', async () => {
      const kart = await newGame('Mario Kart')
      const pong = await newGame('Pong')
      const chess = await newGame('Schach')
      const slug = await createdEvent({ pool: [kart.id] })

      const response = await patch(slug, { settings: TEST_SETTINGS, pool: [pong.id, chess.id] })

      expect(response.status).toBe(200)
      expect((await poolOf(slug)).sort()).toEqual([pong.id, chess.id].sort())
    })

    it('refuses the old shape, a `pools` key of any value, with invalid_pools and writes nothing (#286)', async () => {
      const kart = await newGame('Mario Kart')
      const pong = await newGame('Pong')
      const slug = await createdEvent({ pool: [kart.id] })

      for (const pools of [{ main: [pong.id] }, { main: [] }, [pong.id], 'main', null]) {
        for (const body of [{ pools }, { settings: { gameCount: 3 }, pools }, { settings: { gameCount: 3 }, pool: [pong.id], pools }]) {
          const response = await patch(slug, body)

          expect(response.status).toBe(400)
          expect(response.statusText).toBe('invalid_pools')
        }
      }
      expect(await poolOf(slug)).toEqual([kart.id])
      expect((await row(slug)).gameCount).toBe(10)
    })

    it('leaves the Game pool as it was when only settings come', async () => {
      const kart = await newGame('Mario Kart')
      const slug = await createdEvent({ pool: [kart.id] })

      const response = await patch(slug, { settings: { gameCount: 3 } })

      expect(response.status).toBe(200)
      expect((await row(slug)).gameCount).toBe(3)
      expect(await poolOf(slug)).toEqual([kart.id])
    })

    it('refuses duplicates and more than 200 games with invalid_pools', async () => {
      const kart = await newGame('Mario Kart')
      const slug = await createdEvent({ pool: [kart.id] })
      const many = Array.from({ length: 201 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`)

      for (const pool of [[kart.id, kart.id], many, 'main', { main: [kart.id] }]) {
        const response = await patch(slug, { pool })

        expect(response.status).toBe(400)
        expect(response.statusText).toBe('invalid_pools')
      }
      expect(await poolOf(slug)).toEqual([kart.id])
    })

    it('empties the Game pool given as an empty list', async () => {
      const kart = await newGame('Mario Kart')
      const slug = await createdEvent({ pool: [kart.id] })

      expect((await patch(slug, { pool: [] })).status).toBe(200)

      expect(await poolOf(slug)).toEqual([])
    })

    it('changes settings and pools together', async () => {
      const kart = await newGame('Mario Kart')
      const slug = await createdEvent()

      const response = await patch(slug, { settings: { gameCount: 3 }, pool: [kart.id] })

      expect(response.status).toBe(200)
      expect((await row(slug)).gameCount).toBe(3)
      expect(await poolOf(slug)).toEqual([kart.id])
    })

    it('refuses an unknown game with unknown_game and changes nothing, settings included', async () => {
      const kart = await newGame('Mario Kart')
      const slug = await createdEvent({ pool: [kart.id] })

      const response = await patch(slug, { settings: { gameCount: 3 }, pool: ['00000000-0000-4000-8000-000000000000'] })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('unknown_game')
      expect(await poolOf(slug)).toEqual([kart.id])
      expect((await row(slug)).gameCount).toBe(10)
    })

    it('refuses another Host\'s game, alone or beside an own one, with unknown_game and changes nothing, settings included (#722)', async () => {
      const kart = await newGame('Mario Kart')
      const foreign = await newGame('Fremdes Spiel', otherCookie)
      const slug = await createdEvent({ pool: [kart.id] })

      for (const pool of [[foreign.id], [kart.id, foreign.id]]) {
        const response = await patch(slug, { settings: { gameCount: 3 }, pool })

        expect(response.status).toBe(400)
        expect(response.statusText).toBe('unknown_game')
      }
      expect((await patch(slug, { pool: [foreign.id] })).statusText).toBe('unknown_game')
      expect(await poolOf(slug)).toEqual([kart.id])
      expect((await row(slug)).gameCount).toBe(10)
    })

    it('takes the Host\'s own game, and drops a foreign pool row the 0.15 code left, when the Host saves the pool (#722, ADR 0007)', async () => {
      const kart = await newGame('Mario Kart')
      const pong = await newGame('Pong')
      const foreign = await newGame('Fremdes Spiel', otherCookie)
      const slug = await createdEvent({ pool: [kart.id] })
      await testDb.db.insert(eventPoolGames).values({ eventId: (await row(slug)).id, gameId: foreign.id })

      const response = await patch(slug, { pool: [kart.id, pong.id] })

      expect(response.status).toBe(200)
      expect((await poolOf(slug)).sort()).toEqual([kart.id, pong.id].sort())
    })

    it('shows the games to a Member once the Hidden wheel is switched off and the Pool preview on, and hides them again when the wheel is hidden again', async () => {
      const kart = await newGame('Mario Kart')
      const slug = await createdEvent({ settings: { ...luckyWheel, hiddenWheel: true }, pool: [kart.id] })
      expect((await read(slug, memberCookie)).pool).toBeNull()

      // The wheel being visible again reveals nothing: the Pool preview stays off until the Host turns it on (#225).
      expect((await patch(slug, { settings: { hiddenWheel: false } })).status).toBe(200)
      expect((await read(slug, memberCookie)).pool).toBeNull()

      expect((await patch(slug, { settings: { poolPreview: true } })).status).toBe(200)
      const revealed = (await read(slug, memberCookie)).pool
      expect(JSON.stringify(revealed)).toContain('Mario Kart')

      expect((await patch(slug, { settings: { hiddenWheel: true } })).status).toBe(200)
      const hiddenAgain = await request(`/api/e/${slug}`, { headers: { cookie: memberCookie } })
      const raw = await hiddenAgain.text()
      expect(JSON.parse(raw).pool).toBeNull()
      expect(raw).not.toContain('Mario Kart')
      expect(raw).not.toContain(kart.id)
    })

    it('refuses a malformed pool with invalid_pools', async () => {
      const slug = await createdEvent()

      const response = await patch(slug, { pool: ['nope'] })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('invalid_pools')
    })
  })

  describe('while the Event is running', () => {
    it.each([
      ['Format', { format: 'ffa' }],
      ['team count', { teamCount: 3, pointsTable: { preset: 'linear', values: [2, 1, 0] } }],
      ['points table', { pointsTable: { preset: 'winner_takes_all', values: [1, 0] } }],
      ['Selection mode', { selectionMode: 'lucky_wheel' }],
    ])('refuses a new %s with setting_locked and keeps the row', async (_name, change) => {
      const slug = await createdEvent()
      await setPhase(slug, 'running')

      const response = await patch(slug, { settings: change })

      expect(response.status).toBe(409)
      expect(response.statusText).toBe('setting_locked')
      expect(settingsFromRow(await row(slug))).toEqual(STORED_SETTINGS)
    })

    it('accepts the locked values unchanged together with a new Game count', async () => {
      const slug = await createdEvent()
      await setPhase(slug, 'running')

      const response = await patch(slug, { settings: { ...TEST_SETTINGS, gameCount: 5 } })

      expect(response.status).toBe(200)
      expect(settingsFromRow(await row(slug))).toEqual({ ...STORED_SETTINGS, gameCount: 5 })
    })

    it('still changes Team size, Veto allowance, Hidden wheel and the pools', async () => {
      const kart = await newGame('Mario Kart')
      const slug = await createdEvent({ settings: luckyWheel })
      await setPhase(slug, 'running')

      const response = await patch(slug, { settings: { teamSize: 2, vetoAllowance: 1, hiddenWheel: true }, pool: [kart.id] })

      expect(response.status).toBe(200)
      expect(settingsFromRow(await row(slug))).toEqual({ ...luckyWheel, teamSize: 2, vetoAllowance: 1, hiddenWheel: true, poolPreview: false })
      expect(await poolOf(slug)).toEqual([kart.id])
    })
  })

  describe('Pool preview (#225)', () => {
    it('is on by default for Host pick and for a visible wheel, and off for a Hidden wheel', async () => {
      const hostPick = await createdEvent()
      const visibleWheel = await createdEvent({ settings: luckyWheel })
      const hiddenWheel = await createdEvent({ settings: { ...luckyWheel, hiddenWheel: true } })

      expect((await read(hostPick)).settings?.poolPreview).toBe(true)
      expect((await read(visibleWheel)).settings?.poolPreview).toBe(true)
      expect((await read(hiddenWheel)).settings?.poolPreview).toBe(false)
      expect(await Promise.all([hostPick, visibleWheel, hiddenWheel].map(async slug => (await row(slug)).poolPreview))).toEqual([true, true, false])
    })

    it('is stored as the Host chose it on create, for Host pick and for a visible wheel', async () => {
      const hostPick = await createdEvent({ settings: { ...TEST_SETTINGS, poolPreview: false } })
      const wheel = await createdEvent({ settings: { ...luckyWheel, poolPreview: false } })

      expect((await row(hostPick)).poolPreview).toBe(false)
      expect((await row(wheel)).poolPreview).toBe(false)
    })

    it('refuses it together with a Hidden wheel on create, and creates no Event', async () => {
      const response = await request('/api/e', {
        method: 'POST',
        headers: json(hostCookie),
        body: JSON.stringify({ name: 'Freitags-Zocken', dateMode: 'poll', sessions: 1, slots: ['2090-10-30T20:30'], settings: { ...luckyWheel, hiddenWheel: true, poolPreview: true } }),
      })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('pool_preview_hidden_wheel')
      expect(await testDb.db.select().from(events)).toEqual([])
    })

    it('refuses it together with a Hidden wheel on change and keeps the row', async () => {
      const slug = await createdEvent({ settings: luckyWheel })

      const hiding = await patch(slug, { settings: { hiddenWheel: true, poolPreview: true } })
      expect(hiding.status).toBe(400)
      expect(hiding.statusText).toBe('pool_preview_hidden_wheel')
      const hidden = await createdEvent({ settings: { ...luckyWheel, hiddenWheel: true } })
      const turnedOn = await patch(hidden, { settings: { poolPreview: true } })
      expect(turnedOn.status).toBe(400)
      expect(turnedOn.statusText).toBe('pool_preview_hidden_wheel')
      expect(settingsFromRow(await row(slug))).toEqual({ ...luckyWheel, poolPreview: true })
      expect(settingsFromRow(await row(hidden))).toEqual({ ...luckyWheel, hiddenWheel: true, poolPreview: false })
    })

    it('turns off when the change hides the wheel, and stays off when the wheel is made visible again', async () => {
      const slug = await createdEvent({ settings: luckyWheel })

      expect((await patch(slug, { settings: { hiddenWheel: true } })).status).toBe(200)
      expect((await row(slug)).poolPreview).toBe(false)

      expect((await patch(slug, { settings: { hiddenWheel: false } })).status).toBe(200)
      expect((await row(slug)).poolPreview).toBe(false)
      expect((await read(slug)).settings).toMatchObject({ hiddenWheel: false, poolPreview: false })
    })

    it('is changed on its own, before the first Session and while the Event runs', async () => {
      const slug = await createdEvent()

      expect((await patch(slug, { settings: { poolPreview: false } })).status).toBe(200)
      expect(settingsFromRow(await row(slug))).toEqual({ ...STORED_SETTINGS, poolPreview: false })

      await setPhase(slug, 'running')
      const response = await patch(slug, { settings: { poolPreview: true } })

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ settings: STORED_SETTINGS })
      expect(settingsFromRow(await row(slug))).toEqual(STORED_SETTINGS)
    })

    it('refuses a bare { poolPreview } body, which has no settings key, instead of answering 200 and changing nothing', async () => {
      const slug = await createdEvent()

      const response = await patch(slug, { poolPreview: false })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('invalid_settings')
      expect(settingsFromRow(await row(slug))).toEqual(STORED_SETTINGS)
    })

    it('refuses a Pool preview that is not a boolean and keeps the row', async () => {
      const slug = await createdEvent()

      const response = await patch(slug, { settings: { poolPreview: 'yes' } })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('invalid_settings')
      expect((await row(slug)).poolPreview).toBe(true)
    })
  })

  describe('Loser\'s Advantage (#666)', () => {
    it('is off unless the Host chose it, and the row stores nothing for it', async () => {
      const slug = await createdEvent({ settings: luckyWheel })

      expect((await row(slug)).loserAdvantage).toBe(false)
      expect((await read(slug)).settings?.loserAdvantage).toBe(false)
      expect(settingsFromRow({ ...(await row(slug)), loserAdvantage: null })?.loserAdvantage).toBe(false)
    })

    it('is stored on create with the Lucky Wheel, and every Member reads it', async () => {
      const slug = await createdEvent({ settings: { ...luckyWheel, loserAdvantage: true } })

      expect((await row(slug)).loserAdvantage).toBe(true)
      expect((await read(slug)).settings?.loserAdvantage).toBe(true)
      expect((await read(slug, memberCookie)).settings?.loserAdvantage).toBe(true)
    })

    it('is switched on and off while the Event runs', async () => {
      const slug = await createdEvent({ settings: luckyWheel })
      await setPhase(slug, 'running')

      const on = await patch(slug, { settings: { loserAdvantage: true } })
      expect(on.status).toBe(200)
      expect(await on.json()).toMatchObject({ settings: { loserAdvantage: true, hiddenWheel: false } })
      expect((await row(slug)).loserAdvantage).toBe(true)

      const off = await patch(slug, { settings: { loserAdvantage: false } })
      expect(off.status).toBe(200)
      expect((await row(slug)).loserAdvantage).toBe(false)
    })

    it('is refused together with a Hidden wheel on create, and creates no Event', async () => {
      const response = await request('/api/e', {
        method: 'POST',
        headers: json(hostCookie),
        body: JSON.stringify({ name: 'Freitags-Zocken', dateMode: 'poll', sessions: 1, slots: ['2090-10-30T20:30'], settings: { ...luckyWheel, hiddenWheel: true, loserAdvantage: true } }),
      })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('loser_advantage_hidden_wheel')
      expect(await testDb.db.select().from(events)).toEqual([])
    })

    it('and the Hidden wheel lock each other on change: the row keeps what it had', async () => {
      const advantage = await createdEvent({ settings: { ...luckyWheel, loserAdvantage: true } })
      const hidden = await createdEvent({ name: 'Samstags-Zocken', settings: { ...luckyWheel, hiddenWheel: true } })

      const hide = await patch(advantage, { settings: { hiddenWheel: true } })
      const ban = await patch(hidden, { settings: { loserAdvantage: true } })

      expect([hide.status, hide.statusText]).toEqual([400, 'loser_advantage_hidden_wheel'])
      expect([ban.status, ban.statusText]).toEqual([400, 'loser_advantage_hidden_wheel'])
      expect(settingsFromRow(await row(advantage))).toMatchObject({ loserAdvantage: true, hiddenWheel: false })
      expect(settingsFromRow(await row(hidden))).toMatchObject({ loserAdvantage: false, hiddenWheel: true })
    })

    it('is refused with Host pick, and goes when the Event changes to Host pick', async () => {
      const hostPick = await createdEvent()
      const wheel = await createdEvent({ name: 'Samstags-Zocken', settings: { ...luckyWheel, loserAdvantage: true } })

      const refused = await patch(hostPick, { settings: { loserAdvantage: true } })
      const changed = await patch(wheel, { settings: { selectionMode: 'admin_pick' } })

      expect([refused.status, refused.statusText]).toEqual([400, 'wheel_options_without_wheel'])
      expect(changed.status).toBe(200)
      expect((await row(wheel)).loserAdvantage).toBe(false)
    })
  })

  describe('after the Event is finished', () => {
    it('refuses everything with wrong_phase, the pool included', async () => {
      const kart = await newGame('Mario Kart')
      const slug = await createdEvent()
      await setPhase(slug, 'finished')

      for (const body of [{ settings: { gameCount: 5 } }, { pool: [kart.id] }]) {
        const response = await patch(slug, body)
        expect(response.status).toBe(409)
        expect(response.statusText).toBe('wrong_phase')
      }
      expect(await poolOf(slug)).toEqual([])
      expect((await row(slug)).gameCount).toBe(10)
    })
  })

  describe('who may change them', () => {
    it('answers a Member with 403 not_host', async () => {
      const slug = await createdEvent()

      const response = await patch(slug, { settings: { gameCount: 5 } }, memberCookie)

      expect(response.status).toBe(403)
      expect(response.statusText).toBe('not_host')
      expect((await row(slug)).gameCount).toBe(10)
    })

    it('answers a non-Member with 404, like any Event link', async () => {
      const slug = await createdEvent()
      const { cookie } = await signIn(testDb.db, outsider)

      const response = await patch(slug, { settings: { gameCount: 5 } }, cookie)

      expect(response.status).toBe(404)
    })
  })

  describe('an Event from before 1.3 (not set up)', () => {
    async function oldEvent() {
      const [hostRow] = await testDb.db.select().from(users).where(eq(users.email, host.email))
      const [memberRow] = await testDb.db.select().from(users).where(eq(users.email, member.email))
      const [created] = await testDb.db.insert(events).values({ slug: 'freitags-poll', inviteToken: 'tokenpoll00001', hostId: hostRow!.id, name: 'Freitags-Poll', phase: 'poll' }).returning()
      await testDb.db.insert(eventMembers).values([{ eventId: created!.id, userId: hostRow!.id }, { eventId: created!.id, userId: memberRow!.id }])
      return created!.slug
    }

    it('refuses a partial change with invalid_settings', async () => {
      const slug = await oldEvent()

      const response = await patch(slug, { settings: { gameCount: 5 } })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('invalid_settings')
      expect(settingsFromRow(await row(slug))).toBeNull()
    })

    it('refuses a pool without settings: it has to be set up first', async () => {
      const slug = await oldEvent()

      const response = await patch(slug, { pool: [] })

      expect(response.status).toBe(400)
      expect(response.statusText).toBe('invalid_settings')
    })

    it('is set up by a full payload, and reads as set up afterwards', async () => {
      const slug = await oldEvent()

      const response = await patch(slug, { settings: TEST_SETTINGS })

      expect(response.status).toBe(200)
      expect(settingsFromRow(await row(slug))).toEqual(STORED_SETTINGS)
      expect((await read(slug)).settings).toEqual(STORED_SETTINGS)
    })
  })

  describe('settingsFloors in GET /api/e/:slug', () => {
    // The Host's floors are the state's (floorsOf: test/unit/event-state.test.ts, and the settings floor case of test/integration/event-state.test.ts).
    it('gives every other Member null', async () => {
      const slug = await createdEvent()

      expect((await read(slug, memberCookie)).settingsFloors).toBeNull()
    })
  })
})
