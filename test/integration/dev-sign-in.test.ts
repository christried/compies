import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import devSignIn from '../../server/dev/sign-in'
import { users } from '../../server/db/schema'
import type { MeView } from '../../shared/auth'
import { DEMO_TOUR_VERSION, HOST_TOUR_VERSION, TOUR_VERSION } from '../../shared/tour'
import { version as current } from '../../package.json'
import { createTestApp } from './app'
import { createTestDb } from './harness'
import { stubAuthEnv } from './sign-in'

// The sign-in for `pnpm dev`: a real Better Auth login session for a fixed Dev User.
// Each case migrates a fresh database and signs in through Better Auth, which takes longer than vitest's 5 s
// default while the whole suite runs in parallel (it timed out in CI on #194).
describe('dev sign-in', { timeout: 20_000 }, () => {
  beforeEach(() => stubAuthEnv())

  async function signInAs(query: string, db?: Awaited<ReturnType<typeof createTestDb>>['db']) {
    const database = db ?? (await createTestDb()).db
    const server = createTestApp(database, {}, { 'GET /api/dev/sign-in': devSignIn })
    const response = await server(`/api/dev/sign-in${query}`, { redirect: 'manual' })
    const cookie = response.headers.getSetCookie().map(header => header.split(';')[0]).join('; ')
    const view = await (await server('/api/me', { headers: { cookie } })).json() as MeView
    return { response, user: view.user, server, cookie }
  }

  it('signs in as the Dev Host with the Host permission and lands on `to`', async () => {
    const { response, user } = await signInAs('?as=host&to=/bibliothek')

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/bibliothek')
    expect(user).toMatchObject({ displayName: 'Dev Host', canHost: true, isAdmin: false })
  })

  it('signs in as a Member without the Host permission', async () => {
    const { user } = await signInAs('?as=member')

    expect(user).toMatchObject({ displayName: 'Dev Member', canHost: false, isAdmin: false, image: '/icons/icon-192.png' })
  })

  // A fourth dev User (#599): two Parties of two need four Players, and a check of a teammate's Veto had none in 0.13.3.
  it('signs in as a second Member, a User of its own', async () => {
    const { db } = await createTestDb()
    const first = await signInAs('?as=member', db)
    const second = await signInAs('?as=member2', db)

    expect(second.user).toMatchObject({ displayName: 'Dev Member 2', canHost: false, isAdmin: false, image: '/icons/icon-192.png' })
    expect(second.user!.id).not.toBe(first.user!.id)
  })

  it('signs in as the Platform admin', async () => {
    const { user } = await signInAs('?as=admin')

    expect(user).toMatchObject({ canHost: true, isAdmin: true })
  })

  // The Dev Users see the current „Was ist neu“ as seen on every sign-in, not only the first (review 0.5.1 T2): a
  // Release that ships between two sign-ins must not open the pop-up on the dev server.
  it('marks the news seen on every sign-in, so a Release never opens the pop-up', async () => {
    const { db } = await createTestDb()
    await signInAs('?as=host', db)
    await db.update(users).set({ newsSeen: '0.1.0' }).where(eq(users.email, 'host@dev.compies.invalid'))

    const { user } = await signInAs('?as=host', db)

    expect(user).toMatchObject({ newsSeen: current })
  })

  // `?news=unseen` is the one check that wants the pop-up: it stores null on the first sign-in and on a later one.
  it('leaves the news unseen with `?news=unseen`, on the first sign-in and on a later one', async () => {
    const { db } = await createTestDb()
    const first = await signInAs('?as=host&news=unseen', db)
    expect(first.user).toMatchObject({ newsSeen: null })

    await signInAs('?as=host', db)
    const later = await signInAs('?as=host&news=unseen', db)
    expect(later.user).toMatchObject({ newsSeen: null })
  })

  // The Dev Users have seen both Tours and the demo on every sign-in, so no check or wizard walk opens one or shows its offer; `?tour=unseen`
  // is the one check that wants them (#646; the Host tour, #462; the demo, #1098).
  it('marks both Tours seen on every sign-in, so neither opens on the dev server', async () => {
    const { db } = await createTestDb()
    const first = await signInAs('?as=host', db)
    expect(first.user).toMatchObject({ tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION, demoSeen: DEMO_TOUR_VERSION })
    await db.update(users).set({ tourSeen: 0, hostTourSeen: 0, demoSeen: 0 }).where(eq(users.email, 'host@dev.compies.invalid'))

    const { user } = await signInAs('?as=host', db)

    expect(user).toMatchObject({ tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION, demoSeen: DEMO_TOUR_VERSION })
  })

  // The notice „Du darfst jetzt hosten“ (#461) is cleared on every sign-in, so no check meets it; `?hostNotice=waiting` is the one check that wants it.
  it('clears the notice about the Host permission on every sign-in, and leaves it waiting with `?hostNotice=waiting`', async () => {
    const { db } = await createTestDb()
    const waiting = await signInAs('?as=member&hostNotice=waiting', db)
    expect(waiting.user).toMatchObject({ hostNoticeWaiting: true })

    const { user } = await signInAs('?as=member', db)

    expect(user).toMatchObject({ hostNoticeWaiting: false })
    expect((await signInAs('?as=host&hostNotice=waiting', db)).user).toMatchObject({ hostNoticeWaiting: true })
  })

  it('leaves both Tours unseen with `?tour=unseen`, on the first sign-in and on a later one', async () => {
    const { db } = await createTestDb()
    const first = await signInAs('?as=host&tour=unseen', db)
    expect(first.user).toMatchObject({ tourSeen: 0, hostTourSeen: 0, demoSeen: 0 })

    await signInAs('?as=host', db)
    const later = await signInAs('?as=host&tour=unseen', db)
    expect(later.user).toMatchObject({ tourSeen: 0, hostTourSeen: 0, demoSeen: 0 })
  })

  it('marks both Tours seen again on a plain sign-in after `?tour=unseen`', async () => {
    const { db } = await createTestDb()
    await signInAs('?as=host&tour=unseen', db)

    const { user } = await signInAs('?as=host', db)

    expect(user).toMatchObject({ tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION, demoSeen: DEMO_TOUR_VERSION })
  })

  // `?name=unset` stores no Display name, the one way to see Profile setup (#407): on the first sign-in and on one
  // after a plain sign-in. A plain sign-in afterwards puts the dev name back, where there is none.
  it('stores no Display name with `?name=unset`, on the first sign-in and on a later one', async () => {
    const { db } = await createTestDb()
    const first = await signInAs('?as=admin&name=unset', db)
    expect(first.user).toMatchObject({ displayName: null })

    await signInAs('?as=admin', db)
    const later = await signInAs('?as=admin&name=unset', db)
    expect(later.user).toMatchObject({ displayName: null })
  })

  it('puts the dev name back on a plain sign-in after `?name=unset`', async () => {
    const { db } = await createTestDb()
    await signInAs('?as=admin&name=unset', db)

    const { user } = await signInAs('?as=admin', db)

    expect(user).toMatchObject({ displayName: 'Dev Admin' })
  })

  // A dev User renamed on the Profil page keeps the name: the sign-in sets it only where there is none (#398).
  it('keeps a Display name the User changed over a plain sign-in', async () => {
    const { db } = await createTestDb()
    await signInAs('?as=host', db)
    await db.update(users).set({ displayName: 'Renamed' }).where(eq(users.email, 'host@dev.compies.invalid'))

    const { user } = await signInAs('?as=host', db)

    expect(user).toMatchObject({ displayName: 'Renamed' })
  })

  // `?appearance=` sets the dev User's Appearance on every sign-in, light without it, so a check starts from a known look (#401).
  it.each(['dark', 'system'])('sets the Appearance to %s with `?appearance=`', async (appearance) => {
    const { user } = await signInAs(`?as=host&appearance=${appearance}`)

    expect(user).toMatchObject({ appearance })
  })

  it('resets the Appearance to light on a later sign-in without `?appearance=`', async () => {
    const { db } = await createTestDb()
    await signInAs('?as=host&appearance=dark', db)

    const { user } = await signInAs('?as=host', db)

    expect(user).toMatchObject({ appearance: 'light' })
  })

  it('signs in light with an Appearance that is none', async () => {
    const { user } = await signInAs('?as=host&appearance=sepia')

    expect(user).toMatchObject({ appearance: 'light' })
  })

  it('lands on Home for a `to` outside the app', async () => {
    for (const to of ['https://example.org', '//example.org']) {
      const { response } = await signInAs(`?to=${encodeURIComponent(to)}`)
      expect(response.headers.get('location')).toBe('/')
    }
  })

  // The staging build carries the route (#247) and runs with NODE_ENV=production, like every Vercel build. Which build
  // carries it is decided once, at build time (stage.ts, test/build/dev-sign-in.test.ts); the handler adds no second check.
  it('signs in on a server that runs with NODE_ENV=production, as staging does', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { response, user } = await signInAs('?as=member&to=/e/staging-check')

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/e/staging-check')
    expect(user).toMatchObject({ displayName: 'Dev Member', canHost: false, isAdmin: false })
  })
})
