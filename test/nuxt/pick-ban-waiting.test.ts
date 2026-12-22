import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PickBanWaiting from '~/components/rounds/PickBanWaiting.vue'
import { drawSpins, NEW_PICK_MS } from '~/utils/rounds/pick-ban-stage'
import type { BoardTeam, EventView, MemberView } from '~~/shared/event'
import type { PoolGameFace } from '~~/shared/game'
import { defaultSettings } from '~~/shared/settings'
import type { PickBanLastView, PickBanView } from '~~/shared/stage'
import { bracketRead } from './bracket-view'
import { memberView, viewWithSessions } from './event-page'
import { ffaParties, LONG_NAME, withParties } from './ffa-parties'

// „Warten aufs Spielen“ (#1070, spec #1066 stories 25 to 31, 25-pick-und-ban § WaitingPicks, frames A1 to D5): the waiting picks with the Parties that
// picked them, „Neu“ after a reveal, the Host's „Spielen“ and „Herausnehmen“ with its confirm, the lock while a turn runs or the places are drawn and while
// the game that decides a Tie is to be played, the note for more picks than games left, the empty notes and the strip of the games played.

const T = Date.parse('2090-11-30T20:00:00.000Z')
const iso = (ms: number) => new Date(ms).toISOString()
const game = (id: string, name: string): PoolGameFace => ({ id, name, imageUrl: null, youtubeId: null, price: null, storeUrl: null, playersMin: 2, playersMax: 4, suitabilities: [] })
const POOL = [game('g1', 'Laser-Lama'), game('g2', 'Mondbasis Mia'), game('g3', 'Nebelhafen'), game('g4', 'Würfelwerk'), game('g6', LONG_NAME)]
const TEAMS: BoardTeam[] = [{ position: 1, name: 'Wilde Gurken' }, { position: 2, name: 'Nacht Eulen' }, { position: 3, name: 'Rote Socken' }]
type Viewer = 'player' | 'stands' | 'host'
const VIEWER_ID: Record<Viewer, string> = { player: 'u-mats', stands: 'u-ole', host: 'u-sanne' }
const MEMBERS: MemberView[] = [
  memberView({ id: 'u-sanne', name: 'Sanne', isHost: true }),
  memberView({ id: 'u-mats', name: 'Mats', zone: 'team', team: 1 }),
  memberView({ id: 'u-kiki', name: 'Kiki', zone: 'team', team: 2 }),
  memberView({ id: 'u-ole', name: 'Ole' }),
]

const pick = (gameId: string, by: number[], at = T - 600_000) => ({ gameId, by, at: iso(at) })
function pickBan(fields: Partial<PickBanView> = {}): PickBanView {
  return { open: ['g2', 'g3'], banned: [], waiting: [pick('g1', [2]), pick('g4', [1, 3])], places: 1, started: 1, parties: [1, 2, 3], tieGame: false, turn: null, last: null, start: null, tieSpin: null, ...fields }
}

interface Setup { viewer?: Viewer, now?: number, fields?: Partial<EventView>, ffa?: boolean }
function viewOf(pb: PickBanView, { viewer = 'player', fields = {}, ffa = false }: Setup = {}): EventView {
  const parties = ffaParties(['Pia', LONG_NAME, null], 1)
  const view = viewWithSessions('pb', [{ startsAt: iso(T - 3_600_000), number: null, startedAt: iso(T - 3_600_000) }], 0, {
    event: { phase: 'running', isHost: viewer === 'host' },
    settings: { ...defaultSettings(), selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 60, gameCount: 4, ...(ffa ? { format: 'ffa', teamCount: 3, teamSize: 1 } : { teamCount: 3 }) },
    teams: ffa ? [...parties.teams] : TEAMS,
    members: ffa ? [...(parties.members as MemberView[]), memberView({ id: 'u-sanne', name: 'Sanne', isHost: true })] : MEMBERS,
    pool: POOL,
    pickBan: pb,
    ...fields,
  }) as unknown as EventView
  return { ...view, viewerId: ffa ? (parties.viewerId ?? '') : VIEWER_ID[viewer] }
}

let play = vi.fn(async (_gameId: string) => true)
let takeOut = vi.fn(async (_gameId: string) => true)
let clock = T
const mounted: { unmount: () => void }[] = []

async function mount(pb: PickBanView, setup: Setup = {}) {
  play = vi.fn(async (_gameId: string) => true)
  takeOut = vi.fn(async (_gameId: string) => true)
  clock = setup.now ?? T
  const view = viewOf(pb, setup)
  const page = await mountSuspended(PickBanWaiting, {
    props: { view, serverNow: () => clock, play, takeOut },
    global: setup.ffa ? withParties({ format: 'ffa', teams: view.teams, members: view.members, viewerId: view.viewerId }) : undefined,
    attachTo: document.body,
  })
  mounted.push(page)
  await flushPromises()
  return page
}
type Page = Awaited<ReturnType<typeof mount>>
const text = (page: Page) => page.text().replace(/\s+/g, ' ')
const items = (page: Page) => page.findAll('[data-waiting]')

