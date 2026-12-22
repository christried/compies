import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PickBanBlock from '~/components/rounds/PickBanBlock.vue'
import PickBanRoundsLine from '~/components/rounds/PickBanRoundsLine.vue'
import { drawSpins, REVEAL_HOLD_MS } from '~/utils/rounds/pick-ban-stage'
import type { BoardTeam, EventView, MemberView } from '~~/shared/event'
import type { PoolGameFace } from '~~/shared/game'
import { defaultSettings } from '~~/shared/settings'
import type { OwnTurnState, PickBanLastView, PickBanTurnView, PickBanView } from '~~/shared/stage'
import { bracketRead } from './bracket-view'
import { leagueRead } from './league-view'
import { memberView, viewWithSessions } from './event-page'
import { ffaParties, LONG_NAME, playerId, teamWording, withParties } from './ffa-parties'
import { motion } from './motion'

// The Pick & Ban block of the stage (#1069, spec #1066 stories 7 to 24, 25-pick-und-ban § PickBanBoard, frames A1 to C6, E1, E2): what each viewer of the
// hand-off sees in each of its states, in Teams and in free-for-all. Viewers: the Player who chose (`chose`), a teammate (`mate`), a Player of a Party that
// has not chosen (`open`), a Member on the Stands (`stands`), the Host outside every Party (`hostOut`) and the Host who plays (`hostIn`). Secrecy: no
// viewer learns another Party's choice or that it has chosen before the reveal; the reveal names Parties, never the chooser.

const T = Date.parse('2090-11-30T20:00:00.000Z')
const iso = (ms: number) => new Date(ms).toISOString()

const game = (id: string, name: string): PoolGameFace => ({ id, name, imageUrl: null, youtubeId: null, price: null, storeUrl: null, playersMin: 2, playersMax: 8, suitabilities: [] })
const POOL = [game('g1', 'Laser-Lama'), game('g2', 'Mondbasis Mia'), game('g3', 'Nebelhafen'), game('g4', 'Würfelwerk'), game('g5', 'Pixel Panik'), game('g6', 'Turmbau Turbo')]

const TEAMS: BoardTeam[] = [{ position: 1, name: 'Wilde Gurken' }, { position: 2, name: 'Nacht Eulen' }, { position: 3, name: 'Käse Turbo' }]
type Viewer = 'chose' | 'mate' | 'open' | 'stands' | 'hostOut' | 'hostIn'
const VIEWER_ID: Record<Viewer, string> = { chose: 'u-mats', mate: 'u-ronja', open: 'u-kiki', stands: 'u-ole', hostOut: 'u-sanne', hostIn: 'u-sanne' }

/** Wilde Gurken (Mats, Ronja) and Nacht Eulen (Kiki, Tilo; with Sanne when the Host plays); Käse Turbo has nobody; Ole on the Stands. */
function teamMembers(viewer: Viewer): MemberView[] {
  return [
    memberView({ id: 'u-sanne', name: 'Sanne', isHost: true, zone: viewer === 'hostIn' ? 'team' : 'stands', team: viewer === 'hostIn' ? 2 : null }),
    memberView({ id: 'u-mats', name: 'Mats', zone: 'team', team: 1 }),
    memberView({ id: 'u-ronja', name: 'Ronja', zone: 'team', team: 1 }),
    memberView({ id: 'u-kiki', name: 'Kiki', zone: 'team', team: 2 }),
    memberView({ id: 'u-tilo', name: 'Tilo', zone: 'team', team: 2 }),
    memberView({ id: 'u-ole', name: 'Ole' }),
  ]
}

/** What the read says of the viewer's own Party in a turn: the chooser chose Mondbasis Mia for Wilde Gurken. */
function ownOf(viewer: Viewer): PickBanTurnView['own'] {
  const states: Partial<Record<Viewer, { team: number, state: OwnTurnState, gameId: string | null }>> = {
    chose: { team: 1, state: 'chosen', gameId: 'g2' },
    mate: { team: 1, state: 'party_chose', gameId: null },
    open: { team: 2, state: 'open', gameId: null },
    hostIn: { team: 2, state: 'open', gameId: null },
  }
  return states[viewer] ?? null
}

const turnOf = (kind: 'ban' | 'pick', own: PickBanTurnView['own'], fields: Partial<PickBanTurnView> = {}): PickBanTurnView => ({
  id: 't1', kind, startedAt: iso(T - 18_000), endsAt: iso(T + 42_000), parties: [1, 2], own, ...fields,
})

function pickBan(fields: Partial<PickBanView> = {}): PickBanView {
  return {
    open: ['g1', 'g2', 'g3', 'g4'], banned: [{ id: 'g5', name: 'Pixel Panik' }], waiting: [{ gameId: 'g6', by: [2], at: iso(T - 600_000) }],
    places: 3, started: 1, parties: [1, 2], tieGame: false, turn: null, last: null, start: null, tieSpin: null, ...fields,
  }
}

