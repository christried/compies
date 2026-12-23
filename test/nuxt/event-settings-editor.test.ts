import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EditorPage from '~/pages/e/[slug]/einstellungen.vue'
import type { BoardTeam, MemberView } from '~~/shared/event'
import type { SetGameView, SpinView, WheelView } from '~~/shared/stage'
import type { PoolGame } from '~~/shared/game'
import { defaultSettings, type EventSettings, type SettingsFloors } from '~~/shared/settings'
import { INSTANT_MARGIN_MS } from '~/composables/event/useInstantRefresh'
import { kitty, signInAs } from './auth'
import { LARSI, memberView, SANNE, serve, view } from './event-page'

// The settings editor (#147): the stepper's steps 2 to 7 on an Event that exists, prefilled.

const kart = poolGame(1, 'Mario Kart')
const pong = poolGame(2, 'Pong')

const seated = (id: string, zone: 'stands' | 'team', team: number | null = null): MemberView => memberView({ id, name: id.slice(-4), zone, team })

function poolGame(n: number, name: string): PoolGame {
  return { id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name, imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 8, suitabilities: ['teams'], notes: null, price: null, storeUrl: null, archived: false }
}

// The library the pool steps pick from.
const listed = vi.fn()
registerEndpoint('/api/games', {
  method: 'GET',
  handler: () => {
    listed()
    return { games: [kart, pong].map(game => ({ ...game, updatedAt: '2026-01-15T10:00:00.000Z', tags: [], archived: false })), tagsInUse: [] }
  },
})

type Page = VueWrapper
const mounted: Page[] = []
afterEach(() => {
  mounted.splice(0).forEach(page => page.unmount())
})

interface Setup {
  settings?: EventSettings | null
  phase?: string
  isHost?: boolean
  floors?: SettingsFloors | null
  pool?: PoolGame[]
  /** The Members with their seats, and the teams of the board (the Event read's `members` and `teams`, #160). */
  members?: MemberView[]
  teams?: BoardTeam[]
  /** The Host's set-game read (the live pool warning of a running Event, #234); the view's default when unset. */
  setGame?: SetGameView | null
  /** The refusal the PATCH answers with, or null to accept. */
  refuse?: { statusCode: number, statusMessage: string } | null
}

/** A fresh Event for one test with its GET and PATCH endpoints; `patched` collects the PATCH bodies. */
function setUp(setup: Setup = {}) {
  const patched = vi.fn()
  const { slug, set } = serve(s => view(s, [], {
    event: { isHost: setup.isHost ?? true, phase: setup.phase ?? 'poll' },
    settings: setup.settings === undefined ? defaultSettings() : setup.settings,
    settingsFloors: setup.floors,
    pool: setup.pool ?? [],
    members: setup.members,
    teams: setup.teams,
    setGame: setup.setGame,
  }))
  registerEndpoint(`/api/e/${slug}/settings`, {
    method: 'PATCH',
    handler: async (event) => {
      const body = await readBody(event)
      patched(body)
      if (setup.refuse) throw createError(setup.refuse)
      return { settings: body.settings }
    },
  })
  return { slug, patched, set }
}

async function mountEditor(slug: string, canHost = true): Promise<Page> {
  signInAs({ ...kitty, canHost })
  const page = await mountSuspended(EditorPage, { route: `/e/${slug}/einstellungen`, attachTo: document.body })
  mounted.push(page)
  return page
}

const cta = (page: Page) => page.get('button[type="submit"]')
const stepItems = (page: Page) => page.get('nav[aria-label="Schritte"]').findAll('li')

async function goTo(page: Page, label: string) {
  const link = stepItems(page).find(item => item.text().endsWith(label))!.get('button')
  await link.trigger('click')
}

const wheel: EventSettings = { ...defaultSettings(), teamSize: 4, gameCount: 7, selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 2, poolPreview: false }

