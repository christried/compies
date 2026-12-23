import { mockNuxtImport, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { refreshEvent } from '~/composables/event/useEventView'
import type { CueLogEntry } from '~/utils/sound/cue-player'
import { ceremonyCuePlan, cueFilesOf, ROW_STEP_SEMITONES } from '~/utils/sound/sound-cues'
import { ceremonyTimeline, type CeremonyGag } from '~~/shared/ceremony'
import type { RoundGame } from '~~/shared/game'
import { defaultSettings } from '~~/shared/settings'
import type { CeremonyView, ResultView, WheelView } from '~~/shared/stage'
import { cueLog, iso, requested, requestedOf, requests, resetRequests, serveCueFiles, setUpCuePage, started, tearDownCuePage } from './cue-harness'
import { restoreScreen, serve, viewWithSessions } from './event-page'
import { ENDED, FIRST, members, mount, SESSION, STARTED, team, unmountPage } from './event-page-states'
import { motion } from './motion'

// The Award ceremony of one Winner is heard (#743, spec #718): the Event read that carries `startsAt` and `gag` gives the page's cue player the
// ceremony's plan, on every device at the same instant; a skip, a close, a failed chunk and a new start cut what it holds; a replay sounds from
// the click on this device only. The files are requested for ANY finished Event, so no request tells a Member who won or that it is a Tie.
// The plan's own rules are in test/unit/ceremony-cues.test.ts, the player's in test/unit/cue-player-sources.test.ts. The audio context is the
// fake of test/fake-audio.ts, the clock the device's (a test has no live room).

// A test can make the GSAP chunk fail to load (#312's layer then shows its static end frame).
const chunk = vi.hoisted(() => ({ fail: false }))
mockNuxtImport('loadGsap', async () => {
  const { loadGsap: real } = await vi.importActual<typeof import('~/utils/common/gsap')>('~/utils/common/gsap')
  return async () => {
    if (chunk.fail) throw new Error('chunk failed')
    return real()
  }
})

const PARTIES = 4
const halo: RoundGame = { id: 'g-halo', name: 'Halo', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }
const resultOf = (number: number): ResultView => ({
  roundId: `r${number}`,
  number,
  game: { ...halo, id: `g-${number}`, name: `Spiel ${number}` },
  places: [1, 2, 3, 4].map(position => ({ team: position, place: position, points: 4 - position, score: null })),
  corrected: false,
  correctedAt: null,
  resultAt: STARTED,
})
const ENDED_ONE = SESSION(1, FIRST, { startedAt: STARTED, endedAt: ENDED })

/** The files of the ceremony's group, read from `CUE_GROUPS`: a later ticket adds more, so no assertion lists them by hand. */
const OWN_FILES: string[] = cueFilesOf(['ceremony'])

serveCueFiles()

/** A run that starts `lead` ms from now (a negative lead: it started that long ago) for `parties` Parties and `winners` Winners. */
function ceremonyIn(lead: number, gag: CeremonyGag, winners = 1): CeremonyView {
  const startsAt = Math.round(Date.now() + lead)
  return { startsAt: iso(startsAt), endsAt: iso(startsAt + ceremonyTimeline({ partyCount: PARTIES, winners, gag }).endMs), gag }
}

/** What the plan of one Winner is on this page (4 Parties, one Winner, no grid), by the shared timeline: the beats are never copied here. */
function planAt(startsAt: number, gag: CeremonyGag) {
  const m = ceremonyTimeline({ partyCount: PARTIES, winners: 1, gag, grid: false })
  return [
    { id: 'cer-drop', at: startsAt, rate: 1 },
    ...m.rowAtMs.map((ms, index) => ({ id: 'cer-row', at: startsAt + ms, rate: 2 ** (index * ROW_STEP_SEMITONES / 12) })),
    { id: 'cer-run', at: startsAt + m.runAtMs, rate: 1 },
    gag === 'trip' ? { id: 'cer-trip', at: startsAt + m.runEndAtMs, rate: 1 } : { id: 'cer-bonk', at: startsAt + m.bonkAtMs, rate: 1 },
    { id: 'cer-stamp', at: startsAt + m.stampAtMs, rate: 1 },
    { id: 'cer-fanfare', at: startsAt + m.stampAtMs, rate: 1 },
    { id: 'cer-crowd', at: startsAt + m.stampAtMs, rate: 1 },
    { id: 'cb-laugh', at: startsAt + m.getUpAtMs, rate: 1 },
  ]
}
/** How many cues one Winner's run has (drop, three rows, run, the gag, the stamp, the fanfare, the crowd, the laugh), read from the plan, not counted here. */
const CEREMONY_CUES = ceremonyCuePlan({ startsAt: 0, shape: { partyCount: PARTIES, winners: 1, gag: 'trip', grid: false }, reducedMotion: false }).length
/**
 * Holds the device's clocks while the page mounts and loads its files, for a test of what is scheduled and not of what sounds: under load a mount took
 * longer than the lead of the run, and the cues it should schedule were in the past (#1140). `tearDownCuePage` lets it go.
 */
function holdClock() {
  vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  // The fake audio clock follows this one; held alone, the two would drift apart and the player would schedule again (#594).
  vi.spyOn(performance, 'now').mockReturnValue(performance.now())
}
const shapeOf = (lines: readonly CueLogEntry[]) => lines.map(({ id, at, rate }) => ({ id, at, rate }))

interface Read { host: boolean, tie?: boolean, winners?: number, ceremony: CeremonyView | null, wheel?: WheelView | null }

/** A finished Event of four Parties with the viewer (Kitty) in the first; with a Tie the first two share rank 1, with `winners` the first `winners` do (#745). */
function serveFinished(first: Read) {
  const read = (slug: string, { host, tie = false, winners = tie ? 2 : 1, ceremony, wheel = null }: Read) => viewWithSessions(slug, [ENDED_ONE], 0, {
    event: { phase: 'finished', isHost: host },
    settings: defaultSettings(),
    members: members({ kitty: { zone: 'team', team: 1 } }),
    teams: [1, 2, 3, 4].map(position => team(position, `Party ${position}`)),
    results: [resultOf(1), resultOf(2), resultOf(3)],
    // The Parties below the Winners keep their position as rank (with 3 Winners Party 4 has rank 4).
    standings: [1, 2, 3, 4].map(position => (position <= winners ? { team: position, rank: 1, points: 9 } : { team: position, rank: position, points: (4 - position) * 3 })),
    end: { played: 3, gameCount: 3, complete: true, tie: null, decided: true, finish: null, lastGame: null },
    // The read of a started ceremony says so (#445): the finished stage then shows its row of buttons, „Siegerehrung ansehen“ among them.
    ceremonyShown: ceremony !== null,
    ceremony,
    wheel,
  })
  const served = serve(slug => read(slug, first))
  registerEndpoint(`/api/e/${served.slug}/activity`, { method: 'GET', handler: () => ({ entries: [], next: null }) })
  let current = first
  let posts = 0
  registerEndpoint(`/api/e/${served.slug}/ceremony`, { method: 'POST', handler: () => ++posts })
  return {
    slug: served.slug,
    /** Nothing but the ceremony's start is posted by the Host's button; a replay sends nothing. */
    posts: () => posts,
    /** The page's next read, refetched at once as the room's `event.changed` does. */
    async set(next: Partial<Read>) {
      current = { ...current, ...next }
      served.set(read(served.slug, current))
      await refreshEvent(served.slug)
      await flushPromises()
    },
  }
}

/** Waits for the page's files to be fetched, decoded and the plan scheduled. */
async function settled(sources: number) {
  await vi.waitFor(() => expect(started()).toHaveLength(sources), { timeout: 5000 })
  await flushPromises()
}

beforeEach(() => {
  setUpCuePage({ staging: true })
  chunk.fail = false
  useState('sound-enabled').value = true
  motion('full')
})

afterEach(() => {
  unmountPage()
  restoreScreen()
  tearDownCuePage()
})

describe('the files of the ceremony (secrecy, #718 § Secrecy)', () => {
  it('are the same for the Host and a Member, pending or started, one Winner or a Tie, either gag: the Event is finished and nothing else', async () => {
    const variants: [string, Partial<Read>][] = [
      ['pending, one Winner', { tie: false, ceremony: null }],
      ['pending, a Tie', { tie: true, ceremony: null }],
      ['started, one Winner, trip', { tie: false, ceremony: ceremonyIn(60_000, 'trip') }],
      ['started, a Tie, bonk', { tie: true, ceremony: ceremonyIn(60_000, 'bonk', 2) }],
    ]
    const seen: Record<string, string[]> = {}
    for (const host of [false, true]) {
      for (const [name, variant] of variants) {
        resetRequests()
        await mount(serveFinished({ host, ceremony: null, ...variant }).slug)
        // Until the group's files are all in: the comparison below says whether a variant asked for others, so it waits for the files, not for a pause.
        await vi.waitFor(() => expect(requestedOf('ceremony')).toEqual([...OWN_FILES].sort()), { timeout: 5000 })
        await flushPromises()
        seen[`${host ? 'Host' : 'Member'}, ${name}`] = requestedOf('ceremony')
        for (const id of requestedOf('ceremony')) expect(requests[id], id).toBe(1)
        unmountPage()
      }
    }

    const files = [...cueFilesOf(['ceremony'])].sort()
    expect(files).toEqual(expect.arrayContaining(OWN_FILES))
    for (const [who, got] of Object.entries(seen)) expect(got, who).toEqual(files)
  }, 60_000)

  it('are requested before the Host has started it, and no other group is', async () => {
    await mount(serveFinished({ host: false, ceremony: null }).slug)
    await vi.waitFor(() => expect(requestedOf('ceremony')).toEqual(expect.arrayContaining(OWN_FILES)), { timeout: 5000 })

    expect(requested()).toEqual(requestedOf('ceremony'))
  })
})

describe.each([['the Host', true], ['a Member', false]])('the ceremony of one Winner for %s', (_who, host) => {
  it('schedules nothing twice when the same start is read again', async () => {
    holdClock()
    const ceremony = ceremonyIn(4000, 'trip')
    const served = serveFinished({ host, ceremony })
    await mount(served.slug)
    await settled(CEREMONY_CUES)

    await served.set({ ceremony: { ...ceremony } })
    await served.set({ ceremony: { ...ceremony } })

    expect(started()).toHaveLength(CEREMONY_CUES)
    expect(cueLog()).toHaveLength(CEREMONY_CUES)
    expect(started().every(source => source.stopCalls === 0)).toBe(true)
  })

  it('replaces the plan when the Host starts it again: the old cues are cancelled, the new run is scheduled', async () => {
    holdClock()
    const first = ceremonyIn(4000, 'trip')
    const served = serveFinished({ host, ceremony: first })
    await mount(served.slug)
    await settled(CEREMONY_CUES)

    const second = ceremonyIn(8000, 'bonk')
    await served.set({ ceremony: second })
    await settled(2 * CEREMONY_CUES)

    expect(cueLog().slice(0, CEREMONY_CUES).every(line => line.outcome === 'cancelled')).toBe(true)
    expect(started().slice(0, CEREMONY_CUES).every(source => source.stopCalls === 1)).toBe(true)
    expect(shapeOf(cueLog().slice(CEREMONY_CUES))).toEqual(planAt(Date.parse(second.startsAt), 'bonk'))
    expect(cueLog().slice(CEREMONY_CUES).every(line => line.outcome === 'scheduled')).toBe(true)
  })
})
