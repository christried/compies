import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest'
import { events } from '../../server/db/schema'
import { testClock } from '../../server/utils/clock'
import { memoryImageStore } from '../../server/utils/image-store'
import { memoryRoomNotifier } from '../../server/utils/room-notifier'
import type { GamePrice, GameView } from '../../shared/game'
import { notesFromLines, type NotesDoc } from '../../shared/notes-doc'
import { createTestApp, mountedRoutes, type MountedRoute, type TestRequest } from './app'
import { TEST_SETTINGS } from './fixtures'
import { createTestDb, resetDatabase } from './harness'
import { hostCreatesEvent, playersJoin, readEventText, readFeedText, signInAs, startRunningSession, type Signed, type Rig } from './scenario'
import { setAllowlist, stubAuthEnv } from './sign-in'

// What the Hidden wheel's secrecy tests share (#148, split in #418): the app with its doubles, the cast, the four games and the
// Event they sit in, the readers and the trace helpers. `hiddenWheelWorld()` is called inside a `describe`; it registers the hooks
// and returns what the files use. The cookies, the signed-in Users and the database are assigned in hooks, so they are getters: a
// file that wants them as plain names copies them in a `beforeEach` of its own (it runs after the world's).

export const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
export const player = { provider: 'discord', id: '2', name: 'Gast', email: 'player@example.com', image: undefined } as const
export const stranger = { provider: 'discord', id: '4', name: 'Fremder', email: 'stranger@example.com', image: undefined } as const
export const second = { provider: 'twitch', id: '5', name: 'Zweite', email: 'second@example.com', image: undefined } as const

const ascii = (text: string) => Array.from(text, char => char.charCodeAt(0))
export function webp(payload: string): Uint8Array {
  const bytes = new Uint8Array(40)
  bytes.set([...ascii('RIFF'), 32, 0, 0, 0, ...ascii('WEBPVP8 '), ...ascii(payload)])
  return bytes
}

export const HIDDEN_WHEEL = { ...TEST_SETTINGS, selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 3 } as const
export const LOBBY = { ...HIDDEN_WHEEL, teamCount: 2, teamSize: 1 } as const
/** The same Event with no Veto allowance: no window opens, so a draw settles at its stop (the spin tests below are about the stop). */
export const NO_WINDOW = { ...LOBBY, vetoAllowance: 0 } as const

/** The Veto read (`wheel.vetoes`, #231) with the defaults a case does not pin: no own part, nothing revealed, the spin's window. A new read field gets its default here, once. */
export function vetoRead({ left, own = null, revealed = null, draw = expect.objectContaining({ kind: 'spin' }) }: { left: number[], own?: object | null, revealed?: object[] | null, draw?: unknown }) {
  return { left, own, revealed, draw }
}

export interface Secret { id: string, name: string, videoId: string, notes: string, notesDoc: NotesDoc, tag: string, imageUrl: string, imageKey: string, cents: number, price: GamePrice | null, storeUrl: string, playersMin: number, playersMax: number }

// The Price's amount is a trace (#338): distinct per game, it names the game whose Price a read carries.
export const priceTrace = (secret: Secret) => `"cents":${secret.cents}`
// The player count is a trace too (#444): two-digit and distinct per game, so `"playersMin":11` cannot match `"playersMin":110`. Every game has the one Suitability
// `teams` (a Suitability cannot name its game), so the Suitabilities are guarded by `expectNoGameFacts` instead.
export const playersTraces = (secret: Secret) => [`"playersMin":${secret.playersMin}`, `"playersMax":${secret.playersMax}`]
// The Store link is a trace as it is (#1043): an address of its own per game, which travels with the Price.
export const traces = (secret: Secret) => [secret.name, secret.id, secret.imageKey, secret.videoId, secret.notes, priceTrace(secret), secret.storeUrl, ...playersTraces(secret)]
// The Host's read holds every trace, the Tag too, in `hostGames` (#443); a Player's holds none of them, so the Tag is a player trace like the rest (#335).
export const playerTraces = (secret: Secret) => [...traces(secret), secret.tag]