interface Setup { viewer?: Viewer, ffa?: boolean, now?: number, rounds?: EventView['rounds'], fields?: Partial<EventView> }
function viewOf(pb: PickBanView, { viewer = 'open', ffa = false, rounds = [], fields = {} }: Setup = {}): EventView {
  const host = viewer === 'hostIn' || viewer === 'hostOut'
  const parties = ffaParties(['Pia', LONG_NAME, null], viewer === 'chose' || viewer === 'mate' ? 1 : viewer === 'open' || viewer === 'hostIn' ? 2 : 0)
  const members: MemberView[] = ffa
    ? [...(parties.members as MemberView[]), memberView({ id: 'u-sanne', name: 'Sanne', isHost: true }), memberView({ id: 'u-ole', name: 'Ole' })]
    : teamMembers(viewer)
  const view = viewWithSessions('pb', [{ startsAt: iso(T - 3_600_000), number: null, startedAt: iso(T - 3_600_000) }], 0, {
    event: { phase: 'running', isHost: host },
    settings: { ...defaultSettings(), selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 60, gameCount: 5, ...(ffa ? { format: 'ffa', teamCount: 3, teamSize: 1 } : { teamCount: 3 }) },
    teams: [...(ffa ? parties.teams : TEAMS)],
    members: host && ffa && viewer === 'hostIn' ? members.map(member => (member.id === playerId(2) ? { ...member, isHost: true } : member)) : members,
    pool: POOL,
    rounds,
    pickBan: pb,
    ...fields,
  }) as unknown as EventView
  return { ...view, viewerId: ffa ? (viewer === 'stands' ? 'u-ole' : viewer === 'hostOut' ? 'u-sanne' : parties.viewerId ?? '') : VIEWER_ID[viewer] }
}

let startTurn = vi.fn(async (_kind: string) => true)
let choose = vi.fn(async (_turnId: string, _gameId: string) => true)
let lastGame = vi.fn(async () => true)
let spin = vi.fn(async () => true)
let clock = T
const mounted: { unmount: () => void }[] = []

async function mount(pb: PickBanView, setup: Setup = {}) {
  startTurn = vi.fn(async (_kind: string) => true)
  choose = vi.fn(async (_turnId: string, _gameId: string) => true)
  lastGame = vi.fn(async () => true)
  spin = vi.fn(async () => true)
  clock = setup.now ?? T
  const view = viewOf(pb, setup)
  const page = await mountSuspended(PickBanBlock, {
    props: { view, serverNow: () => clock, startTurn, choose, lastGame, spin },
    global: setup.ffa ? withParties({ format: 'ffa', teams: view.teams, members: view.members, viewerId: view.viewerId }) : undefined,
    attachTo: document.body,
  })
  mounted.push(page)
  await flushPromises()
  return page
}
type Page = Awaited<ReturnType<typeof mount>>

const text = (page: Page) => page.text().replace(/\s+/g, ' ')
const title = (page: Page) => page.get('h2').text()
const holds = (page: Page) => page.findAll('[data-hold] button')
const tile = (page: Page, team: number) => page.get(`[data-tile][data-party="${team}"]`)
const toasts = () => useState<{ text: string }[]>('toasts').value.map(entry => entry.text)

