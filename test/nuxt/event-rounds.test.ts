import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventRounds from '~/components/rounds/EventRounds.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { BoardTeam, EventView } from '~~/shared/event'
import type { EndView, RoundView, SetGameView, VetoView } from '~~/shared/stage'
import { formatShortDay } from '~/utils/common/berlin-time'
import { GAME_NAME_MAX, type GameView, type PoolGame } from '~~/shared/game'
import { notesFromLines, type NotesDoc } from '~~/shared/notes-doc'
import { defaultSettings } from '~~/shared/settings'
import { kitty, signInAs } from './auth'
import { eventNotesContext } from './helpers/event-notes-context'
import { FORMATTED_HREF, FORMATTED_NOTES, readFormatted } from './helpers/formatted-notes'
import { ensureGeometry } from './helpers/notes-editor'
import { clickButton, clickHostAction, dialog, hostActionElement, regionHeadings, restoreScreen, serve, shownToasts, stubScreen, viewWithSessions, type Mounted, type Wrapper } from './event-page'

// The open Rounds on the stage and „Nächstes Spiel setzen“ (#228, 11-event-seite § EventPage, screen 15): the Round card with
// „wird gespielt“, its Game notes open for the Host only, „Zurücklegen“ as the Host's hold, the picker that lists the Game pool
// first and then the library, and the dock action that is disabled with its reason.

const FIRST = '2026-10-30T19:00:00.000Z'
const STARTED = '2026-10-30T19:30:00.000Z'
const ENDED = '2026-10-30T22:00:00.000Z'

const halo: PoolGame = { id: 'g-halo', name: 'Halo', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], notes: notesFromLines(['Hausregel: keine Raketen']), price: null, storeUrl: null, archived: false }
const kart: PoolGame = { ...halo, id: 'g-kart', name: 'Kart', notes: null }
const pong: PoolGame = { ...halo, id: 'g-pong', name: 'Pong', notes: null }
const schach: GameView = { ...halo, id: 'g-schach', name: 'Schach', notes: null, updatedAt: '2026-01-15T10:00:00.000Z', tags: [], archived: false, price: null }

const round = (id: string, game: PoolGame, notes?: NotesDoc): RoundView => {
  const { notes: _notes, ...shown } = game
  return { id, startedAt: STARTED, setAt: STARTED, game: shown, ...(notes ? { notes } : {}) }
}

const pool: EventView['pool'] = [halo, kart, pong]
const pill = (page: Mounted) => [...page.element.querySelectorAll('[role="toolbar"][aria-label="Host-Steuerung"] button')].map(button => button.textContent?.replace(/\s+/g, ' ').trim())

type Options = { host: boolean, hostPool?: EventView['pool'], rounds?: RoundView[], setGame?: SetGameView | null, sessions?: Parameters<typeof viewWithSessions>[1], phase?: string, teams?: BoardTeam[], end?: EndView | null, hostGames?: EventView['hostGames'], eventNotes?: EventView['eventNotes'] }

/** A running Event, set up for Host pick: the Host's or a Member's read of it, with these open Rounds. */
function serveRunning({ host, hostPool = pool, rounds = [], setGame, sessions, phase = 'running', teams, end, hostGames, eventNotes }: Options) {
  return serve(slug => viewWithSessions(slug, sessions ?? [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
    event: { isHost: host, phase },
    settings: defaultSettings(),
    runningSessionId: sessions ? undefined : `session-${slug}-0`,
    rounds,
    setGame,
    teams,
    ...(end === undefined ? {} : { end }),
    pool: host ? hostPool : null,
    hostGames: hostGames ?? null,
    eventNotes: eventNotes ?? null,
  }))
}

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined
async function mount(slug: string, attachTo?: HTMLElement) {
  page = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo })
  return page
}

beforeEach(() => {
  signInAs(kitty)
  useState('toasts').value = []
  document.body.innerHTML = ''
})

afterEach(() => {
  page?.unmount()
  page = undefined
  vi.useRealTimers()
})