describe('the settings editor', () => {
  beforeEach(() => {
    useState('toasts').value = []
  })

  // Free-for-all in the editor (#1055, spec #1053 stories 3 to 6): the number of Players with its Stands line, a switched Format with its own, the locks.
  describe('free-for-all', () => {
    const ffaOf4: EventSettings = { ...defaultSettings(), format: 'ffa', teamCount: 4, teamSize: 1, pointsTable: { preset: 'linear', values: [3, 2, 1, 0] }, vetoAllowance: 0 }
    const seats4 = [{ position: 1, name: null }, { position: 2, name: null }, { position: 3, name: null }, { position: 4, name: null }]

    // #1120: a Handicap's numbers name positions, so the save says who sat there when the Host set them. A Seat that was free may be taken meanwhile.
    it('says whom the Host saw beside the Handicap\'s numbers, and after a refusal shows the numbers and Players of now', async () => {
      const wheelOf3: EventSettings = { ...ffaOf4, selectionMode: 'lucky_wheel', teamCount: 3, pointsTable: { preset: 'linear', values: [2, 1, 0] }, vetoAllowance: 1, handicap: [1, 2, 3] }
      const setup: Setup = { settings: wheelOf3, teams: seats4.slice(0, 3), pool: [kart], members: [seated(LARSI, 'team', 1), seated(SANNE, 'team', 2)], refuse: { statusCode: 409, statusMessage: 'seat_changed' } }
      const { slug, patched, set } = setUp(setup)
      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')
      set(view(slug, [], { event: { isHost: true, phase: 'poll' }, settings: { ...wheelOf3, handicap: [2, 1, 3] }, pool: [kart], teams: setup.teams, members: [seated(SANNE, 'team', 1), seated(LARSI, 'team', 2)] }))

      await cta(page).trigger('click')
      await vi.waitFor(() => expect(page.text()).toContain('Auf dem Spielbrett hat sich gerade etwas geändert. Schau dir das Handicap nochmal an.'))
      expect(patched.mock.calls[0]![0]).toMatchObject({ settings: { handicap: [1, 2, 3] }, seen: [{ team: 1, userId: LARSI }, { team: 2, userId: SANNE }] })

      setup.refuse = null
      await cta(page).trigger('click')
      await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(2))
      expect(patched.mock.calls[1]![0]).toMatchObject({ settings: { handicap: [2, 1, 3] }, seen: [{ team: 1, userId: SANNE }, { team: 2, userId: LARSI }] })
    })
  })
})

// A draw's lock on the settings page lifts at its stop, not at the next poll (#261, spec N5): the page reads again when the instant passes.
describe('the settings editor during a draw', () => {
  let drawSlugs = 0

  /** A running Event whose spin stops at `stopAt` (epoch ms, the real clock: fake timers stall the page's mount); `reads` counts the Event read, `set` serves the next one. */
  function serveDraw({ stopAt, host = true, drawing = true }: { stopAt: number, host?: boolean, drawing?: boolean }) {
    const slug = `einstellungen-draw-${++drawSlugs}`
    const spin: SpinView = { roundId: 'r1', drawId: 'd1', spinStartAt: new Date(stopAt - 6000).toISOString(), stopAt: new Date(stopAt).toISOString(), slices: 3, resultIndex: 0, resultOffset: 0.5, labels: null, game: null, current: true }
    const wheelView: WheelView = { count: 3, slices: null, spin, vetoes: { left: [0, 0, 0], own: null, revealed: null, draw: null } }
    let current = { ...view(slug, [], { event: { isHost: host, phase: 'running' }, settings: wheel, wheel: wheelView }), roundBeingDrawn: drawing }
    const reads = vi.fn()
    registerEndpoint(`/api/e/${slug}`, {
      method: 'GET',
      handler: () => {
        reads()
        return current
      },
    })
    const set = (next: boolean) => {
      current = { ...current, roundBeingDrawn: next }
    }
    return { slug, reads, set }
  }

  beforeEach(() => {
    useState('toasts').value = []
  })

  it('reads nothing again for a Member, who gets the Construction page', async () => {
    const { slug, reads } = serveDraw({ stopAt: Date.now() + 500, host: false, drawing: false })
    await mountEditor(slug)
    await flushPromises()
    const before = reads.mock.calls.length

    await new Promise(resolve => setTimeout(resolve, 500 + INSTANT_MARGIN_MS + 300))

    expect(reads.mock.calls.length).toBe(before)
  })

  it('reads nothing again for a stop that had passed when the page loaded', async () => {
    const { slug, reads } = serveDraw({ stopAt: Date.now() - 1000, drawing: false })
    await mountEditor(slug)
    await flushPromises()
    const before = reads.mock.calls.length

    await new Promise(resolve => setTimeout(resolve, INSTANT_MARGIN_MS + 300))

    expect(reads.mock.calls.length).toBe(before)
  })
})