beforeEach(() => {
  useState('toasts').value = []
})
afterEach(() => {
  mounted.splice(0).forEach(page => page.unmount())
  document.body.innerHTML = ''
})

describe('the waiting picks', () => {
  it('lists every pick with the Parties that picked it, the viewer’s own as „euch“, and its count and free places', async () => {
    const page = await mount(pickBan())

    expect(page.get('h2').text()).toBe('Warten aufs Spielen')
    expect(page.get('[data-pill="waiting"]').text()).toBe('2 warten')
    expect(page.get('[data-pill="places"]').text()).toBe('1 Platz frei')
    expect(text(page)).toContain('Sanne entscheidet, welches Spiel als Nächstes läuft. Es startet mit seinem Clip, ohne Veto-Fenster.')
    expect(items(page).map(item => item.attributes('aria-label'))).toEqual(['Laser-Lama, Pick von Nacht Eulen', 'Würfelwerk, Pick von Wilde Gurken und Rote Socken'])
    expect(text(page)).toContain('Pick von euch und Rote Socken')
    expect(page.findAll('[data-play]')).toHaveLength(0)
  })

  it('names the own Party „dir“ in free-for-all, and keeps the longest name whole', async () => {
    const page = await mount(pickBan({ waiting: [pick('g6', [1, 2])] }), { ffa: true })
    expect(text(page)).toContain(LONG_NAME)
    expect(text(page)).toMatch(/Pick von (dir und .+|.+ und dir)/)
  })

  it('says nothing waits yet, the Host to start a Pick turn', async () => {
    const player = await mount(pickBan({ waiting: [] }))
    expect(player.get('[data-empty]').text()).toBe('Noch wartet kein Pick. Nach dem nächsten Pick-Zug landen die Picks hier.')
    expect(player.get('[data-pill="waiting"]').text()).toBe('0 warten')
    const host = await mount(pickBan({ waiting: [] }), { viewer: 'host' })
    expect(host.get('[data-empty]').text()).toBe('Noch wartet kein Pick. Starte einen Pick-Zug, dann landen die Picks hier.')
  })

  it('counts the places of a Tournament bracket without the game a Walkover took (#693)', async () => {
    const read = bracketRead({ names: ['Rot', 'Blau', 'Grün', 'Gelb', 'Pink'], walkovers: { 1: 4 }, rounds: [[2, 1]], settings: { selectionMode: 'pick_ban', vetoAllowance: null } })
    const page = await mount(pickBan({ waiting: [pick('g1', [2])], started: 1, places: 0 }), { fields: read as Partial<EventView> })

    // Five Parties play four games, three after the Walkover: one is played, one waits.
    expect(page.get('[data-pill="places"]').text()).toBe('1 Platz frei')
    expect(page.find('[data-over]').exists()).toBe(false)
  })

  it('marks a pick „Neu“ for ten seconds after its reveal, and after its place in a draw', async () => {
    const fresh = await mount(pickBan({ waiting: [pick('g1', [2], T - 2000), pick('g4', [1])] }))
    expect(fresh.findAll('[data-new]').map(item => item.attributes('data-game'))).toEqual(['g1'])
    expect(fresh.get('[data-new-pill]').text()).toBe('Neu')

    const old = await mount(pickBan({ waiting: [pick('g1', [2], T - NEW_PICK_MS)] }))
    expect(old.findAll('[data-new]')).toHaveLength(0)

    const draw: PickBanLastView = { id: 't2', kind: 'pick', outcome: 'revealed', at: iso(T), choices: [], draw: { places: 1, games: ['g1', 'g3'], order: ['g1'] } }
    const stop = drawSpins(draw.draw!, draw.at)[0]!.stopAt
    const drawing = await mount(pickBan({ waiting: [pick('g1', [2], T)], last: draw }), { now: stop - 1 })
    expect(drawing.findAll('[data-new]')).toHaveLength(0)
    const placed = await mount(pickBan({ waiting: [pick('g1', [2], T)], last: draw }), { now: stop + 1 })
    expect(placed.findAll('[data-new]')).toHaveLength(1)
  })

  it('shows the games played and the one running as a strip', async () => {
    const results = [{ roundId: 'r1', number: 1, game: { ...POOL[1]!, clipStart: 0, clipLength: 30 } }] as unknown as EventView['results']
    const rounds = [{ id: 'r2', startedAt: iso(T), setAt: iso(T), game: { ...POOL[2]!, clipStart: 0, clipLength: 30 } }] as unknown as EventView['rounds']
    const page = await mount(pickBan({ started: 2 }), { fields: { results, rounds } })

    expect(page.findAll('[data-played-game]').map(chip => [chip.attributes('data-played-game'), chip.text()])).toEqual([['done', '1Mondbasis Mia'], ['running', '2Nebelhafen']])
    const none = await mount(pickBan({ started: 0 }))
    expect(none.find('[data-played]').exists()).toBe(false)
  })

  it('says when more picks wait than games are left, and when none is left to play', async () => {
    const over = await mount(pickBan({ waiting: [pick('g1', [2]), pick('g4', [1]), pick('g3', [3])], started: 2, places: 0 }))
    expect(over.get('[data-over]').text()).toBe('3 Picks warten, aber es fehlen nur noch 2 Spiele bis 4. Alle bleiben im Angebot, bis die Session 4 Spiele hat.')
    const one = await mount(pickBan({ started: 3, places: 0 }))
    expect(one.get('[data-over]').text()).toContain('es fehlt nur noch 1 Spiel bis 4')
    const full = await mount(pickBan({ started: 4, places: 0 }))
    expect(full.get('[data-over]').text()).toBe('Alle 4 Spiele sind gestartet. Die wartenden Picks werden nicht mehr gespielt.')
    const fits = await mount(pickBan())
    expect(fits.find('[data-over]').exists()).toBe(false)
  })
})

