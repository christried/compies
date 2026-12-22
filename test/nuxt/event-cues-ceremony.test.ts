import { mockNuxtImport, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { refreshEvent } from '~/composables/event/useEventView'
import type { CueLogEntry } from '~/utils/sound/cue-player'
import { CUE_GROUPS, ceremonyCuePlan, cueFilesOf, ROW_STEP_SEMITONES, type CueId } from '~/utils/sound/sound-cues'
import { ceremonyTimeline, type CeremonyGag } from '~~/shared/ceremony'
import type { RoundGame } from '~~/shared/game'
import { defaultSettings } from '~~/shared/settings'
import type { CeremonyView, ResultView, SpinView, WheelView } from '~~/shared/stage'
import { FakeAudioContext } from '../fake-audio'
import { cueLog, filesReady, iso, requested, requestedOf, requests, resetRequests, serveCueFiles, setUpCuePage, started, tearDownCuePage } from './cue-harness'
import { restoreScreen, serve, stubScreen, viewWithSessions } from './event-page'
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
/** A cue of the Award ceremony's group (#746: the laugh is a voice cue, so its id has no `cer-` prefix). */
const ceremonyCue = (id: string | undefined) => CUE_GROUPS[id as CueId]?.includes('ceremony') === true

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
/** The plan of a Tie of `winners` Winners of four Parties on a screen that lays it out as `grid` (a chain or a grid), by the shared timeline (#745). */
function tiePlanAt(startsAt: number, gag: CeremonyGag, winners: number, grid: boolean) {
  const m = ceremonyTimeline({ partyCount: PARTIES, winners, gag, grid })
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
/** The cues of the stamp, the fanfare and the crowd, and the laugh (#746): the part of a Tie's plan that follows the plate, so the screen's grid. */
const PEAK = ['cer-stamp', 'cer-fanfare', 'cer-crowd', 'cb-laugh']
/** How many cues one Winner's run has (drop, three rows, run, the gag, the stamp, the fanfare, the crowd, the laugh), read from the plan, not counted here. */
const CEREMONY_CUES = ceremonyCuePlan({ startsAt: 0, shape: { partyCount: PARTIES, winners: 1, gag: 'trip', grid: false }, reducedMotion: false }).length
/** A run whose stamp is `ahead` ms away: the page has the time to load and schedule the fanfare, and the test waits (`fanfareSounds`) until it sounds. */
const stampIn = (ahead: number, gag: CeremonyGag) => ceremonyIn(ahead - ceremonyTimeline({ partyCount: PARTIES, winners: 1, gag, grid: false }).stampAtMs, gag)
/**
 * Waits until the fanfare has been sounding for 50 ms, by its own log line: the player decides "sounding" by the device's `Date.now()` against the
 * cue's `at`, so this wait stays a real-clock one (at most the `ahead` of `stampIn`, 1 s), and fake timers on the whole page are not worth it for one.
 */
const fanfareSounds = () =>
  vi.waitFor(() => {
    const fanfare = cueLog().find(line => line.id === 'cer-fanfare')
    expect(fanfare).toBeDefined()
    expect(Date.now()).toBeGreaterThanOrEqual(fanfare!.at + 50)
  }, { timeout: 5000, interval: 20 })
/**
 * Holds the device's clocks while the page mounts and loads its files, for a test of what is scheduled and not of what sounds: under load a mount took
 * longer than the lead of the run, and the cues it should schedule were in the past (#1140). `tearDownCuePage` lets it go.
 */
function holdClock() {
  vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  // The fake audio clock follows this one; held alone, the two would drift apart and the player would schedule again (#594).
  vi.spyOn(performance, 'now').mockReturnValue(performance.now())
}
/**
 * For a test that needs the run itself, so a clock that moves: the page is open with its files decoded when the ceremony starts, as for everyone who
 * waits for it, and the run is counted from then. However long the mount took, nothing of the run is over (#1140).
 */
async function startOnOpenPage(first: Omit<Read, 'ceremony'>, ceremonyNow: () => CeremonyView) {
  const served = serveFinished({ ...first, ceremony: null })
  await mount(served.slug)
  await filesReady('ceremony')
  const ceremony = ceremonyNow()
  await served.set({ ceremony })
  return { served }
}
/**
 * The run was cut by now: whatever was still to come is cancelled, the laugh at its end among it. The layer opens as late as the machine is busy, so
 * which rows had sounded before the cut is not fixed (#1140); the drop at the start always had.
 */
function expectRestCancelled() {
  const now = Date.now()
  const lines = cueLog().filter(line => ceremonyCue(line.id))
  expect(lines.filter(line => line.at > now).every(line => line.outcome === 'cancelled')).toBe(true)
  expect(lines.find(line => line.id === 'cer-drop')!.outcome).toBe('scheduled')
  expect(lines.find(line => line.id === 'cb-laugh')!.outcome).toBe('cancelled')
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

const dialogButton = (label: string) => [...document.querySelectorAll('[role="dialog"] button')].find(button => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === label) as HTMLButtonElement | undefined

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
  describe.each<CeremonyGag>(['trip', 'bonk'])('with the gag %s', (gag) => {
    it('schedules once the drop, a row per Party below with a rising pitch, the run and the gag, at the shared timeline\'s instants', async () => {
      holdClock()
      const ceremony = ceremonyIn(4000, gag)
      await mount(serveFinished({ host, ceremony }).slug)
      await settled(CEREMONY_CUES)

      expect(shapeOf(cueLog())).toEqual(planAt(Date.parse(ceremony.startsAt), gag))
      expect(cueLog().every(line => line.outcome === 'scheduled')).toBe(true)
      expect(started().map(source => source.id)).toEqual(cueLog().map(line => line.id))
      expect(started().map(source => source.rate)).toEqual(cueLog().map(line => line.rate))
      expect(started()[1]!.rate).toBe(1)
      expect(started()[2]!.rate).toBeCloseTo(1.0595, 4)
      expect(cueLog().map(line => line.id)).toContain(gag === 'trip' ? 'cer-trip' : 'cer-bonk')
      expect(cueLog().map(line => line.id)).not.toContain(gag === 'trip' ? 'cer-bonk' : 'cer-trip')
    })
  })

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

  it('gives a late joiner only what is still to come: nothing earlier than 150 ms ago is scheduled', async () => {
    // 2.5 s into the run with the bonk: the rows and the run are past, the bonk (3.87 s), the peak (stamp, fanfare, crowd) and the laugh (5.45 s) are still ahead.
    holdClock()
    const ceremony = ceremonyIn(-2500, 'bonk')
    const before = Date.now()
    await mount(serveFinished({ host, ceremony }).slug)
    await vi.waitFor(() => expect(started().map(source => source.id)).toContain('cer-bonk'), { timeout: 5000 })
    await flushPromises()

    const playing = cueLog().filter(line => line.outcome === 'scheduled' || line.outcome === 'late')
    expect(playing.map(line => line.id)).toEqual(['cer-bonk', 'cer-stamp', 'cer-fanfare', 'cer-crowd', 'cb-laugh'])
    for (const line of playing) expect(line.at).toBeGreaterThanOrEqual(before - 150)
  })

  // The laugh is the last cue of the plan: a page that opens after it has nothing ahead, one that opens just before hears it at its own instant (#746).
  const getUp = ceremonyTimeline({ partyCount: PARTIES, winners: 1, gag: 'trip', grid: false }).getUpAtMs

  it('gives a late joiner after the laugh none', async () => {
    const ceremony = ceremonyIn(-(getUp + 500), 'trip')
    await mount(serveFinished({ host, ceremony }).slug)
    await vi.waitFor(() => expect(requestedOf('ceremony')).toEqual(expect.arrayContaining(OWN_FILES)), { timeout: 5000 })
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 50))

    expect(started().map(source => source.id)).not.toContain('cb-laugh')
    expect(cueLog().filter(line => line.id === 'cb-laugh' && (line.outcome === 'scheduled' || line.outcome === 'late'))).toEqual([])
  })

  it('gives a late joiner just before the laugh the laugh, at its instant', async () => {
    holdClock()
    const ceremony = ceremonyIn(-(getUp - 1000), 'trip')
    await mount(serveFinished({ host, ceremony }).slug)
    await vi.waitFor(() => expect(cueLog().find(line => line.id === 'cb-laugh')).toBeDefined(), { timeout: 5000 })

    const laugh = cueLog().find(line => line.id === 'cb-laugh')!
    expect(['scheduled', 'late']).toContain(laugh.outcome)
    expect(laugh.at).toBe(Date.parse(ceremony.startsAt) + getUp)
  })

  it('plays nothing on a page that opens after the end', async () => {
    const ceremony = ceremonyIn(-ceremonyTimeline({ partyCount: PARTIES, winners: 1, gag: 'trip' }).endMs - 500, 'trip')
    await mount(serveFinished({ host, ceremony }).slug)
    await vi.waitFor(() => expect(requestedOf('ceremony')).toEqual(expect.arrayContaining(OWN_FILES)), { timeout: 5000 })
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 50))

    expect(started()).toEqual([])
    expect(cueLog().filter(line => line.outcome === 'scheduled' || line.outcome === 'late')).toEqual([])
  })

  // A wheel plan of the read is the page's other source: a cut of the ceremony never touches it.
  const wheel = (): WheelView => {
    const start = Date.now() + 30_000
    const spin: SpinView = { roundId: 'r1', drawId: 'd1', spinStartAt: iso(start), stopAt: iso(start + 6000), slices: 5, resultIndex: 3, resultOffset: 0.25, labels: null, game: halo, current: true }
    return { count: 5, slices: ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, name: id })), spin, vetoes: { left: [2, 2], own: null, revealed: null, draw: null } }
  }

  describe.each<[string, string]>([['skips it („Überspringen“)', 'Überspringen'], ['closes it', 'Schließen']])('a viewer who %s mid-run', (_name, label) => {
    it('cancels the pending cues, stops the one that sounds and schedules nothing more, and leaves the read\'s own plan alone', async () => {
      await startOnOpenPage({ host, wheel: wheel() }, () => ceremonyIn(2000, 'trip'))
      const wheelCues = (await vi.waitFor(() => {
        const ids = started().map(source => source.id)
        expect(ids.filter(id => ceremonyCue(id))).toHaveLength(CEREMONY_CUES)
        return ids.filter(id => !ceremonyCue(id))
      }, { timeout: 5000 })).length
      expect(wheelCues).toBeGreaterThan(0)

      // The layer opens at the start instant: the drop sounds now, the rows are 600 ms and more away.
      await vi.waitFor(() => expect(dialogButton(label)).toBeDefined(), { timeout: 5000 })
      dialogButton(label)!.click()
      await flushPromises()
      await vi.waitFor(() => expect(started().find(source => source.id === 'cer-drop')!.stopCalls).toBeGreaterThanOrEqual(1))

      const ceremonySources = started().filter(source => ceremonyCue(source.id))
      const drop = ceremonySources.find(source => source.id === 'cer-drop')!
      expect(drop.stopCalls).toBeGreaterThanOrEqual(1)
      expect(ceremonySources.filter(source => source.id !== 'cer-drop').every(source => source.stopCalls >= 1)).toBe(true)
      expectRestCancelled()
      expect(started().filter(source => !ceremonyCue(source.id))).toHaveLength(wheelCues)
      expect(started().filter(source => !ceremonyCue(source.id)).every(source => source.stopCalls === 0)).toBe(true)

      await new Promise(resolve => setTimeout(resolve, 100))
      expect(started()).toHaveLength(CEREMONY_CUES + wheelCues)
    })
  })

  describe.each<[string, string]>([['skips it („Überspringen“)', 'Überspringen'], ['closes it', 'Schließen']])('a viewer who %s mid-fanfare', (_name, label) => {
    it('stops the fanfare and the crowd that sound, schedules nothing more and leaves the read\'s own plan alone', async () => {
      await startOnOpenPage({ host, wheel: wheel() }, () => stampIn(1000, 'trip'))
      await vi.waitFor(() => expect(started().map(source => source.id)).toContain('cer-crowd'), { timeout: 5000 })
      await fanfareSounds()
      expect(cueLog().filter(line => line.id === 'cer-fanfare' || line.id === 'cer-crowd').map(line => line.outcome)).toEqual(['scheduled', 'scheduled'])
      const wheelCues = started().filter(source => !ceremonyCue(source.id)).length
      expect(wheelCues).toBeGreaterThan(0)

      await vi.waitFor(() => expect(dialogButton(label)).toBeDefined(), { timeout: 5000 })
      const before = started().length
      dialogButton(label)!.click()
      await flushPromises()
      await vi.waitFor(() => expect(started().filter(source => source.id === 'cer-fanfare' || source.id === 'cer-crowd').every(source => source.stopCalls >= 1)).toBe(true))

      for (const id of ['cer-fanfare', 'cer-crowd']) {
        expect(started().find(source => source.id === id)!.stopCalls, id).toBeGreaterThanOrEqual(1)
      }
      expect(started().filter(source => !ceremonyCue(source.id)).every(source => source.stopCalls === 0)).toBe(true)

      await new Promise(resolve => setTimeout(resolve, 100))
      expect(started()).toHaveLength(before)
      expect(started().filter(source => !ceremonyCue(source.id))).toHaveLength(wheelCues)
    })
  })

  it('sounds a replay („Nochmal ansehen“) from the click, on this device only', async () => {
    const { served } = await startOnOpenPage({ host }, () => ceremonyIn(2000, 'trip'))
    await settled(CEREMONY_CUES)
    await vi.waitFor(() => expect(dialogButton('Überspringen')).toBeDefined(), { timeout: 5000 })
    dialogButton('Überspringen')!.click()
    await vi.waitFor(() => expect(dialogButton('Nochmal ansehen')).toBeDefined(), { timeout: 5000 })

    const clicked = Date.now()
    dialogButton('Nochmal ansehen')!.click()
    await settled(2 * CEREMONY_CUES)

    const replay = cueLog().slice(CEREMONY_CUES)
    expect(replay.map(line => line.id)).toEqual(planAt(0, 'trip').map(cue => cue.id))
    expect(replay[0]!.id).toBe('cer-drop')
    for (const line of replay) expect(line.at).toBeGreaterThanOrEqual(clicked)
    expect(shapeOf(replay)).toEqual(planAt(replay[0]!.at, 'trip'))
    expect(served.posts()).toBe(0)
  })

  it('sounds nothing, logs nothing and requests no file with Ton off', async () => {
    localStorage.setItem('compies-sound', 'off')
    await mount(serveFinished({ host, ceremony: ceremonyIn(4000, 'trip') }).slug)
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 80))

    expect(started()).toEqual([])
    expect(cueLog()).toEqual([])
    expect(requested()).toEqual([])
  })

  it('cancels the rest, and stops a source that already sounds, when Ton is switched off mid-run', async () => {
    holdClock()
    await mount(serveFinished({ host, ceremony: ceremonyIn(3000, 'trip') }).slug)
    await settled(CEREMONY_CUES)

    useState('sound-enabled').value = false
    await flushPromises()

    expect(cueLog().every(line => line.outcome === 'cancelled')).toBe(true)
    expect(started().every(source => source.stopCalls >= 1)).toBe(true)
  })

  it('stops the fanfare that sounds, and cancels what is pending, when Ton is switched off mid-fanfare', async () => {
    await startOnOpenPage({ host }, () => stampIn(1000, 'trip'))
    await vi.waitFor(() => expect(started().map(source => source.id)).toContain('cer-crowd'), { timeout: 5000 })
    await fanfareSounds()

    useState('sound-enabled').value = false
    await flushPromises()

    expect(started().find(source => source.id === 'cer-fanfare')!.stopCalls).toBeGreaterThanOrEqual(1)
    expect(started().find(source => source.id === 'cer-crowd')!.stopCalls).toBeGreaterThanOrEqual(1)
    // What already sounds keeps its line (the trip just before, the stamp, the fanfare, the crowd); nothing else is left to sound. The laugh is due 150 ms after the stamp: the
    // switch comes about 50 ms after it, so the laugh is pending, but the test does not hang on that timing.
    expect(cueLog().filter(line => line.outcome === 'scheduled' && line.id !== 'cb-laugh' && line.id !== 'cer-trip').map(line => line.id)).toEqual(['cer-stamp', 'cer-fanfare', 'cer-crowd'])
  })

  it('plays the fanfare alone under reduced motion, at the start, and requests its files', async () => {
    motion('reduced')
    holdClock()
    const ceremony = ceremonyIn(4000, 'trip')
    await mount(serveFinished({ host, ceremony }).slug)
    await vi.waitFor(() => expect(requestedOf('ceremony')).toEqual(expect.arrayContaining(OWN_FILES)), { timeout: 5000 })
    await settled(1)

    expect(cueLog().map(line => line.id)).toEqual(['cer-fanfare'])
    expect(cueLog()[0]!.at).toBe(Date.parse(ceremony.startsAt))
    expect(started().map(source => source.id)).toEqual(['cer-fanfare'])
  })

  it('gives a late joiner under reduced motion no fanfare that has passed', async () => {
    motion('reduced')
    await mount(serveFinished({ host, ceremony: ceremonyIn(-2500, 'trip') }).slug)
    await vi.waitFor(() => expect(requestedOf('ceremony')).toEqual(expect.arrayContaining(OWN_FILES)), { timeout: 5000 })
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 50))

    expect(started().map(source => source.id)).not.toContain('cer-fanfare')
    expect(cueLog().filter(line => line.outcome === 'scheduled' || line.outcome === 'late')).toEqual([])
  })

  it('plays the fanfare alone on this device when a replay is asked for under reduced motion, and sends no request', async () => {
    motion('reduced')
    const served = serveFinished({ host, ceremony: ceremonyIn(-ceremonyTimeline({ partyCount: PARTIES, winners: 1, gag: 'trip' }).endMs - 500, 'trip') })
    const page = await mount(served.slug)

    await vi.waitFor(() => expect(requestedOf('ceremony')).toEqual(expect.arrayContaining(OWN_FILES)), { timeout: 5000 })
    const button = await vi.waitFor(() => {
      const found = page.findAll('main button').find(candidate => candidate.text() === 'Siegerehrung ansehen')
      expect(found).toBeDefined()
      return found!
    }, { timeout: 5000 })
    const sounded = cueLog().length

    const clicked = Date.now()
    await button.trigger('click')
    await vi.waitFor(() => expect(cueLog().length).toBeGreaterThan(sounded), { timeout: 5000 })
    await flushPromises()

    const replay = cueLog().slice(sounded)
    expect(replay.map(line => line.id)).toEqual(['cer-fanfare'])
    expect(replay[0]!.at).toBeGreaterThanOrEqual(clicked)
    expect(served.posts()).toBe(0)
  })

  // A ceremony that ends a Tie sounds (#745): the same plan on the Tie's own timeline, for its Winner count and this screen's grid.
  describe('a ceremony that ends a Tie', () => {
    /** The page schedules exactly this plan, once, every line `scheduled`, the player's sources in the log's order and pitch. */
    async function expectPlan(plan: ReturnType<typeof tiePlanAt>) {
      await settled(plan.length)
      expect(shapeOf(cueLog())).toEqual(plan)
      expect(cueLog().every(line => line.outcome === 'scheduled')).toBe(true)
      expect(started().map(source => source.id)).toEqual(cueLog().map(line => line.id))
      expect(started().map(source => source.rate)).toEqual(cueLog().map(line => line.rate))
    }

    describe.each<CeremonyGag>(['trip', 'bonk'])('with the gag %s', (gag) => {
      it('schedules the plan of 2 Winners, a chain on every screen', async () => {
        stubScreen(true)
        holdClock()
        const ceremony = ceremonyIn(4000, gag, 2)
        await mount(serveFinished({ host, winners: 2, ceremony }).slug)

        await expectPlan(tiePlanAt(Date.parse(ceremony.startsAt), gag, 2, false))
      })
    })

    it('schedules the plan of 3 Winners as a chain on a wide screen and as a grid on a phone: only the stamp, the fanfare, the crowd and the laugh differ, the phone\'s earlier', async () => {
      holdClock()
      const ceremony = ceremonyIn(4000, 'trip', 3)
      const startsAt = Date.parse(ceremony.startsAt)
      stubScreen(true)
      await mount(serveFinished({ host, winners: 3, ceremony }).slug)
      await expectPlan(tiePlanAt(startsAt, 'trip', 3, false))
      const wide = shapeOf(cueLog())
      unmountPage()
      FakeAudioContext.instances = []
      Reflect.deleteProperty(globalThis, '__compiesCueLog')

      stubScreen(false)
      await mount(serveFinished({ host, winners: 3, ceremony }).slug)
      await expectPlan(tiePlanAt(startsAt, 'trip', 3, true))
      const phone = shapeOf(cueLog())

      expect(phone.filter(line => !PEAK.includes(line.id))).toEqual(wide.filter(line => !PEAK.includes(line.id)))
      for (const id of PEAK) expect(phone.find(line => line.id === id)!.at, id).toBeLessThan(wide.find(line => line.id === id)!.at)
    })

    it('has no row for 4 Winners of 4 Parties (a grid, nobody below), and still drops, runs, trips and stamps', async () => {
      stubScreen(true)
      holdClock()
      const ceremony = ceremonyIn(4000, 'trip', 4)
      await mount(serveFinished({ host, winners: 4, ceremony }).slug)

      await expectPlan(tiePlanAt(Date.parse(ceremony.startsAt), 'trip', 4, true))
      expect(cueLog().map(line => line.id)).not.toContain('cer-row')
    })

    it('gives a viewer who crosses the phone\'s width the plan of the new layout: the stamp, the fanfare, the crowd and the laugh move, the rest is untouched', async () => {
      const resize = stubScreen(false)
      holdClock()
      const ceremony = ceremonyIn(4000, 'trip', 3)
      const startsAt = Date.parse(ceremony.startsAt)
      const grid = tiePlanAt(startsAt, 'trip', 3, true)
      const chain = tiePlanAt(startsAt, 'trip', 3, false)
      await mount(serveFinished({ host, winners: 3, ceremony }).slug)
      await expectPlan(grid)
      const lines = (plan: typeof grid) => cueLog().filter(line => PEAK.includes(line.id) && plan.some(cue => cue.id === line.id && cue.at === line.at))

      resize(true)
      await vi.waitFor(() => expect(lines(chain).filter(line => line.outcome === 'scheduled')).toHaveLength(PEAK.length), { timeout: 5000 })
      await flushPromises()

      expect(lines(grid).map(line => line.outcome)).toEqual(['cancelled', 'cancelled', 'cancelled', 'cancelled'])
      expect(cueLog().filter(line => !PEAK.includes(line.id)).every(line => line.outcome === 'scheduled')).toBe(true)
      expect(started().filter(source => !PEAK.includes(source.id!)).every(source => source.stopCalls === 0)).toBe(true)
      expect(started()).toHaveLength(grid.length + PEAK.length)

      resize(false)
      await vi.waitFor(() => expect(lines(grid).filter(line => line.outcome === 'scheduled')).toHaveLength(PEAK.length), { timeout: 5000 })
      await flushPromises()

      expect(lines(chain).map(line => line.outcome)).toEqual(['cancelled', 'cancelled', 'cancelled', 'cancelled'])
      expect(started()).toHaveLength(grid.length + 2 * PEAK.length)
    })

    describe.each<[string, string]>([['skips it („Überspringen“)', 'Überspringen'], ['closes it', 'Schließen']])('a viewer who %s mid-run', (_name, label) => {
      it('cancels the pending cues, stops the one that sounds and schedules nothing more, as for one Winner', async () => {
        stubScreen(true)
        const cues = tiePlanAt(0, 'trip', 2, false).length
        await startOnOpenPage({ host, winners: 2 }, () => ceremonyIn(2000, 'trip', 2))
        await vi.waitFor(() => expect(started().filter(source => ceremonyCue(source.id))).toHaveLength(cues), { timeout: 5000 })

        await vi.waitFor(() => expect(dialogButton(label)).toBeDefined(), { timeout: 5000 })
        dialogButton(label)!.click()
        await flushPromises()
        await vi.waitFor(() => expect(started().find(source => source.id === 'cer-drop')!.stopCalls).toBeGreaterThanOrEqual(1))

        expect(started().find(source => source.id === 'cer-drop')!.stopCalls).toBeGreaterThanOrEqual(1)
        expect(started().filter(source => source.id !== 'cer-drop').every(source => source.stopCalls >= 1)).toBe(true)
        expectRestCancelled()

        await new Promise(resolve => setTimeout(resolve, 100))
        expect(started()).toHaveLength(cues)
      })
    })

    it('sounds a replay („Nochmal ansehen“) from the click, on this device only', async () => {
      stubScreen(true)
      const cues = tiePlanAt(0, 'trip', 2, false).length
      const { served } = await startOnOpenPage({ host, winners: 2 }, () => ceremonyIn(2000, 'trip', 2))
      await settled(cues)
      await vi.waitFor(() => expect(dialogButton('Überspringen')).toBeDefined(), { timeout: 5000 })
      dialogButton('Überspringen')!.click()
      await vi.waitFor(() => expect(dialogButton('Nochmal ansehen')).toBeDefined(), { timeout: 5000 })

      const clicked = Date.now()
      dialogButton('Nochmal ansehen')!.click()
      await settled(2 * cues)

      const replay = cueLog().slice(cues)
      expect(replay[0]!.id).toBe('cer-drop')
      for (const line of replay) expect(line.at).toBeGreaterThanOrEqual(clicked)
      expect(shapeOf(replay)).toEqual(tiePlanAt(replay[0]!.at, 'trip', 2, false))
      expect(served.posts()).toBe(0)
    })

    it('gives a late joiner only what is still to come, as for one Winner', async () => {
      stubScreen(true)
      // 2.5 s into the run with the bonk: the rows and the run are past, the bonk (3.42 s), the peak and the laugh are still ahead.
      holdClock()
      const ceremony = ceremonyIn(-2500, 'bonk', 2)
      const ahead = tiePlanAt(Date.parse(ceremony.startsAt), 'bonk', 2, false).filter(cue => cue.at > Date.now())
      await mount(serveFinished({ host, winners: 2, ceremony }).slug)
      await vi.waitFor(() => expect(started().map(source => source.id)).toContain('cer-bonk'), { timeout: 5000 })
      await flushPromises()

      expect(ahead.map(cue => cue.id)).toEqual(['cer-bonk', 'cer-stamp', 'cer-fanfare', 'cer-crowd', 'cb-laugh'])
      expect(cueLog().filter(line => line.outcome === 'scheduled' || line.outcome === 'late').map(({ id, at, rate }) => ({ id, at, rate }))).toEqual(ahead)
    })

    it('plays the fanfare alone under reduced motion, at the start', async () => {
      motion('reduced')
      stubScreen(true)
      holdClock()
      const ceremony = ceremonyIn(4000, 'trip', 2)
      await mount(serveFinished({ host, winners: 2, ceremony }).slug)
      await vi.waitFor(() => expect(requestedOf('ceremony')).toEqual(expect.arrayContaining(OWN_FILES)), { timeout: 5000 })
      await settled(1)

      expect(cueLog().map(line => line.id)).toEqual(['cer-fanfare'])
      expect(cueLog()[0]!.at).toBe(Date.parse(ceremony.startsAt))
    })

    it('sounds nothing, logs nothing and requests no file with Ton off', async () => {
      localStorage.setItem('compies-sound', 'off')
      await mount(serveFinished({ host, tie: true, ceremony: ceremonyIn(4000, 'trip', 2) }).slug)
      await flushPromises()
      await new Promise(resolve => setTimeout(resolve, 80))

      expect(started()).toEqual([])
      expect(cueLog()).toEqual([])
      expect(requested()).toEqual([])
    })
  })

  it('cuts what is left when the GSAP chunk fails to load at the start (the static end frame has no show)', async () => {
    chunk.fail = true
    await startOnOpenPage({ host }, () => ceremonyIn(2000, 'trip'))
    await settled(CEREMONY_CUES)

    // The layer opens at the start instant, asks for the chunk and gives up.
    await vi.waitFor(() => expectRestCancelled(), { timeout: 5000 })
    expect(started().filter(source => source.id !== 'cer-drop').every(source => source.stopCalls >= 1)).toBe(true)
  })
})