beforeEach(() => {
  useState('toasts').value = []
})
afterEach(() => {
  mounted.splice(0).forEach(page => page.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a running turn, for each viewer', () => {
  const TITLES: Record<Viewer, { teams: string, ffa: string }> = {
    open: { teams: 'Bannt ein Spiel', ffa: 'Bann ein Spiel' },
    hostIn: { teams: 'Bannt ein Spiel', ffa: 'Bann ein Spiel' },
    chose: { teams: 'Du hast für euch gebannt', ffa: 'Du hast gebannt' },
    mate: { teams: 'Eure Partei hat gewählt', ffa: '' },
    stands: { teams: 'Bann-Zug läuft', ffa: 'Bann-Zug läuft' },
    hostOut: { teams: 'Bann-Zug läuft', ffa: 'Bann-Zug läuft' },
  }

  for (const format of ['teams', 'ffa'] as const) {
    for (const viewer of Object.keys(TITLES) as Viewer[]) {
      if (format === 'ffa' && viewer === 'mate') continue
      it(`shows the ${viewer} what the turn asks of them, in ${format}`, async () => {
        const page = await mount(pickBan({ turn: turnOf('ban', ownOf(viewer)) }), { viewer, ffa: format === 'ffa' })

        expect(title(page)).toBe(TITLES[viewer][format])
        expect(page.find('[role="timer"]').text()).toBe('0:42')
        // A hold on every open game for a Party that has not chosen, none for anyone else.
        expect(holds(page)).toHaveLength(viewer === 'open' || viewer === 'hostIn' ? 4 : 0)
        // The chooser's game wears „Deine Wahl“; nobody else sees a choice.
        expect(page.findAll('[data-badge]').map(badge => badge.element.closest('[data-card]')?.getAttribute('data-card'))).toEqual(viewer === 'chose' ? ['g2'] : [])
        // Every Party the viewer is not in is a secret, the one without a Player does not count.
        const own = ownOf(viewer)?.team ?? null
        for (const team of [1, 2]) {
          if (team !== own) expect(tile(page, team).attributes('data-state')).toBe('secret')
        }
        expect(tile(page, 3).attributes('data-state')).toBe('empty')
        if (own !== null) expect(tile(page, own).attributes('data-state')).toBe({ chose: 'chosen', mate: 'mate', open: 'open', hostIn: 'open' }[viewer as 'chose'])
        expect(page.find('[data-notice]').exists()).toBe(viewer === 'stands' || viewer === 'hostOut')
        if (format === 'ffa') expect(teamWording(text(page))).toEqual([])
      })
    }
  }

  it('tells the Stands and a Host outside every Party why they only watch', async () => {
    expect((await mount(pickBan({ turn: turnOf('pick', null) }), { viewer: 'stands' })).get('[data-notice]').text()).toBe('Du schaust von der Tribüne zu. Bannen und picken können nur Parteien.')
    expect((await mount(pickBan({ turn: turnOf('pick', null) }), { viewer: 'hostOut' })).get('[data-notice]').text()).toBe('Du sitzt in keiner Partei und wählst nicht mit. Im Zug siehst du so viel wie die Tribüne.')
  })

  it('says the pick turn\'s words and its free places', async () => {
    const page = await mount(pickBan({ turn: turnOf('pick', ownOf('open')) }))

    expect(title(page)).toBe('Pickt ein Spiel')
    expect(text(page)).toContain('Pick & Ban · Pick-Zug')
    expect(text(page)).toContain('3 Plätze frei')
    expect(text(page)).toContain('Gepickte Spiele warten danach aufs Spielen.')
    expect(holds(page)[0]!.attributes('aria-label')).toBe('Laser-Lama picken, 1 Sekunde halten')
  })

  it('chooses the held game for the Party in this turn', async () => {
    vi.useFakeTimers()
    const page = await mount(pickBan({ turn: turnOf('ban', ownOf('open')) }))

    await holds(page)[2]!.trigger('pointerdown')
    await vi.advanceTimersByTimeAsync(1000)
    await flushPromises()

    expect(choose).toHaveBeenCalledWith('t1', 'g3')
  })

  it('takes the holds away when a teammate was faster, and says so without a name while a hold ran', async () => {
    const page = await mount(pickBan({ turn: turnOf('ban', ownOf('open')) }))
    await page.get('[data-hold]').trigger('pointerdown')

    await page.setProps({ view: viewOf(pickBan({ turn: turnOf('ban', { team: 2, state: 'party_chose', gameId: null }) })) })
    await flushPromises()

    expect(title(page)).toBe('Eure Partei hat gewählt')
    expect(toasts()).toEqual(['Jemand von euch war schneller.'])
    expect(text(page)).not.toMatch(/Kiki|Tilo/)
  })

  it('turns the clock hot in the last ten seconds', async () => {
    const page = await mount(pickBan({ turn: turnOf('ban', null) }), { now: T + 33_000 })

    expect(page.get('[role="timer"]').text()).toBe('0:09')
    expect(page.get('[role="timer"]').classes()).toContain('text-hot')
    expect(page.get('[data-bar]').classes()).toContain('bg-hot')
  })

  it('shows a Party seated since the start that it counts from the next turn on', async () => {
    const page = await mount(pickBan({ turn: turnOf('ban', { team: 2, state: 'not_counted', gameId: null }) }))

    expect(holds(page)).toHaveLength(0)
    expect(page.get('[data-notice]').text()).toBe('Ihr seid ab dem nächsten Zug dabei. In diesem Zug seht ihr so viel wie die Tribüne.')
  })
})

describe('the calm block', () => {
  it('counts the open, banned and waiting games and the free places, and lists the open and banned games', async () => {
    const page = await mount(pickBan(), { viewer: 'stands' })

    expect(title(page)).toBe('Kein Zug läuft')
    expect(page.get('[data-count="open"]').text()).toContain('4')
    expect(page.get('[data-count="places"]').findAll('dd, b, span').map(part => part.text())).toEqual(expect.arrayContaining(['3', 'Plätze frei', 'von 5 Spielen']))
    expect(page.findAll('[data-open-chip]').map(chip => chip.text())).toEqual(['Laser-Lama', 'Mondbasis Mia', 'Nebelhafen', 'Würfelwerk'])
    expect(page.findAll('[data-banned-chip]').map(chip => chip.text())).toEqual(['Pixel Panik'])
    expect(text(page)).toContain('Zeit pro Zug: 60 s')
    expect(text(page)).toContain('Sanne startet den nächsten Zug, wenn ihr so weit seid.')
    expect(page.get('[data-notice]').text()).toContain('Du schaust von der Tribüne zu.')
    expect(page.find('[data-start]').exists()).toBe(false)
  })

  it('says the pool is ready before the first turn, and that every place is filled', async () => {
    expect(title(await mount(pickBan({ started: 0, waiting: [], banned: [] })))).toBe('Der Pool liegt bereit')
    expect(title(await mount(pickBan({ places: 0 })))).toBe('Alle Plätze sind belegt')
  })

  it('gives the Host both starts with their help lines, and starts the one pressed', async () => {
    const page = await mount(pickBan({ start: { ban: null, pick: null } }), { viewer: 'hostOut' })

    expect(text(page)).toContain('Jede Partei bannt ein offenes Spiel. 60 s pro Zug.')
    expect(text(page)).toContain('Jede Partei pickt ein offenes Spiel, für 3 freie Plätze. 60 s pro Zug.')
    expect(text(page)).toContain('Du startest den nächsten Zug')
    await page.get('[data-start="pick"]').trigger('click')
    expect(startTurn).toHaveBeenCalledWith('pick')
  })

  it('keeps a blocked start in its place, dashed with the read\'s reason in words, and starts nothing', async () => {
    const page = await mount(pickBan({ places: 0, waiting: [{ gameId: 'g6', by: [2], at: iso(T) }], started: 4, start: { ban: 'places_full', pick: 'places_full' } }), { viewer: 'hostIn' })
    const ban = page.get('[data-start="ban"]')

    expect(ban.attributes('aria-disabled')).toBe('true')
    expect(page.get(`#${ban.attributes('aria-describedby')}`).text()).toBe('Alle Plätze sind belegt: 5 Spiele, 4 gestartet, 1 wartet.')
    await ban.trigger('click')
    expect(startTurn).not.toHaveBeenCalled()

    const few = await mount(pickBan({ open: ['g1', 'g2'], start: { ban: 'too_few_open_games', pick: null } }), { viewer: 'hostIn' })
    expect(text(few)).toContain('Bannen geht nur mit mehr offenen Spielen als Parteien: mindestens 3, offen sind 2.')
    const none = await mount(pickBan({ open: [], start: { ban: 'too_few_open_games', pick: 'no_open_game' } }), { viewer: 'hostIn' })
    expect(text(none)).toContain('Kein offenes Spiel mehr im Pool.')
    expect(none.findAll('li').some(item => item.text() === 'Kein offenes Spiel mehr')).toBe(true)
  })

  it('says after a cancel that nothing of the turn counts', async () => {
    const cancelled: PickBanLastView = { id: 't1', kind: 'ban', outcome: 'cancelled', at: iso(T - 1000), choices: [], draw: null }
    expect((await mount(pickBan({ last: cancelled }))).get('[data-notice]').text()).toBe('Sanne hat den Bann-Zug abgebrochen. Nichts davon zählt: Keine Wahl wird gezeigt, kein Spiel ist raus oder wartet.')
    expect((await mount(pickBan({ last: cancelled }), { viewer: 'hostOut' })).get('[data-notice]').text()).toContain('Du hast den Bann-Zug abgebrochen.')
  })

  it('says after a Walkover or a Correction ended a turn that its Pairing changed, not that the Host cancelled it (#694)', async () => {
    const dropped: PickBanLastView = { id: 't1', kind: 'pick', outcome: 'dropped', at: iso(T), choices: [], draw: null }
    const line = 'Der Pick-Zug ist abgebrochen: Seine Begegnung hat sich geändert. Nichts davon zählt: Keine Wahl wird gezeigt, kein Spiel ist raus oder wartet.'
    for (const viewer of ['stands', 'hostOut'] as const) expect((await mount(pickBan({ last: dropped }), { viewer })).get('[data-notice]').text()).toBe(line)

    const page = await mount(pickBan({ turn: turnOf('pick', null) }), { viewer: 'hostOut' })
    await page.setProps({ view: viewOf(pickBan({ last: dropped }), { viewer: 'hostOut' }) })
    await flushPromises()
    expect(toasts()).toEqual(['Der Pick-Zug ist abgebrochen: Seine Begegnung hat sich geändert.'])
  })

  it('toasts a cancel to everyone who watched the turn run', async () => {
    const page = await mount(pickBan({ turn: turnOf('pick', null) }), { viewer: 'stands' })

    await page.setProps({ view: viewOf(pickBan({ last: { id: 't1', kind: 'pick', outcome: 'cancelled', at: iso(T), choices: [], draw: null } }), { viewer: 'stands' }) })
    await flushPromises()

    expect(toasts()).toEqual(['Sanne hat den Pick-Zug abgebrochen.'])
  })
})

const banReveal: PickBanLastView = {
  id: 't1', kind: 'ban', outcome: 'revealed', at: iso(T - 2000), draw: null,
  choices: [
    { team: 1, game: { id: 'g2', name: 'Mondbasis Mia' }, result: 'banned' },
    { team: 2, game: { id: 'g2', name: 'Mondbasis Mia' }, result: 'banned' },
  ],
}

describe('the reveal', () => {
  it('shows every Party\'s choice and the games out of the pool, a game chosen twice once', async () => {
    const page = await mount(pickBan({ last: banReveal }), { viewer: 'open' })

    expect(title(page)).toBe('1 Spiel gebannt')
    expect(text(page)).toContain('Aufgedeckt')
    expect(text(page)).toContain('Doppelt gewählt zählt einmal.')
    expect(tile(page, 1).attributes('data-state')).toBe('result')
    expect(tile(page, 1).text()).toContain('2 × gewählt')
    expect(tile(page, 3).attributes('data-state')).toBe('empty')
    const rows = page.findAll('[data-result]')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.attributes('aria-label')).toBe('Mondbasis Mia, Gebannt von Wilde Gurken und euch: Raus')
    expect(text(page)).toContain('Gleich geht’s zurück zur Übersicht.')
  })

  it('says who chose nothing in time, and what waits after a pick turn, the Host deciding', async () => {
    const reveal: PickBanLastView = { ...banReveal, kind: 'pick', choices: [{ team: 1, game: { id: 'g3', name: 'Nebelhafen' }, result: 'picked' }, { team: 2, game: null, result: null }] }
    const page = await mount(pickBan({ last: reveal }), { viewer: 'stands' })

    expect(title(page)).toBe('1 Spiel wartet jetzt')
    expect(text(page)).toContain('Wer zu spät war, geht leer aus. Welches zuerst läuft, entscheidet Sanne.')
    expect(tile(page, 2).attributes('data-state')).toBe('none')
    expect(page.get('[data-result]').attributes('data-status')).toBe('waits')
  })

  it('names the own Party as „dir“ in free-for-all, and no team', async () => {
    const page = await mount(pickBan({ last: { ...banReveal, choices: [{ team: 1, game: { id: 'g2', name: 'Mondbasis Mia' }, result: 'banned' }, { team: 2, game: null, result: null }] } }), { viewer: 'chose', ffa: true })

    expect(page.get('[data-result]').attributes('aria-label')).toBe('Mondbasis Mia, Gebannt von dir: Raus')
    expect(teamWording(text(page))).toEqual([])
  })

  it('folds into calm with the last turn\'s line ten seconds after the reveal', async () => {
    const page = await mount(pickBan({ last: banReveal }), { now: T - 2000 + REVEAL_HOLD_MS })

    expect(page.attributes('data-face')).toBe('calm')
    expect(page.get('[data-last]').text()).toBe('Letzter Zug: Bann-Zug. Mondbasis Mia ist raus, gebannt von Wilde Gurken und euch.')
  })

  it('turns the tiles over and brings in the rows when the page watched the turn end, and only fades them under reduced motion', async () => {
    for (const setting of ['full', 'reduced'] as const) {
      motion(setting)
      const animate = vi.fn(() => ({ cancel() {}, finish() {} }))
      Element.prototype.animate = animate as unknown as typeof Element.prototype.animate
      const page = await mount(pickBan({ turn: turnOf('ban', null) }), { viewer: 'stands' })

      await page.setProps({ view: viewOf(pickBan({ last: { ...banReveal, at: iso(T) } }), { viewer: 'stands' }) })
      await flushPromises()

      const keyframes = animate.mock.calls.map(call => (call as unknown[])[0] as Keyframe[])
      expect(keyframes.length).toBeGreaterThanOrEqual(3)
      const moves = keyframes.some(frames => frames.some(frame => 'transform' in frame))
      expect(moves).toBe(setting === 'full')
      vi.restoreAllMocks()
    }
  })
})