describe('the open Rounds on the stage', () => {
  it('lists every open Round as a tile, above the Game board, in the order they started (#435)', async () => {
    const { slug } = serveRunning({ host: false, rounds: [round('r1', halo), round('r2', kart)] })

    const stage = await mount(slug)

    expect(regionHeadings(stage)).toEqual(['Läuft aktuell', 'Spielbrett', 'Sessions', 'So wird gespielt'])
    const cards = stage.get('[aria-label="Offene Spiele"]').findAll('li')
    expect(cards.map((card: Wrapper) => card.text())).toEqual([expect.stringContaining('Halo'), expect.stringContaining('Kart')])
    for (const card of cards) expect(card.text()).not.toContain('wird gespielt')
  })

  it('names the block „Läuft aktuell“ for the Host as for a Member (#802)', async () => {
    const { slug } = serveRunning({ host: true, rounds: [round('r1', halo), round('r2', kart)] })

    const stage = await mount(slug)

    expect(regionHeadings(stage)).toContain('Läuft aktuell')
    expect(regionHeadings(stage)).not.toContain('Gerade dran')
  })

  it('shows the Round as a tile with no player count and no number on it (#435)', async () => {
    const { slug } = serveRunning({ host: false, rounds: [round('r1', halo)] })

    const stage = await mount(slug)

    const card = stage.get('[aria-label="Offene Spiele"] li')
    expect(card.text()).not.toMatch(/2.?4/)
    expect(card.text()).not.toMatch(/Spiel \d/)
  })

  it('has no block while no Round is open', async () => {
    const { slug } = serveRunning({ host: false })

    const stage = await mount(slug)

    expect(regionHeadings(stage)).toEqual(['Spielbrett', 'Sessions', 'So wird gespielt'])
  })

  it('shows the Rounds between two Sessions, where their Results are entered too (#273)', async () => {
    const { slug } = serveRunning({
      host: false,
      rounds: [round('r1', halo)],
      sessions: [{ number: 1, startsAt: FIRST, startedAt: STARTED, endedAt: ENDED }, { number: 2, startsAt: '2026-10-31T19:00:00.000Z' }],
    })

    const stage = await mount(slug)

    expect(regionHeadings(stage)).toContain('Läuft aktuell')
    expect(stage.get('[aria-label="Offene Spiele"]').text()).toContain('Halo')
  })

  it('shows the Rounds when every Session has ended', async () => {
    const { slug } = serveRunning({ host: false, rounds: [round('r1', halo)], sessions: [{ number: 1, startsAt: FIRST, startedAt: STARTED, endedAt: ENDED }] })

    const stage = await mount(slug)

    expect(regionHeadings(stage)).toContain('Läuft aktuell')
  })

  it('opens the Game notes of the Round for the Host', async () => {
    const { slug } = serveRunning({ host: true, rounds: [round('r1', halo, halo.notes!)] })

    const stage = await mount(slug)

    const disclosure = stage.get('[aria-label="Offene Spiele"]').get('button[aria-expanded]')
    // The Round card's variant (#729): 44 px, the lock line, open for the running Round.
    expect(disclosure.text()).toBe('Notizen Nur du siehst das')
    expect(disclosure.classes()).toContain('h-11')
    expect(disclosure.attributes('aria-expanded')).toBe('true')
    expect(stage.get('[aria-label="Offene Spiele"]').text()).toContain('Hausregel: keine Raketen')
    expect(stage.get('[aria-label="Offene Spiele"]').get('.cp-note--sm').exists()).toBe(true)
  })

  it('shows the Host the formatted Game notes of the Round: heading, list, bold text and link (#728)', async () => {
    const { slug } = serveRunning({ host: true, rounds: [round('r1', halo, FORMATTED_NOTES)] })

    const stage = await mount(slug)

    const rounds = stage.get('[aria-label="Offene Spiele"]')
    expect(rounds.get('button[aria-expanded]').attributes('aria-expanded')).toBe('true')
    // The game block's title „Notizen“ is an h3 (#729), a heading in the notes an h4.
    expect(rounds.get('h3').text()).toBe('Notizen')
    expect(readFormatted(rounds.element)).toEqual({
      heading: 'h4',
      headingText: 'Regeln',
      items: ['Erstens', 'Zweitens'],
      bold: 'Wichtig',
      link: { text: 'nachlesen', href: FORMATTED_HREF, target: '_blank', rel: 'noopener noreferrer' },
    })
  })

  it('opens the disclosure with the label and the Event notes for a game that has no Game notes (#732)', async () => {
    const { slug } = serveRunning({ host: true, rounds: [round('r1', kart)], eventNotes: { 'g-kart': notesFromLines(['Heute nur Bo1'])! } })

    const stage = await mount(slug)

    const rounds = stage.get('[aria-label="Offene Spiele"]')
    expect(rounds.get('button[aria-expanded]').attributes('aria-expanded')).toBe('true')
    expect(rounds.findAll('h3').map((heading: Wrapper) => heading.text())).toEqual(['Notizen für dieses Event'])
    expect(rounds.text()).toContain('Heute nur Bo1')
  })

  it('names the Event under its notes block when both blocks show, and shows no chip while it runs (#729; the finished look is pinned at the block, the dialog and the popover)', async () => {
    const { slug } = serveRunning({ host: true, rounds: [round('r1', halo, halo.notes!)], eventNotes: { 'g-halo': notesFromLines(['Heute nur Bo1'])! } })

    const stage = await mount(slug)

    const text = stage.get('[aria-label="Offene Spiele"]').text()
    expect(text).toContain('Freitags-Zocken')
    expect(text).toContain('aus deiner Bibliothek')
    expect(text).not.toContain('Event beendet')
  })

  it('shows the Event notes first, then the Game notes, and the label once (#732)', async () => {
    const { slug } = serveRunning({ host: true, rounds: [round('r1', halo, halo.notes!)], eventNotes: { 'g-halo': notesFromLines(['Heute nur Bo1'])! } })

    const stage = await mount(slug)

    const text = stage.get('[aria-label="Offene Spiele"]').text()
    expect(text.split('Notizen für dieses Event')).toHaveLength(2)
    expect(text.indexOf('Notizen für dieses Event')).toBeLessThan(text.indexOf('Heute nur Bo1'))
    expect(text.indexOf('Heute nur Bo1')).toBeLessThan(text.indexOf('Hausregel: keine Raketen'))
  })

  it('shows no disclosure for Event notes that are blank, and none for a Round whose game has no key (#732)', async () => {
    const { slug } = serveRunning({ host: true, rounds: [round('r1', kart), round('r2', pong)], eventNotes: { 'g-kart': { type: 'doc', content: [{ type: 'paragraph' }] } } })

    const stage = await mount(slug)

    expect(stage.get('[aria-label="Offene Spiele"]').find('button[aria-expanded]').exists()).toBe(false)
  })

  it('shows a Member the Round without any Notizen, the Event notes map being null (#732)', async () => {
    const { slug } = serveRunning({ host: false, rounds: [round('r1', kart)], eventNotes: null })

    const stage = await mount(slug)

    const rounds = stage.get('[aria-label="Offene Spiele"]')
    expect(rounds.text()).not.toContain('Notizen')
  })

  it('shows a Member the Round without any Game notes, as the server leaves them out', async () => {
    const { slug } = serveRunning({ host: false, rounds: [round('r1', halo)] })

    const stage = await mount(slug)

    const rounds = stage.get('[aria-label="Offene Spiele"]')
    expect(rounds.text()).not.toContain('Hausregel')
    expect(rounds.text()).not.toContain('Notizen')
  })

  it('offers „Zurücklegen“ to the Host only', async () => {
    const asHost = serveRunning({ host: true, rounds: [round('r1', halo)] })
    const hostStage = await mount(asHost.slug)
    expect(hostStage.get('[aria-label="Offene Spiele"]').text()).toContain('Zurücklegen')
    hostStage.unmount()

    const asMember = serveRunning({ host: false, rounds: [round('r1', halo)] })
    const memberStage = await mount(asMember.slug)
    expect(memberStage.get('[aria-label="Offene Spiele"]').text()).not.toContain('Zurücklegen')
    page = memberStage
  })

  it('puts the Round back only after the one second hold', async () => {
    const puts: string[] = []
    const { slug } = serveRunning({ host: true, rounds: [round('r1', halo)] })
    registerEndpoint(`/api/e/${slug}/rounds/r1`, { method: 'DELETE', handler: () => {
      puts.push('r1')
      return { roundId: 'r1' }
    } })
    const stage = await mount(slug)
    const hold = stage.get('[aria-label="Offene Spiele"]').findAll('button').find((button: Wrapper) => button.text().startsWith('Zurücklegen'))!

    await hold.trigger('click')
    expect(puts).toEqual([])

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await hold.trigger('pointerdown')
    vi.advanceTimersByTime(900)
    await flushPromises()
    expect(puts).toEqual([])

    vi.advanceTimersByTime(100)
    vi.useRealTimers()
    await vi.waitFor(() => expect(puts).toEqual(['r1']))
  })

  it('lets a row fade in as a UI element does (04-motion § UI enters: 0.22 s, ease-out) and out faster (0.14 s, ease-in)', async () => {
    const rounds = await mountSuspended(EventRounds, { props: { rounds: [round('r1', halo)], isHost: false, putBack: () => Promise.resolve(true), teams: [], pointsTable: null, enterResult: () => Promise.resolve(true), end: null } })

    const list = rounds.findComponent({ name: 'TransitionGroup' })
    expect(list.exists()).toBe(true)
    // The classes are the theme's: animate-enter is cp-fade-in over --cp-dur-base (220 ms) with --cp-ease-out; dur-fast is 140 ms.
    expect(list.props('enterActiveClass')).toBe('animate-enter')
    expect(list.props('leaveActiveClass')).toBe('transition-opacity dur-fast ease-in')
    expect(list.props('leaveToClass')).toBe('opacity-0')
    rounds.unmount()
  })
})

// The cards that stay glide to their new cell, and the blocks below glide up, when a card leaves (#276, F4 of the s5 check). jsdom has no layout and no
// transitions: this proves what the groups ask for, not that they glide.
describe('when a Round leaves the open Rounds (#276)', () => {
  const noop = () => Promise.resolve(true)
  const props = (rounds: RoundView[]) => ({ rounds, isHost: false, putBack: noop, teams: [], pointsTable: null, enterResult: noop, end: null })
  const cards = (list: Awaited<ReturnType<typeof mountSuspended>>) => list.findAll('[aria-label="Offene Spiele"] > li')
  /** The real TransitionGroup: Vue Test Utils stubs it, and the stub has no hooks. */
  const realGroup = { global: { stubs: { TransitionGroup: false } } }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  // A card can cross the whole grid (the second Result: Round 3 goes from the left cell of row 2 to the right cell of row 1, 540 px). On the blocks' ease-out over
  // 0.36 s that is 150 px in the first 60 fps frame, which reads as a jump (0.8 review, F5). The cards take the UI's in-out over the slower duration instead:
  // no overshoot, and 43 px at most per frame.
  it('asks the cards to glide on the in-out curve over the slower duration: a transform, and nothing under reduced motion', async () => {
    const rounds = await mountSuspended(EventRounds, { props: props([round('r1', halo), round('r2', kart)]) })

    const moveClass = String(rounds.findComponent({ name: 'TransitionGroup' }).props('moveClass')).split(' ')
    expect(moveClass).toEqual(['transition-transform', 'dur-slower', 'ease-io', 'motion-reduce:transition-none', 'reduced:transition-none'])
  })

  it('asks for no glide while the tab is hidden, and for one while it shows', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get')
    visibility.mockReturnValue('hidden')
    const hidden = await mountSuspended(EventRounds, { props: props([round('r1', halo)]) })
    expect(String(hidden.findComponent({ name: 'TransitionGroup' }).props('moveClass') ?? '')).not.toContain('transition-transform')
    hidden.unmount()

    visibility.mockReturnValue('visible')
    const shown = await mountSuspended(EventRounds, { props: props([round('r1', halo)]) })
    expect(String(shown.findComponent({ name: 'TransitionGroup' }).props('moveClass'))).toContain('transition-transform')
  })

  it('pins the leaving card where it is, out of the flow, in the render that starts its fade; the card that stays is untouched', async () => {
    // jsdom has no layout: every card measures 320 x 96 at 108 px under the top of its list (which starts at 0).
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return (this.tagName === 'LI' ? { top: 108, left: 0, width: 320, height: 96 } : { top: 0, left: 0, width: 0, height: 0 }) as DOMRect
    })
    const list = await mountSuspended(EventRounds, { props: props([round('r1', halo), round('r2', kart)]), ...realGroup })
    expect(list.get('ul').classes()).toContain('relative')

    await list.setProps(props([round('r2', kart)]))

    const leaver = cards(list).find((card: Wrapper) => card.text().includes('Halo'))!
    expect(leaver.attributes('style')).toContain('position: absolute')
    expect(leaver.attributes('style')).toContain('width: 320px')
    expect(leaver.attributes('style')).toContain('height: 96px')
    expect(leaver.attributes('style')).toContain('top: 108px')
    expect(leaver.attributes('inert')).toBeDefined()
    expect(cards(list).find((card: Wrapper) => card.text().includes('Kart'))!.attributes('style')).toBeUndefined()
    list.unmount()
  })

  // The edges (CODING_STANDARDS § Tests): no Round, one (the last card: the section goes with it), two and four.
  it.each([0, 1, 2, 4])('with %i open Rounds: the section is there for some, and when one goes the others stay in the flow', async (count) => {
    const games = [halo, kart, pong, { ...halo, id: 'g-x', name: 'Xonix' }]
    const open = games.slice(0, count).map((game, index) => round(`r${index}`, game))
    const list = await mountSuspended(EventRounds, { props: props(open), ...realGroup })

    expect(cards(list)).toHaveLength(count)
    expect(list.find('section').exists()).toBe(count > 0)

    await list.setProps(props(open.slice(1)))

    expect(list.find('section').exists()).toBe(count > 1)
    if (count > 1) expect(cards(list).filter((card: Wrapper) => card.attributes('inert') === undefined)).toHaveLength(count - 1)
    list.unmount()
  })
})

