import { registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cueFilesOf } from '~/utils/sound/sound-cues'
import type { Place } from '~~/shared/board'
import type { MemberView } from '~~/shared/event'
import { defaultSettings, type EventSettings } from '~~/shared/settings'
import { FakeAudioContext } from '../fake-audio'
import { kitty } from './auth'
import { cueLog, filesReady, requestedOf, resetRequests, serveCueFiles, setUpCuePage, started, tearDownCuePage } from './cue-harness'
import { LARSI, memberView, SANNE, stubScreen, viewWithSessions, type EventOverrides } from './event-page'
import { FIRST, halo, mount, mountedPage, SESSION, serveState, team, unmountPage } from './event-page-states'

// The Game board's sounds on the Event page (#742, spec #718): they tell nobody about the
// Hidden wheel. The group's rule is test/unit/board-cues.test.ts; the audio context is the fake of test/fake-audio.ts and the
// cue log is the staging build's.

const BOARD_FILES = cueFilesOf(['board'])
const SETTINGS: EventSettings = { ...defaultSettings(), teamCount: 2, teamSize: 2 }
const STANDS: Place = { zone: 'stands' }

serveCueFiles()

/** The Game board's sounds that started, in order. */
const dragSounds = () => started().map(source => String(source.id)).filter(id => id.startsWith('drag-'))
const dragLog = () => cueLog().filter(entry => entry.id.startsWith('drag-'))
const logged = () => dragLog().map(entry => entry.id)

const standings = [{ team: 1, rank: 1, points: 0 }, { team: 2, rank: 1, points: 0 }]
const end = { played: 0, gameCount: 6, complete: false, tie: null, decided: false, finish: null, lastGame: null }

/** What the Event read holds while Team choice is open: Kitty (the viewer), Larsi and Sanne (the Host), seated as the test says. */
const readOf = (slug: string, { host = false, seats = [STANDS, STANDS, STANDS], settings = SETTINGS as EventSettings | null, phase = 'poll', overrides = {} }: { host?: boolean, seats?: Place[], settings?: EventSettings | null, phase?: string, overrides?: EventOverrides } = {}) => {
  const seat = (id: string, name: string, isHost: boolean, at: Place): MemberView => memberView({ id, name, isHost, zone: at.zone, team: at.zone === 'team' ? at.team : null })
  return viewWithSessions(slug, [SESSION(1, FIRST)], 0, {
    event: { phase, isHost: host },
    settings,
    teams: settings ? [team(1), team(2)] : [],
    teamChoiceOpen: true,
    members: [seat(kitty.id, 'Kitty', false, seats[0]!), seat(LARSI, 'Larsi', false, seats[1]!), seat(SANNE, 'Sanne', true, seats[2]!)],
    standings: settings ? standings : null,
    end: settings ? end : null,
    ...overrides,
  })
}

interface Served { slug: string, set: (next: ReturnType<typeof readOf>) => void, posted: { userId: string, to: Place }[], answer: { current: (body: { userId: string, to: Place }) => unknown } }

function serveBoard(options: { host?: boolean, seats?: Place[], settings?: EventSettings | null, phase?: string, overrides?: EventOverrides } = {}): Served {
  const served = serveState({ sessions: [SESSION(1, FIRST)], missing: 0 })
  served.set(readOf(served.slug, options))
  const posted: Served['posted'] = []
  const answer: Served['answer'] = { current: body => ({ userId: body.userId, to: body.to }) }
  registerEndpoint(`/api/e/${served.slug}/move`, {
    method: 'POST',
    handler: async (event) => {
      const body = await readBody(event) as { userId: string, to: Place }
      posted.push(body)
      return answer.current(body)
    },
  })
  return { ...served, posted, answer }
}

const ZONES: Record<string, { left: number, top: number }> = {
  'team-1': { left: 0, top: 0 },
  'team-2': { left: 300, top: 0 },
  'stands': { left: 0, top: 300 },
}
const rectAt = (left: number, top: number, size = 200) => ({ left, top, right: left + size, bottom: top + size, x: left, y: top, width: size, height: size, toJSON: () => ({}) }) as DOMRect

/** Gives every zone a place on the page and every person the place of their zone, as a browser would lay them out. */
function layOutBoard() {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const zone = this.getAttribute('data-drop-zone') ?? this.closest('[data-drop-zone]')?.getAttribute('data-drop-zone')
    const at = zone ? ZONES[zone] : undefined
    if (!at) return rectAt(0, 0, 0)
    return this.hasAttribute('data-user-id') ? rectAt(at.left + 20, at.top + 40, 40) : rectAt(at.left, at.top)
  })
}

const pointer = (type: 'pointermove' | 'pointerup', x: number, y: number) => window.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true }))
const person = (userId: string) => mountedPage()!.get(`[data-user-id="${userId}"]`)
const press = (userId: string, x = 20, y = 340) => person(userId).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y })
const TEAM_ORANGE = [350, 50] as const

async function open(served: Served) {
  await mount(served.slug)
  await filesReady('board')
}

beforeEach(() => {
  setUpCuePage({ staging: true })
  stubScreen(true)
  layOutBoard()
})

afterEach(() => {
  unmountPage()
  tearDownCuePage()
})

// Secrecy (CODING_STANDARDS § Secrecy): the group's rule reads `standings` and the phase, never the wheel, the Round's game or the settings'
// secrets. The same own drop with a Hidden wheel setting and a drawn game, and with no wheel, requests and sounds the same.
describe('the Game board\'s sounds and Secrecy', () => {
  async function dropWith(overrides: EventOverrides, settings: EventSettings) {
    resetRequests()
    FakeAudioContext.instances = []
    const served = serveBoard({ settings, overrides })
    await open(served)
    await press(kitty.id)
    pointer('pointermove', ...TEAM_ORANGE)
    pointer('pointerup', ...TEAM_ORANGE)
    await vi.waitFor(() => expect(dragSounds()).toEqual(['drag-pick', 'drag-snap']))
    const result = { files: requestedOf('board'), started: dragSounds(), logged: logged() }
    unmountPage()
    stubScreen(true)
    return result
  }

  it('are the same with a Hidden wheel setting and a drawn game as with no wheel', async () => {
    const plain = await dropWith({}, SETTINGS)
    const hidden = await dropWith({ rounds: [{ id: 'r1', startedAt: FIRST, setAt: FIRST, game: halo }] }, { ...SETTINGS, hiddenWheel: true })

    expect(hidden).toEqual(plain)
    expect(plain.files).toEqual([...BOARD_FILES].sort())
  })
})