describe('the Host’s actions', () => {
  it('plays a pick with „Spielen“ and takes one out after the confirm', async () => {
    const page = await mount(pickBan(), { viewer: 'host' })
    expect(text(page)).toContain('Du entscheidest, welches Spiel als Nächstes läuft.')

    await page.findAll('[data-play]')[1]!.trigger('click')
    expect(play).toHaveBeenCalledWith('g4')

    await page.findAll('[data-take-out]')[0]!.trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('Laser-Lama herausnehmen?')
    expect(document.body.textContent).toContain('Laser-Lama fliegt aus dem Pool und wird heute nicht gespielt. Sein Platz ist wieder frei.')
    expect(takeOut).not.toHaveBeenCalled()
    const confirm = [...document.body.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Herausnehmen' && !button.hasAttribute('data-take-out'))
    confirm!.click()
    await flushPromises()
    expect(takeOut).toHaveBeenCalledWith('g1')
    expect(document.body.textContent).not.toContain('Laser-Lama herausnehmen?')
  })

  it('locks both while a turn runs and while the places are drawn, with the reason', async () => {
    const turn = { id: 't1', kind: 'ban' as const, startedAt: iso(T - 1000), endsAt: iso(T + 59_000), parties: [1, 2], own: null }
    const running = await mount(pickBan({ turn }), { viewer: 'host' })
    expect(running.findAll('[data-play]').every(button => button.attributes('aria-disabled') === 'true')).toBe(true)
    expect(running.findAll('[data-take-out]').every(button => button.attributes('aria-disabled') === 'true')).toBe(true)
    expect(running.get('[data-lock]').text()).toBe('Geht wieder, wenn der Zug vorbei ist.')
    await running.findAll('[data-play]')[0]!.trigger('click')
    await running.findAll('[data-take-out]')[0]!.trigger('click')
    expect(play).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('herausnehmen?')

    const draw: PickBanLastView = { id: 't2', kind: 'pick', outcome: 'revealed', at: iso(T), choices: [], draw: { places: 1, games: ['g2', 'g3'], order: ['g2'] } }
    const drawing = await mount(pickBan({ last: draw }), { viewer: 'host', now: T + 1000 })
    expect(drawing.get('[data-lock]').text()).toBe('Geht wieder, wenn der Zug vorbei ist.')
    const done = await mount(pickBan({ last: draw }), { viewer: 'host', now: T + 60_000 })
    expect(done.find('[data-lock]').exists()).toBe(false)
  })

  it('says why a pick cannot be played when the read refuses the set, and still takes it out', async () => {
    const setGame = { rejection: 'game_count_reached' as const, spinRejection: null, respin: false, left: [], banned: [], poolWarning: null }
    const page = await mount(pickBan({ started: 4, places: 0 }), { viewer: 'host', fields: { setGame } })
    expect(page.findAll('[data-play]')[0]!.attributes('aria-disabled')).toBe('true')
    expect(page.findAll('[data-take-out]')[0]!.attributes('aria-disabled')).toBeUndefined()
    expect(page.get('[data-lock]').text()).toBe('Alle Spiele dieses Events sind schon gestartet.')
  })

  it('offers no pick while the game that decides a Tie is still to be played', async () => {
    const page = await mount(pickBan({ tieGame: true }), { viewer: 'host' })
    expect(page.findAll('[data-play]')).toHaveLength(0)
    expect(page.findAll('[data-take-out]')).toHaveLength(0)
    expect(page.get('[data-lock]').text()).toBe('Erst wird das Spiel gespielt, das den Gleichstand entscheidet.')
  })
})