describe('entering a Result (#273)', () => {
  const pair: BoardTeam[] = [{ position: 1, name: 'Wilde Gurken' }, { position: 2, name: null }]
  const enterButtons = (stage: Awaited<ReturnType<typeof mount>>) => stage.get('[aria-label="Offene Spiele"]').findAll('button').filter((button: Wrapper) => button.text() === 'Ergebnis eintragen')
  const HOST_ENTERS = 'Das Ergebnis trägt der Host ein'

  it('gives the Host „Ergebnis eintragen“ on every open Round, next to „Zurücklegen“, and no line about the Host', async () => {
    const { slug } = serveRunning({ host: true, teams: pair, rounds: [round('r1', halo), round('r2', kart)] })

    const stage = await mount(slug)

    expect(enterButtons(stage)).toHaveLength(2)
    const list = stage.get('[aria-label="Offene Spiele"]')
    expect(list.text()).not.toContain(HOST_ENTERS)
    expect(list.text().match(/Zurücklegen/g)).toHaveLength(2)
  })

  it('tells everyone but the Host under each open Round that the Host enters the Result, with no button', async () => {
    const { slug } = serveRunning({ host: false, teams: pair, rounds: [round('r1', halo), round('r2', kart)] })

    const stage = await mount(slug)

    const list = stage.get('[aria-label="Offene Spiele"]')
    for (const card of list.findAll('li')) expect(card.text()).toContain(HOST_ENTERS)
    expect(list.text()).not.toContain('Ergebnis eintragen')
  })

  it('offers the Host no button while there is no Points table to preview', async () => {
    const rounds = await mountSuspended(EventRounds, { props: { rounds: [round('r1', halo)], isHost: true, putBack: () => Promise.resolve(true), teams: pair, pointsTable: null, enterResult: () => Promise.resolve(true), end: null } })

    expect(rounds.text()).toContain('Zurücklegen')
    expect(rounds.text()).not.toContain('Ergebnis eintragen')
    rounds.unmount()
  })

  it('opens the sheet for the Round whose button was pressed, with the game\'s name above the rows', async () => {
    const { slug } = serveRunning({ host: true, teams: pair, rounds: [round('r1', halo), round('r2', kart)] })
    const stage = await mount(slug)

    await enterButtons(stage)[1]!.trigger('click')

    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    expect(dialog()!.querySelector('h2')?.textContent).toBe('Ergebnis eintragen')
    expect(dialog()!.textContent).toContain('Kart')
    expect([...dialog()!.querySelectorAll('[data-name]')].map(name => name.textContent)).toEqual(['Wilde Gurken', 'Team Orange'])
  })

  describe('the sheet\'s kicker (#274)', () => {
    const kicker = () => [...dialog()!.querySelectorAll('p')].find(line => /^Spiel \d+ von \d+$/.test(line.textContent?.trim() ?? ''))?.textContent?.trim()

    it('is „Spiel {played + 1} von {gameCount}“: the Round being scored gets the next number', async () => {
      const { slug } = serveRunning({ host: true, teams: pair, rounds: [round('r1', halo)], end: { played: 2, gameCount: 6, complete: false, tie: null, decided: false, finish: null, lastGame: null } })
      const stage = await mount(slug)

      await enterButtons(stage)[0]!.trigger('click')

      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      expect(kicker()).toBe('Spiel 3 von 6')
    })

    it('moves up when another Result arrives while the sheet is open, and keeps the draft', async () => {
      const rounds = await mountSuspended(EventRounds, { props: { rounds: [round('r1', halo)], isHost: true, putBack: () => Promise.resolve(true), teams: pair, pointsTable: defaultSettings().pointsTable, enterResult: () => Promise.resolve(true), end: { played: 0, gameCount: 6, complete: false, tie: null, decided: false, finish: null, lastGame: null } } })
      await [...rounds.findAll('button')].find((button: Wrapper) => button.text() === 'Ergebnis eintragen')!.trigger('click')
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      expect(kicker()).toBe('Spiel 1 von 6')
      dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Nach unten: Wilde Gurken"]')!.click()
      await flushPromises()

      await rounds.setProps({ end: { played: 1, gameCount: 6, complete: false, tie: null, decided: false, finish: null, lastGame: null } })

      expect(kicker()).toBe('Spiel 2 von 6')
      expect([...dialog()!.querySelectorAll('[data-name]')].map(name => name.textContent)).toEqual(['Team Orange', 'Wilde Gurken'])
      rounds.unmount()
    })

    it('is absent while the Event read has no end', async () => {
      const { slug } = serveRunning({ host: true, teams: pair, rounds: [round('r1', halo)], end: null })
      const stage = await mount(slug)

      await enterButtons(stage)[0]!.trigger('click')

      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      expect(kicker()).toBeUndefined()
    })
  })

  describe('saving', () => {
    let puts: unknown[]

    beforeEach(() => {
      puts = []
    })

    /** A Host's Event with these open Rounds; the PUT for r1 runs `onPut` (which may throw a refusal) and answers like the server. */
    function serveSaving(rounds: RoundView[], onPut: (served: ReturnType<typeof serveRunning>) => void = () => undefined) {
      const served = serveRunning({ host: true, teams: pair, rounds })
      registerEndpoint(`/api/e/${served.slug}/rounds/r1/result`, { method: 'PUT', handler: async (event) => {
        puts.push(await readBody(event))
        onPut(served)
        return { roundId: 'r1', number: 1 }
      } })
      return served
    }

    async function openFirst(stage: Awaited<ReturnType<typeof mount>>) {
      await enterButtons(stage)[0]!.trigger('click')
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
    }

    it('sends PUT rounds/:id/result with the Places and closes the sheet when the server took it', async () => {
      const served = serveSaving([round('r1', halo)])
      const stage = await mount(served.slug)
      await openFirst(stage)
      dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Nach unten: Wilde Gurken"]')!.click()
      await flushPromises()

      await clickButton(dialog(), 'Ergebnis speichern')

      await vi.waitFor(() => expect(puts).toEqual([{ places: [{ team: 2, place: 1, score: null }, { team: 1, place: 2, score: null }] }]))
      await vi.waitFor(() => expect(dialog()).toBeNull())
    })

    it('keeps the sheet open with the refusal as a toast while the Round is still open', async () => {
      const served = serveSaving([round('r1', halo)], () => {
        throw createError({ statusCode: 409, statusMessage: 'round_not_open' })
      })
      const stage = await mount(served.slug)
      await openFirst(stage)

      await clickButton(dialog(), 'Ergebnis speichern')

      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toEqual(['Zu diesem Spiel kann gerade kein Ergebnis eingetragen werden. Vielleicht hat es schon eins.']))
      expect(dialog()).not.toBeNull()
      expect(puts).toHaveLength(1)
    })

    it('closes the sheet when its Round leaves the open Rounds, after a refusal that refetched the Event', async () => {
      const served = serveSaving([round('r1', halo), round('r2', kart)], (current) => {
        current.set(viewWithSessions(current.slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
          event: { isHost: true, phase: 'running' },
          settings: defaultSettings(),
          runningSessionId: `session-${current.slug}-0`,
          rounds: [round('r2', kart)],
          teams: pair,
          pool,
        }))
        throw createError({ statusCode: 409, statusMessage: 'round_not_open' })
      })
      const stage = await mount(served.slug)
      await openFirst(stage)

      await clickButton(dialog(), 'Ergebnis speichern')

      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(enterButtons(stage)).toHaveLength(1)
      expect(shownToasts()).toHaveLength(1)
    })

    // The save removes the Round whose card opened the sheet, so focus has nowhere to return to (#274, Q3 of the Release review): it goes on to the
    // next open Round's „Ergebnis eintragen“, and without one to the stage's heading. Never to the body, where a keyboard or screen-reader Host starts over.
    describe('focus', () => {
      /** The Event as the next read has it: the saved Round gone from the open Rounds. */
      const without = (rest: RoundView[]) => (current: ReturnType<typeof serveRunning>) => current.set(viewWithSessions(current.slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
        event: { isHost: true, phase: 'running' },
        settings: defaultSettings(),
        runningSessionId: `session-${current.slug}-0`,
        rounds: rest,
        teams: pair,
        pool,
      }))

      /** Presses the button of the Round the way a Host does: it has the focus, and the sheet opens from it. */
      async function pressEnter(stage: Awaited<ReturnType<typeof mount>>, game: string) {
        const card = stage.findAll('[aria-label="Offene Spiele"] > li').find((item: Wrapper) => item.text().includes(game))!
        const button = card.findAll('button').find((item: Wrapper) => item.text() === 'Ergebnis eintragen')!
        ;(button.element as HTMLElement).focus()
        await button.trigger('click')
        await vi.waitFor(() => expect(dialog()).not.toBeNull())
      }

      it('goes to the heading of the stage after the last open Round\'s Result is saved', async () => {
        const served = serveSaving([round('r1', halo)], without([]))
        const stage = await mount(served.slug, document.body)
        await pressEnter(stage, 'Halo')

        await clickButton(dialog(), 'Ergebnis speichern')

        await vi.waitFor(() => expect(dialog()).toBeNull())
        await vi.waitFor(() => expect(document.activeElement).toBe(stage.get('h1').element))
        expect(stage.find('[aria-label="Offene Spiele"]').exists()).toBe(false)
      })

      it('goes to the other Round\'s „Ergebnis eintragen“ after one of two is saved', async () => {
        const served = serveSaving([round('r1', halo), round('r2', kart)], without([round('r2', kart)]))
        const stage = await mount(served.slug, document.body)
        await pressEnter(stage, 'Halo')

        await clickButton(dialog(), 'Ergebnis speichern')

        await vi.waitFor(() => expect(dialog()).toBeNull())
        const other = stage.findAll('[aria-label="Offene Spiele"] > li').find((item: Wrapper) => item.text().includes('Kart'))!
        await vi.waitFor(() => expect(document.activeElement).toBe(other.findAll('button').find((item: Wrapper) => item.text() === 'Ergebnis eintragen')!.element))
        expect(document.activeElement).not.toBe(document.body)
      })

      it('goes to the next Round in the list, not the first, when a middle one is saved', async () => {
        const third = round('r3', pong)
        const served = serveSaving([round('r1', halo), round('r2', kart), third], without([round('r1', halo), third]))
        // The PUT in `serveSaving` is for r1: the middle Round's own endpoint.
        registerEndpoint(`/api/e/${served.slug}/rounds/r2/result`, { method: 'PUT', handler: () => {
          without([round('r1', halo), third])(served)
          return { roundId: 'r2', number: 1 }
        } })
        const stage = await mount(served.slug, document.body)
        await pressEnter(stage, 'Kart')

        await clickButton(dialog(), 'Ergebnis speichern')

        await vi.waitFor(() => expect(dialog()).toBeNull())
        const next = stage.findAll('[aria-label="Offene Spiele"] > li').find((item: Wrapper) => item.text().includes('Pong'))!
        await vi.waitFor(() => expect(document.activeElement).toBe(next.findAll('button').find((item: Wrapper) => item.text() === 'Ergebnis eintragen')!.element))
      })

      it('stays where Escape put it: back on the Round\'s own button, which is still there', async () => {
        const served = serveSaving([round('r1', halo), round('r2', kart)])
        const stage = await mount(served.slug, document.body)
        await pressEnter(stage, 'Kart')
        const button = stage.findAll('[aria-label="Offene Spiele"] > li').find((item: Wrapper) => item.text().includes('Kart'))!.findAll('button').find((item: Wrapper) => item.text() === 'Ergebnis eintragen')!

        dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

        await vi.waitFor(() => expect(dialog()).toBeNull())
        await flushPromises()
        expect(document.activeElement).toBe(button.element)
      })
    })
  })
})