/** A read that shows no game at all carries no game fact key either (#444): no player count and no Suitabilities, which have no trace of their own. */
export function expectNoGameFacts(...texts: string[]) {
  for (const raw of texts) for (const key of ['"playersMin"', '"playersMax"', '"suitabilities"']) expect(raw, `carries ${key}`).not.toContain(key)
}

export function expectNone(what: Record<string, string>, secrets: readonly Secret[], include: (secret: Secret) => string[] = playerTraces) {
  for (const [place, raw] of Object.entries(what)) {
    for (const secret of secrets) for (const trace of include(secret)) expect(raw, `${place} leaks ${trace}`).not.toContain(trace)
  }
}

// --- Every GET route (#418) -----------------------------------------------------------------------------------------------

/**
 * The files under server/api that answer every method and so are not swept, each with the reason. A new route without a method suffix
 * is neither swept nor named here: `getRoutes()` fails and says so, instead of leaving a read outside the secrecy check.
 */
export const NOT_SWEPT: Readonly<Record<string, string>> = {
  '[...].ts': 'the bare 404 of an unmatched /api path: it reads nothing',
  'auth/[...all].ts': 'Better Auth\'s own routes (sign-in, callbacks): no read of an Event or a game',
}

/** Every route that answers GET, from the files under server/api by Nitro's rule: a new read is in the sweep the day it lands. */
export function getRoutes(): MountedRoute[] {
  const swept: MountedRoute[] = []
  for (const route of mountedRoutes()) {
    if (route.method === 'get') swept.push(route)
    else if (route.method === null && !(route.file in NOT_SWEPT)) {
      throw new Error(`server/api/${route.file} answers every method, GET included: give it a method suffix or name it in NOT_SWEPT with the reason`)
    }
  }
  return swept
}

/** The query a route needs to answer at all; no other GET route needs one. */
const QUERIES: Readonly<Record<string, string>> = {
  '/api/e/:slug/activity': '?limit=100',
  '/api/e/:slug/share-image': '?format=wide',
}

// The viewers of the sweep: the keys of `EXPECTED_STATUS`.
export const PLAYER = 'the Player'
export const OUTSIDER = 'the non-Member'
export const HOST = 'the Host'
export const OTHER_PARTY = 'the other Party'

const answers = (player: number, nonMember: number, host: number, otherParty = player) => ({ [PLAYER]: player, [OUTSIDER]: nonMember, [HOST]: host, [OTHER_PARTY]: otherParty })

/**
 * The status each viewer gets from each GET route, before and after a draw's stop, with no Veto cast (#418). Each row was checked
 * against its handler, so a cell that a run answers differently is a finding, not a row to change.
 */
export const EXPECTED_STATUS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  // The Admin page's read (#682): only the Platform admin, none of the viewers is one, so the missing-route answer.
  '/api/admin': answers(404, 404, 404),
  // What one User's deletion would remove (#941): the Platform admin's alone, the missing-route answer to every viewer here (and to a made-up id first).
  '/api/admin/users/:id/deletion': answers(404, 404, 404),
  // The Archive lists the viewer's own finished Events (#882): empty for a non-Member, and the sweep's Event is not finished.
  '/api/archive': answers(200, 200, 200),
  // Home lists the viewer's own Events, empty for a non-Member.
  '/api/e': answers(200, 200, 200),
  // ADR 0006: a non-Member gets the missing-route answer.
  '/api/e/:slug': answers(200, 404, 200),
  '/api/e/:slug/activity': answers(200, 404, 200),
  '/api/e/:slug/messages': answers(200, 404, 200),
  '/api/e/:slug/ics': answers(200, 404, 200),
  // A Member of a running Event gets `wrong_phase` (`beforeFinish`) before the format is read; a non-Member 404 from `loadEvent`.
  '/api/e/:slug/share-image': answers(409, 404, 409),
  // The viewer's own running Game shares (#715): `requireLibraryViewer`, as the library's reads below.
  '/api/game-shares': answers(404, 404, 200),
  // A Game share's page (#1044): the sweep's world has none, so its made-up token answers the missing route to every viewer, as an ended share's does.
  '/api/game-shares/:token': answers(404, 404, 404),
  // `requireLibraryViewer`: only Hosts and the Admin, the others get the missing-route answer.
  '/api/games': answers(404, 404, 200),
  '/api/games/:id': answers(404, 404, 200),
  '/api/games/:id/events': answers(404, 404, 200),
  '/api/games/tags': answers(404, 404, 200),
  // Whether COMPIES has its key for christried-feedback (#1144): no viewer, and never a word of an Event.
  '/api/feedback': answers(200, 200, 200),
  // Reads `events`, no viewer.
  '/api/health': answers(200, 200, 200),
  // `canSeeImage`: the game's owner always (the Host owns every swept game); a Member only for a game a Round set or a draw stopped on (`seen`, below).
  '/api/images/:key': answers(404, 404, 200),
  // The signed-out Invite preview (name and Host only).
  '/api/invite/:invite': answers(200, 200, 200),
  // The viewer's own profile.
  '/api/me': answers(200, 200, 200),
  // Which services the viewer is connected with (#677), only their names: signed in, every viewer reads its own.
  '/api/me/accounts': answers(200, 200, 200),
  // The viewer's own two counts (#918), no name of an Event or a game: signed in, every viewer reads its own.
  '/api/me/hosted': answers(200, 200, 200),
}

