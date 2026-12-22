import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import { wheelVoicePlan } from '~/utils/sound/sound-cues'
import { REVEAL_AFTER_MS } from '~/utils/rounds/wheel'
import type { RoundGame } from '~~/shared/game'
import { defaultSettings } from '~~/shared/settings'
import type { SpinView, VetoView, WheelView } from '~~/shared/stage'
import { cueLog, iso, requestedOf, resetRequests, serveCueFiles, setUpCuePage, startedOf, tearDownCuePage } from './cue-harness'
import { serve, viewWithSessions } from './event-page'
import { FIRST, STARTED } from './event-page-states'

// Compibert's voice on the Event page (#671, spec #718 § Secrecy „The Hidden wheel“): `cb-hype`, `cb-gulp` and `cb-yay` are scheduled once with the
// wheel's cues from the spin's two instants, the Host and a Member alike, never from the drawn game; their files come with the wheel's. The
// plan's own instants are in test/unit/wheel-voice-cues.test.ts; the player's rules in test/unit/cue-player.test.ts. The audio context is the fake.

const kart: RoundGame = { id: 'g-kart', name: 'Kart', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }
const halo: RoundGame = { ...kart, id: 'g-halo', name: 'Halo' }

/** A spin of 6 s that starts at `start` (epoch ms). */
const spinAt = (start: number, draw: Partial<SpinView> = {}): SpinView => ({
  roundId: 'r1', drawId: 'd1', spinStartAt: iso(start), stopAt: iso(start + 6000), slices: 5, resultIndex: 3, resultOffset: 0.25, labels: null, game: kart, current: true, ...draw,
})
const wheelWith = (spin: SpinView | null, vetoes: Partial<VetoView> = {}): WheelView => ({
  count: 5,
  slices: ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, name: id })),
  spin,
  vetoes: { left: [2, 2], own: null, revealed: null, draw: null, ...vetoes },
})
const voiceOf = (spin: SpinView, hiddenWheel = false, reducedMotion = false) =>
  wheelVoicePlan({ spin: { spinStartAt: spin.spinStartAt, stopAt: spin.stopAt }, hiddenWheel, reducedMotion })

/** The Event page's read: a Session that runs, the Host flag and the Hidden wheel setting of the viewer's read. */
function serveWheel(wheel: WheelView | null, { isHost = false, hiddenWheel = false, wheelUncovered = false }: { isHost?: boolean, hiddenWheel?: boolean, wheelUncovered?: boolean } = {}) {
  const read = (slug: string, wheelOfRead: WheelView | null) => viewWithSessions(slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
    event: { isHost, phase: 'running' }, settings: { ...defaultSettings(), vetoAllowance: null, hiddenWheel },
    runningSessionId: `session-${slug}-0`, wheel: wheelOfRead, clip: null, wheelUncovered,
  })
  const served = serve(slug => read(slug, wheel))
  return { slug: served.slug, set: (next: WheelView | null) => served.set(read(served.slug, next)) }
}

serveCueFiles()

const voiceLog = () => cueLog().filter(entry => entry.id.startsWith('cb-')).map(entry => ({ id: entry.id, at: entry.at, outcome: entry.outcome }))

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

beforeEach(() => {
  setUpCuePage({ staging: true })
})

afterEach(() => {
  page?.unmount()
  page = undefined
  tearDownCuePage()
})

describe('the voice on the Event page, for the Host', () => {
  it.each([['a Member', false], ['the Host', true]])('cheers half a second after the stop under a Hidden wheel, for %s, and only the Member has the morph', async (_who, isHost) => {
    const spin = spinAt(Date.now() + 4000)
    const served = serveWheel(wheelWith(spin), { isHost, hiddenWheel: true })
    page = await mountSuspended(EventPage, { route: `/e/${served.slug}` })
    await vi.waitFor(() => expect(startedOf('cb-yay')).toHaveLength(1))
    await flushPromises()

    const yay = voiceLog().find(entry => entry.id === 'cb-yay')!
    expect(yay.at).toBe(Date.parse(spin.stopAt) + REVEAL_AFTER_MS)
    expect(voiceLog()).toEqual(voiceOf(spin, true).map(cue => ({ ...cue, outcome: 'scheduled' })))
    expect(startedOf('wheel-morph')).toHaveLength(isHost ? 0 : 1)
  })
})

describe('the voice on the Event page keeps the drawn game secret', () => {
  it('requests the same files and schedules the same voice for two spins that differ only in the draw', async () => {
    const start = Date.now() + 4000
    const first = spinAt(start, { slices: 5, resultIndex: 3, resultOffset: 0.25, labels: ['Kart', 'a', 'b', 'c', 'd'], game: kart })
    const second = spinAt(start, { slices: 30, resultIndex: 17, resultOffset: 0.8, labels: ['???', '???'], game: halo })

    const one = serveWheel(wheelWith(first), { hiddenWheel: true })
    page = await mountSuspended(EventPage, { route: `/e/${one.slug}` })
    await vi.waitFor(() => expect(startedOf('cb-yay')).toHaveLength(1))
    const voiceOne = voiceLog()
    const filesOne = requestedOf('wheel')
    page.unmount()
    resetRequests()

    const two = serveWheel(wheelWith(second), { hiddenWheel: true })
    page = await mountSuspended(EventPage, { route: `/e/${two.slug}` })
    await vi.waitFor(() => expect(startedOf('cb-yay')).toHaveLength(1))

    expect(voiceLog()).toEqual(voiceOne)
    expect(requestedOf('wheel')).toEqual(filesOne)
    expect(voiceOne).toHaveLength(3)
  })
})
