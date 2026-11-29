import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameView } from '../../shared/game'
import { createTestApp, errorOf, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { setAllowlist, signIn, stubAuthEnv } from './sign-in'

// The Store link at the game's save (#1025): set, changed, cleared, with and without a Price; a refused address changes nothing.

const host = { provider: 'discord', id: '1', name: 'Hostess', email: 'host@example.com', image: undefined } as const

const HADES = 'https://store.steampowered.com/app/1145360/Hades/'
const PUBLISHER = 'https://www.supergiantgames.com/games/hades/'
const steam = { cents: 2499, source: 'steam' }

describe('the Store link at the game\'s save (#1025)', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest
  let cookie: string

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db)
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    setAllowlist({ hosts: 'discord:1' })
    await resetDatabase(testDb.db)
    cookie = (await signIn(testDb.db, host)).cookie
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  function send(method: 'POST' | 'PATCH', path: string, body: unknown) {
    return request(path, { method, headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })
  }

  async function created(body: unknown) {
    const response = await send('POST', '/api/games', body)
    expect(response.status).toBe(200)
    return await response.json() as GameView
  }

  async function edited(id: string, body: unknown) {
    const response = await send('PATCH', `/api/games/${id}`, body)
    expect(response.status).toBe(200)
    return await response.json() as GameView
  }

  async function read(id: string) {
    const response = await request(`/api/games/${id}`, { headers: { cookie } })
    expect(response.status).toBe(200)
    return await response.json() as GameView
  }

  it('creates a game without a Store link as one with none', async () => {
    const game = await created({ name: 'Hades' })
    expect(game.storeUrl).toBeNull()
  })

  it('sets a Store link without a Price, as the URL parser writes it', async () => {
    const { id } = await created({ name: 'Hades', storeUrl: 'HTTPS://Store.SteamPowered.com/app/1145360/Hades/' })
    expect(await read(id)).toMatchObject({ storeUrl: HADES, price: null })
  })

  it('sets a Store link with a Price and with Free-to-play', async () => {
    const paid = await created({ name: 'Hades', price: steam, storeUrl: HADES })
    expect(await read(paid.id)).toMatchObject({ storeUrl: HADES, price: { cents: 2499, source: 'steam' } })
    const free = await created({ name: 'Fortnite', price: { cents: null, source: 'free_to_play' }, storeUrl: 'https://www.fortnite.com/' })
    expect(await read(free.id)).toMatchObject({ storeUrl: 'https://www.fortnite.com/', price: { cents: null, source: 'free_to_play' } })
  })

  it('changes the Store link and leaves the Price', async () => {
    const { id } = await created({ name: 'Hades', price: steam, storeUrl: HADES })
    await edited(id, { name: 'Hades', price: steam, storeUrl: PUBLISHER })
    expect(await read(id)).toMatchObject({ storeUrl: PUBLISHER, price: { cents: 2499, source: 'steam' } })
  })

  it('clears the Store link with an empty field and with null', async () => {
    const one = await created({ name: 'Hades', storeUrl: HADES })
    await edited(one.id, { name: 'Hades', storeUrl: '' })
    expect((await read(one.id)).storeUrl).toBeNull()
    const two = await created({ name: 'Celeste', storeUrl: HADES })
    await edited(two.id, { name: 'Celeste', storeUrl: null })
    expect((await read(two.id)).storeUrl).toBeNull()
  })

  it('keeps the Store link when the Price is removed', async () => {
    const { id } = await created({ name: 'Hades', price: steam, storeUrl: HADES })
    await edited(id, { name: 'Hades', price: null, storeUrl: HADES })
    expect(await read(id)).toMatchObject({ storeUrl: HADES, price: null })
  })

  it('keeps the Store link when a save does not send one, as a tab from before 0.27 does', async () => {
    const { id } = await created({ name: 'Hades', storeUrl: HADES })
    await edited(id, { name: 'Hades II' })
    expect(await read(id)).toMatchObject({ name: 'Hades II', storeUrl: HADES })
  })

  it('keeps the Store link at „Preis stimmt noch“', async () => {
    const { id } = await created({ name: 'Hades', price: steam, storeUrl: HADES })
    await edited(id, { priceChecked: true })
    expect((await read(id)).storeUrl).toBe(HADES)
  })

  it.each([
    ['http://store.steampowered.com/app/1145360/Hades/'],
    ['store.steampowered.com/app/1145360/Hades/'],
    ['Hades bei Steam'],
    [`https://shop.example/${'a'.repeat(480)}`],
  ])('refuses %j and changes nothing', async (storeUrl) => {
    const { id } = await created({ name: 'Hades', price: steam, storeUrl: HADES })
    const before = await read(id)

    const response = await send('PATCH', `/api/games/${id}`, { name: 'Hades II', price: null, storeUrl })
    expect(response.status).toBe(400)
    expect(await errorOf(response)).toEqual({ status: 400, code: 'invalid_store_url' })
    expect(await read(id)).toEqual(before)

    const refusedCreate = await send('POST', '/api/games', { name: 'Celeste', storeUrl })
    expect(refusedCreate.status).toBe(400)
    const list = await request('/api/games', { headers: { cookie } })
    expect((await list.json() as { games: GameView[] }).games.map(game => game.name)).toEqual(['Hades'])
  })
})
