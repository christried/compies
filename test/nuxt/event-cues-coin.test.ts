import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import { CUE_GROUPS, CUE_IDS } from '~/utils/sound/sound-cues'
import { COIN_DURATION_MS, COIN_LAND_AT, COIN_SPIN_AT } from '~~/shared/coin'
import { defaultSettings } from '~~/shared/settings'
import type { CoinView } from '~~/shared/stage'
import { FakeAudioContext } from '../fake-audio'
import { cueLog, iso, requestedOf, resetRequests, serveCueFiles, setUpCuePage, started, tearDownCuePage } from './cue-harness'
import { serve, viewWithSessions } from './event-page'
import { FIRST, STARTED } from './event-page-states'

// The Coin flip's cues on the Event page (#669, spec #718 § The cue plan, § Secrecy): `coin-toss`, `coin-spin`, `coin-land` and `coin-result` are
// scheduled once from the toss's two instants, the Host and a Member alike, never from the toss's side (ADR 0013 amendment: the Event read carries
// `coin.side` before the landing, by decision). The files come while a Session runs or a toss is in the read. The plan's own instants are in
// test/unit/coin-cues.test.ts; the player's rules in test/unit/cue-player.test.ts. The audio context is the fake.

const COIN_IDS = CUE_IDS.filter(id => CUE_GROUPS[id].includes('coin'))

/** The Event page's read: a Session that runs (or none) and the toss of the read, for the Host or a Member. */
function serveCoin(coin: CoinView | null, { isHost = false, running = true }: { isHost?: boolean, running?: boolean } = {}) {
  const read = (slug: string, tossOfRead: CoinView | null) => viewWithSessions(slug, [{ number: null, startsAt: FIRST, startedAt: running ? STARTED : null }], 0, {
    event: { isHost, phase: running ? 'running' : 'poll' }, settings: { ...defaultSettings(), vetoAllowance: null },
    runningSessionId: running ? `session-${slug}-0` : null, wheel: null, clip: null, coin: tossOfRead,
  })
  const served = serve(slug => read(slug, coin))
  return { slug: served.slug, set: (next: CoinView | null) => served.set(read(served.slug, next)) }
}

serveCueFiles()

const coinLog = () => cueLog().filter(entry => entry.id.startsWith('coin-')).map(entry => ({ id: entry.id, at: entry.at, outcome: entry.outcome }))

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined
const ownAnimate = Element.prototype.animate

beforeEach(() => {
  setUpCuePage({ staging: true })
  // The picture is not under test: the coin on the page runs on a fake animation, so unmounting it cancels no real one (happy-dom rejects a cancel).
  Element.prototype.animate = (() => ({ currentTime: 0, pause() {}, play() {}, cancel() {}, finish() {}, onfinish: null })) as unknown as typeof Element.prototype.animate
})

afterEach(() => {
  page?.unmount()
  page = undefined
  Element.prototype.animate = ownAnimate
  tearDownCuePage()
})

/** Waits for the page's coin files to be fetched, decoded and `count` sources scheduled. */
async function settled(count: number) {
  await vi.waitFor(() => expect(started()).toHaveLength(count))
  await flushPromises()
}

describe('the toss on the Event page keeps the side secret', () => {
  // The same instants with Kopf and with Schwanz: nothing the page requests, schedules or logs may differ.
  async function runOf(side: CoinView['side'], isHost: boolean) {
    resetRequests()
    FakeAudioContext.instances = []
    Reflect.deleteProperty(globalThis, '__compiesCueLog')
    const start = Date.now() + 4000
    const coin: CoinView = { id: 'toss-1', side, startedAt: iso(start), landsAt: iso(start + COIN_DURATION_MS) }
    const served = serveCoin(coin, { isHost })
    page = await mountSuspended(EventPage, { route: `/e/${served.slug}` })
    await settled(4)
    const run = { files: requestedOf('coin'), ids: started().map(source => source.id), offsets: coinLog().map(entry => ({ id: entry.id, offset: entry.at - start, outcome: entry.outcome })) }
    page.unmount()
    page = undefined
    return run
  }

  it.each([['a Member', false], ['the Host', true]])('requests the same files, schedules the same sources and logs the same lines for heads and tails, as %s', async (_who, isHost) => {
    const heads = await runOf('heads', isHost)
    const tails = await runOf('tails', isHost)

    expect(heads.files).toEqual([...COIN_IDS].sort())
    expect(tails).toEqual(heads)
    expect(heads.offsets).toEqual([
      { id: 'coin-toss', offset: 0, outcome: 'scheduled' },
      { id: 'coin-spin', offset: COIN_DURATION_MS * COIN_SPIN_AT, outcome: 'scheduled' },
      { id: 'coin-land', offset: COIN_DURATION_MS * COIN_LAND_AT, outcome: 'scheduled' },
      { id: 'coin-result', offset: COIN_DURATION_MS, outcome: 'scheduled' },
    ])
  })

  it('is the same for the Host and for a Member', async () => {
    const member = await runOf('heads', false)
    const host = await runOf('heads', true)

    expect(host).toEqual(member)
  })
})
