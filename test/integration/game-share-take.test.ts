import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { games, users } from '../../server/db/schema'
import { memoryImageStore } from '../../server/utils/image-store'
import type { GameList, GameView } from '../../shared/game'
import type { GameShareSummary, GameShareView } from '../../shared/game-share'
import { notesFromLines } from '../../shared/notes-doc'
import { createTestApp, errorOf, sendVia, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { setAllowlist, signIn, stubAuthEnv } from './sign-in'

// Taking from a Game share (#1044, spec #1042 stories 26 to 34): the page's read through the share's token, the add of copies into the receiver's own
// library, and the pictures of the offered games, served to a Host who holds the token while the share runs.

const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const
const member = { provider: 'discord', id: '2', name: 'Gast', email: 'member@example.com', image: undefined } as const
const receiver = { provider: 'discord', id: '3', name: 'Zweiter', email: 'host2@example.com', image: undefined } as const
const third = { provider: 'discord', id: '4', name: 'Dritte', email: 'host3@example.com', image: undefined } as const
const UNKNOWN_TOKEN = 'AbCdEfGhIjKlMnOp'

const ascii = (text: string) => Array.from(text, char => char.charCodeAt(0))
/** The smallest thing the server accepts as a WebP: it only checks the marks. */
function webp(payload = 'first', length = 40): Uint8Array {
  const bytes = new Uint8Array(length)
  bytes.set([...ascii('RIFF'), length - 8, 0, 0, 0, ...ascii('WEBPVP8 '), ...ascii(payload)])
  return bytes
}

const FULL = {
  youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
  clipStart: 42,
  clipLength: 25,
  playersMin: 2,
  playersMax: 8,
  suitabilities: ['teams', 'ffa'],
  notes: notesFromLines(['Geheime Hausregel']),
  tags: ['Kartrennen'],
  price: { cents: 5999, source: 'steam' },
  storeUrl: 'https://store.example.com/mario',
}

describe('taking from a Game share (#1044)', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  const store = memoryImageStore()
  const send = sendVia(() => request)

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db, { imageStore: store })
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    setAllowlist({ hosts: 'discord:1,discord:3,discord:4' })
    await resetDatabase(testDb.db)
    store.clear()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const cookieOf = async (profile: Parameters<typeof signIn>[1]) => (await signIn(testDb.db, profile)).cookie

  async function game(cookie: string, name: string, extra: Record<string, unknown> = {}): Promise<GameView> {
    const response = await send('POST', '/api/games', cookie, { name, ...extra })
    expect(response.status).toBe(200)
    return await response.json() as GameView
  }

  async function picture(cookie: string, id: string, payload = 'first'): Promise<string> {
    const response = await request(`/api/games/${id}/image`, { method: 'PUT', headers: { 'content-type': 'image/webp', cookie }, body: webp(payload) as BodyInit })
    expect(response.status).toBe(200)
    return (await response.json() as GameView).imageUrl!.slice('/api/images/'.length)
  }

  async function archive(cookie: string, id: string, archived = true) {
    expect((await send('PUT', `/api/games/${id}/archived`, cookie, { archived })).status).toBe(200)
  }

  async function share(cookie: string, gameIds: string[]): Promise<GameShareSummary> {
    const response = await send('POST', '/api/game-shares', cookie, { gameIds })
    expect(response.status).toBe(200)
    return await response.json() as GameShareSummary
  }

  async function read(cookie: string | undefined, token: string): Promise<GameShareView> {
    const response = await send('GET', `/api/game-shares/${token}`, cookie)
    expect(response.status).toBe(200)
    return await response.json() as GameShareView
  }

  const add = (cookie: string | undefined, token: string, gameIds: string[]) => send('POST', `/api/game-shares/${token}/add`, cookie, { gameIds })

  async function libraryOf(cookie: string): Promise<GameView[]> {
    const response = await send('GET', '/api/games', cookie)
    expect(response.status).toBe(200)
    return (await response.json() as GameList).games
  }

  const gameCount = async () => (await testDb.db.select().from(games)).length

  describe('the read', () => {
    it('shows the owner\'s Display name and Profile picture and the offered games as a Member sees them, by name', async () => {
      const owner = await cookieOf(host)
      await testDb.db.update(users).set({ image: 'https://cdn.example.com/hostess.png' }).where(eq(users.name, 'Hostess'))
      const b = await game(owner, 'Tetris')
      const a = await game(owner, 'Mario Kart', FULL)
      const made = await share(owner, [a.id, b.id])

      const view = await read(await cookieOf(receiver), made.token)

      expect(view.owner).toEqual({ name: 'Hostess', image: 'https://cdn.example.com/hostess.png' })
      expect(view.games!.map(each => each.name)).toEqual(['Mario Kart', 'Tetris'])
      expect(view.games![0]).toMatchObject({
        id: a.id,
        youtubeId: 'dQw4w9WgXcQ',
        playersMin: 2,
        playersMax: 8,
        suitabilities: ['teams', 'ffa'],
        price: { cents: 5999, source: 'steam' },
        storeUrl: 'https://store.example.com/mario',
      })
    })

    it('carries no Game notes and no Tags, not even their words', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart', FULL)
      const made = await share(owner, [a.id])

      const response = await send('GET', `/api/game-shares/${made.token}`, await cookieOf(receiver))
      const body = await response.text()

      expect(body).not.toContain('"notes"')
      expect(body).not.toContain('"tags"')
      expect(body).not.toContain('Geheime Hausregel')
      expect(body).not.toContain('Kartrennen')
      expect(body).not.toContain('"archived"')
    })

    it('leaves out an Archived game, and shows it again once restored', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const b = await game(owner, 'Tetris')
      const made = await share(owner, [a.id, b.id])
      const other = await cookieOf(receiver)

      await archive(owner, a.id)
      expect((await read(other, made.token)).games!.map(each => each.id)).toEqual([b.id])

      await archive(owner, a.id, false)
      expect((await read(other, made.token)).games!.map(each => each.id)).toEqual([a.id, b.id])
    })

    it('offers no game while all its games are Archived, and still runs', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const made = await share(owner, [a.id])
      await archive(owner, a.id)

      expect(await read(await cookieOf(receiver), made.token)).toMatchObject({ kind: 'receiver', owner: { name: 'Hostess' }, games: [] })
    })

    it('gives a User without the Host permission neither the games nor the owner\'s name and picture', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart', FULL)
      const key = await picture(owner, a.id)
      const made = await share(owner, [a.id])

      const response = await send('GET', `/api/game-shares/${made.token}`, await cookieOf(member))
      const body = await response.text()

      expect(response.status).toBe(200)
      expect(JSON.parse(body)).toEqual({ kind: 'no_host', owner: null, games: null })
      for (const trace of ['Hostess', 'avatars', 'Mario Kart', a.id, key]) expect(body).not.toContain(trace)
    })

    it('asks a visitor who is not signed in to sign in, and tells nothing', async () => {
      const owner = await cookieOf(host)
      const made = await share(owner, [(await game(owner, 'Mario Kart')).id])

      expect((await send('GET', `/api/game-shares/${made.token}`, undefined)).status).toBe(401)
    })

    it('answers an ended, an unknown and a malformed token alike, as a missing route', async () => {
      const owner = await cookieOf(host)
      const made = await share(owner, [(await game(owner, 'Mario Kart')).id])
      expect((await send('DELETE', `/api/game-shares/${made.token}`, owner)).status).toBe(204)
      const other = await cookieOf(receiver)

      const ended = await send('GET', `/api/game-shares/${made.token}`, other)
      const unknown = await send('GET', `/api/game-shares/${UNKNOWN_TOKEN}`, other)
      const malformed = await send('GET', '/api/game-shares/kurz', other)

      expect(ended.status).toBe(404)
      expect(await ended.text()).toEqual(await unknown.text())
      expect(malformed.status).toBe(404)
    })

    // #1045: the owner opens their own link and sees what the receiver will, marked as their own; another Host's read is not.
    it('marks the owner\'s own link as theirs, with the games the receiver sees, and nobody else\'s', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart', FULL)
      const made = await share(owner, [a.id])

      const own = await read(owner, made.token)
      const other = await read(await cookieOf(receiver), made.token)

      expect(own).toMatchObject({ kind: 'owner', owner: { name: 'Hostess' } })
      expect(other).toMatchObject({ kind: 'receiver', owner: { name: 'Hostess' } })
      expect(own.games).toEqual(other.games)
    })

    it('answers as an ended share while the owner has no Host permission, and works again when it returns', async () => {
      const owner = await cookieOf(host)
      const made = await share(owner, [(await game(owner, 'Mario Kart')).id])
      const other = await cookieOf(receiver)
      const unknown = await send('GET', `/api/game-shares/${UNKNOWN_TOKEN}`, other)

      await testDb.db.update(users).set({ canHost: false }).where(eq(users.name, 'Hostess'))
      const hidden = await send('GET', `/api/game-shares/${made.token}`, other)
      expect(hidden.status).toBe(404)
      expect(await hidden.text()).toEqual(await unknown.text())

      await testDb.db.update(users).set({ canHost: true }).where(eq(users.name, 'Hostess'))
      expect((await read(other, made.token)).games!.map(each => each.name)).toEqual(['Mario Kart'])
    })
  })

  describe('adding', () => {
    it('puts the copies into the receiver\'s library with what they carry, the Price\'s day included, and leaves the originals unchanged', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart', FULL)
      const key = await picture(owner, a.id)
      const b = await game(owner, 'Tetris')
      const made = await share(owner, [a.id, b.id])
      const other = await cookieOf(receiver)
      const before = await libraryOf(owner)

      const response = await add(other, made.token, [a.id, b.id])

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ added: 2 })
      const copies = await libraryOf(other)
      expect(copies.map(each => each.name)).toEqual(['Mario Kart', 'Tetris'])
      const [copy] = copies
      expect(copy!.id).not.toBe(a.id)
      expect(copy).toMatchObject({
        imageUrl: `/api/images/${key}`,
        youtubeId: 'dQw4w9WgXcQ',
        clipStart: 42,
        clipLength: 25,
        playersMin: 2,
        playersMax: 8,
        suitabilities: ['teams', 'ffa'],
        price: { cents: 5999, source: 'steam', checkedAt: a.price!.checkedAt },
        storeUrl: 'https://store.example.com/mario',
        notes: null,
        tags: [],
        archived: false,
      })
      // Tetris has no Price, so its copy gets the automatic Free-to-play Tag, as every save gives it.
      expect(copies[1]!.tags.map(tag => tag.key)).toEqual(['free-to-play'])
      expect(await libraryOf(owner)).toEqual(before)
    })

    it('keeps the copy and its original apart: a later change of either does not reach the other', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart', FULL)
      const made = await share(owner, [a.id])
      const other = await cookieOf(receiver)
      expect((await add(other, made.token, [a.id])).status).toBe(200)
      const [copy] = await libraryOf(other)

      expect((await send('PATCH', `/api/games/${a.id}`, owner, { ...FULL, name: 'Mario Kart 8' })).status).toBe(200)
      expect((await send('PATCH', `/api/games/${copy!.id}`, other, { name: 'Mein Kart', playersMax: 4 })).status).toBe(200)

      expect((await libraryOf(other)).map(each => [each.name, each.playersMax])).toEqual([['Mein Kart', 4]])
      expect((await libraryOf(owner)).map(each => [each.name, each.playersMax])).toEqual([['Mario Kart 8', 8]])
    })

    it('takes only the ticked games', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const b = await game(owner, 'Tetris')
      const made = await share(owner, [a.id, b.id])
      const other = await cookieOf(receiver)

      expect((await add(other, made.token, [b.id])).status).toBe(200)

      expect((await libraryOf(other)).map(each => each.name)).toEqual(['Tetris'])
    })

    it('gives two games of one name when the same share is added twice', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const made = await share(owner, [a.id])
      const other = await cookieOf(receiver)

      expect((await add(other, made.token, [a.id])).status).toBe(200)
      expect((await add(other, made.token, [a.id])).status).toBe(200)

      const copies = await libraryOf(other)
      expect(copies.map(each => each.name)).toEqual(['Mario Kart', 'Mario Kart'])
      expect(copies[0]!.id).not.toBe(copies[1]!.id)
    })

    it('refuses a game outside the share and an Archived one, and adds nothing', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const outside = await game(owner, 'Nicht geteilt')
      const archived = await game(owner, 'Alt')
      const made = await share(owner, [a.id, archived.id])
      await archive(owner, archived.id)
      const other = await cookieOf(receiver)
      const count = await gameCount()

      for (const gone of [outside.id, archived.id]) {
        const response = await add(other, made.token, [a.id, gone])
        expect(await errorOf(response), gone).toEqual({ status: 409, code: 'share_games_gone' })
      }
      expect(await gameCount()).toBe(count)
    })

    it('refuses an ended share and adds nothing', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const made = await share(owner, [a.id])
      expect((await send('DELETE', `/api/game-shares/${made.token}`, owner)).status).toBe(204)
      const count = await gameCount()

      const response = await add(await cookieOf(receiver), made.token, [a.id])

      expect(response.status).toBe(404)
      expect(await gameCount()).toBe(count)
    })

    it('refuses the owner on their own share and adds nothing (#1045)', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const made = await share(owner, [a.id])
      const count = await gameCount()

      expect(await errorOf(await add(owner, made.token, [a.id]))).toEqual({ status: 403, code: 'own_game_share' })
      expect(await gameCount()).toBe(count)
    })

    it('refuses while the owner has no Host permission, as an ended share, and adds again when it returns (#1045)', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const made = await share(owner, [a.id])
      const other = await cookieOf(receiver)

      await testDb.db.update(users).set({ canHost: false }).where(eq(users.name, 'Hostess'))
      expect((await add(other, made.token, [a.id])).status).toBe(404)
      expect(await libraryOf(other)).toEqual([])

      await testDb.db.update(users).set({ canHost: true }).where(eq(users.name, 'Hostess'))
      expect((await add(other, made.token, [a.id])).status).toBe(200)
    })

    it('refuses a request that is no list of game ids', async () => {
      const owner = await cookieOf(host)
      const made = await share(owner, [(await game(owner, 'Mario Kart')).id])

      const response = await send('POST', `/api/game-shares/${made.token}/add`, await cookieOf(receiver), { gameIds: [] })

      expect(await errorOf(response)).toEqual({ status: 400, code: 'invalid_share_games' })
    })

    it('refuses a User without the Host permission and a visitor who is not signed in, as a missing route', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const made = await share(owner, [a.id])
      const count = await gameCount()

      expect((await add(await cookieOf(member), made.token, [a.id])).status).toBe(404)
      expect((await add(undefined, made.token, [a.id])).status).toBe(404)
      expect(await gameCount()).toBe(count)
    })

    it('leaves the receiver\'s copies and their pictures when the owner deletes their account', async () => {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart', FULL)
      const key = await picture(owner, a.id)
      const made = await share(owner, [a.id])
      const other = await cookieOf(receiver)
      expect((await add(other, made.token, [a.id])).status).toBe(200)
      const before = await libraryOf(other)

      expect((await send('DELETE', '/api/me', owner)).status).toBe(200)

      expect(await libraryOf(other)).toEqual(before)
      expect(store.keys()).toContain(key)
      expect((await send('GET', `/api/images/${key}`, other)).status).toBe(200)
      expect(await testDb.db.select().from(games).where(eq(games.imageKey, key))).toHaveLength(1)
    })
  })

  describe('the pictures', () => {
    async function world() {
      const owner = await cookieOf(host)
      const a = await game(owner, 'Mario Kart')
      const key = await picture(owner, a.id)
      const made = await share(owner, [a.id])
      return { owner, a, key, made }
    }

    it('are served through the read\'s address to a Host who holds the token', async () => {
      const { made, key } = await world()
      const other = await cookieOf(receiver)
      const view = await read(other, made.token)

      expect(view.games![0]!.imageUrl).toBe(`/api/images/${key}?share=${made.token}`)
      expect((await send('GET', view.games![0]!.imageUrl!, other)).status).toBe(200)
    })

    it('are refused to the same Host without the token, as before', async () => {
      const { key } = await world()

      expect((await send('GET', `/api/images/${key}`, await cookieOf(receiver))).status).toBe(404)
    })

    it('are refused to a User without the Host permission and to a visitor who is not signed in', async () => {
      const { key, made } = await world()

      expect((await send('GET', `/api/images/${key}?share=${made.token}`, await cookieOf(member))).status).toBe(404)
      expect((await send('GET', `/api/images/${key}?share=${made.token}`, undefined)).status).toBe(404)
    })

    it('are refused once the share has ended, and for an unknown token', async () => {
      const { key, made, owner } = await world()
      const other = await cookieOf(receiver)
      expect((await send('DELETE', `/api/game-shares/${made.token}`, owner)).status).toBe(204)

      expect((await send('GET', `/api/images/${key}?share=${made.token}`, other)).status).toBe(404)
      expect((await send('GET', `/api/images/${key}?share=${UNKNOWN_TOKEN}`, other)).status).toBe(404)
    })

    it('are refused while the owner has no Host permission, and served again when it returns', async () => {
      const { key, made } = await world()
      const other = await cookieOf(receiver)
      const url = `/api/images/${key}?share=${made.token}`

      await testDb.db.update(users).set({ canHost: false }).where(eq(users.name, 'Hostess'))
      expect((await send('GET', url, other)).status).toBe(404)

      await testDb.db.update(users).set({ canHost: true }).where(eq(users.name, 'Hostess'))
      expect((await send('GET', url, other)).status).toBe(200)
    })

    it('are refused for an Archived game of the share', async () => {
      const { key, made, owner, a } = await world()
      await archive(owner, a.id)

      expect((await send('GET', `/api/images/${key}?share=${made.token}`, await cookieOf(receiver))).status).toBe(404)
    })

    it('are refused for a picture of the owner\'s that is not in the share, and for another share\'s picture', async () => {
      const { owner, made } = await world()
      const outside = await game(owner, 'Nicht geteilt')
      const outsideKey = await picture(owner, outside.id, 'second')
      const thirdHost = await cookieOf(third)
      const foreign = await game(thirdHost, 'Fremd')
      const foreignKey = await picture(thirdHost, foreign.id, 'third')
      await share(thirdHost, [foreign.id])
      const other = await cookieOf(receiver)

      expect((await send('GET', `/api/images/${outsideKey}?share=${made.token}`, other)).status).toBe(404)
      expect((await send('GET', `/api/images/${foreignKey}?share=${made.token}`, other)).status).toBe(404)
    })
  })
})
