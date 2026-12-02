import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestApp, errorOf, type TestRequest } from './app'
import { createTestDb, resetDatabase } from './harness'
import { linkAccount, signIn, stubAuthEnv } from './sign-in'

// The read of the Profil section „Verbundene Konten“ (#677, spec #1078 stories 1 and 2): which of Discord and Twitch the signed-in User is connected
// with, and nothing else of their Provider accounts.
describe('GET /api/me/accounts', () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let request: TestRequest

  beforeAll(async () => {
    testDb = await createTestDb()
    request = createTestApp(testDb.db)
  })

  afterAll(async () => {
    await testDb.client.close()
  })

  beforeEach(async () => {
    stubAuthEnv()
    await resetDatabase(testDb.db)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const kitty = { provider: 'twitch', id: '7', name: 'kitty_kat', email: 'kitty@example.com', image: 'https://example.com/kitty.png' } as const
  const kittyOnDiscord = { provider: 'discord', id: '1', name: 'KittyDiscord', email: 'kitty@example.com' } as const

  const read = (cookie: string) => request('/api/me/accounts', { headers: { cookie } })

  it('says the one service a User signed in with', async () => {
    const { cookie } = await signIn(testDb.db, kitty)

    const response = await read(cookie)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ providers: ['twitch'] })
  })

  it('says both services, Discord first, once the second is linked, and carries no email and no name at a service', async () => {
    const { cookie } = await signIn(testDb.db, kitty)
    await linkAccount(testDb.db, cookie, kittyOnDiscord)

    const response = await read(cookie)
    const text = await response.text()

    expect(JSON.parse(text)).toEqual({ providers: ['discord', 'twitch'] })
    for (const secret of ['kitty@example.com', 'kitty_kat', 'KittyDiscord', kitty.id, kittyOnDiscord.id]) {
      expect(text).not.toContain(`"${secret}"`)
    }
  })

  it('refuses a signed-out caller', async () => {
    expect(await errorOf(await request('/api/me/accounts'))).toEqual({ status: 401, code: 'Sign-in required' })
  })
})
