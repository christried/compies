import { registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO_TOUR_VERSION, HOST_TOUR_VERSION, TOUR_VERSION } from '~~/shared/tour'
import { kitty, signInAs } from './auth'

// The User's stored Tour numbers on the client (#785, #462, the demo #1098; GLOSSARY: Tour, Host tour): `markSeen` and `reset` name the Tour, and touch that one alone.
// No kind is the Members' Tour. The Profil's „Rundgang“ row (#1093) resets either through `reset(kind)`.

/** What the two routes received; one endpoint per path for the file, because the first handler registered for a path stays. */
const sent = { seen: [] as unknown[], reset: [] as unknown[], fail: false }
registerEndpoint('/api/me/tour-seen', {
  method: 'POST',
  handler: async (event) => {
    sent.seen.push(await readBody(event))
    return { tourSeen: 0, hostTourSeen: 0 }
  },
})
registerEndpoint('/api/me/tour-reset', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    sent.reset.push(body)
    if (sent.fail) throw createError({ statusCode: 500 })
    if (body.tour === 'demo') return { tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION, demoSeen: 0 }
    return body.tour === 'host' ? { tourSeen: TOUR_VERSION, hostTourSeen: 0, demoSeen: 0 } : { tourSeen: 0, hostTourSeen: HOST_TOUR_VERSION, demoSeen: 0 }
  },
})

const user = () => useAuthUser().value!

beforeEach(() => {
  signInAs({ ...kitty, tourSeen: 0, hostTourSeen: 0, demoSeen: 0 })
  sent.seen = []
  sent.reset = []
  sent.fail = false
})

describe('useTourSeen', () => {
  it('reads every number, and none when nobody is signed in', () => {
    signInAs({ ...kitty, tourSeen: 1, hostTourSeen: 0, demoSeen: 1 })
    expect(useTourSeen().stored.value).toEqual({ member: 1, host: 0, demo: 1 })

    signInAs(null)
    expect(useTourSeen().stored.value).toBeNull()
  })

  it('marks the Host tour seen at once and saves it with its kind, leaving the Members\' Tour unseen', async () => {
    useTourSeen().markSeen('host')

    expect(user()).toMatchObject({ tourSeen: 0, hostTourSeen: HOST_TOUR_VERSION })
    await vi.waitFor(() => expect(sent.seen).toEqual([{ version: HOST_TOUR_VERSION, tour: 'host' }]))
  })

  it('marks the Members\' Tour seen, leaving the Host tour unseen', async () => {
    useTourSeen().markSeen('member')

    expect(user()).toMatchObject({ tourSeen: TOUR_VERSION, hostTourSeen: 0 })
    await vi.waitFor(() => expect(sent.seen).toEqual([{ version: TOUR_VERSION, tour: 'member' }]))
  })

  it('resets the Host tour alone, to what the server says', async () => {
    signInAs({ ...kitty, tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION })

    await useTourSeen().reset('host')

    expect(sent.reset).toEqual([{ tour: 'host' }])
    expect(user()).toMatchObject({ tourSeen: TOUR_VERSION, hostTourSeen: 0 })
  })

  it('resets the Members\' Tour alone', async () => {
    signInAs({ ...kitty, tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION })

    await useTourSeen().reset('member')

    expect(sent.reset).toEqual([{ tour: 'member' }])
    expect(user()).toMatchObject({ tourSeen: 0, hostTourSeen: HOST_TOUR_VERSION })
  })

  it('throws and changes nothing when the reset fails', async () => {
    signInAs({ ...kitty, tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION })
    sent.fail = true

    await expect(useTourSeen().reset('host')).rejects.toThrow()
    await flushPromises()

    expect(user()).toMatchObject({ tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION })
  })

  // The demo chapter (#1098): its own number, which the first chapter's never moves.
  it('marks the demo seen at once and saves it with its kind, leaving both Tours as they are', async () => {
    useTourSeen().markSeen('demo')

    expect(user()).toMatchObject({ tourSeen: 0, hostTourSeen: 0, demoSeen: DEMO_TOUR_VERSION })
    await vi.waitFor(() => expect(sent.seen).toEqual([{ version: DEMO_TOUR_VERSION, tour: 'demo' }]))
  })

  it('resets the demo alone, to what the server says', async () => {
    signInAs({ ...kitty, tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION, demoSeen: DEMO_TOUR_VERSION })

    await useTourSeen().reset('demo')

    expect(user()).toMatchObject({ tourSeen: TOUR_VERSION, hostTourSeen: HOST_TOUR_VERSION, demoSeen: 0 })
    expect(sent.reset).toEqual([{ tour: 'demo' }])
  })
})
