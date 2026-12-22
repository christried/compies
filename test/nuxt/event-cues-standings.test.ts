import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { refreshEvent } from '~/composables/event/useEventView'
import { cueFilesOf } from '~/utils/sound/sound-cues'
import { defaultSettings } from '~~/shared/settings'
import { FakeAudioContext } from '../fake-audio'
import { filesReady, quiet, requestedOf, resetRequests, serveCueFiles, setUpCuePage, started, tearDownCuePage } from './cue-harness'
import { stubScreen, viewWithSessions, type EventOverrides } from './event-page'
import { afterResult, FIRST, halo, members, mount, openRound, played, SESSION, serveState, STARTED, team, unmountPage, type Setup } from './event-page-states'

// The Standings' sounds on the Event page (#741, spec #718): they tell nobody about the
// Round's game or the Hidden wheel. The cues' rules are test/unit/standings-cues.test.ts; the audio context is
// the fake of test/fake-audio.ts and the clock is the device's.

const RUNNING_ONE = SESSION(1, FIRST, { startedAt: STARTED })
const STANDINGS_FILES = cueFilesOf(['standings'])

serveCueFiles()

/** The Standings' sounds that started, in order: [id, seconds on the audio clock]. */
const sounds = () => started().filter(source => String(source.id).startsWith('lb-')).map(source => [String(source.id), source.startedAt!] as const)
const idsStarted = () => sounds().map(([id]) => id)
/** The sounds' ids and their delays after the first, in ms: the beats of one sequence, whatever the clock. */
const beats = () => ({ ids: idsStarted(), delays: sounds().map(([, at]) => (at - sounds()[0]![1]) * 1000) })

const beforeResult: EventOverrides = {
  rounds: [openRound],
  results: [],
  standings: [{ team: 1, rank: 1, points: 0 }, { team: 2, rank: 1, points: 0 }],
  end: { played: 0, gameCount: 6, complete: false, tie: null, decided: false, finish: null, lastGame: null },
}
/** The first Result gives Team 2 three points and the lead. */
const afterThree: EventOverrides = {
  ...afterResult,
  results: [{ ...played, places: [{ team: 2, place: 1, points: 3, score: null }, { team: 1, place: 2, points: 0, score: null }] }],
  standings: [{ team: 2, rank: 1, points: 3 }, { team: 1, rank: 2, points: 0 }],
  end: { played: 1, gameCount: 6, complete: false, tie: null, decided: false, finish: null, lastGame: null },
}

type Served = ReturnType<typeof serveState>
const serveResult = (host = false, overrides: EventOverrides = beforeResult) => serveState({ sessions: [RUNNING_ONE], missing: 0, phase: 'running', running: 0, host, overrides })
/** The Host enters a Result while the page is open: the next read of the Event has it. */
async function readsResult(served: Served, overrides: EventOverrides = afterThree, { host = false, phase = 'running', sessions = [RUNNING_ONE] }: { host?: boolean, phase?: string, sessions?: Setup['sessions'] } = {}) {
  served.set(viewWithSessions(served.slug, sessions, 0, {
    event: { phase, isHost: host }, settings: defaultSettings(), teams: [team(1), team(2)], members: members(), runningSessionId: `session-${served.slug}-0`, ...overrides,
  }))
  await refreshEvent(served.slug)
  await flushPromises()
}

beforeEach(() => {
  setUpCuePage()
  stubScreen(true)
})

afterEach(() => {
  unmountPage()
  tearDownCuePage()
})

// Secrecy (CODING_STANDARDS § Secrecy): the cues read ranks, points and team positions of the viewer's own read, never the Round's game or the
// Event's settings. The same change with other games, and with a Hidden wheel, sounds and requests the same.
describe('the Standings\' sounds and Secrecy', () => {
  async function runWith(game: typeof halo, settings = defaultSettings()) {
    resetRequests()
    FakeAudioContext.instances = []
    const served = serveResult(false, { ...beforeResult, settings })
    await mount(served.slug)
    await filesReady('standings')
    await readsResult(served, { ...afterThree, settings, results: [{ ...afterThree.results![0]!, game }] })
    await vi.waitFor(() => expect(idsStarted()).toContain('lb-winner'))
    await quiet()
    const result = { beats: beats(), files: requestedOf('standings') }
    unmountPage()
    return result
  }

  it('are the same with another Round game and with a Hidden wheel setting on the Event', async () => {
    const plain = await runWith(halo)
    const other = await runWith({ ...halo, id: 'g-kart', name: 'Kart', suitabilities: [], price: null })
    const hidden = await runWith({ ...halo, id: 'g-other', name: 'Anderes' }, { ...defaultSettings(), hiddenWheel: true })

    expect(plain.beats.ids).toEqual(['lb-swap', 'lb-count', 'lb-count', 'lb-count', 'lb-winner'])
    for (const run of [other, hidden]) {
      expect(run.beats.ids).toEqual(plain.beats.ids)
      // The same delays, give or take the time the test's own calls take.
      run.beats.delays.forEach((delay, index) => expect(Math.abs(delay - plain.beats.delays[index]!)).toBeLessThan(25))
      expect(run.files).toEqual(plain.files)
    }
    expect(plain.files).toEqual([...STANDINGS_FILES].sort())
  })
})
