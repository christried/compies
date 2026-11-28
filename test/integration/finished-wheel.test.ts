import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { draws } from '../../server/db/schema'
import type { Db } from '../../server/utils/db'
import type { EventView } from '../../shared/event'
import { hiddenWheelWorld, type Secret } from './hidden-wheel-world'
import { clockToEnd, clockToStop, hostEntersResult, hostFinishes, hostSpins, playerVetoes, type Signed } from './scenario'

// The uncovered wheel of a finished Event (#1031, spec #1029 § The uncover after the Finish, stories 6 to 13): once the Host has uncovered the Hidden
// wheel, during the Session or after the Finish, every Member reads the games that were on it at the Finish with their real names (`wheelAtFinishOf`):
// played and vetoed games are off it, a game archived before the Finish too, a game archived after the Finish stays on it. Nothing is stored at the Finish, and no wheel without an uncover.

describe('The wheel of a finished Event (#1031)', () => {
  const world = hiddenWheelWorld()
  const { request, rawRead, runningEvent, NO_WINDOW, LOBBY, rig } = world
  let db: Db
  let hostSigned: Signed
  let hostCookie: string
  let playerCookie: string

  beforeEach(() => {
    db = world.db
    hostSigned = world.hostSigned
    hostCookie = world.hostCookie
    playerCookie = world.playerCookie
  })

  const read = async (cookie: string, slug: string) => JSON.parse(await rawRead(cookie, slug)) as EventView
  const uncover = (slug: string) => request(`/api/e/${slug}/uncover`, { method: 'POST', headers: { cookie: hostCookie } })
  const archive = (gameId: string) => request(`/api/games/${gameId}/archived`, { method: 'PUT', headers: { 'content-type': 'application/json', 'cookie': hostCookie }, body: JSON.stringify({ archived: true }) })
  const gameOf = async (drawId: string) => (await db.select({ gameId: draws.gameId }).from(draws).where(eq(draws.id, drawId)))[0]!.gameId
  const namesOf = (view: EventView) => view.finishedWheel?.slices.map(slice => slice.name)

  /**
   * Spins and enters a sole winner; a Party's Veto first takes the drawn game off the wheel and the Round is spun again when `veto` (an Event with a
   * Veto window, whose respin's window runs out before the Result). Answers the games drawn.
   */
  async function playOne(slug: string, { veto = false } = {}) {
    const first = await hostSpins(rig(), { slug, host: hostSigned })
    await clockToStop(rig(), first.drawId)
    const drawn = [await gameOf(first.drawId)]
    let roundId = first.roundId
    if (veto) {
      await playerVetoes(rig(), { slug }, first.drawId, world.playerSigned)
      await clockToEnd(rig(), first.drawId)
      const respin = await hostSpins(rig(), { slug, host: hostSigned })
      await clockToStop(rig(), respin.drawId)
      await clockToEnd(rig(), respin.drawId)
      drawn.push(await gameOf(respin.drawId))
      roundId = respin.roundId
    }
    await hostEntersResult(rig(), { slug, host: hostSigned }, roundId, [{ team: 1, place: 1 }, { team: 2, place: 2 }])
    return drawn
  }

  const finish = (slug: string) => hostFinishes(rig(), { slug, host: hostSigned }, { outcome: 'winner', winners: [1] })
  const by = (pool: readonly Secret[], ids: readonly string[]) => pool.filter(game => !ids.includes(game.id)).map(game => game.name)

  it('gives every Member the games left at the Finish, by their real names, once the Host uncovers after the Finish', async () => {
    const { slug, a, b, more, secondCookie } = await runningEvent({ ...NO_WINDOW, gameCount: 1 }, 3)
    const pool = [a, b, ...more]
    const drawn = await playOne(slug)
    await finish(slug)
    expect((await read(playerCookie, slug)).finishedWheel).toBeNull()

    expect((await uncover(slug)).status).toBe(200)

    for (const cookie of [hostCookie, playerCookie, secondCookie]) {
      const view = await read(cookie, slug)
      // In the order of the pool (the names' order): the slices of the wheel as it was.
      expect(namesOf(view)).toEqual(by(pool, drawn))
      expect(view.finishedWheel!.drawn).toBe(1)
    }
  })

  it('keeps vetoed and played games off the wheel', async () => {
    const { slug, a, b, more } = await runningEvent({ ...LOBBY, gameCount: 1 }, 3)
    const pool = [a, b, ...more]
    const drawn = await playOne(slug, { veto: true })
    expect(drawn).toHaveLength(2)
    await finish(slug)
    expect((await uncover(slug)).status).toBe(200)

    const view = await read(playerCookie, slug)
    expect(namesOf(view)).toEqual(by(pool, drawn))
    expect(view.finishedWheel!.drawn).toBe(2)
  })

  it('keeps a game the Host archived after the Finish on the wheel', async () => {
    const { slug, a, b, more } = await runningEvent({ ...NO_WINDOW, gameCount: 1 }, 2)
    const pool = [a, b, ...more]
    const drawn = await playOne(slug)
    await finish(slug)
    const archived = pool.find(game => !drawn.includes(game.id))!
    expect((await archive(archived.id)).status).toBe(200)
    expect((await uncover(slug)).status).toBe(200)

    expect(namesOf(await read(playerCookie, slug))).toContain(archived.name)
  })

  it('keeps a game the Host archived before the Finish off the wheel', async () => {
    const { slug, a, b, more } = await runningEvent({ ...NO_WINDOW, gameCount: 1 }, 2)
    const pool = [a, b, ...more]
    const drawn = await playOne(slug)
    const archived = pool.find(game => !drawn.includes(game.id))!
    expect((await archive(archived.id)).status).toBe(200)
    world.clock.advance(1000)
    await finish(slug)
    expect((await uncover(slug)).status).toBe(200)

    const view = await read(playerCookie, slug)
    expect(namesOf(view)).toEqual(by(pool, [...drawn, archived.id]))
    expect(view.finishedWheel!.drawn).toBe(1)
  })

  it('counts a game drawn and played, then archived before the Finish, as drawn', async () => {
    const { slug, a, b, more } = await runningEvent({ ...NO_WINDOW, gameCount: 1 }, 2)
    const pool = [a, b, ...more]
    const drawn = await playOne(slug)
    expect((await archive(drawn[0]!)).status).toBe(200)
    world.clock.advance(1000)
    await finish(slug)
    expect((await uncover(slug)).status).toBe(200)

    const view = await read(playerCookie, slug)
    expect(namesOf(view)).toEqual(by(pool, drawn))
    expect(view.finishedWheel!.drawn).toBe(1)
  })

  it('keeps a wheel the Host uncovered during the Session on the finished page', async () => {
    const { slug, a, b, more } = await runningEvent({ ...NO_WINDOW, gameCount: 1 }, 2)
    const drawn = await playOne(slug)
    expect((await uncover(slug)).status).toBe(200)
    await finish(slug)

    expect(namesOf(await read(playerCookie, slug))).toEqual(by([a, b, ...more], drawn))
  })

  it('gives the wheel before the Award ceremony too: the page holds it back, as it holds the Standings', async () => {
    const { slug } = await runningEvent({ ...NO_WINDOW, gameCount: 1 }, 1)
    await playOne(slug)
    await finish(slug)
    expect((await uncover(slug)).status).toBe(200)

    const view = await read(playerCookie, slug)
    expect(view.ceremonyShown).toBe(false)
    expect(view.finishedWheel).not.toBeNull()
    expect(view.standings).not.toBeNull()
  })

  it('gives no wheel to a finished Event the Host never uncovered, nor to one with a visible wheel', async () => {
    const hidden = await runningEvent({ ...NO_WINDOW, gameCount: 1 }, 1)
    await playOne(hidden.slug)
    await finish(hidden.slug)
    expect((await read(playerCookie, hidden.slug)).finishedWheel).toBeNull()
    expect((await read(hostCookie, hidden.slug)).finishedWheel).toBeNull()

    const visible = await runningEvent({ ...NO_WINDOW, hiddenWheel: false, gameCount: 1 }, 1)
    await playOne(visible.slug)
    await finish(visible.slug)
    expect((await read(playerCookie, visible.slug)).finishedWheel).toBeNull()
  })

  it('gives no finished wheel while the Event runs, uncovered or not', async () => {
    const { slug } = await runningEvent({ ...NO_WINDOW, gameCount: 1 }, 1)
    await playOne(slug)
    expect((await uncover(slug)).status).toBe(200)

    expect((await read(playerCookie, slug)).finishedWheel).toBeNull()
  })
})