describe('the draw of the places', () => {
  // Four different picks, two places: the server drew Würfelwerk, then Laser-Lama.
  const drawReveal: PickBanLastView = {
    id: 't2', kind: 'pick', outcome: 'revealed', at: iso(T),
    choices: [
      { team: 1, game: { id: 'g1', name: 'Laser-Lama' }, result: 'picked' },
      { team: 2, game: { id: 'g4', name: 'Würfelwerk' }, result: 'picked' },
      { team: 3, game: { id: 'g3', name: 'Nebelhafen' }, result: 'not_drawn' },
    ],
    draw: { places: 2, games: ['g1', 'g4', 'g3'], order: ['g4', 'g1'] },
  }
  const spins = drawSpins(drawReveal.draw!, drawReveal.at)
  const statuses = (page: Page) => Object.fromEntries(page.findAll('[data-result]').map(row => [row.attributes('data-game'), row.attributes('data-status')]))
  const places = (page: Page) => page.findAll('[data-place]').map(row => row.text())

  it('says more picks than places, and draws place after place the server\'s games', async () => {
    const first = await mount(pickBan({ last: drawReveal, parties: [1, 2, 3] }), { now: spins[0]!.stopAt + 10 })

    expect(title(first)).toBe('Mehr Picks als Plätze')
    expect(text(first)).toContain('3 neue Spiele, 2 Plätze frei.')
    expect(statuses(first)).toEqual({ g1: 'inWheel', g4: 'place', g3: 'inWheel' })
    expect(places(first)[0]).toContain('Würfelwerk')
    expect(places(first)[1]).toContain('Das Rad dreht …')
    expect(first.get('[data-mini-wheel]').text()).toContain('Platz 2 von 2')
    expect(first.find('[data-back]').exists()).toBe(false)

    const done = await mount(pickBan({ last: drawReveal, parties: [1, 2, 3] }), { now: spins[1]!.stopAt + 10 })
    expect(statuses(done)).toEqual({ g1: 'place', g4: 'place', g3: 'stays' })
    expect(done.findAll('[data-place]').map(row => row.attributes('data-game'))).toEqual(['g4', 'g1'])
    expect(done.get('[data-mini-wheel]').text()).toContain('Fertig gezogen')
    expect(done.find('[data-back]').exists()).toBe(true)
  })

  it('lands the wheel on the drawn game at its stop, in full and reduced motion', async () => {
    for (const setting of ['full', 'reduced'] as const) {
      motion(setting)
      const page = await mount(pickBan({ last: drawReveal, parties: [1, 2, 3] }), { now: spins[0]!.stopAt })
      const outlined = page.findAll('[data-testid="wheel-slice"]').find(slice => slice.attributes('stroke-width') === '9')
      expect(outlined?.attributes('data-game')).toBe('g4')
      vi.restoreAllMocks()
    }
  })
})

