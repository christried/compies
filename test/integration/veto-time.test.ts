import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bonusVetoes, draws, events, rounds } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import { SPIN } from '../draw-offsets'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { hostEntersResult, hostSets, readEvent, readFeed, startRunningEvent, type Rig } from './scenario'
import { stubAuthEnv } from './sign-in'

// The Veto time (#1123, spec #1066 stories 35 to 37): the Host sets how long a Veto window stays open after the Clip, 15 to 180 s, 30 by default, in every
// mode with Vetoes. It replaces the fixed 30 s after the Clip's end, after a skip and as the whole window of a game without a video; a Draw keeps the time
// it was written with, so a change applies from the next window and a running one keeps its end. Through the HTTP API with the in-memory room and a test clock.
const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  one: { provider: 'discord', id: '2', name: 'Eins', email: 'one@example.com', image: undefined },
  two: { provider: 'discord', id: '3', name: 'Zwei', email: 'two@example.com', image: undefined },
} as const

const T0 = '2090-10-30T10:00:00.000Z'
const CLIP_MS = 30_000

describe('the Veto time', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  let rig: Rig
  const notifier = memoryRoomNotifier()
  const clock = testClock(T0)

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db, { roomNotifier: notifier, clock })
    rig = { request, db: testDb.db, clock, notifier }
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    clock.set(T0)
    notifier.clear()
    await resetDatabase(testDb.db)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const ms = (offsetMs: number) => new Date(new Date(T0).getTime() + offsetMs)
  const iso = (offsetMs: number) => ms(offsetMs).toISOString()
  const send = sendVia(() => request)

  /**
   * A Running Session with two Parties of one Player (One in team 1, Two in team 2), one Veto each, and the Game pool: Halo with a 30 s clip, and Kart, Dart
   * and Uno without a video, Kart with a stored clip length of 120 s. `settings` go over that: the mode (Host pick by default) and the Veto time.
   */
  async function running(settings: Record<string, unknown> = {}) {
    return await startRunningEvent(rig, {
      host, players, seats: [['one', 1], ['two', 2]] as const, settings: { teamSize: 1, vetoAllowance: 1, ...settings }, quiet: 'room-and-feed',
      games: [
        { key: 'halo', pool: true, values: { name: 'Halo', youtubeId: 'aaaaaaaaaaa', clipStart: 0, clipLength: 30 } },
        { key: 'kart', pool: true, values: { name: 'Kart', clipLength: 120 } },
        { key: 'dart', pool: true, values: { name: 'Dart' } },
        { key: 'uno', pool: true, values: { name: 'Uno' } },
      ],
    })
  }

  type Ev = Awaited<ReturnType<typeof running>>

  const read = (ev: Ev, cookie = ev.host.cookie) => readEvent(rig, cookie, ev.slug)
  const patch = (ev: Ev, change: Record<string, unknown>) => send('PATCH', `/api/e/${ev.slug}/settings`, ev.host.cookie, { settings: change })
  const setWithVeto = (ev: Ev, gameId: string) => send('POST', `/api/e/${ev.slug}/rounds`, ev.host.cookie, { gameId, vetoAllowed: true })
  const cast = (ev: Ev, drawId: string, cookie: string) => send('POST', `/api/e/${ev.slug}/draws/${drawId}/veto`, cookie)
  const skip = (ev: Ev) => send('POST', `/api/e/${ev.slug}/clip/skip`, ev.host.cookie)
  const latestDraw = async (ev: Ev) => (await testDb.db.select({ draw: draws }).from(draws).innerJoin(rounds, eq(draws.roundId, rounds.id)).where(eq(rounds.eventId, ev.eventId)).orderBy(draws.committedAt)).at(-1)!.draw

  /** The Host sets the game with „Veto erlauben“; answers its Draw. */
  async function setsWithVeto(ev: Ev, gameId: string) {
    const response = await setWithVeto(ev, gameId)
    expect(response.status, await response.clone().text()).toBe(200)
    return await latestDraw(ev)
  }

  describe('the setting', () => {
    it('is 30 s for an Event that exists: its window ends 30 s after the Clip, as before', async () => {
      const ev = await running()
      await testDb.db.update(events).set({ vetoSeconds: null }).where(eq(events.id, ev.eventId))

      expect((await read(ev)).settings).toMatchObject({ selectionMode: 'admin_pick', vetoSeconds: 30 })
      expect(await setsWithVeto(ev, ev.games.halo.id)).toMatchObject({ vetoEndsAt: ms(CLIP_MS + 30_000), vetoSeconds: 30 })
    })

    it('is stored as the Host sets it, read by every Member, and refused off its range', async () => {
      const ev = await running({ vetoSeconds: 90 })

      expect((await testDb.db.select({ vetoSeconds: events.vetoSeconds }).from(events).where(eq(events.id, ev.eventId)))[0]).toEqual({ vetoSeconds: 90 })
      expect((await read(ev, ev.players.one.cookie)).settings).toMatchObject({ vetoSeconds: 90 })
      expect(await errorOf(await patch(ev, { vetoSeconds: 200 }))).toEqual({ status: 400, code: 'veto_time_range' })
      expect(await errorOf(await patch(ev, { vetoSeconds: 50 }))).toEqual({ status: 400, code: 'veto_time_range' })
    })

    it('is none under Pick & Ban, where a sent one is refused', async () => {
      const ev = await running({ selectionMode: 'pick_ban', vetoAllowance: null })

      expect((await read(ev)).settings).toMatchObject({ selectionMode: 'pick_ban', vetoSeconds: null })
      expect(await errorOf(await patch(ev, { vetoSeconds: 30 }))).toEqual({ status: 400, code: 'veto_time_without_vetoes' })
    })
  })

  describe('the window', () => {
    it('ends the Veto time after the Clip of a game the Host set, Host pick too', async () => {
      const ev = await running({ vetoSeconds: 90 })

      const draw = await setsWithVeto(ev, ev.games.halo.id)

      expect(draw).toMatchObject({ stopAt: ms(0), vetoEndsAt: ms(CLIP_MS + 90_000), vetoSeconds: 90 })
      expect((await read(ev, ev.players.two.cookie)).vetoes?.draw?.vetoEndsAt).toBe(iso(CLIP_MS + 90_000))
    })

    it('ends the Veto time after the Clip of a spin, and takes a Veto long after the old 30 s', async () => {
      const ev = await running({ selectionMode: 'lucky_wheel', vetoSeconds: 120 })
      const response = await send('POST', `/api/e/${ev.slug}/rounds/spin`, ev.host.cookie)
      expect(response.status).toBe(200)
      const draw = await latestDraw(ev)
      const clipStart = SPIN.stop + 1500
      const clipEnd = clipStart + (draw.gameId === ev.games.halo.id ? CLIP_MS : 0)
      expect(draw).toMatchObject({ stopAt: ms(SPIN.stop), vetoEndsAt: ms(clipEnd + 120_000), vetoSeconds: 120 })

      clock.set(iso(clipEnd + 100_000))
      expect((await cast(ev, draw.id, ev.players.one.cookie)).status).toBe(200)
      clock.set(iso(clipEnd + 120_000))
      expect((await read(ev, ev.players.two.cookie)).wheel?.vetoes.revealed).toEqual([{ team: 1 }])
    })

    it('is the whole window of a game without a video, whose card never outlasts it', async () => {
      const ev = await running({ vetoSeconds: 15 })

      const draw = await setsWithVeto(ev, ev.games.kart.id)

      expect(draw).toMatchObject({ vetoEndsAt: ms(15_000), vetoSeconds: 15 })
      expect((await read(ev, ev.players.one.cookie)).clip).toMatchObject({ startAt: iso(0), endsAt: iso(15_000), game: { id: ev.games.kart.id, youtubeId: null } })
    })

    it('lets the card of a game without a video show its stored length up to a longer Veto time', async () => {
      const ev = await running({ vetoSeconds: 90 })

      await setsWithVeto(ev, ev.games.kart.id)

      expect((await read(ev)).clip).toMatchObject({ endsAt: iso(90_000) })
      expect(await latestDraw(ev)).toMatchObject({ vetoEndsAt: ms(90_000) })
    })

    it('leaves the card of a game without a video at 30 s when no window opens (decision 9)', async () => {
      const ev = await running({ vetoSeconds: 90 })

      await hostSets(rig, ev, ev.games.kart.id)

      expect(await latestDraw(ev)).toMatchObject({ vetoEndsAt: null, vetoSeconds: null })
      expect((await read(ev)).clip).toMatchObject({ endsAt: iso(30_000) })
    })

    it('ends the Veto time after a skip of the Clip, when that is sooner', async () => {
      const ev = await running({ vetoSeconds: 45 })
      await setsWithVeto(ev, ev.games.halo.id)
      clock.set(iso(10_000))

      expect((await skip(ev)).status).toBe(200)

      expect(await latestDraw(ev)).toMatchObject({ vetoEndsAt: ms(55_000), clipSkippedAt: ms(10_000) })
    })
  })

  describe('a change', () => {
    it('during a Running Session applies from the next window', async () => {
      const ev = await running()
      const first = await setsWithVeto(ev, ev.games.halo.id)
      clock.set(iso(first.vetoEndsAt!.getTime() - new Date(T0).getTime()))
      await read(ev)

      expect((await patch(ev, { vetoSeconds: 60 })).status).toBe(200)
      expect((await read(ev, ev.players.one.cookie)).settings).toMatchObject({ vetoSeconds: 60 })

      const next = await setsWithVeto(ev, ev.games.dart.id)
      expect(next.vetoEndsAt!.getTime() - next.stopAt.getTime()).toBe(60_000)
      expect(next.vetoSeconds).toBe(60)
    })

    it('during an open window is accepted, and the window keeps its end and its own time for a skip', async () => {
      const ev = await running({ vetoSeconds: 90 })
      const draw = await setsWithVeto(ev, ev.games.halo.id)
      clock.set(iso(5_000))

      expect((await patch(ev, { vetoSeconds: 15 })).status).toBe(200)

      expect(await latestDraw(ev)).toMatchObject({ vetoEndsAt: ms(CLIP_MS + 90_000), vetoSeconds: 90 })
      expect((await read(ev, ev.players.one.cookie)).vetoes?.draw?.vetoEndsAt).toBe(iso(CLIP_MS + 90_000))
      clock.set(iso(10_000))
      expect((await skip(ev)).status).toBe(200)
      expect(await latestDraw(ev)).toMatchObject({ id: draw.id, vetoEndsAt: ms(100_000) })
      clock.set(iso(99_999))
      expect((await cast(ev, draw.id, ev.players.two.cookie)).status).toBe(200)
    })
  })

  describe('within the longer window', () => {
    it('takes a Bonus Veto', async () => {
      const ev = await running({ selectionMode: 'lucky_wheel', vetoAllowance: 0, vetoSeconds: 180 })
      await testDb.db.insert(bonusVetoes).values({ eventId: ev.eventId, team: 2, grantedBy: ev.host.id, grantedAt: ms(0) })
      const draw = await setsWithVeto(ev, ev.games.uno.id)
      expect(draw).toMatchObject({ vetoEndsAt: ms(180_000), vetoSeconds: 180 })

      clock.set(iso(170_000))
      expect((await cast(ev, draw.id, ev.players.two.cookie)).status).toBe(200)
      clock.set(iso(180_000))
      expect((await read(ev, ev.players.one.cookie)).wheel?.vetoes.revealed).toEqual([{ team: 2 }])
    })

    it('takes a Veto on a Loser\'s Pick, and the picking Party picks again', async () => {
      const ev = await running({ selectionMode: 'losers_pick', vetoSeconds: 120 })
      const played = await hostSets(rig, ev, ev.games.halo.id)
      await hostEntersResult(rig, ev, played, [{ team: 1, place: 1 }, { team: 2, place: 2 }])
      clock.set(iso(60_000))

      const response = await send('POST', `/api/e/${ev.slug}/picks`, ev.players.two.cookie, { gameId: ev.games.dart.id })
      expect(response.status, await response.clone().text()).toBe(200)
      const draw = await latestDraw(ev)
      expect(draw).toMatchObject({ kind: 'pick', team: 2, vetoEndsAt: ms(60_000 + 120_000), vetoSeconds: 120 })

      clock.set(iso(60_000 + 100_000))
      expect((await cast(ev, draw.id, ev.players.one.cookie)).status).toBe(200)
      clock.set(iso(60_000 + 120_000))
      const feed = await readFeed(rig, ev.players.two.cookie, ev.slug)
      expect(feed.filter(entry => entry.type === 'vetoes_revealed')).toMatchObject([{ at: iso(180_000), params: { drawId: draw.id, vetoes: [{ team: 1 }] } }])
    })
  })
})
