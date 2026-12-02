import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { RoomSocketOptions } from '~/utils/event/room-socket'
import { defaultSettings } from '~~/shared/settings'
import { envelope, type RoomMessage } from '~~/shared/realtime'
import type { PickBanView } from '~~/shared/stage'
import { kitty, signInAs } from './auth'
import { clickButton, clickHostAction, dialog, memberView, restoreScreen, stubScreen, viewWithSessions } from './event-page'

// Pick & Ban follows the room (#1069, spec #1066 story 10 and § Secrecy): a turn's start, reveal and cancel arrive as `event.changed`, a teammate's choice as
// the named `turn.chosen`; each makes the page read the Event again, and the stage shows the new state without a reload. The socket is a fake the test sends on.
const { sockets, createRoomSocket } = vi.hoisted(() => {
  const sockets: { options: RoomSocketOptions }[] = []
  return {
    sockets,
    createRoomSocket: vi.fn((options: RoomSocketOptions) => {
      const socket = { options, close: vi.fn(), reconnect: vi.fn(), send: vi.fn() }
      sockets.push(socket)
      return socket
    }),
  }
})
mockNuxtImport('createRoomSocket', () => createRoomSocket)

const NOW = Date.now()
const iso = (ms: number) => new Date(ms).toISOString()
const calm: PickBanView = { open: ['g1', 'g2', 'g3'], banned: [], waiting: [], places: 3, started: 0, parties: [1, 2], tieGame: false, turn: null, last: null, start: null, tieSpin: null }
const turn = (state: 'open' | 'party_chose'): PickBanView => ({ ...calm, turn: { id: 't1', kind: 'ban', startedAt: iso(NOW - 1000), endsAt: iso(NOW + 59_000), parties: [1, 2], own: { team: 1, state, gameId: null } } })
const revealed: PickBanView = {
  ...calm,
  open: ['g1', 'g3'],
  banned: [{ id: 'g2', name: 'Mondbasis Mia' }],
  last: { id: 't1', kind: 'ban', outcome: 'revealed', at: iso(NOW), draw: null, choices: [{ team: 1, game: { id: 'g2', name: 'Mondbasis Mia' }, result: 'banned' }, { team: 2, game: null, result: null }] },
}

let testNumber = 0
function serve(host = false) {
  testNumber += 1
  const slug = `pick-ban-live-${testNumber}`
  const served = { reads: 0, pickBan: calm, cancels: 0, starts: [] as unknown[], sets: [] as unknown[], left: [] as string[] }
  // The Host reads the pool whole (with its notes), a Member its faces.
  const pool = ['Laser-Lama', 'Mondbasis Mia', 'Nebelhafen'].map((name, index) => ({ id: `g${index + 1}`, name, imageUrl: null, youtubeId: null, price: null, storeUrl: null, playersMin: 2, playersMax: 4, suitabilities: [], ...(host ? { notes: null, archived: false, clipStart: 0, clipLength: 30, tags: [] } : {}) }))
  registerEndpoint(`/api/e/${slug}`, {
    method: 'GET',
    handler: () => {
      served.reads += 1
      return viewWithSessions(slug, [{ number: null, startsAt: iso(NOW - 3_600_000), startedAt: iso(NOW - 3_600_000) }], 0, {
        event: { phase: 'running', isHost: host },
        settings: { ...defaultSettings(), selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 60 },
        teams: [{ position: 1, name: 'Wilde Gurken' }, { position: 2, name: 'Nacht Eulen' }],
        members: [memberView({ id: kitty.id, name: 'Kitty', zone: 'team', team: 1 }), memberView({ id: 'u-bo', name: 'Bo', zone: 'team', team: 2 }), memberView({ id: 'u-sanne', name: 'Sanne', isHost: true })],
        runningSessionId: `session-${slug}-0`,
        pool,
        pickBan: host ? { ...served.pickBan, start: served.pickBan.start ?? { ban: null, pick: null } } : served.pickBan,
        setGame: host ? { rejection: served.pickBan.turn ? 'turn_running' : null, spinRejection: 'no_wheel', respin: false, left: served.left, banned: [], poolWarning: null } : null,
      })
    },
  })
  registerEndpoint(`/api/e/${slug}/turns`, { method: 'POST', handler: async (event) => {
    served.starts.push(await readBody(event))
    return { turnId: 't1', kind: 'pick', startedAt: iso(NOW), endsAt: iso(NOW + 60_000) }
  } })
  registerEndpoint(`/api/e/${slug}/rounds`, { method: 'POST', handler: async (event) => {
    served.sets.push(await readBody(event))
    return { roundId: 'r1' }
  } })
  registerEndpoint(`/api/e/${slug}/turns/t1`, { method: 'DELETE', handler: () => {
    served.cancels += 1
    return { turnId: 't1' }
  } })
  registerEndpoint(`/api/e/${slug}/activity`, { method: 'GET', handler: () => ({ entries: [], next: null }) })
  registerEndpoint(`/api/e/${slug}/room`, { method: 'POST', handler: () => ({ url: 'https://rt.test', room: `event-id-${slug}`, token: 'token' }) })
  return { slug, served }
}