// „Läuft aktuell“ under Pick & Ban (25-pick-und-ban § EventPage, decision 5 on #1066): a thin status line for a turn, the draw and the calm between them.
// „Letztes Spiel“ (#1070, spec #1066 story 32, 25-pick-und-ban § face `lastGame`, frames F4 and F5): a Tie on place 1 after the last game, Wilde Gurken
// and Nacht Eulen with 7 points each. The Glücksrad holds the open games and the waiting one.
describe('the last game of a Tie', () => {
  const STANDINGS = [{ team: 1, rank: 1, points: 7 }, { team: 2, rank: 1, points: 7 }, { team: 3, rank: 3, points: 2 }] as EventView['standings']
  const end = (lastGame: { rejection: null | 'game_count_range' | 'no_running_session' } | null, tie: number[] | null = [1, 2]) =>
    ({ played: 5, gameCount: 5, complete: tie !== null, tie, decided: false, finish: null, lastGame }) as unknown as EventView['end']
  const tied = (lastGame: { rejection: null | 'game_count_range' | 'no_running_session' } | null = null): Partial<EventView> => ({ standings: STANDINGS, end: end(lastGame) })
  const afterRaise = (fields: Partial<EventView> = {}): Partial<EventView> => ({ standings: STANDINGS, end: end(null, null), ...fields })
  const waiting = [{ gameId: 'g6', by: [2], at: iso(T - 600_000) }]
  const calm = (fields: Partial<PickBanView> = {}) => pickBan({ open: ['g1', 'g3'], waiting, places: 0, started: 5, banned: [], ...fields })
  const spinOf = (resultIndex: number) => ({ drawId: 'd1', startAt: iso(T + 1500), stopAt: iso(T + 9500), slices: ['g1', 'g3', 'g6'], resultIndex })
  const SET = { rejection: null, spinRejection: null, respin: false, left: [], banned: [], poolWarning: null }

  it('says the Tie with the tied Parties and their points, the wheel over the open and the waiting games, and lets the Host spin', async () => {
    const page = await mount(calm(), { viewer: 'hostOut', fields: tied({ rejection: null }) })

    expect(page.get('[data-pick-ban]').attributes('data-face')).toBe('lastGame')
    expect(title(page)).toBe('Gleichstand auf Platz 1!')
    expect(text(page)).toContain('Pick & Ban · Letztes Spiel')
    expect(text(page)).toContain('3 Spiele im Rad')
    expect(text(page)).toContain('Wilde Gurken und Nacht Eulen haben je 7 Punkte. Das letzte Spiel kommt vom Glücksrad, aus allen offenen und wartenden Spielen. Ohne Zug, ohne Wahl.')
    expect(page.findAll('[data-in-wheel]').map(chip => chip.text())).toEqual(['Laser-Lama', 'Nebelhafen', 'Turmbau Turbo'])
    expect(page.findAll('[data-testid="wheel-slice"]')).toHaveLength(3)

    const button = page.get('[data-spin-last-game]')
    expect(button.text()).toContain('„Letztes Spiel“ drehen')
    expect(text(page)).toContain('Alle sehen den Dreh gleichzeitig.')
    await button.trigger('click')
    expect(lastGame).toHaveBeenCalledTimes(1)
    expect(spin).not.toHaveBeenCalled()
  })

  it('tells everyone else that the Host spins, and offers them nothing', async () => {
    const page = await mount(calm(), { viewer: 'open', fields: tied() })

    expect(text(page)).toContain('Sanne dreht gleich das Glücksrad.')
    expect(page.find('[data-spin-last-game]').exists()).toBe(false)
  })

  it('keeps the button of the Host with its reason when the last game cannot be added', async () => {
    const page = await mount(calm(), { viewer: 'hostIn', fields: tied({ rejection: 'game_count_range' }) })

    const button = page.get('[data-spin-last-game]')
    expect(button.attributes('aria-disabled')).toBe('true')
    expect(text(page)).toContain('Mehr Spiele gehen nicht.')
    await button.trigger('click')
    expect(lastGame).not.toHaveBeenCalled()
  })

  it('between Sessions keeps the spin of the Host disabled with the spin\'s reason', async () => {
    const page = await mount(calm(), { viewer: 'hostIn', fields: tied({ rejection: 'no_running_session' }) })

    const button = page.get('[data-spin-last-game]')
    expect(button.attributes('aria-disabled')).toBe('true')
    expect(text(page)).toContain('Es läuft gerade keine Session.')
    await button.trigger('click')
    expect(lastGame).not.toHaveBeenCalled()
  })

  it('without a game left lets the Host add the last game to set it directly', async () => {
    const host = await mount(calm({ open: [], waiting: [] }), { viewer: 'hostOut', fields: tied({ rejection: null }) })
    expect(host.get('[data-spin-last-game]').text()).toContain('Letztes Spiel hinzufügen')
    expect(text(host)).toContain('Kein Spiel mehr im Pool. Danach setzt du das letzte Spiel direkt.')

    const after = await mount(calm({ open: [], waiting: [], tieGame: true }), { viewer: 'hostOut', fields: afterRaise() })
    expect(after.find('[data-spin-last-game]').exists()).toBe(false)
    expect(text(after)).toContain('Kein Spiel mehr im Pool. Setz das letzte Spiel direkt.')
    const member = await mount(calm({ open: [], waiting: [], tieGame: true }), { viewer: 'open', fields: afterRaise() })
    expect(text(member)).toContain('Kein Spiel mehr im Pool. Sanne setzt das letzte Spiel direkt.')
  })

  it('plays the spin of the server for everyone and lands on its game, which starts with its Clip', async () => {
    const pb = calm({ tieGame: true, tieSpin: spinOf(2) })
    const page = await mount(pb, { viewer: 'open', fields: afterRaise() })
    expect(text(page)).toContain('Das Rad dreht …')
    expect(page.find('[data-spin-last-game]').exists()).toBe(false)

    const stopped = await mount(pb, { viewer: 'open', now: T + 9500, fields: afterRaise() })
    expect(text(stopped)).toContain('Gezogen')
    expect(text(stopped)).toContain('Das Glücksrad hat Turmbau Turbo gezogen. Es startet mit seinem Clip, ohne Veto-Fenster.')
    expect(stopped.get('[data-testid="wheel-slice"][data-game="g6"]').attributes('stroke-width')).toBe('9')
  })

  it('after a put-back lets the Host spin again, refused with the reason of the read while a game is drawn', async () => {
    const pb = calm({ tieGame: true })
    const page = await mount(pb, { viewer: 'hostOut', fields: afterRaise({ setGame: SET }) })
    await page.get('[data-spin-last-game]').trigger('click')
    expect(spin).toHaveBeenCalledTimes(1)
    expect(lastGame).not.toHaveBeenCalled()

    const drawn = await mount(pb, { viewer: 'hostOut', fields: afterRaise({ setGame: { ...SET, spinRejection: 'round_being_drawn' } }) })
    expect(drawn.get('[data-spin-last-game]').attributes('aria-disabled')).toBe('true')
    expect(text(drawn)).toContain('Gerade wird ein Spiel gezogen.')
  })

  it('names the game the Host set directly as the last game', async () => {
    const rounds = [{ id: 'r6', startedAt: iso(T), setAt: iso(T), game: { ...POOL[3]!, clipStart: 0, clipLength: 30 } }] as unknown as EventView['rounds']
    const page = await mount(calm({ tieGame: true }), { viewer: 'hostOut', rounds, fields: afterRaise() })
    expect(text(page)).toContain('Würfelwerk ist das letzte Spiel.')
    expect(page.find('[data-spin-last-game]').exists()).toBe(false)
  })

  it('says in „Läuft aktuell“ that the Host spins the Glücksrad', async () => {
    clock = T
    const line = await mountSuspended(PickBanRoundsLine, { props: { view: viewOf(calm({ tieGame: true }), { viewer: 'hostOut' }), serverNow: () => clock } })
    mounted.push(line)
    expect(line.text()).toContain('Letztes Spiel')
    expect(line.text()).toContain('Du drehst das Glücksrad.')
  })
})