describe('„Nächstes Spiel setzen“', () => {
  let posted: unknown[]

  beforeEach(() => {
    posted = []
  })

  function serveHostPick(setGame: SetGameView) {
    const served = serveRunning({ host: true, setGame })
    registerEndpoint(`/api/e/${served.slug}/rounds`, { method: 'POST', handler: async (event) => {
      posted.push(await readBody(event))
      return { roundId: 'r-new' }
    } })
    return served
  }

  it('is disabled with its reason while the rule refuses, and answers a click with that reason and no sheet', async () => {
    const { slug } = serveHostPick({ rejection: 'teams_uneven', spinRejection: 'no_wheel', respin: false, left: [], banned: [], poolWarning: null })
    const stage = await mount(slug)

    const action = stage.findAll('[role="toolbar"][aria-label="Host-Steuerung"] button')[0]!
    expect(action.text()).toBe('Nächstes Spiel setzen')
    expect(action.attributes('aria-disabled')).toBe('true')
    expect(stage.get(`#${action.attributes('aria-describedby')}`).text()).toBe('Geht erst, wenn alle Teams gleich groß sind.')

    await clickHostAction(stage, 'Nächstes Spiel setzen')

    expect(shownToasts().map(toast => toast.text)).toEqual(['Geht erst, wenn alle Teams gleich groß sind.'])
    expect(dialog()).toBeNull()
  })

  it.each([
    ['game_count_reached', 'Alle Spiele dieses Events sind schon gestartet.'],
    ['round_being_drawn', 'Gerade wird ein Spiel gezogen.'],
    // The toast's sentence, the one wording of this reason (#421).
    ['no_running_session', 'Es läuft gerade keine Session.'],
  ] as const)('says %s in words', async (rejection, text) => {
    const { slug } = serveHostPick({ rejection, spinRejection: 'no_wheel', respin: false, left: [], banned: [], poolWarning: null })
    const stage = await mount(slug)

    const action = stage.findAll('[role="toolbar"][aria-label="Host-Steuerung"] button')[0]!
    expect(stage.get(`#${action.attributes('aria-describedby')}`).text()).toBe(text)
  })

  it('opens a sheet that lists the games left in the Game pool first, then the library', async () => {
    registerEndpoint('/api/games', { method: 'GET', handler: () => ({ games: [{ ...kart, tags: [] }, schach], tagsInUse: [] }) })
    signInAs({ ...kitty, canHost: true })
    const { slug } = serveHostPick({ rejection: null, spinRejection: 'no_wheel', respin: false, left: [halo.id, pong.id], banned: [], poolWarning: null })
    const stage = await mount(slug)

    await clickHostAction(stage, 'Nächstes Spiel setzen')

    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    const sheet = dialog()!
    expect(sheet.querySelector('h2')?.textContent).toBe('Nächstes Spiel setzen')
    const headings = [...sheet.querySelectorAll('h3')].map(heading => heading.textContent?.trim())
    expect(headings).toEqual(['Aus dem Pool: noch 2', 'Oder aus der ganzen Bibliothek'])
    // Kart was drawn already, so the pool list holds Halo and Pong only; the library below lists every game.
    const poolList = sheet.querySelector('ul[aria-label="Spiele, die im Pool noch übrig sind"]')!
    expect([...poolList.querySelectorAll('li')].map(item => item.textContent)).toEqual([expect.stringContaining('Halo'), expect.stringContaining('Pong')])
    await vi.waitFor(() => expect(sheet.querySelector('ul[aria-label="Bibliothek"]')?.textContent).toContain('Schach'))
    const order = [...sheet.querySelectorAll('h3, ul[aria-label="Bibliothek"]')].map(element => element.tagName === 'H3' ? element.textContent?.trim() : 'Bibliothek')
    expect(order).toEqual(['Aus dem Pool: noch 2', 'Oder aus der ganzen Bibliothek', 'Bibliothek'])
  })

  it('shows the Event notes in the popover of a pool row, for a game without Game notes (#732)', async () => {
    registerEndpoint('/api/games', { method: 'GET', handler: () => ({ games: [{ ...kart, tags: [] }, schach], tagsInUse: [] }) })
    signInAs({ ...kitty, canHost: true })
    stubScreen(true)
    const served = serveRunning({ host: true, setGame: { rejection: null, spinRejection: 'no_wheel', respin: false, left: [halo.id, pong.id], banned: [], poolWarning: null }, eventNotes: { 'g-pong': notesFromLines(['Heute nur Bo1'])! } })
    const stage = await mount(served.slug)

    await clickHostAction(stage, 'Nächstes Spiel setzen')

    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    const poolList = dialog()!.querySelector('ul[aria-label="Spiele, die im Pool noch übrig sind"]')!
    // Halo has Game notes only, Pong Event notes only: both rows have the button.
    const [haloRow, pongRow] = [...poolList.querySelectorAll('li')]
    expect(haloRow!.querySelector('button[aria-label^="Notizen zu "]')).not.toBeNull()
    pongRow!.querySelector<HTMLButtonElement>('button[aria-label^="Notizen zu "]')!.click()
    await flushPromises()
    const popover = document.querySelector<HTMLElement>('[role="dialog"]:not([data-sheet])')!
    expect([...popover.querySelectorAll('h3')].map(heading => heading.textContent)).toEqual(['Notizen für dieses Event'])
    expect(popover.textContent).toContain('Heute nur Bo1')
    restoreScreen()
  })

  it('sets the chosen game from the bar and closes once the server took it', async () => {
    registerEndpoint('/api/games', { method: 'GET', handler: () => ({ games: [{ ...kart, tags: [] }, schach], tagsInUse: [] }) })
    signInAs({ ...kitty, canHost: true })
    const { slug } = serveHostPick({ rejection: null, spinRejection: 'no_wheel', respin: false, left: [halo.id, pong.id], banned: [], poolWarning: null })
    const stage = await mount(slug)
    await clickHostAction(stage, 'Nächstes Spiel setzen')
    await vi.waitFor(() => expect(dialog()).not.toBeNull())

    const set = [...dialog()!.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Setzen')!
    expect(set.disabled).toBe(true)
    expect(dialog()!.textContent).toContain('Such dir ein Spiel aus.')

    dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Pong auswählen"]')!.click()
    await flushPromises()
    expect(dialog()!.querySelector('button[aria-label="Pong ist ausgewählt"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(dialog()!.textContent).toContain('Alle sehen es sofort.')
    await clickButton(dialog(), 'Setzen')

    await vi.waitFor(() => expect(posted).toEqual([{ gameId: pong.id, vetoAllowed: false }]))
    await vi.waitFor(() => expect(dialog()).toBeNull())
  })

  // „Veto erlauben“ (#1049, spec #1048 stories 4 to 7): only while some Party has a Veto left, ticked under Host pick, unticked under the Lucky Wheel.
  const vetoesLeft = (left: number[]): VetoView => ({ left, own: null, revealed: null, draw: null })
  const vetoToggle = () => dialog()!.querySelector<HTMLButtonElement>('button[role="switch"]')

  function serveWithVetoes(selectionMode: 'admin_pick' | 'lucky_wheel', left: number[]) {
    const served = serve(slug => viewWithSessions(slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
      event: { isHost: true, phase: 'running' },
      settings: { ...defaultSettings(), selectionMode, vetoAllowance: Math.max(...left) },
      runningSessionId: `session-${slug}-0`,
      pool,
      setGame: { rejection: null, spinRejection: selectionMode === 'lucky_wheel' ? null : 'no_wheel', respin: false, left: [halo.id, pong.id], banned: [], poolWarning: null },
      vetoes: vetoesLeft(left),
    }))
    registerEndpoint(`/api/e/${served.slug}/rounds`, { method: 'POST', handler: async (event) => {
      posted.push(await readBody(event))
      return { roundId: 'r-new' }
    } })
    return served
  }

  it('has „Veto erlauben“ ticked under Host pick while a Party has a Veto left, and sends it (#1049)', async () => {
    const { slug } = serveWithVetoes('admin_pick', [0, 2])
    const stage = await mount(slug)
    await clickHostAction(stage, 'Nächstes Spiel setzen')
    await vi.waitFor(() => expect(dialog()).not.toBeNull())

    expect(vetoToggle()!.getAttribute('aria-checked')).toBe('true')
    expect(vetoToggle()!.textContent).toContain('Veto erlauben')
    dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Pong auswählen"]')!.click()
    await flushPromises()
    await clickButton(dialog(), 'Setzen')

    await vi.waitFor(() => expect(posted).toEqual([{ gameId: pong.id, vetoAllowed: true }]))
  })

  it('lets the Host untick „Veto erlauben“ under Host pick for one game (#1049)', async () => {
    const { slug } = serveWithVetoes('admin_pick', [1, 1])
    const stage = await mount(slug)
    await clickHostAction(stage, 'Nächstes Spiel setzen')
    await vi.waitFor(() => expect(dialog()).not.toBeNull())

    vetoToggle()!.click()
    await flushPromises()
    dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Pong auswählen"]')!.click()
    await flushPromises()
    await clickButton(dialog(), 'Setzen')

    await vi.waitFor(() => expect(posted).toEqual([{ gameId: pong.id, vetoAllowed: false }]))
  })

  it('has „Veto erlauben“ unticked under the Lucky Wheel (#1049)', async () => {
    const { slug } = serveWithVetoes('lucky_wheel', [3, 3])
    const stage = await mount(slug)
    await clickHostAction(stage, 'Nächstes Spiel setzen')
    await vi.waitFor(() => expect(dialog()).not.toBeNull())

    expect(vetoToggle()!.getAttribute('aria-checked')).toBe('false')
  })

  it.each(['admin_pick', 'lucky_wheel'] as const)('has no „Veto erlauben“ when no Party has a Veto left (%s, #1049)', async (mode) => {
    const { slug } = serveWithVetoes(mode, [0, 0])
    const stage = await mount(slug)
    await clickHostAction(stage, 'Nächstes Spiel setzen')
    await vi.waitFor(() => expect(dialog()).not.toBeNull())

    expect(vetoToggle()).toBeNull()
    expect(dialog()!.textContent).not.toContain('Veto erlauben')
  })

  it('has no Veto switch under Host pick without Vetoes (#232)', async () => {
    const { slug } = serveHostPick({ rejection: null, spinRejection: 'no_wheel', respin: false, left: [halo.id], banned: [], poolWarning: null })
    const stage = await mount(slug)

    await clickHostAction(stage, 'Nächstes Spiel setzen')

    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    expect(dialog()!.querySelector('button[role="switch"]')).toBeNull()
  })

  it('sets the game with the Veto allowed when the Host switches „Veto erlauben“ on in the Lucky Wheel (#232)', async () => {
    const served = serve(slug => viewWithSessions(slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
      event: { isHost: true, phase: 'running' },
      settings: { ...defaultSettings(), selectionMode: 'lucky_wheel', vetoAllowance: 3 },
      runningSessionId: `session-${slug}-0`,
      pool,
      setGame: { rejection: null, spinRejection: null, respin: false, left: [halo.id, pong.id], banned: [], poolWarning: null },
      vetoes: vetoesLeft([3, 3]),
    }))
    registerEndpoint(`/api/e/${served.slug}/rounds`, { method: 'POST', handler: async (event) => {
      posted.push(await readBody(event))
      return { roundId: 'r-new' }
    } })
    const stage = await mount(served.slug)
    await clickHostAction(stage, 'Nächstes Spiel setzen')
    await vi.waitFor(() => expect(dialog()).not.toBeNull())

    const toggle = dialog()!.querySelector<HTMLButtonElement>('button[role="switch"]')!
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    toggle.click()
    await flushPromises()
    dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Pong auswählen"]')!.click()
    await flushPromises()
    await clickButton(dialog(), 'Setzen')

    await vi.waitFor(() => expect(posted).toEqual([{ gameId: pong.id, vetoAllowed: true }]))
  })

  it('can pick a game of the library that is not in the pool', async () => {
    registerEndpoint('/api/games', { method: 'GET', handler: () => ({ games: [{ ...kart, tags: [] }, schach], tagsInUse: [] }) })
    signInAs({ ...kitty, canHost: true })
    const { slug } = serveHostPick({ rejection: null, spinRejection: 'no_wheel', respin: false, left: [halo.id], banned: [], poolWarning: null })
    const stage = await mount(slug)
    await clickHostAction(stage, 'Nächstes Spiel setzen')
    await vi.waitFor(() => expect(dialog()?.querySelector('ul[aria-label="Bibliothek"]')).not.toBeNull())

    dialog()!.querySelector<HTMLButtonElement>('ul[aria-label="Bibliothek"] button[aria-label="Schach auswählen"]')!.click()
    await flushPromises()
    await clickButton(dialog(), 'Setzen')

    await vi.waitFor(() => expect(posted).toEqual([{ gameId: schach.id, vetoAllowed: false }]))
  })

  it('offers the pool only to a Host without the library permission', async () => {
    const { slug } = serveHostPick({ rejection: null, spinRejection: 'no_wheel', respin: false, left: [halo.id], banned: [], poolWarning: null })
    const stage = await mount(slug)

    await clickHostAction(stage, 'Nächstes Spiel setzen')

    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    expect([...dialog()!.querySelectorAll('h3')].map(heading => heading.textContent?.trim())).toEqual(['Aus dem Pool: noch 1'])
  })

  it('says so when the pool has nothing left, and still offers the library', async () => {
    registerEndpoint('/api/games', { method: 'GET', handler: () => ({ games: [schach], tagsInUse: [] }) })
    signInAs({ ...kitty, canHost: true })
    const { slug } = serveHostPick({ rejection: null, spinRejection: 'no_wheel', respin: false, left: [], banned: [], poolWarning: null })
    const stage = await mount(slug)

    await clickHostAction(stage, 'Nächstes Spiel setzen')

    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    expect(dialog()!.textContent).toContain('Im Pool ist nichts mehr übrig.')
    expect(dialog()!.textContent).toContain('Oder aus der ganzen Bibliothek')
  })

  it('has no such action for a Member', async () => {
    const { slug } = serveRunning({ host: false })
    const stage = await mount(slug)

    expect(stage.find('[role="toolbar"][aria-label="Host-Steuerung"]').exists()).toBe(false)
    expect(pill(stage)).toEqual([])
  })
})

describe('the Lucky Wheel on the stage (#229)', () => {
  const wheelSettings = { ...defaultSettings(), selectionMode: 'lucky_wheel', vetoAllowance: 3 } as const
  const wheel = { count: 2, slices: [{ id: halo.id, name: 'Halo' }, { id: pong.id, name: 'Pong' }], spin: null, vetoes: { left: [3, 3], own: null, revealed: null, draw: null } }
  let posted: number

  beforeEach(() => {
    posted = 0
  })

  function serveWheel({ host, setGame, rounds = [], bans = null }: { host: boolean, setGame?: SetGameView, rounds?: RoundView[], bans?: EventView['bans'] }) {
    const served = serve(slug => viewWithSessions(slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
      event: { isHost: host, phase: 'running' },
      settings: wheelSettings,
      runningSessionId: `session-${slug}-0`,
      rounds,
      setGame,
      wheel,
      bans,
      pool: host ? pool : null,
    }))
    registerEndpoint(`/api/e/${served.slug}/rounds/spin`, { method: 'POST', handler: () => {
      posted += 1
      return { roundId: 'r-new', drawId: 'd-new' }
    } })
    return served
  }

  // The Round was set (its moment) and the wheel has no spin: the stage follows the game (#441), so the open Round is the news and takes the top. Without a Round the wheel is on top (event-stage.test.ts).
  it('shows the wheel with its games, to a Member too, below an open Round that was set when the wheel has not turned', async () => {
    const { slug } = serveWheel({ host: false, rounds: [round('r1', kart)] })

    const stage = await mount(slug)

    expect(regionHeadings(stage)).toEqual(['Läuft aktuell', 'Glücksrad', 'Spielbrett', 'Sessions', 'So wird gespielt'])
    expect(stage.get('[role="img"][aria-label="Glücksrad mit 2 Spielen"]').text()).toContain('Halo')
  })

  it('has no wheel under Host pick', async () => {
    const { slug } = serveRunning({ host: false })

    const stage = await mount(slug)

    expect(regionHeadings(stage)).not.toContain('Glücksrad')
  })

  it('makes Rad drehen the Host\'s primary with Session beenden beside it, and spins on a click', async () => {
    const { slug } = serveWheel({ host: true, setGame: { rejection: null, spinRejection: null, respin: false, left: [halo.id, pong.id], banned: [], poolWarning: null } })
    const stage = await mount(slug)

    expect(pill(stage).slice(0, 2)).toEqual([expect.stringContaining('Rad drehen'), expect.stringContaining('Session beenden')])
    await clickHostAction(stage, 'Rad drehen')

    await vi.waitFor(() => expect(posted).toBe(1))
  })

  it('looks disabled with the reason while the wheel cannot be spun, and spins nothing on a click', async () => {
    const { slug } = serveWheel({ host: true, setGame: { rejection: null, spinRejection: 'pool_empty', respin: false, left: [], banned: [], poolWarning: null } })
    const stage = await mount(slug)

    const action = stage.findAll('[role="toolbar"][aria-label="Host-Steuerung"] button')[0]!
    expect(action.text()).toBe('Rad drehen')
    expect(action.attributes('aria-disabled')).toBe('true')
    expect(stage.get(`#${action.attributes('aria-describedby')}`).text()).toBe('Auf dem Rad ist kein Spiel mehr. Mit „Nächstes Spiel setzen“ kannst du eines aus der Bibliothek setzen.')

    await clickHostAction(stage, 'Rad drehen')

    expect(shownToasts().map(toast => toast.text)).toEqual(['Auf dem Rad ist kein Spiel mehr. Mit „Nächstes Spiel setzen“ kannst du eines aus der Bibliothek setzen.'])
    expect(posted).toBe(0)
  })

  it('says no_running_session on the spin in the toast\'s words (#421)', async () => {
    const { slug } = serveWheel({ host: true, setGame: { rejection: 'no_running_session', spinRejection: 'no_running_session', respin: false, left: [], banned: [], poolWarning: null } })
    const stage = await mount(slug)

    const action = stage.findAll('[role="toolbar"][aria-label="Host-Steuerung"] button')[0]!
    expect(action.text()).toBe('Rad drehen')
    expect(stage.get(`#${action.attributes('aria-describedby')}`).text()).toBe('Es läuft gerade keine Session.')
  })

  // Loser's Advantage (#1063, decision 8, 24-aufholjagd § HostDock C1, C2): while a Trailing Party may still ban, „Rad drehen“ waits with the reason, and
  // „Ohne Ban drehen“ beside it asks once and then spins. The server never refuses the spin for an open ban.
  describe('while a Party may still ban', () => {
    const SET: SetGameView = { rejection: null, spinRejection: null, respin: false, left: [halo.id, pong.id], banned: [], poolWarning: null }
    const banTurn = (states: ('open' | 'banned')[]): EventView['bans'] => ({ forRound: 2, closed: null, parties: states.map((state, index) => ({ team: index + 1, state, game: state === 'banned' ? { id: kart.id, name: kart.name } : null })), own: null })

    it('makes Rad drehen wait with the Party’s name, and puts Ohne Ban drehen beside it', async () => {
      const { slug } = serveWheel({ host: true, setGame: SET, bans: banTurn(['open']) })
      const stage = await mount(slug)

      expect(pill(stage).slice(0, 3)).toEqual([expect.stringContaining('Rad drehen'), 'Ohne Ban drehen', expect.stringContaining('Session beenden')])
      const action = stage.findAll('[role="toolbar"][aria-label="Host-Steuerung"] button')[0]!
      expect(action.attributes('aria-disabled')).toBe('true')
      expect(stage.get(`#${action.attributes('aria-describedby')}`).text()).toBe('Team Rot bannen noch')

      await clickHostAction(stage, 'Rad drehen')
      expect(shownToasts().map(toast => toast.text)).toEqual(['Team Rot bannen noch'])
      expect(posted).toBe(0)
    })

    it('spins without the ban after the confirm, and not before', async () => {
      const { slug } = serveWheel({ host: true, setGame: SET, bans: banTurn(['banned', 'open']) })
      const stage = await mount(slug, document.body)

      await clickHostAction(stage, 'Ohne Ban drehen')
      const modal = dialog()!
      expect(modal.textContent).toContain('Ohne Ban drehen?')
      expect(modal.textContent).toContain('Noch nicht gebannt: Team Orange. Drehst du jetzt, verfällt der Ban für dieses Spiel. Vor dem nächsten Spiel darf wieder bannen, wer dann hinten liegt.')
      expect(posted).toBe(0)

      await clickButton(modal, 'Trotzdem drehen')

      await vi.waitFor(() => expect(posted).toBe(1))
    })

    it('spins at once once every Party decided', async () => {
      const { slug } = serveWheel({ host: true, setGame: SET, bans: banTurn(['banned']) })
      const stage = await mount(slug)

      expect(pill(stage)).not.toContain('Ohne Ban drehen')
      await clickHostAction(stage, 'Rad drehen')

      await vi.waitFor(() => expect(posted).toBe(1))
    })
  })

  it('keeps Nächstes Spiel setzen in Mehr', async () => {
    const { slug } = serveWheel({ host: true, setGame: { rejection: null, spinRejection: null, respin: false, left: [halo.id], banned: [], poolWarning: null } })
    const stage = await mount(slug)

    expect(pill(stage)).not.toContain('Nächstes Spiel setzen')
    const item = await hostActionElement(stage, 'Nächstes Spiel setzen')

    expect(item.getAttribute('role')).toBe('menuitem')
  })
})