const send = (message: RoomMessage) => sockets.at(-1)!.options.onMessage(JSON.stringify(envelope(message, Date.now())))
const mounted: { unmount: () => void }[] = []

describe('Pick & Ban follows the room', () => {
  beforeEach(() => {
    signInAs(kitty)
    stubScreen(true)
    sockets.length = 0
    useRuntimeConfig().public.realtimeUrl = 'https://rt.test'
  })
  afterEach(() => {
    for (const page of mounted.splice(0)) page.unmount()
    useRuntimeConfig().public.realtimeUrl = ''
    restoreScreen()
  })

  it('shows a turn the Host starts, a teammate\'s choice and the reveal, each on its room message', async () => {
    const { slug, served } = serve()
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    mounted.push(page)
    await vi.waitFor(() => expect(sockets.length).toBeGreaterThan(0))
    const block = () => page.find('[data-pick-ban]')
    await vi.waitFor(() => expect(block().attributes('data-face')).toBe('calm'))

    served.pickBan = turn('open')
    send({ type: 'event.changed' })
    await vi.waitFor(() => expect(block().find('h2').text()).toBe('Bannt ein Spiel'))
    expect(block().findAll('[data-hold]')).toHaveLength(3)

    served.pickBan = turn('party_chose')
    send({ type: 'turn.chosen', turnId: 't1', team: 1 })
    await vi.waitFor(() => expect(block().find('h2').text()).toBe('Eure Partei hat gewählt'))
    expect(block().findAll('[data-hold]')).toHaveLength(0)

    served.pickBan = revealed
    send({ type: 'event.changed' })
    await vi.waitFor(() => expect(block().attributes('data-face')).toBe('reveal'))
    expect(block().find('h2').text()).toBe('1 Spiel gebannt')
    expect(block().get('[data-result]').attributes('aria-label')).toBe('Mondbasis Mia, Gebannt von euch: Raus')
  })
})

// The Host's dock under Pick & Ban (#1069, 25-pick-und-ban § HostDock): the two starts, the running turn as a disabled primary with „Zug abbrechen“ beside
// it, and the cancel only after the confirm.
describe('the Host dock under Pick & Ban', () => {
  const pill = (page: { element: Element }) => [...page.element.querySelectorAll('[role="toolbar"][aria-label="Host-Steuerung"] button')].map(button => button.textContent?.replace(/\s+/g, ' ').trim())

  beforeEach(() => {
    signInAs(kitty)
    stubScreen(true)
    useState('toasts').value = []
    document.body.innerHTML = ''
  })
  afterEach(() => {
    for (const page of mounted.splice(0)) page.unmount()
    restoreScreen()
  })

  it('offers „Picken starten“ with „Bannen starten“ beside it, and starts a pick turn', async () => {
    const { slug, served } = serve(true)
    const page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    mounted.push(page)

    await vi.waitFor(() => expect(pill(page).slice(0, 2)).toEqual(['Picken starten', 'Bannen starten']))
    await clickHostAction(page, 'Picken starten')
    await vi.waitFor(() => expect(served.starts).toEqual([{ kind: 'pick' }]))
  })

  it('shows the running turn counting down, and cancels it only after the confirm', async () => {
    const { slug, served } = serve(true)
    served.pickBan = turn('open')
    const page = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body })
    mounted.push(page)

    await vi.waitFor(() => expect(pill(page)[0]).toMatch(/^Bann-Zug läuft · 0:5\d$/))
    expect(pill(page)[1]).toBe('Zug abbrechen')
    await clickHostAction(page, 'Zug abbrechen')
    const modal = dialog()!
    expect(modal.textContent).toContain('Bann-Zug abbrechen?')
    expect(modal.textContent).toContain('Nichts aus diesem Zug zählt.')
    expect(served.cancels).toBe(0)

    await clickButton(modal, 'Zug abbrechen')
    await vi.waitFor(() => expect(served.cancels).toBe(1))
  })
})