describe('the status line of „Läuft aktuell“', () => {
  async function line(pb: PickBanView, setup: Setup = {}) {
    clock = setup.now ?? T
    const page = await mountSuspended(PickBanRoundsLine, { props: { view: viewOf(pb, setup), serverNow: () => clock } })
    mounted.push(page)
    return page.findAll('b, span').filter(part => part.element.children.length === 0).map(part => part.text()).join(' ')
  }

  it('says which turn runs and when it is revealed, and the game played on meanwhile', async () => {
    expect(await line(pickBan({ turn: turnOf('ban', null) }))).toBe('Bann-Zug läuft Noch 0:42, dann wird aufgedeckt. Spiel 2 von 5')
    const rounds = [{ id: 'r1', startedAt: iso(T), setAt: iso(T), game: { ...POOL[3]!, clipStart: 0, clipLength: 30 } }] as unknown as EventView['rounds']
    expect(await line(pickBan({ turn: turnOf('pick', null) }), { rounds })).toContain('Noch 0:42, dann wird aufgedeckt. Würfelwerk läuft weiter.')
  })

  it('says which place the Glücksrad draws', async () => {
    const draw: PickBanLastView = { id: 't2', kind: 'pick', outcome: 'revealed', at: iso(T), choices: [], draw: { places: 2, games: ['g1', 'g3', 'g4'], order: ['g4', 'g1'] } }
    expect(await line(pickBan({ last: draw }), { now: T + 100 })).toContain('Das Glücksrad zieht Platz 1 von 2, dann geht’s weiter.')
  })

  it('says who starts what next with nothing running, to the Host in the second person', async () => {
    expect(await line(pickBan())).toContain('Spiel 2 Sanne startet ein wartendes Spiel oder einen Zug.')
    expect(await line(pickBan({ waiting: [] }), { viewer: 'hostOut' })).toContain('Du startest den nächsten Zug.')
  })
})