/**
 * Every swept entry answers its row of `EXPECTED_STATUS`, so an unexpected status fails and not only a leaked body (#418). From the stop
 * on, `seen` is the drawn game's image key: the Player and the other Party (Members) get its picture, and nothing else of that route.
 */
export function expectStatuses(sweep: readonly SweptRoute[], { seen }: { seen?: string } = {}): void {
  for (const entry of sweep) {
    const row = EXPECTED_STATUS[entry.route]
    expect(row, `${entry.route} has no expected status: add a row to EXPECTED_STATUS`).toBeDefined()
    expect(row?.[entry.who], `${entry.route} has no expected status for ${entry.who}`).toBeDefined()
    const memberOfTheStop = entry.who === PLAYER || entry.who === OTHER_PARTY
    const seenPicture = seen !== undefined && entry.route === '/api/images/:key' && memberOfTheStop && entry.path.endsWith(seen)
    expect(entry.status, `${entry.label} as ${entry.who}`).toBe(seenPicture ? 200 : row![entry.who])
  }
}

export interface SweptRoute {
  /** `GET /api/games/:id (id=...)`: the route as Nitro names it, and the value when a param takes several. */
  label: string
  route: string
  path: string
  who: string
  status: number
  contentType: string | null
  /** The raw text; `null` for a picture (its status and content type are what is checked). */
  body: string | null
}

/**
 * Reads every GET route as each viewer. The params come from the Event under test: `slug` its slug, `invite` its Invite token,
 * `id` every game's id, `key` every game's image key; a route with several params takes the product. A param with no filler fails
 * the call, so a new `:x` is added here and not skipped.
 */
export async function sweepGets(request: TestRequest, { viewers, event, games }: {
  viewers: readonly { who: string, cookie?: string }[]
  event: { slug: string, inviteToken: string }
  games: readonly Secret[]
}): Promise<SweptRoute[]> {
  const valuesOf = (param: string): string[] => {
    if (param === 'slug') return [event.slug]
    if (param === 'invite') return [event.inviteToken]
    if (param === 'id') return games.map(game => game.id)
    if (param === 'key') return games.map(game => game.imageKey)
    if (param === 'token') return ['AbCdEfGhIjKlMnOp']
    throw new Error(`a new route parameter \`:${param}\`: add a filler to the sweep`)
  }
  const swept: SweptRoute[] = []
  for (const { route, params } of getRoutes()) {
    let combinations: Record<string, string>[] = [{}]
    for (const param of params) combinations = combinations.flatMap(partial => valuesOf(param).map(value => ({ ...partial, [param]: value })))
    for (const filled of combinations) {
      const many = params.filter(param => valuesOf(param).length > 1)
      const path = Object.entries(filled).reduce((made, [param, value]) => made.replace(`:${param}`, value), route) + (QUERIES[route] ?? '')
      const label = `GET ${route}${QUERIES[route] ?? ''}${many.length > 0 ? ` (${many.map(param => `${param}=${filled[param]}`).join(', ')})` : ''}`
      for (const { who, cookie } of viewers) {
        const response = await request(path, { headers: cookie ? { cookie } : {} })
        const contentType = response.headers.get('content-type')
        const picture = contentType?.startsWith('image/') ?? false
        const body = picture ? null : await response.text()
        swept.push({ label, route, path, who, status: response.status, contentType, body })
      }
    }
  }
  return swept
}