describe('the Round tile carries no Price (#435, was #338)', () => {
  // The Price comes back in the game dialog (#444); the tile of a Round has picture and name only.
  const priced = (game: PoolGame, cents: number | null = 1999, source: 'steam' | 'free_to_play' = 'steam'): PoolGame => ({
    ...game,
    price: { cents: source === 'free_to_play' ? null : cents, source, checkedAt: new Date().toISOString() },
  })
  /** The line a Price checked today would show; the tile must not show it. */
  const stand = () => `Stand ${formatShortDay(new Date())}`

  it('shows a Member the Round as a tile: the name, and no Price line', async () => {
    const game = priced(halo)
    const { slug } = serveRunning({ host: false, rounds: [round('r1', game)] })

    const stage = await mount(slug)

    const card = stage.get('[aria-label="Offene Spiele"] li')
    expect(card.get('button').text()).toBe('Halo')
    expect(card.text()).not.toContain('€')
    expect(card.text()).not.toContain(stand())
    expect(card.text()).toContain('Das Ergebnis trägt der Host ein')
  })

  it('shows the Host no Price line on the Round either, and the open Game notes still show', async () => {
    const game = priced(halo)
    const { slug } = serveRunning({ host: true, rounds: [round('r1', game, halo.notes!)] })

    const stage = await mount(slug)

    const rounds = stage.get('[aria-label="Offene Spiele"]')
    // The Host's tile is a button (#443), whatever it did not show before.
    expect(rounds.get('li button[aria-haspopup="dialog"]').text()).toBe('Halo')
    expect(rounds.text()).not.toContain('€')
    expect(rounds.text()).not.toContain(stand())
    expect(rounds.text()).toContain('Hausregel: keine Raketen')
  })

  it('shows no Price line on the Round of a game without a Price, nor on the one whose game has a Price, when two Rounds are open', async () => {
    const { slug } = serveRunning({ host: false, rounds: [round('r1', priced(halo)), round('r2', kart)] })

    const stage = await mount(slug)

    const [first, second] = stage.findAll('[aria-label="Offene Spiele"] > li')
    expect(first!.get('button').text()).toBe('Halo')
    expect(second!.get('button').text()).toBe('Kart')
    expect(stage.get('[aria-label="Offene Spiele"]').text()).not.toContain('€')
  })

  it('shows no Free-to-play line on the tile of a game without an amount', async () => {
    const game = priced(halo, null, 'free_to_play')
    const { slug } = serveRunning({ host: false, rounds: [round('r1', game)] })

    const stage = await mount(slug)

    const card = stage.get('[aria-label="Offene Spiele"] li')
    expect(card.text()).not.toContain('Free-to-play')
    expect(card.text()).not.toContain('€')
  })

  it('shows the placeholder tile for a Round whose game has neither image nor Clip, with its name', async () => {
    const { slug } = serveRunning({ host: false, rounds: [round('r1', halo)] })

    const stage = await mount(slug)

    const card = stage.get('[aria-label="Offene Spiele"] li')
    expect(card.get('[data-cover]').attributes('data-cover')).toBe('placeholder')
    expect(card.get('button').text()).toBe('Halo')
  })

  it('shows the tile of a Round whose game has the longest name, the name wrapping at two lines', async () => {
    const longName = 'M'.repeat(GAME_NAME_MAX)
    const { slug } = serveRunning({ host: false, rounds: [round('r1', { ...halo, name: longName })] })

    const stage = await mount(slug)

    const name = stage.get('[aria-label="Offene Spiele"] li button')
    expect(name.text()).toBe(longName)
    expect(name.classes()).toContain('break-words')
    expect(name.classes()).toContain('line-clamp-2')
  })
})