// Under a Pairing plan (#693, 31-turnierbaum-und-liga.md § A turn and its Pairing) a turn is for one Pairing. Five Teams on their own numbers as Seeds: Pairing 1 is 4 against 5,
// Pairing 2 is 1 against its winner, Pairing 3 is 2 against 3.
describe('in a Tournament bracket', () => {
  const NAMES = ['Wilde Gurken', 'Nacht Eulen', 'Käse Turbo', 'Rote Socken', 'Blaue Bären']
  type Played = NonNullable<Parameters<typeof bracketRead>[0]['rounds']>
  /** The view of a Member of the Team `team`, or of the Host outside every Party. */
  function mountBracket(pb: PickBanView, { rounds = [], walkovers, team, next }: { rounds?: Played, walkovers?: Record<number, number>, team?: number, next?: number } = {}) {
    const read = bracketRead({ names: NAMES, rounds, walkovers, settings: { selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 60 } })
    const members = NAMES.map((name, index) => memberView({ id: index + 1 === team ? 'u-kiki' : `u-${index}`, name: `P${index}`, zone: 'team', team: index + 1 }))
    const pairingPlan = next === undefined ? read.pairingPlan : { ...read.pairingPlan!, next }
    return mount(pb, { viewer: team === undefined ? 'hostOut' : 'open', fields: { ...read, pairingPlan, members: [memberView({ id: 'u-sanne', name: 'Sanne', isHost: true }), ...members] } as Partial<EventView> })
  }
  const counted = (page: Page, key: string) => page.get(`[data-count="${key}"]`).findAll('dd, b, span').map(part => part.text()).filter((part, index, all) => all.indexOf(part) === index).join(' ')

  it('says which pick waits, and that the next turn comes after it', async () => {
    const waiting = [{ gameId: 'g6', by: [2], at: iso(T - 600_000) }]
    const page = await mountBracket(pickBan({ places: 0, started: 1, waiting, parties: [2, 3], start: { ban: 'pick_waits', pick: 'pick_waits' } }), { rounds: [[1, null]] })

    expect(title(page)).toBe('Ein Pick wartet')
    expect(text(page)).toContain('Halbfinale 2: Turmbau Turbo wartet aufs Spielen. Der nächste Zug ist dann für die nächste Begegnung.')
    expect(text(page)).not.toContain('Es gibt keinen Zug mehr')
    expect(text(page)).not.toContain('Alle Plätze sind belegt')
    expect(page.findAll('[data-start]').map(start => page.get(`#${start.attributes('aria-describedby')}`).text())).toEqual(Array(2).fill('Es wartet schon ein Pick. Spiel ihn zuerst oder nimm ihn heraus.'))
    // Four games: one runs, one waits, two have no game yet.
    expect(counted(page, 'places')).toBe('2 Plätze frei von 4 Spielen')
  })

  it('promises no further turn when the pick for the final waits', async () => {
    const page = await mountBracket(pickBan({ places: 0, started: 3, parties: [1, 2] }), { rounds: [[1, 4], [2, 1], [3, 2]] })

    expect(text(page)).toContain('Finale: Turmbau Turbo wartet aufs Spielen.')
    expect(text(page)).not.toContain('Der nächste Zug')
  })

  it('says that a Result is missing while the Pairings left wait for one', async () => {
    const page = await mountBracket(pickBan({ places: 0, started: 2, waiting: [], parties: [], start: { ban: 'pairing_waits', pick: 'pairing_waits' } }), { rounds: [[1, null], [3, null]] })

    expect(title(page)).toBe('Erst fehlt ein Ergebnis')
    expect(text(page)).toContain('Die nächste Begegnung steht fest, sobald es da ist. Dann geht es mit dem nächsten Zug weiter.')
  })

  it('says that no turn is left once every Pairing has its game', async () => {
    const page = await mountBracket(pickBan({ places: 0, started: 4, waiting: [], parties: [] }), { rounds: [[1, 4], [2, 1], [3, 2], [4, null]] })

    expect(title(page)).toBe('Alle Plätze sind belegt')
    expect(counted(page, 'places')).toBe('0 Plätze frei von 4 Spielen')
  })

  it('says to the Host who bans and picks', async () => {
    const page = await mountBracket(pickBan({ places: 1, started: 0, waiting: [], parties: [4, 5], start: { ban: null, pick: null } }))

    expect(text(page)).toContain('Beide Parteien bannen ein offenes Spiel. 60 s pro Zug.')
    expect(text(page)).toContain('Beide Parteien picken ein offenes Spiel, eins davon wird gespielt. 60 s pro Zug.')
    expect(text(page)).not.toContain('Jede Partei')
  })

  const running = (kind: 'ban' | 'pick', team: number | null, fields: Partial<PickBanTurnView> = {}) =>
    pickBan({ places: 1, waiting: [], parties: [2, 3], turn: turnOf(kind, team === null ? null : { team, state: 'not_counted', gameId: null }, { parties: [2, 3], ...fields }) })

  it.each([
    ['who plays another Pairing', 1, [[1, null]] as Played],
    ['who is out', 4, [[1, 5]] as Played],
  ])('tells a Party %s who plays, and promises it no next turn', async (_who, team, rounds) => {
    const pick = await mountBracket(running('pick', team), { rounds, team, next: 3 })

    expect(text(pick)).toContain('Nacht Eulen und Käse Turbo picken gleichzeitig, jede Partei ein Spiel.')
    expect(text(pick)).toContain('In dieser Begegnung spielt ihr nicht mit. Ihr seht so viel wie die Tribüne.')
    expect(text(pick)).not.toContain('Alle Parteien')
    expect(text(pick)).not.toContain('ab dem nächsten Zug dabei')

    const ban = await mountBracket(running('ban', team), { rounds, team, next: 3 })
    expect(text(ban)).toContain('Nacht Eulen und Käse Turbo bannen gleichzeitig, jede Partei ein Spiel.')
  })

  it('names the one Party that chooses when the other has nobody', async () => {
    const page = await mountBracket(running('pick', null, { parties: [3] }), { rounds: [[1, null]], next: 3 })

    expect(text(page)).toContain('Käse Turbo pickt ein Spiel.')
  })

  it('still says „ab dem nächsten Zug“ to a Party of the Pairing that sat down too late', async () => {
    const page = await mountBracket(running('pick', 2, { parties: [3] }), { rounds: [[1, null]], team: 2, next: 3 })

    expect(text(page)).toContain('Ihr seid ab dem nächsten Zug dabei.')
  })

  it('counts the games left after a Walkover in the status line', async () => {
    const read = bracketRead({ names: NAMES, walkovers: { 1: 4 }, settings: { selectionMode: 'pick_ban', vetoAllowance: null } })
    const view = viewOf(pickBan({ started: 0, waiting: [] }), { fields: read as Partial<EventView> })
    const line = await mountSuspended(PickBanRoundsLine, { props: { view, serverNow: () => T }, attachTo: document.body })
    mounted.push(line)

    expect(line.text()).toContain('Spiel 1 von 3')
  })
})