// „Spiel starten“ (#1070, 25-pick-und-ban § HostDock, § NextGamePicker, frames D1 and F3): while picks wait it is the dock's primary and opens the waiting
// picks alone; „Nächstes Spiel setzen“ lists the waiting picks, tagged „Wartet“, before the open games, tagged „Offen“.
describe('the waiting picks in the Host dock', () => {
  const pill = (page: { element: Element }) => [...page.element.querySelectorAll('[role="toolbar"][aria-label="Host-Steuerung"] button')].map(button => button.textContent?.replace(/\s+/g, ' ').trim())
  const waitingView: PickBanView = { ...calm, open: ['g2', 'g3'], waiting: [{ gameId: 'g1', by: [2], at: iso(NOW - 600_000) }], places: 2 }

  beforeEach(() => {
    signInAs(kitty)
    stubScreen(true)
    useState('toasts').value = []
    document.body.innerHTML = ''
  })
  afterEach(() => {
    for (const page of mounted.splice(0)) page.unmount()
    restoreScreen()
  })

  it('offers „Spiel starten“ with „Picken starten“ beside it, and starts the waiting pick chosen in the sheet', async () => {
    const { slug, served } = serve(true)
    served.pickBan = waitingView
    served.left = ['g1', 'g2', 'g3']
    const page = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body })
    mounted.push(page)

    await vi.waitFor(() => expect(pill(page).slice(0, 2)).toEqual(['Spiel starten', 'Picken starten']))
    await clickHostAction(page, 'Spiel starten')
    const sheet = dialog()!
    expect(sheet.textContent).toContain('Welches Spiel kommt jetzt?')
    expect(sheet.textContent).toContain('Es startet für alle mit seinem Clip, ohne Veto-Fenster.')
    expect([...sheet.querySelectorAll('[data-section]')].map(section => section.getAttribute('data-section'))).toEqual(['waiting'])
    expect(sheet.textContent).toContain('Laser-Lama')
    expect(sheet.textContent).not.toContain('Mondbasis Mia')

    const select = sheet.querySelector<HTMLButtonElement>('[data-section="waiting"] button[aria-label="Laser-Lama auswählen"]')
    select!.click()
    await new Promise(resolve => setTimeout(resolve))
    await clickButton(dialog(), 'Spiel starten')
    await vi.waitFor(() => expect(served.sets).toEqual([{ gameId: 'g1', vetoAllowed: false }]))
  })

  it('lists the waiting picks before the open games in „Nächstes Spiel setzen“, each with its tag', async () => {
    const { slug, served } = serve(true)
    served.pickBan = waitingView
    served.left = ['g1', 'g2', 'g3']
    const page = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body })
    mounted.push(page)

    await vi.waitFor(() => expect(pill(page)[0]).toBe('Spiel starten'))
    await clickHostAction(page, 'Nächstes Spiel setzen')
    const sheet = dialog()!
    expect(sheet.textContent).toContain('Das Spiel startet sofort mit seinem Clip und belegt einen Platz. Ein wartender Pick wartet dann nicht mehr.')
    expect([...sheet.querySelectorAll('[data-section]')].map(section => section.getAttribute('data-section'))).toEqual(['waiting', 'pool'])
    expect([...sheet.querySelectorAll('[data-section="waiting"] [data-tag]')].map(tag => tag.textContent?.trim())).toEqual(['Wartet'])
    expect([...sheet.querySelectorAll('[data-section="pool"] [data-tag]')].map(tag => tag.textContent?.trim())).toEqual(['Offen', 'Offen'])
  })
})