// The game dialog from „Läuft aktuell“ (#443, #444): the Host's has the Tags and Notes of a Round's game from `hostGames`, the Round's own Notes stay open under the tile;
// a Member's has the facts and never those.
describe('the game dialog from the Round tiles (#443, #444)', () => {
  const hostGames = {
    'g-halo': { tags: [{ key: 'koop', label: 'Koop' }], notes: halo.notes },
    'g-schach': { tags: [{ key: 'denken', label: 'Denken' }], notes: notesFromLines(['Schach-Notizen']) },
  }
  const opened = () => document.querySelector('[role="dialog"]') as HTMLElement | null

  // The link to the library entry is for a Host who may see the library.
  beforeEach(() => signInAs({ ...kitty, canHost: true }))

  it('opens the dialog of a pool game\'s Round with its Tags and Notes, and keeps the Round\'s Notes open under the tile', async () => {
    const { slug } = serveRunning({ host: true, rounds: [round('r1', halo, halo.notes!)], hostGames })
    const stage = await mount(slug)

    const rounds = stage.get('[aria-label="Offene Spiele"]')
    await rounds.get('li button[aria-haspopup="dialog"]').trigger('click')
    await flushPromises()

    expect(opened()!.querySelector('h2')?.textContent).toBe('Halo')
    expect(opened()!.textContent).toContain('Koop')
    expect(opened()!.textContent).toContain('Hausregel: keine Raketen')
    expect(rounds.get('button[aria-expanded]').attributes('aria-expanded')).toBe('true')
    expect(rounds.text()).toContain('Ergebnis eintragen')
  })

  it('opens the same dialog for a Round whose game is in no pool: its Tags come from hostGames, its Notes stay open under the tile', async () => {
    const { slug } = serveRunning({ host: true, rounds: [round('r1', schach, notesFromLines(['Schach-Notizen'])!)], hostGames })
    const stage = await mount(slug)

    const rounds = stage.get('[aria-label="Offene Spiele"]')
    await rounds.get('li button[aria-haspopup="dialog"]').trigger('click')
    await flushPromises()

    expect(opened()!.querySelector('h2')?.textContent).toBe('Schach')
    expect(opened()!.textContent).toContain('Denken')
    expect(opened()!.querySelector('a')?.getAttribute('href')).toBe('/bibliothek/g-schach')
    expect(rounds.text()).toContain('Schach-Notizen')
  })

  it('opens a Member\'s Round tile as a dialog with the facts and without Tags and Notes, though hostGames were handed in (#444)', async () => {
    const game: PoolGame = { ...halo, suitabilities: ['teams'], price: { cents: 1999, source: 'steam', checkedAt: '2026-11-03T10:00:00.000Z' }, storeUrl: null }
    const { slug } = serveRunning({ host: false, rounds: [round('r1', game, halo.notes!)], hostGames })
    const stage = await mount(slug)

    const rounds = stage.get('[aria-label="Offene Spiele"]')
    const tile = rounds.get('li button[aria-haspopup="dialog"]')
    expect(tile.text()).toBe('Halo')
    expect(opened()).toBeNull()
    await tile.trigger('click')
    await flushPromises()

    expect(opened()!.querySelector('h2')?.textContent).toBe('Halo')
    expect(opened()!.textContent).toContain('bis 4')
    expect(opened()!.textContent).not.toContain('2 bis')
    expect(opened()!.textContent).toContain('Teams')
    expect(opened()!.textContent).toContain('Stand')
    for (const hidden of ['Koop', 'Hausregel: keine Raketen', 'Notizen']) expect(opened()!.textContent).not.toContain(hidden)
    expect(opened()!.querySelector('a')).toBeNull()
    expect(opened()!.querySelector('footer')).toBeNull()
    // The Round's Host-only parts stay absent for a Member.
    expect(rounds.text()).not.toContain('Zurücklegen')
    expect(rounds.text()).not.toContain('Ergebnis eintragen')
  })
})