// A League under the same rule (#694). Four Teams on their own numbers as Seeds: Pairing 1 is 1 against 4, Pairing 2 is 2 against 3, both on Matchday 1.
describe('in a League', () => {
  const NAMES = ['Wilde Gurken', 'Nacht Eulen', 'Käse Turbo', 'Rote Socken']
  function mountLeague(pb: PickBanView, rounds: Parameters<typeof leagueRead>[0]['rounds'], { team, next }: { team?: number, next?: number } = {}) {
    const read = leagueRead({ names: NAMES, rounds, settings: { selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 60 } })
    const members = NAMES.map((name, index) => memberView({ id: index + 1 === team ? 'u-kiki' : `u-${index}`, name: `P${index}`, zone: 'team', team: index + 1 }))
    const pairingPlan = next === undefined ? read.pairingPlan : { ...read.pairingPlan!, next }
    return mount(pb, { viewer: team === undefined ? 'hostOut' : 'open', fields: { ...read, pairingPlan, members: [memberView({ id: 'u-sanne', name: 'Sanne', isHost: true }), ...members] } as Partial<EventView> })
  }

  it('names the Pairing of a waiting pick by its Matchday, and counts the places of the whole League', async () => {
    const page = await mountLeague(pickBan({ places: 0, started: 1, waiting: [{ gameId: 'g6', by: [2], at: iso(T - 600_000) }], parties: [2, 3], start: { ban: 'pick_waits', pick: 'pick_waits' } }), [[1, null]])

    expect(title(page)).toBe('Ein Pick wartet')
    expect(text(page)).toContain('Spieltag 1, Begegnung 2: Turmbau Turbo wartet aufs Spielen. Der nächste Zug ist dann für die nächste Begegnung.')
    // Six games: one runs, one waits.
    expect(page.get('[data-count="places"]').text()).toContain('4')
  })

  it.each([
    ['while another game runs', [[1, null]] as [number, null][]],
    ['while its Pairing stands on top of the stage', [[1, 1]] as [number, number][]],
  ])('tells a Party that has no part in the turn that it does not play in this Pairing, %s', async (_when, rounds) => {
    const turn = pickBan({ places: 1, waiting: [], parties: [2, 3], turn: turnOf('pick', { team: 1, state: 'not_counted', gameId: null }, { parties: [2, 3] }) })
    const page = await mountLeague(turn, rounds, { team: 1, next: 2 })

    expect(text(page)).toContain('Nacht Eulen und Käse Turbo picken gleichzeitig, jede Partei ein Spiel.')
    expect(text(page)).toContain('In dieser Begegnung spielt ihr nicht mit. Ihr seht so viel wie die Tribüne.')
    expect(text(page)).not.toContain('ab dem nächsten Zug dabei')
  })
})