/** The sweep's bodies as `expectNone` takes them: the route and the viewer name the place a trace leaks to. */
export const bodiesOf = (sweep: readonly SweptRoute[], who?: string): Record<string, string> => Object.fromEntries(
  sweep.filter(entry => entry.body !== null && (who === undefined || entry.who === who)).map(entry => [`${entry.label} as ${entry.who}`, entry.body!]),
)

// --- The world ------------------------------------------------------------------------------------------------------------

/** Call inside a `describe`: registers `beforeAll`, `afterAll`, `beforeEach` and `afterEach`, and returns what the cases use. */
export function hiddenWheelWorld() {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let app: TestRequest
  const store = memoryImageStore()
  const notifier = memoryRoomNotifier()
  // The server's clock (#226): the real time until a spin test moves it past a stop instant.
  const clock = testClock(new Date())
  let hostSigned: Signed
  let playerSigned: Signed

  beforeAll(async () => {
    testDb = await createTestDb()
    app = createTestApp(testDb.db, { imageStore: store, roomNotifier: notifier, clock })
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    setAllowlist({ hosts: 'discord:1', admins: 'discord:9' })
    clock.set(new Date())
    await resetDatabase(testDb.db)
    store.clear()
    notifier.clear()
    hostSigned = await signInAs(rig(), host)
    playerSigned = await signInAs(rig(), player)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  // `app` exists only after `beforeAll`, and the files take `request` when their `describe` runs: the forwarder reads it when called.
  const request: TestRequest = (path, init) => app(path, init)
  // The rig is made when used: the hooks assign `testDb`.
  const rig = (): Rig => ({ request, db: testDb.db, clock, notifier })

  async function newGame(name: string, videoId: string, clipLength?: number): Promise<Secret> {
    // Every game carries notes (#224): a Player must not get them under a Hidden wheel.
    // The text is the trace the secrecy checks look for in the raw responses; the document is what is sent and what the Host reads back (#727).
    const notes = `Hausregel fuer ${name}`
    const notesDoc = notesFromLines([notes])!
    // Lower case, so the key and the label are one string; only the library and the Host's `hostGames` carry a Tag (#335, #443): no Player's read does.
    const tag = `tag-${name.split(' ')[0]!.toLowerCase()}`
    // Distinct cents per game (#338): the amount names its game in a read.
    const cents = 1000 + 111 * (name.charCodeAt(0) - 64)
    // Distinct player counts per game (#444), two-digit each; every game suits teams.
    const n = name.charCodeAt(0) - 64
    const playersMin = 10 + n
    const playersMax = 50 + n
    // A Store link per game (#1043), closed by a slash, so one game's address is no part of another's.
    const storeUrl = `https://shop.example/${name.toLowerCase().replaceAll(' ', '-')}/`
    const created = await request('/api/games', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': hostSigned.cookie },
      body: JSON.stringify({ name, youtubeUrl: `https://youtu.be/${videoId}`, ...(clipLength === undefined ? {} : { clipLength }), notes: notesDoc, tags: [tag], price: { cents, source: 'steam' }, storeUrl, playersMin, playersMax, suitabilities: ['teams'] }),
    })
    expect(created.status).toBe(200)
    const { id, price } = await created.json() as GameView
    const uploaded = await request(`/api/games/${id}/image`, {
      method: 'PUT',
      headers: { 'content-type': 'image/webp', 'cookie': hostSigned.cookie },
      body: webp(name) as BodyInit,
    })
    expect(uploaded.status).toBe(200)
    const view = await uploaded.json() as GameView
    expect(view.youtubeId).toBe(videoId)
    return { id, name, videoId, notes, notesDoc, tag, imageUrl: view.imageUrl!, imageKey: view.imageUrl!.slice('/api/images/'.length), cents, price, storeUrl, playersMin, playersMax }
  }

  /** A, B in the Game pool, C in the library only (#279: there is no Tiebreaker pool); the Player has joined. */
  async function setUp(settings: Record<string, unknown> = HIDDEN_WHEEL) {
    const a = await newGame('Alpha Arena', 'aaaaaaaaaaa')
    const b = await newGame('Beta Bowling', 'bbbbbbbbbbb')
    const c = await newGame('Gamma Garten', 'ccccccccccc')
    const created = await hostCreatesEvent(rig(), hostSigned, { sessions: 1, slots: ['2090-10-30T20:30'], settings, pool: [a.id, b.id] })
    await playersJoin(rig(), created, [playerSigned])
    return { slug: created.slug, secrets: [a, b, c], a }
  }

  const rawRead = (cookie: string, slug: string) => readEventText(rig(), cookie, slug)

  /**
   * A Running Session under a Hidden wheel: Alpha and Beta in the Game pool, Gamma and Epsilon only in the library. `more` are the
   * `extraGames` of the Game pool too. The Host's and the Player's sign-in and the set-up verbs are ./scenario's; the games are made
   * over HTTP with an image, so the builder stays here (#418).
   */
  async function runningEvent(settings: Record<string, unknown> = LOBBY, extraGames = 0, clipLength?: number) {
    // `clipLength` is every game's clip length in seconds (a game's default otherwise): a test that moves the Veto window's end sets it (#505).
    const [a, b, c, epsilon] = [await newGame('Alpha Arena', 'aaaaaaaaaaa', clipLength), await newGame('Beta Bowling', 'bbbbbbbbbbb', clipLength), await newGame('Gamma Garten', 'ccccccccccc', clipLength), await newGame('Epsilon Eck', 'eeeeeeeeeee', clipLength)]
    // More games for the Game pool, for a test that needs a wheel with many slices.
    const more = await Promise.all(Array.from({ length: extraGames }, (_, index) => newGame(`Zusatz ${index}`, `zzzzzzzzzz${index}`, clipLength)))
    const created = await hostCreatesEvent(rig(), hostSigned, { sessions: 1, slots: ['2090-10-30T20:30'], settings, pool: [a.id, b.id, ...more.map(game => game.id)] })
    const secondSigned = await signInAs(rig(), second)
    await playersJoin(rig(), created, [playerSigned, secondSigned])
    await startRunningSession(rig(), { slug: created.slug, host: hostSigned }, [playerSigned, secondSigned])
    notifier.clear()
    const [eventRow] = await testDb.db.select().from(events).where(eq(events.slug, created.slug))
    return { slug: created.slug, eventId: eventRow!.id, inviteToken: created.inviteToken, a, b, c, epsilon, more, secondCookie: secondSigned.cookie }
  }

  const imageStatus = async (secret: Secret) => (await request(secret.imageUrl, { headers: { cookie: playerSigned.cookie } })).status

  /** Everything the Player can read: the Event read, the feed and the room. */
  async function whatThePlayerGets(slug: string, eventId: string) {
    const feed = await readFeedText(rig(), playerSigned.cookie, slug, 'limit=100')
    return { event: await rawRead(playerSigned.cookie, slug), feed, room: JSON.stringify(notifier.messages(eventId)) }
  }

  return {
    get db() { return testDb.db },
    request,
    rig,
    store,
    notifier,
    clock,
    get hostCookie() { return hostSigned.cookie },
    get playerCookie() { return playerSigned.cookie },
    get hostSigned() { return hostSigned },
    get playerSigned() { return playerSigned },
    newGame,
    setUp,
    rawRead,
    traces,
    playerTraces,
    priceTrace,
    playersTraces,
    expectNone,
    expectNoGameFacts,
    runningEvent,
    imageStatus,
    whatThePlayerGets,
    HIDDEN_WHEEL,
    LOBBY,
    NO_WINDOW,
    vetoRead,
    host,
    player,
    stranger,
    second,
    sweepGets: (options: Parameters<typeof sweepGets>[1]) => sweepGets(request, options),
  }
}