// „Zum Shop“ (#1043; GLOSSARY: Store link): under the tile of an open Round, the game being played, for every Member; the tile's dialog has it too.
describe('„Zum Shop“ on the Round card (#1043)', () => {
  const SHOP = 'https://store.steampowered.com/app/976730/Halo/'
  const linked: PoolGame = { ...halo, storeUrl: SHOP }
  const shopLinks = (root: ParentNode) => [...root.querySelectorAll('a')].filter(link => link.textContent?.trim().startsWith('Zum Shop'))
  const cards = (stage: Mounted) => [...stage.element.querySelectorAll<HTMLElement>('[aria-label="Offene Spiele"] > li')]

  it.each([
    ['the Host', true],
    ['a Member', false],
  ])('gives %s the link under the tile, opening the Store link in a new tab without the opener or referrer', async (_who, host) => {
    const { slug } = serveRunning({ host, rounds: [round('r1', linked)] })

    const [card] = cards(await mount(slug))

    expect(shopLinks(card!)).toHaveLength(1)
    const link = shopLinks(card!)[0]!
    expect(link.getAttribute('href')).toBe(SHOP)
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.textContent).toContain('(öffnet in neuem Tab)')
    // Under the tile and no part of it: the tile stays picture and name (#435).
    const tile = card!.querySelector('button[aria-haspopup="dialog"]')!
    expect(tile.textContent?.trim()).toBe('Halo')
    expect(tile.contains(link)).toBe(false)
    expect(tile.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('stands on the card of a Round whose game has a Store link only: the other has no link at all', async () => {
    const { slug } = serveRunning({ host: false, rounds: [round('r1', kart), round('r2', linked)] })

    const [without, withLink] = cards(await mount(slug))

    expect(without!.querySelector('a')).toBeNull()
    expect(without!.textContent).not.toContain('Zum Shop')
    expect(shopLinks(withLink!).map(link => link.getAttribute('href'))).toEqual([SHOP])
  })

  it('gives each of two open Rounds the link of its own game', async () => {
    const other = 'https://www.mariokart.example/kart/'
    const { slug } = serveRunning({ host: false, rounds: [round('r1', linked), round('r2', { ...kart, storeUrl: other })] })

    const stage = await mount(slug)

    expect(cards(stage).map(card => shopLinks(card).map(link => link.getAttribute('href')))).toEqual([[SHOP], [other]])
  })

  it('is on the Round card alone: no tile of the Game pool carries it', async () => {
    const hostPool = [linked, { ...kart, storeUrl: 'https://shop.example/kart/' }, { ...pong, storeUrl: 'https://shop.example/pong/' }]
    const { slug } = serveRunning({ host: true, hostPool, rounds: [round('r1', linked)] })

    const stage = await mount(slug)

    // The control: the pool's tiles are on the page.
    expect(stage.findAll('button[aria-haspopup="dialog"]').map((button: Wrapper) => button.text())).toEqual(expect.arrayContaining(['Kart', 'Pong']))
    expect(shopLinks(stage.element)).toEqual(shopLinks(cards(stage)[0]!))
    expect(shopLinks(stage.element)).toHaveLength(1)
  })

  it.each([
    ['the Host', true],
    ['a Member', false],
  ])('has the link in the dialog the Round tile opens for %s too', async (_who, host) => {
    const { slug } = serveRunning({ host, rounds: [round('r1', linked)] })
    const stage = await mount(slug)

    await stage.get('[aria-label="Offene Spiele"] li button[aria-haspopup="dialog"]').trigger('click')
    await flushPromises()

    const opened = document.querySelector<HTMLElement>('[role="dialog"]')!
    expect(shopLinks(opened).map(link => link.getAttribute('href'))).toEqual([SHOP])
  })
})

describe('„Bearbeiten“ at the foot of a Round card’s notes (#836)', () => {
  // The Round card on its own, with the Event page's context (Event notes and save) and the Host's facts of the games for the dialog.
  const EVENT_DOC = notesFromLines(['Heute nur Bo1'])!
  const hostGames = { 'g-halo': { tags: [], notes: halo.notes } }
  let rounds: Awaited<ReturnType<typeof mountSuspended>> | undefined
  const save = vi.fn(() => Promise.resolve(true))
  const edit = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'Bearbeiten')
  const textboxes = () => [...document.querySelectorAll<HTMLElement>('[role="textbox"]')]

  async function mountRounds({ host = true, finished = false, withSave = true, rounds: list = [round('r1', halo, halo.notes!)] }: { host?: boolean, finished?: boolean, withSave?: boolean, rounds?: RoundView[] } = {}) {
    const { global } = eventNotesContext({ notes: { 'g-halo': EVENT_DOC }, finished, save: withSave ? save : null })
    rounds = await mountSuspended(EventRounds, {
      props: { rounds: list, isHost: host, putBack: () => Promise.resolve(true), teams: [], pointsTable: null, enterResult: () => Promise.resolve(true), end: null, hostGames },
      global,
      attachTo: document.body,
    })
    await flushPromises()
    return rounds
  }

  beforeEach(() => {
    ensureGeometry()
    localStorage.clear()
    save.mockClear()
    document.body.innerHTML = ''
    signInAs({ ...kitty, canHost: true })
  })
  afterEach(() => {
    rounds?.unmount()
    rounds = undefined
  })

  it('shows the Host „Bearbeiten“ at the foot of the open notes, below both blocks', async () => {
    const mounted = await mountRounds()

    const panel = mounted.get('button[aria-expanded="true"]').attributes('aria-controls')
    expect(panel).toBeTruthy()
    const body = mounted.get(`[id="${panel}"]`).element
    expect(body.lastElementChild!.contains(edit()!)).toBe(true)
    expect(body.textContent).toContain('Heute nur Bo1')
  })

  it('opens the Round’s game dialog in the edit mode, with both editors and the Event editor focused', async () => {
    await mountRounds()

    edit()!.click()
    await vi.waitFor(() => expect(textboxes()).toHaveLength(2))
    await flushPromises()

    expect(document.querySelector('[role="dialog"] h2')?.textContent).toBe('Halo')
    expect(textboxes()[0]!.contains(document.activeElement)).toBe(true)
  })

  it('shows in a finished Event too, and the dialog then edits the Game notes alone', async () => {
    await mountRounds({ finished: true })

    expect(edit()).toBeDefined()
    edit()!.click()
    await vi.waitFor(() => expect(textboxes()).toHaveLength(1))
    await flushPromises()

    expect(document.querySelector('[role="dialog"]')!.textContent).toContain('Heute nur Bo1')
    expect(textboxes()[0]!.contains(document.activeElement)).toBe(true)
  })

  it('has none for a Member, whatever the Round shows', async () => {
    await mountRounds({ host: false })

    expect(edit()).toBeUndefined()
  })

  it('has none where the page gives no save to edit with', async () => {
    await mountRounds({ withSave: false })

    expect(edit()).toBeUndefined()
  })
})
