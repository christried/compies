import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { countdowns } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { readEvent, setUpEvent, startRunningEvent, type Rig } from './scenario'
import { stubAuthEnv } from './sign-in'

// The Countdown (#236, spec #218 § Countdown): the Host sets it in minutes and seconds (5 s to 99:59), starts, pauses, resumes
// and resets it, during a running Session only, through the HTTP API with a test clock and the in-memory room. Every Member reads
// the same Countdown in the Event read; ending the Session clears it. The rules themselves are unit-tested in countdown.test.ts.

const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const players = {
  one: { provider: 'discord', id: '2', name: 'Eins', email: 'one@example.com', image: undefined },
  two: { provider: 'discord', id: '3', name: 'Zwei', email: 'two@example.com', image: undefined },
} as const

const T0 = '2090-10-30T10:00:00.000Z'
const SECOND = 1000

describe('Countdown', () => {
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

  const send = sendVia(() => request)

  /** An Event with a Host and two Members. `running` starts its first Session (both Members seated in a team each). */
  async function event({ running = true }: { running?: boolean } = {}) {
    const make = running ? startRunningEvent : setUpEvent
    const ev = await make(rig, {
      host,
      players,
      seats: running ? [['one', 1], ['two', 2]] : [],
      confirmed: running ? 1 : 0,
    })
    return { slug: ev.slug, eventId: ev.eventId, hostCookie: ev.host.cookie, cookies: { one: ev.players.one.cookie, two: ev.players.two.cookie } }
  }

  type Event = Awaited<ReturnType<typeof event>>

  const setSeconds = (game: Event, seconds: unknown, cookie = game.hostCookie) => send('PUT', `/api/e/${game.slug}/countdown`, cookie, { seconds })
  const setTitled = (game: Event, seconds: number, title: unknown, cookie = game.hostCookie) => send('PUT', `/api/e/${game.slug}/countdown`, cookie, { seconds, title })
  const act = (game: Event, action: 'start' | 'pause' | 'reset', cookie = game.hostCookie) => send('POST', `/api/e/${game.slug}/countdown/${action}`, cookie)
  const readCountdown = async (game: Event, cookie = game.hostCookie) => (await readEvent(rig, cookie, game.slug)).countdown
  const countdownRow = async (game: Event) => (await testDb.db.select().from(countdowns).where(eq(countdowns.eventId, game.eventId)))[0]

  describe('setting it', () => {
    it('refuses a length below 5 seconds or above 99:59 with invalid_value, and stores nothing', async () => {
      const game = await event()

      expect(await errorOf(await setSeconds(game, 4))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await errorOf(await setSeconds(game, 6000))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await errorOf(await setSeconds(game, 'sixty'))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await countdownRow(game)).toBeUndefined()
    })

    it('accepts 5 seconds and 99:59 (5999 seconds) as ready, at their full duration', async () => {
      const game = await event()

      const short = await setSeconds(game, 5)
      expect(short.status).toBe(200)
      expect(await short.json()).toEqual({ durationMs: 5 * SECOND, remainingMs: 5 * SECOND, startedAt: null, lastStartedAt: null, title: null })

      const long = await setSeconds(game, 5999)
      expect(long.status).toBe(200)
      expect(await readCountdown(game)).toEqual({ durationMs: 5999 * SECOND, remainingMs: 5999 * SECOND, startedAt: null, lastStartedAt: null, title: null })
    })

    it('replaces a paused or ended Countdown, but not a running one', async () => {
      const game = await event()
      await setSeconds(game, 60)
      await act(game, 'start')
      expect(await errorOf(await setSeconds(game, 30))).toEqual({ status: 409, code: 'countdown_running' })

      await act(game, 'pause')
      expect((await setSeconds(game, 30)).status).toBe(200)
      // A `set` that replaces a paused Countdown leaves its last start where it was (#441): the stage block does not drop back.
      expect(await readCountdown(game)).toEqual({ durationMs: 30 * SECOND, remainingMs: 30 * SECOND, startedAt: null, lastStartedAt: new Date(T0).toISOString(), title: null })
    })
  })

  describe('its Countdown title (spec #1029 § Countdown title)', () => {
    it('stores the title with the set, and a Member reads it', async () => {
      const game = await event()

      const response = await setTitled(game, 60, 'Pause')

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ durationMs: 60 * SECOND, title: 'Pause' })
      expect(await readCountdown(game, game.cookies.one)).toMatchObject({ durationMs: 60 * SECOND, title: 'Pause' })
    })

    it('has none when the set sends none, and none for an empty title or whitespace only', async () => {
      const game = await event()

      await setSeconds(game, 60)
      expect(await readCountdown(game, game.cookies.one)).toMatchObject({ title: null })

      await setTitled(game, 60, '')
      expect(await readCountdown(game, game.cookies.one)).toMatchObject({ title: null })

      await setTitled(game, 60, '   \t ')
      expect(await readCountdown(game, game.cookies.one)).toMatchObject({ title: null })
      expect((await countdownRow(game))!.title).toBeNull()
    })

    it('stores it trimmed, with runs of whitespace collapsed', async () => {
      const game = await event()

      await setTitled(game, 60, '  Challenge:   Wer zuerst  ')

      expect(await readCountdown(game, game.cookies.one)).toMatchObject({ title: 'Challenge: Wer zuerst' })
    })

    it('takes 40 characters and refuses 41 with invalid_value, keeping the Countdown it had', async () => {
      const game = await event()
      const forty = 'Challenge: Wer zuerst 10 Kills hat gewin'

      expect((await setTitled(game, 60, forty)).status).toBe(200)
      expect(await readCountdown(game, game.cookies.one)).toMatchObject({ title: forty })

      expect(await errorOf(await setTitled(game, 30, `${forty}n`))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await readCountdown(game, game.cookies.one)).toMatchObject({ durationMs: 60 * SECOND, title: forty })
    })

    it('refuses a control character and a title that is no text with invalid_value', async () => {
      const game = await event()

      expect(await errorOf(await setTitled(game, 60, 'Pause\u0000'))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await errorOf(await setTitled(game, 60, 42))).toEqual({ status: 400, code: 'invalid_value' })
      expect(await countdownRow(game)).toBeUndefined()
    })

    it('keeps the title through start, pause and reset', async () => {
      const game = await event()
      await setTitled(game, 60, 'Pause')
      await act(game, 'start')
      clock.advance(10 * SECOND)
      expect(await (await act(game, 'pause')).json()).toMatchObject({ title: 'Pause' })

      const reset = await act(game, 'reset')

      expect(await reset.json()).toMatchObject({ remainingMs: 60 * SECOND, title: 'Pause' })
      expect(await readCountdown(game, game.cookies.one)).toMatchObject({ title: 'Pause' })
    })

    it('replaces the title with a new set, and a new set without one takes it away', async () => {
      const game = await event()
      await setTitled(game, 60, 'Pause')

      await setTitled(game, 90, 'Einkaufen')
      expect(await readCountdown(game, game.cookies.one)).toMatchObject({ durationMs: 90 * SECOND, title: 'Einkaufen' })

      await setSeconds(game, 30)
      expect(await readCountdown(game, game.cookies.one)).toMatchObject({ durationMs: 30 * SECOND, title: null })
    })
  })

  describe('the transitions', () => {
    it('starts from ready: the read shows it running from the server clock, with its full time', async () => {
      const game = await event()
      await setSeconds(game, 60)

      const response = await act(game, 'start')

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ durationMs: 60 * SECOND, remainingMs: 60 * SECOND, startedAt: new Date(T0).toISOString(), lastStartedAt: new Date(T0).toISOString(), title: null })
    })

    it('pauses with the time that is left at that moment, and resumes from it', async () => {
      const game = await event()
      await setSeconds(game, 60)
      await act(game, 'start')

      clock.advance(10 * SECOND)
      expect(await (await act(game, 'pause')).json()).toEqual({ durationMs: 60 * SECOND, remainingMs: 50 * SECOND, startedAt: null, lastStartedAt: new Date(T0).toISOString(), title: null })

      const resumed = await act(game, 'start')
      const resumedAt = new Date(new Date(T0).getTime() + 10 * SECOND).toISOString()
      expect(await resumed.json()).toEqual({ durationMs: 60 * SECOND, remainingMs: 50 * SECOND, startedAt: resumedAt, lastStartedAt: resumedAt, title: null })

      clock.advance(20 * SECOND)
      expect(await (await act(game, 'pause')).json()).toEqual({ durationMs: 60 * SECOND, remainingMs: 30 * SECOND, startedAt: null, lastStartedAt: resumedAt, title: null })
    })

    it('runs out: past its end the read shows it at zero, and start is refused as ended', async () => {
      const game = await event()
      await setSeconds(game, 30)
      await act(game, 'start')

      clock.advance(31 * SECOND)

      expect(await errorOf(await act(game, 'start'))).toEqual({ status: 409, code: 'countdown_ended' })
      const countdown = await readCountdown(game)
      expect(countdown).toMatchObject({ durationMs: 30 * SECOND, startedAt: new Date(T0).toISOString(), lastStartedAt: new Date(T0).toISOString(), title: null })
      expect(countdown!.remainingMs).toBe(30 * SECOND)
      expect(new Date(countdown!.startedAt!).getTime() + countdown!.remainingMs).toBe(new Date(T0).getTime() + 30 * SECOND)
    })

    it('resets to ready with the full duration, from paused or ended', async () => {
      const game = await event()
      await setSeconds(game, 60)
      await act(game, 'start')
      clock.advance(20 * SECOND)
      await act(game, 'pause')

      const response = await act(game, 'reset')

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ durationMs: 60 * SECOND, remainingMs: 60 * SECOND, startedAt: null, lastStartedAt: new Date(T0).toISOString(), title: null })
    })

    it('refuses pause while it does not run, and start while it runs', async () => {
      const game = await event()
      await setSeconds(game, 60)
      expect(await errorOf(await act(game, 'pause'))).toEqual({ status: 409, code: 'countdown_not_running' })

      await act(game, 'start')
      expect(await errorOf(await act(game, 'start'))).toEqual({ status: 409, code: 'countdown_running' })
      await act(game, 'pause')
      expect(await errorOf(await act(game, 'pause'))).toEqual({ status: 409, code: 'countdown_not_running' })
    })
  })

  describe('who and when', () => {
    it('lets only the Host change it: every endpoint answers a Member with 403 not_host', async () => {
      const game = await event()
      await setSeconds(game, 60)

      expect(await errorOf(await setSeconds(game, 30, game.cookies.one))).toEqual({ status: 403, code: 'not_host' })
      expect(await errorOf(await act(game, 'start', game.cookies.one))).toEqual({ status: 403, code: 'not_host' })
      expect(await errorOf(await act(game, 'pause', game.cookies.one))).toEqual({ status: 403, code: 'not_host' })
      expect(await errorOf(await act(game, 'reset', game.cookies.one))).toEqual({ status: 403, code: 'not_host' })
    })

    it('needs a running Session for every endpoint: no_running_session before any Session started', async () => {
      const game = await event({ running: false })

      expect(await errorOf(await setSeconds(game, 60))).toEqual({ status: 409, code: 'no_running_session' })
      expect(await errorOf(await act(game, 'start'))).toEqual({ status: 409, code: 'no_running_session' })
      expect(await errorOf(await act(game, 'pause'))).toEqual({ status: 409, code: 'no_running_session' })
      expect(await errorOf(await act(game, 'reset'))).toEqual({ status: 409, code: 'no_running_session' })
    })

    it('is cleared when the Session ends: the row is gone and the read shows none', async () => {
      const game = await event()
      await setSeconds(game, 60)
      await act(game, 'start')
      expect(await readCountdown(game)).not.toBeNull()

      expect((await send('POST', `/api/e/${game.slug}/sessions/end`, game.hostCookie)).status).toBe(200)

      expect(await countdownRow(game)).toBeUndefined()
      expect(await readCountdown(game)).toBeNull()
    })

    it('shows the same Countdown to every Member, the Host and a Member alike', async () => {
      const game = await event()
      await setSeconds(game, 60)
      await act(game, 'start')

      const asHost = await readCountdown(game)
      const asMember = await readCountdown(game, game.cookies.two)

      expect(asMember).toEqual(asHost)
      expect(asHost).toEqual({ durationMs: 60 * SECOND, remainingMs: 60 * SECOND, startedAt: new Date(T0).toISOString(), lastStartedAt: new Date(T0).toISOString(), title: null })
    })

    // The stage block of the Countdown rises at its latest start or resume (#441); a pause clears `startedAt`, so the moment needs its own column.
    it('keeps the last start through a pause, a reset and the zero, and takes a resume as the new one', async () => {
      const game = await event()
      await setSeconds(game, 60)
      expect(await countdownRow(game)).toMatchObject({ startedAt: null, lastStartedAt: null, title: null })

      await act(game, 'start')
      clock.advance(10 * SECOND)
      await act(game, 'pause')
      expect(await countdownRow(game)).toMatchObject({ startedAt: null, lastStartedAt: new Date(T0) })

      clock.advance(5 * SECOND)
      await act(game, 'start')
      const resumedAt = new Date(new Date(T0).getTime() + 15 * SECOND)
      expect(await countdownRow(game)).toMatchObject({ startedAt: resumedAt, lastStartedAt: resumedAt, title: null })

      clock.advance(60 * SECOND)
      expect(await readCountdown(game)).toMatchObject({ lastStartedAt: resumedAt.toISOString() })

      await act(game, 'reset')
      expect(await countdownRow(game)).toMatchObject({ startedAt: null, lastStartedAt: resumedAt, title: null })
    })

    it('shows none before a Countdown is set', async () => {
      const game = await event()
      expect(await readCountdown(game)).toBeNull()
    })

    it('publishes event.changed for every change to the Countdown, and no message of its own', async () => {
      const game = await event()

      await setSeconds(game, 60)
      await act(game, 'start')
      await act(game, 'pause')
      await act(game, 'reset')

      const types = notifier.messages(game.eventId).map(message => message.type)
      expect(types.filter(type => type === 'event.changed')).toHaveLength(4)
      expect(types).not.toContain('activity.added')
      expect(types).not.toContain('countdown.changed')
    })
  })
})
