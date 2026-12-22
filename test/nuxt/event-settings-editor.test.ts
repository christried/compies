import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, Fragment, h } from 'vue'
import EditorPage from '~/pages/e/[slug]/einstellungen.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { BoardTeam, MemberView } from '~~/shared/event'
import type { SetGameView, SpinView, WheelView } from '~~/shared/stage'
import type { PoolGame } from '~~/shared/game'
import { defaultSettings, plannedSettings, poolHint, type EventSettings, type SettingsFloors } from '~~/shared/settings'
import { INSTANT_MARGIN_MS } from '~/composables/event/useInstantRefresh'
import { kitty, signInAs } from './auth'
import { LARSI, memberView, SANNE, serve, shownToasts, view } from './event-page'
import { tooltipOf } from './tooltip'
import de from '~~/i18n/locales/de.json'

// The settings editor (#147): the stepper's steps 2 to 7 on an Event that exists, prefilled, with the settings
// that stay fixed once the Event runs shown locked with their reason.

const LOCKED = 'Gesperrt, seit die erste Session läuft: Schon gespielte Spiele behalten ihre Regeln.'

const kart = poolGame(1, 'Mario Kart')
const pong = poolGame(2, 'Pong')

const FOUR = '00000000-0000-4000-8000-000000000004'
const FIVE = '00000000-0000-4000-8000-000000000005'
const SIX = '00000000-0000-4000-8000-000000000006'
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

// The editor and the Event page in one app, so the save's refresh of the Event's read reaches the page (#174).
async function mountEditorAndEventPage(slug: string): Promise<Page> {
  signInAs({ ...kitty, canHost: true })
  const both = defineComponent({ setup: () => () => h(Fragment, [h(EditorPage), h(EventPage, { slug })]) })
  const page = await mountSuspended(both, { route: `/e/${slug}/einstellungen`, attachTo: document.body })
  mounted.push(page)
  return page
}

const cta = (page: Page) => page.get('button[type="submit"]')
const stepItems = (page: Page) => page.get('nav[aria-label="Schritte"]').findAll('li')
const spin = (page: Page, label: string) => page.findAll('[role="spinbutton"]').find(stepper => stepper.attributes('aria-label') === label)!
const button = (page: Page, label: string) => page.get(`button[aria-label="${label}"]`)
const checked = (page: Page) => page.findAll('[role="radio"]').filter(radio => radio.attributes('aria-checked') === 'true').map(radio => radio.get('b').text())

async function goTo(page: Page, label: string) {
  const link = stepItems(page).find(item => item.text().endsWith(label))!.get('button')
  await link.trigger('click')
}

async function settle(page: Page) {
  await vi.waitFor(() => expect(page.find('[aria-busy="true"]').exists()).toBe(false))
  await vi.waitFor(() => expect(page.find('ul[aria-label="Bibliothek"]').exists()).toBe(true))
}

const wheel: EventSettings = { ...defaultSettings(), teamSize: 4, gameCount: 7, selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 2, poolPreview: false }

describe('the settings editor', () => {
  beforeEach(() => {
    useState('toasts').value = []
  })

  it('shows the Construction page to a Member, like any page of an Event that does not exist', async () => {
    const { slug } = setUp({ isHost: false })

    const page = await mountEditor(slug)

    expect(page.get('h1').text()).toBe('Hier wird noch gebaut.')
    expect(page.find('form').exists()).toBe(false)
  })

  it('has the five steps of an Event, every one of them a link from the start, and calls itself Einstellungen', async () => {
    const { slug } = setUp()

    const page = await mountEditor(slug)

    expect(stepItems(page).map(item => item.text().replace(/^\d\s*|^✓\s*/, ''))).toEqual(['Format', 'Anzahl Spiele', 'Punkte', 'Auswahlmodus', 'Spielepool'])
    expect(stepItems(page).slice(1).every(item => item.find('button').exists())).toBe(true)
    expect(page.get('nav[aria-label="Schritte"]').text()).toContain('Einstellungen')
    expect(page.get('h1').text()).toBe('Einstellungen')
    expect(page.get('form h2').text()).toContain('Wer gegen wen und wie?')
  })

  it('shows no kicker above the step title, neither Einstellungen nor Schritt n von m (#807)', async () => {
    const { slug } = setUp()

    const page = await mountEditor(slug)

    expect(page.get('form h2').text()).toBe('Wer gegen wen und wie?')
    expect(page.get('form h2').text()).not.toContain('Schritt')
    expect('kicker' in de.eventSettings).toBe(false)
  })

  it('keeps the hub nav in its header, with Events current and the Event’s name and Phase under it (#426)', async () => {
    const { slug } = setUp()

    const page = await mountEditor(slug)

    const nav = page.get('header nav[aria-label="Hauptnavigation"]')
    expect(nav.get('[aria-current="page"]').text()).toContain('Events')
    const events = nav.get('a')
    const line = events.findAll('[aria-hidden="true"]').find(element => element.text() !== '')!
    expect(line.text()).toContain('Freitags-Zocken')
    expect(line.text()).toContain('Terminumfrage')
    expect(nav.get(`#${events.attributes('aria-describedby')}`).text()).toBe('Event: Freitags-Zocken, Phase: Terminumfrage')
  })

  it('keeps Zurück and Weiter in the pill fixed at the window\'s bottom on a later step too (#613)', async () => {
    const { slug } = setUp()

    const page = await mountEditor(slug)
    await goTo(page, 'Punkte')

    const dock = page.get('[data-testid="stepper-footer"]')
    expect(dock.element.parentElement!.className.split(' ')).toEqual(expect.arrayContaining(['fixed', 'bottom-4']))
    expect(dock.text()).toContain('Zurück')
    expect(dock.text()).toContain('Weiter')
  })

  it('calls itself Event einrichten while the Event has no settings, and starts from the defaults', async () => {
    const { slug } = setUp({ settings: null })

    const page = await mountEditor(slug)

    expect(page.get('nav[aria-label="Schritte"]').text()).toContain('Event einrichten')
    expect(spin(page, 'Spielende pro Team').text()).toBe('3')
  })

  it('tells a Host without the Host permission that the library is closed, keeps the pool and asks for no games (#173)', async () => {
    const { slug, patched } = setUp({ settings: wheel, pool: [kart, pong] })
    listed.mockClear()

    const page = await mountEditor(slug, false)
    await goTo(page, 'Spielepool')

    expect(page.text()).toContain('Ohne Host-Berechtigung kannst du keine Spiele aus der Bibliothek hinzufügen. Die Spiele im Pool bleiben.')
    expect(page.find('input[type="search"]').exists()).toBe(false)
    expect(page.findAll('button').some(item => item.text().includes('Neues Spiel'))).toBe(false)
    expect(page.find('ul[aria-label="Bibliothek"]').exists()).toBe(false)
    expect(page.find('ul[aria-label="Spiele im Pool"]').exists()).toBe(true)

    await button(page, 'Pong aus dem Pool nehmen').trigger('click')
    expect(page.find('input[type="search"]').exists()).toBe(false)
    await cta(page).trigger('click')
    await vi.waitFor(() => expect(patched).toHaveBeenCalledWith(expect.objectContaining({ pool: [kart.id] })))
    expect(listed).not.toHaveBeenCalled()
  })

  it('starts from the Event: Team size, Game count, Selection mode with its wheel options, and the pools', async () => {
    const { slug } = setUp({ settings: wheel, pool: [kart, pong] })

    const page = await mountEditor(slug)
    expect(spin(page, 'Spielende pro Team').text()).toBe('4')

    await goTo(page, 'Anzahl Spiele')
    expect(page.get('output').text()).toBe('7')

    await goTo(page, 'Auswahlmodus')
    expect(checked(page)).toEqual(['Glücksrad'])
    expect(page.get('[role="switch"]').attributes('aria-checked')).toBe('true')
    expect(spin(page, 'Vetos pro Partei').text()).toBe('2')

    await goTo(page, 'Spielepool')
    await settle(page)
    expect(page.text()).toContain('Im Pool: 2 Spiele')
    expect(page.text()).not.toContain('Tiebreaker')
  })

  it('saves what the Host changed, from the last step, and goes back to the Event with a toast', async () => {
    const { slug, patched } = setUp({ settings: wheel, pool: [kart] })
    const page = await mountEditor(slug)
    await goTo(page, 'Anzahl Spiele')
    await button(page, 'Anzahl Spiele: mehr').trigger('click')
    await goTo(page, 'Spielepool')
    await settle(page)
    await page.get('ul[aria-label="Bibliothek"]').get('button[aria-label="Pong in den Pool"]').trigger('click')

    expect(cta(page).text()).toBe('Speichern')
    await cta(page).trigger('click')

    await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(1))
    expect(patched).toHaveBeenCalledWith({
      settings: { ...wheel, gameCount: 8 },
      pool: [kart.id, pong.id],
    })
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe(`/e/${slug}`))
    expect(shownToasts().map(toast => toast.text)).toContain('Gespeichert.')
  })

  // The Handicap (#1050): in the settings each team shows its Team name, and the save sends each team's number.
  it('names each team of the Handicap by its Team name and saves each team\'s number', async () => {
    const teams: BoardTeam[] = [{ position: 1, name: 'Die Kekse' }, { position: 2, name: null }]
    const { slug, patched } = setUp({ settings: { ...wheel, teamCount: 2 }, teams, pool: [kart] })
    const page = await mountEditor(slug)
    await goTo(page, 'Auswahlmodus')

    await page.findAll('[role="switch"]').find(sw => sw.text().includes('Handicap'))!.trigger('click')
    expect(page.findAll('[data-team-vetoes] [data-team-name]').map(name => name.text())).toEqual(['Die Kekse', 'Team Orange'])
    await button(page, 'Vetos für Die Kekse: mehr').trigger('click')
    await goTo(page, 'Spielepool')
    await settle(page)
    await cta(page).trigger('click')

    await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(1))
    expect(patched).toHaveBeenCalledWith({ settings: { ...wheel, teamCount: 2, handicap: [3, 2] }, pool: [kart.id] })
  })

  // The Event page shows the saved settings at once: the save refreshes the Event's read by its shared key, so the
  // page does not wait for its next 15 s poll (#174). The page's own summary is checked, not the editor's step.
  it('shows the saved settings on the Event page at once, without waiting for the poll', async () => {
    const { slug, set } = setUp({ settings: wheel, pool: [kart] })
    const page = await mountEditorAndEventPage(slug)
    const eventSettings = () => page.findAll('section').find(section => section.findAll('h2').some(heading => heading.text() === 'So wird gespielt'))!
    await vi.waitFor(() => expect(eventSettings().text()).toContain('7 Spiele'))

    set(view(slug, [], { event: { isHost: true, phase: 'poll' }, settings: { ...wheel, gameCount: 8 }, pool: [kart] }))
    await goTo(page, 'Anzahl Spiele')
    await button(page, 'Anzahl Spiele: mehr').trigger('click')
    await goTo(page, 'Spielepool')
    await settle(page)
    await cta(page).trigger('click')

    await vi.waitFor(() => expect(eventSettings().text()).toContain('8 Spiele'))
    expect(eventSettings().text()).not.toContain('7 Spiele')
  })

  it('goes on with Weiter until the last step, where it saves', async () => {
    const { slug } = setUp()
    const page = await mountEditor(slug)

    expect(cta(page).text()).toContain('Weiter')
    for (let step = 0; step < 4; step++) {
      await cta(page).trigger('click')
      await vi.waitFor(() => expect(page.find('[aria-busy="true"]').exists()).toBe(false))
    }

    expect(page.get('form h2').text()).toContain('Welche Spiele?')
    expect(cta(page).text()).toContain('Speichern')
  })

  it('shows the reason of a refusal in the page and stays', async () => {
    const { slug } = setUp({ refuse: { statusCode: 409, statusMessage: 'setting_locked' } })
    const page = await mountEditor(slug)
    await goTo(page, 'Spielepool')
    await settle(page)

    await cta(page).trigger('click')

    await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toBe('Das lässt sich nicht mehr ändern, seit die erste Session läuft.'))
    expect(useRouter().currentRoute.value.path).toBe(`/e/${slug}/einstellungen`)
    expect(shownToasts().map(toast => toast.text)).not.toContain('Gespeichert.')
  })

  it('names a finished Event as the reason when the server refuses with wrong_phase', async () => {
    const { slug } = setUp({ refuse: { statusCode: 409, statusMessage: 'wrong_phase' } })
    const page = await mountEditor(slug)
    await goTo(page, 'Spielepool')
    await settle(page)

    await cta(page).trigger('click')

    await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toBe('Das Event ist beendet. Die Einstellungen lassen sich nicht mehr ändern.'))
  })

  describe('floors', () => {
    it('keeps the Team size from going below the fullest team, and says why', async () => {
      const { slug } = setUp({
        settings: { ...defaultSettings(), teamSize: 4 },
        floors: { teamSize: 4, vetoAllowance: 0, handicap: [], gameCount: 0 },
        teams: [{ position: 1, name: null }, { position: 2, name: null }],
        members: [seated(kitty.id, 'team', 1), seated(LARSI, 'team', 1), seated(SANNE, 'team', 1), seated(FOUR, 'team', 1)],
      })

      const page = await mountEditor(slug)

      const less = button(page, 'Spielende pro Team: weniger')
      expect(less.attributes('aria-disabled')).toBe('true')
      expect(await tooltipOf(less)).toBe('Im vollsten Team sind schon 4.')
      await less.trigger('click')
      expect(spin(page, 'Spielende pro Team').text()).toBe('4')
    })

    it('keeps the Veto allowance from going below the most Vetoes a Party has spent, and says why', async () => {
      const { slug } = setUp({ settings: wheel, floors: { teamSize: 1, vetoAllowance: 2, handicap: [], gameCount: 0 } })
      const page = await mountEditor(slug)
      await goTo(page, 'Auswahlmodus')

      const less = button(page, 'Vetos pro Partei: weniger')

      expect(less.attributes('aria-disabled')).toBe('true')
      expect(await tooltipOf(less)).toBe('Eine Partei hat schon 2 Vetos eingesetzt.')
    })

    it('says one spent Veto in the singular (#268)', async () => {
      const { slug } = setUp({ settings: { ...wheel, vetoAllowance: 1 }, floors: { teamSize: 1, vetoAllowance: 1, handicap: [], gameCount: 0 } })
      const page = await mountEditor(slug)
      await goTo(page, 'Auswahlmodus')

      expect(await tooltipOf(button(page, 'Vetos pro Partei: weniger'))).toBe('Eine Partei hat schon 1 Veto eingesetzt.')
    })

    it('keeps the Game count from going below the Rounds already started, and says why (#228)', async () => {
      const { slug } = setUp({ settings: { ...defaultSettings(), gameCount: 4 }, floors: { teamSize: 1, vetoAllowance: 0, handicap: [], gameCount: 3 } })
      const page = await mountEditor(slug)
      await goTo(page, 'Anzahl Spiele')

      const less = button(page, 'Anzahl Spiele: weniger')
      expect(less.attributes('aria-disabled')).toBeUndefined()
      await less.trigger('click')

      expect(spin(page, 'Anzahl Spiele').text()).toBe('3')
      expect(await tooltipOf(button(page, 'Anzahl Spiele: weniger'))).toBe('Schon 3 gestartet.')
      expect(button(page, 'Anzahl Spiele: weniger').attributes('aria-disabled')).toBe('true')
    })

    it('has the usual limits when nothing is spent yet', async () => {
      const { slug } = setUp({ settings: { ...wheel, teamSize: 1 }, floors: { teamSize: 1, vetoAllowance: 0, handicap: [], gameCount: 0 } })
      const page = await mountEditor(slug)
      expect(await tooltipOf(button(page, 'Spielende pro Team: weniger'))).toBe('Mindestens 1 pro Team.')
    })
  })

  describe('the teams (#163)', () => {
    const four = { ...defaultSettings(), teamCount: 4, teamSize: 3, pointsTable: { preset: 'linear' as const, values: [3, 2, 1, 0] } }
    const teamsOf4 = [{ position: 1, name: null }, { position: 2, name: null }, { position: 3, name: null }, { position: 4, name: null }]

    it('shows the Team size floor the Event read gives, the fullest team, and says why', async () => {
      const { slug } = setUp({
        settings: four,
        floors: { teamSize: 2, vetoAllowance: 0, handicap: [], gameCount: 0 },
        teams: teamsOf4,
        members: [seated(kitty.id, 'team', 1), seated(LARSI, 'team', 3), seated(SANNE, 'team', 3), seated(FOUR, 'stands')],
      })
      const page = await mountEditor(slug)

      const less = button(page, 'Spielende pro Team: weniger')
      expect(less.attributes('aria-disabled')).toBeUndefined()
      await less.trigger('click')

      expect(spin(page, 'Spielende pro Team').text()).toBe('2')
      expect(await tooltipOf(button(page, 'Spielende pro Team: weniger'))).toBe('Im vollsten Team sind schon 2.')
      expect(button(page, 'Spielende pro Team: weniger').attributes('aria-disabled')).toBe('true')
    })

    it('lowers the Team size floor with the team count, and raises it again with the count (#197)', async () => {
      const { slug } = setUp({
        settings: four,
        teams: teamsOf4,
        members: [seated(kitty.id, 'team', 1), seated(LARSI, 'team', 2), seated(SANNE, 'team', 3), seated(FOUR, 'team', 4), seated(FIVE, 'team', 4), seated(SIX, 'team', 4)],
      })
      const page = await mountEditor(slug)
      expect(await tooltipOf(button(page, 'Spielende pro Team: weniger'))).toBe('Im vollsten Team sind schon 3.')

      await button(page, 'Anzahl Teams: weniger').trigger('click')
      expect(spin(page, 'Anzahl Teams').text()).toBe('3')
      await button(page, 'Spielende pro Team: weniger').trigger('click')
      await button(page, 'Spielende pro Team: weniger').trigger('click')

      expect(spin(page, 'Spielende pro Team').text()).toBe('1')
      expect(await tooltipOf(button(page, 'Spielende pro Team: weniger'))).toBe('Mindestens 1 pro Team.')
      expect(button(page, 'Spielende pro Team: weniger').attributes('aria-disabled')).toBe('true')

      await button(page, 'Anzahl Teams: mehr').trigger('click')
      expect(spin(page, 'Anzahl Teams').text()).toBe('4')
      expect(spin(page, 'Spielende pro Team').text()).toBe('3')
      expect(await tooltipOf(button(page, 'Spielende pro Team: weniger'))).toBe('Im vollsten Team sind schon 3.')
    })

    it('tells the Host how many Players go to the Stands when the team count drops, singular and plural', async () => {
      const { slug } = setUp({
        settings: four,
        teams: teamsOf4,
        members: [seated(kitty.id, 'team', 1), seated(LARSI, 'team', 3), seated(SANNE, 'team', 3), seated(FOUR, 'team', 4), seated(FIVE, 'stands')],
      })
      const page = await mountEditor(slug)
      expect(page.text()).not.toContain('Beim Speichern')

      await button(page, 'Anzahl Teams: weniger').trigger('click')
      expect(spin(page, 'Anzahl Teams').text()).toBe('3')
      expect(page.text()).toContain('Beim Speichern geht 1 Person aus den entfernten Teams auf die Tribüne.')

      await button(page, 'Anzahl Teams: weniger').trigger('click')
      expect(spin(page, 'Anzahl Teams').text()).toBe('2')
      expect(page.text()).toContain('Beim Speichern gehen 3 Leute aus den entfernten Teams auf die Tribüne.')
    })

    it('shows no Stands hint when the teams that go are empty', async () => {
      const { slug } = setUp({
        settings: four,
        teams: teamsOf4,
        members: [seated(kitty.id, 'team', 1), seated(LARSI, 'team', 2), seated(SANNE, 'stands')],
      })
      const page = await mountEditor(slug)

      await button(page, 'Anzahl Teams: weniger').trigger('click')
      await button(page, 'Anzahl Teams: weniger').trigger('click')

      expect(spin(page, 'Anzahl Teams').text()).toBe('2')
      expect(page.text()).not.toContain('Beim Speichern')
    })
  })

  // Free-for-all in the editor (#1055, spec #1053 stories 3 to 6): the number of Players with its Stands line, a switched Format with its own, the locks.
  describe('free-for-all', () => {
    const ffaOf4: EventSettings = { ...defaultSettings(), format: 'ffa', teamCount: 4, teamSize: 1, pointsTable: { preset: 'linear', values: [3, 2, 1, 0] }, vetoAllowance: 0 }
    const seats4 = [{ position: 1, name: null }, { position: 2, name: null }, { position: 3, name: null }, { position: 4, name: null }]
    const radio = (page: Page, name: string) => page.findAll('[role="radio"]').find(card => card.get('b').text() === name)!

    it('starts from the saved number of Players, without a Team size', async () => {
      const { slug } = setUp({ settings: ffaOf4, teams: seats4 })
      const page = await mountEditor(slug)

      expect(checked(page)).toEqual(['Alle gegen alle (FFA)'])
      expect(page.findAll('[role="spinbutton"]').map(stepper => [stepper.attributes('aria-label'), stepper.text()])).toEqual([['Anzahl Spielende', '4']])
      expect(page.text()).not.toContain('Spielende pro Team')
    })

    it('tells the Host how many Players go to the Stands when the number drops, singular and plural', async () => {
      const { slug } = setUp({
        settings: ffaOf4,
        teams: seats4,
        members: [seated(kitty.id, 'team', 1), seated(LARSI, 'team', 2), seated(SANNE, 'team', 3), seated(FOUR, 'team', 4), seated(FIVE, 'stands')],
      })
      const page = await mountEditor(slug)
      expect(page.text()).not.toContain('Beim Speichern')

      await button(page, 'Anzahl Spielende: weniger').trigger('click')
      expect(spin(page, 'Anzahl Spielende').text()).toBe('3')
      expect(page.text()).toContain('Beim Speichern geht 1 Person von den entfernten Slots auf die Tribüne.')

      await button(page, 'Anzahl Spielende: weniger').trigger('click')
      expect(page.text()).toContain('Beim Speichern gehen 2 Leute von den entfernten Slots auf die Tribüne.')
    })

    it('says that every Player goes to the Stands when the Format switches, both ways, and nothing when it switches back', async () => {
      const { slug } = setUp({
        settings: ffaOf4,
        teams: seats4,
        members: [seated(kitty.id, 'team', 1), seated(LARSI, 'team', 2), seated(SANNE, 'team', 4), seated(FIVE, 'stands')],
      })
      const page = await mountEditor(slug)

      await radio(page, 'Teams').trigger('click')
      expect(page.text()).toContain('Mit dem neuen Format gehen beim Speichern alle 3 Leute auf die Tribüne.')
      expect(page.text()).not.toContain('aus den entfernten Teams')

      await radio(page, 'Alle gegen alle (FFA)').trigger('click')
      expect(page.text()).not.toContain('Beim Speichern')
      expect(page.text()).not.toContain('Mit dem neuen Format')
    })

    it('says it in the singular for one seated Player, and lets Teams take any Team size, since nobody keeps a Seat', async () => {
      const { slug } = setUp({
        settings: { ...defaultSettings(), teamSize: 3 },
        teams: [{ position: 1, name: null }, { position: 2, name: null }],
        floors: { teamSize: 3, vetoAllowance: 0, handicap: [], gameCount: 0 },
        members: [seated(kitty.id, 'team', 1), seated(LARSI, 'team', 1), seated(SANNE, 'team', 1)],
      })
      const page = await mountEditor(slug)

      await radio(page, 'Alle gegen alle (FFA)').trigger('click')
      expect(page.text()).toContain('Mit dem neuen Format gehen beim Speichern alle 3 Leute auf die Tribüne.')

      const { slug: one } = setUp({ settings: ffaOf4, teams: seats4, members: [seated(kitty.id, 'team', 2)] })
      const single = await mountEditor(one)
      await radio(single, 'Teams').trigger('click')
      expect(single.text()).toContain('Mit dem neuen Format geht beim Speichern 1 Person auf die Tribüne.')
      expect(button(single, 'Spielende pro Team: weniger').attributes('aria-disabled')).toBeUndefined()
    })

    it('saves the switch to free-for-all with one Seat per Party and a Veto allowance at the Format’s default', async () => {
      const { slug, patched } = setUp({ settings: { ...wheel, hiddenWheel: false, poolPreview: true, teamSize: 3, vetoAllowance: 3 }, pool: [kart] })
      const page = await mountEditor(slug)

      await radio(page, 'Alle gegen alle (FFA)').trigger('click')
      await goTo(page, 'Spielepool')
      // The step starts filtered to free-for-all and „1v1“, which hides the library's Teams games: no list to wait for.
      await vi.waitFor(() => expect(page.text()).toContain('2 Spiele ausgeblendet.'))
      await cta(page).trigger('click')

      await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(1))
      expect(patched.mock.calls[0]![0].settings).toMatchObject({ format: 'ffa', teamCount: 2, teamSize: 1, vetoAllowance: 1 })
    })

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

    it('says nothing about the Seats without a Handicap', async () => {
      const { slug, patched } = setUp({ settings: ffaOf4, teams: seats4, pool: [kart], members: [seated(LARSI, 'team', 1)] })
      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(1))
      expect(patched.mock.calls[0]![0]).not.toHaveProperty('seen')
    })

    it('shows the Format and the number locked with the reason once the Event runs', async () => {
      const { slug } = setUp({ settings: ffaOf4, teams: seats4, phase: 'running' })
      const page = await mountEditor(slug)

      expect(page.text()).toContain(LOCKED)
      expect(checked(page)).toEqual(['Alle gegen alle (FFA)'])
      expect(page.findAll('[role="radio"]').every(card => card.attributes('aria-disabled') === 'true')).toBe(true)
      expect(button(page, 'Anzahl Spielende: mehr').attributes('aria-disabled')).toBe('true')
      expect(button(page, 'Anzahl Spielende: weniger').attributes('aria-disabled')).toBe('true')
      expect(await tooltipOf(button(page, 'Anzahl Spielende: mehr'))).toBe(LOCKED)
    })
  })

  describe('while the Event is running', () => {
    it('shows Format and the team count locked with the reason, but lets the Team size change', async () => {
      const { slug } = setUp({ settings: wheel, phase: 'running' })

      const page = await mountEditor(slug)

      expect(page.text()).toContain(LOCKED)
      expect(checked(page)).toEqual(['Teams'])
      expect(page.findAll('[role="radio"]').every(radio => radio.attributes('aria-disabled') === 'true')).toBe(true)
      expect(button(page, 'Anzahl Teams: mehr').attributes('aria-disabled')).toBe('true')
      expect(button(page, 'Anzahl Teams: weniger').attributes('aria-disabled')).toBe('true')
      expect(button(page, 'Spielende pro Team: mehr').attributes('aria-disabled')).toBeUndefined()
      await button(page, 'Spielende pro Team: mehr').trigger('click')
      expect(spin(page, 'Spielende pro Team').text()).toBe('5')
    })

    it('shows the bracket and its match for third place locked with the reason (#693)', async () => {
      const bracket: EventSettings = { ...defaultSettings(), teamCount: 4, gameCount: 3, pointsTable: { preset: 'custom', values: [1, 0, 0, 0] }, pairingPlan: { kind: 'bracket', thirdPlace: false } }
      const { slug } = setUp({ settings: bracket, phase: 'running' })
      const page = await mountEditor(slug)
      const thirdPlace = page.get('[role="switch"]')

      expect(page.findAll('[role="radio"]').every(radio => radio.attributes('aria-disabled') === 'true')).toBe(true)
      expect(thirdPlace.attributes('aria-disabled')).toBe('true')
      expect(thirdPlace.text()).toContain(LOCKED)
      expect(page.text()).toContain('3 Spiele, los geht’s im Halbfinale.')
    })

    it('shows the League\'s points locked with the reason (#694)', async () => {
      const league: EventSettings = { ...defaultSettings(), teamCount: 4, ...plannedSettings({ kind: 'league', points: { win: 5, level: 2, lost: 1 } }, 4), pairingPlan: { kind: 'league', points: { win: 5, level: 2, lost: 1 } } }
      const { slug } = setUp({ settings: league, phase: 'running' })
      const page = await mountEditor(slug)

      expect(['Sieg', 'Unentschieden', 'Niederlage'].map(outcome => spin(page, `Punkte: ${outcome}`).attributes('aria-valuenow'))).toEqual(['5', '2', '1'])
      expect(button(page, 'Punkte: Sieg: mehr').attributes('aria-disabled')).toBe('true')
      expect(page.text()).toContain('6 Spiele an 3 Spieltagen.')
    })

    it('does not change the Format when a locked card is clicked', async () => {
      const { slug } = setUp({ phase: 'running' })
      const page = await mountEditor(slug)

      await page.get('[role="radio"][aria-checked="false"]').trigger('click')

      expect(checked(page)).toEqual(['Teams'])
    })

    it('shows the points table locked: the preset cards and the places of a custom table', async () => {
      const custom = { ...defaultSettings(), pointsTable: { preset: 'custom' as const, values: [3, 1] } }
      const { slug } = setUp({ settings: custom, phase: 'running' })
      const page = await mountEditor(slug)

      await goTo(page, 'Punkte')

      expect(page.text()).toContain(LOCKED)
      expect(page.findAll('[role="radio"]').every(radio => radio.attributes('aria-disabled') === 'true')).toBe(true)
      expect(checked(page)).toEqual(['Eigene Tabelle'])
      expect(button(page, 'Punkte für Platz 1: mehr').attributes('aria-disabled')).toBe('true')
      await button(page, 'Punkte für Platz 1: mehr').trigger('click')
      expect(page.findAll('[data-testid="points-row"] output').map(output => output.text())).toEqual(['3', '1'])
    })

    it('shows the Selection mode locked, but lets Pseudo-Games and the Veto allowance change', async () => {
      const { slug } = setUp({ settings: wheel, phase: 'running' })
      const page = await mountEditor(slug)

      await goTo(page, 'Auswahlmodus')

      expect(page.text()).toContain(LOCKED)
      expect(checked(page)).toEqual(['Glücksrad'])
      expect(page.findAll('[role="radio"]').every(radio => radio.attributes('aria-disabled') === 'true')).toBe(true)
      await page.get('[role="switch"]').trigger('click')
      expect(page.get('[role="switch"]').attributes('aria-checked')).toBe('false')
      await button(page, 'Vetos pro Partei: mehr').trigger('click')
      expect(spin(page, 'Vetos pro Partei').text()).toBe('3')
    })

    it('lets „Pool vorher zeigen“ change while the Selection mode is locked, and saves it (#225)', async () => {
      const { slug, patched } = setUp({ settings: defaultSettings(), phase: 'running' })
      const page = await mountEditor(slug)
      await goTo(page, 'Auswahlmodus')

      const preview = page.findAll('[role="switch"]').find(sw => sw.text().includes('Pool vorher zeigen'))!
      expect(preview.attributes('aria-checked')).toBe('true')
      expect(preview.attributes('aria-disabled')).toBeUndefined()
      await preview.trigger('click')
      await goTo(page, 'Spielepool')
      await settle(page)
      await cta(page).trigger('click')

      await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(1))
      expect(patched.mock.calls[0]![0].settings).toEqual({ ...defaultSettings(), vetoAllowance: 0, poolPreview: false })
    })

    // Pick & Ban (#1071, spec #1066 story 3): the turn time can change until the Finish, from the next turn on.
    it('lets Pick & Ban’s „Zeit pro Zug“ change while the Selection mode is locked, and saves it', async () => {
      const pickBan: EventSettings = { ...defaultSettings(), selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 60, vetoSeconds: null }
      const { slug, patched } = setUp({ settings: pickBan, phase: 'running' })
      const page = await mountEditor(slug)
      await goTo(page, 'Auswahlmodus')

      expect(page.text()).toContain(LOCKED)
      expect(checked(page)).toEqual(['Pick & Ban'])
      expect(button(page, 'Zeit pro Zug: mehr').attributes('aria-disabled')).toBeUndefined()
      await button(page, 'Zeit pro Zug: mehr').trigger('click')
      await goTo(page, 'Spielepool')
      await settle(page)
      await cta(page).trigger('click')

      await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(1))
      expect(patched.mock.calls[0]![0].settings).toEqual({ ...pickBan, turnSeconds: 75 })
    })

    // The Veto time (#1123, spec #1066 story 36): it changes until the Finish, from the next Veto window on, under Host pick too.
    it('lets „Veto-Zeit“ change while the Selection mode is locked, and saves it', async () => {
      const { slug, patched } = setUp({ settings: { ...defaultSettings(), vetoSeconds: 45 }, phase: 'running' })
      const page = await mountEditor(slug)
      await goTo(page, 'Auswahlmodus')

      expect(page.text()).toContain(LOCKED)
      expect(spin(page, 'Veto-Zeit').attributes('aria-valuenow')).toBe('45')
      expect(button(page, 'Veto-Zeit: mehr').attributes('aria-disabled')).toBeUndefined()
      await button(page, 'Veto-Zeit: mehr').trigger('click')
      await goTo(page, 'Spielepool')
      await settle(page)
      await cta(page).trigger('click')

      await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(1))
      expect(patched.mock.calls[0]![0].settings).toEqual({ ...defaultSettings(), vetoAllowance: 0, vetoSeconds: 60 })
    })

    it('lets the Game count change and shows no lock on that step', async () => {
      const { slug, patched } = setUp({ settings: wheel, phase: 'running' })
      const page = await mountEditor(slug)
      await goTo(page, 'Anzahl Spiele')

      expect(page.text()).not.toContain(LOCKED)
      await button(page, 'Anzahl Spiele: weniger').trigger('click')
      await goTo(page, 'Spielepool')
      await settle(page)
      await cta(page).trigger('click')

      await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(1))
      expect(patched.mock.calls[0]![0].settings).toEqual({ ...wheel, gameCount: 6 })
    })

    it('shows no lock before the first Session', async () => {
      const { slug } = setUp({ settings: wheel })
      const page = await mountEditor(slug)

      expect(page.text()).not.toContain(LOCKED)
      expect(button(page, 'Anzahl Teams: mehr').attributes('aria-disabled')).toBeUndefined()
    })
  })

  describe('the Tie hint (#279)', () => {
    const tieHint = (page: Page) => page.findAll('[role="status"]').find(element => element.text().includes('Gleichstand möglich.'))

    it('shows on the Spiele step at an even Game count, and follows a change of it', async () => {
      const { slug } = setUp({ settings: defaultSettings() })
      const page = await mountEditor(slug)
      await goTo(page, 'Anzahl Spiele')
      expect(tieHint(page)!.text()).toContain('Das Event kann unentschieden enden.')

      await button(page, 'Anzahl Spiele: weniger').trigger('click')
      expect(page.get('output').text()).toBe('9')
      expect(tieHint(page)).toBeUndefined()
    })

    it('shows on a running Event too', async () => {
      const { slug } = setUp({ settings: { ...defaultSettings(), gameCount: 8 }, phase: 'running' })
      const page = await mountEditor(slug)
      await goTo(page, 'Anzahl Spiele')

      expect(tieHint(page)).toBeDefined()
    })
  })

  // An Archived game (#726, spec #717 § B): the Host's pool lists it with the mark and keeps it in a save, but it is off the wheel, so the heading
  // and the setup hint count the games that are on it. The library below offers none (the mocked library holds unarchived games only).
  describe('an Archived game in the pool (#726)', () => {
    const third = poolGame(3, 'Dame')
    const olds = [{ ...poolGame(11, 'Alt Eins'), archived: true }, { ...poolGame(12, 'Alt Zwei'), archived: true }]
    const list = (page: Page) => page.get('ul[aria-label="Spiele im Pool"]')
    const rowOf = (page: Page, name: string) => list(page).findAll('li').find(item => item.text().includes(name))!
    // The pool's own heading, below the step's (an h2 too in the editor, under its h1 „Einstellungen“).
    const poolHeading = (page: Page) => page.findAll('h2').find(heading => heading.text().startsWith('Im Pool'))!
    const marked = (page: Page) => list(page).findAll('li').filter(item => item.text().includes('Archiviert')).map(item => item.get('b').text())
    const plural = (n: number) => `${n} ${n === 1 ? 'Spiel' : 'Spiele'}`

    it.each([0, 1, 2])('marks %i of three games in the list and in no library card', async (count) => {
      const { slug } = setUp({ settings: wheel, pool: [kart, ...olds.slice(0, count), ...(count < 2 ? [pong] : []), ...(count < 1 ? [third] : [])] })

      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')
      await settle(page)

      expect(marked(page)).toEqual(olds.slice(0, count).map(game => game.name))
      expect(list(page).findAll('li')).toHaveLength(3)
      expect(page.get('ul[aria-label="Bibliothek"]').text()).not.toContain('Archiviert')
    })

    it.each([0, 1, 2])('counts the games that are not Archived in the heading and the setup hint, with %i Archived of 3', async (count) => {
      const { slug } = setUp({ settings: wheel, pool: [kart, ...olds.slice(0, count), ...(count < 2 ? [pong] : []), ...(count < 1 ? [third] : [])] })
      const have = 3 - count
      const numbers = poolHint(wheel, have)!

      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')
      await settle(page)

      expect(poolHeading(page).text()).toBe(`Im Pool: ${plural(have)}`)
      expect(page.text()).toContain(`brauchst du ${numbers.needed} Spiele, im Pool ${have === 1 ? 'ist' : 'sind'} ${have}.`)
    })

    it('lists a pool of only Archived games, counts none of them and no more shows the empty text', async () => {
      const { slug } = setUp({ settings: wheel, pool: olds })
      const numbers = poolHint(wheel, 0)!

      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')
      await settle(page)

      expect(marked(page)).toEqual(['Alt Eins', 'Alt Zwei'])
      expect(poolHeading(page).text()).toBe('Im Pool: 0 Spiele')
      expect(page.text()).toContain(`brauchst du ${numbers.needed} Spiele, im Pool sind 0.`)
      expect(page.text()).not.toContain('Noch leer.')
    })

    it('keeps the Archived game in the pool it saves when another game is taken out, and when nothing is touched', async () => {
      const { slug, patched } = setUp({ settings: wheel, pool: [kart, olds[0]!] })
      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')
      await settle(page)
      await cta(page).trigger('click')
      await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(1))
      expect(patched.mock.calls[0]![0].pool).toEqual([kart.id, olds[0]!.id])

      const { slug: again, patched: patchedAgain } = setUp({ settings: wheel, pool: [kart, olds[0]!] })
      const next = await mountEditor(again)
      await goTo(next, 'Spielepool')
      await settle(next)
      await button(next, 'Mario Kart aus dem Pool nehmen').trigger('click')
      await cta(next).trigger('click')

      await vi.waitFor(() => expect(patchedAgain).toHaveBeenCalledTimes(1))
      expect(patchedAgain.mock.calls[0]![0].pool).toEqual([olds[0]!.id])
    })

    it('lets the Host take an Archived game out with its ✕', async () => {
      const { slug, patched } = setUp({ settings: wheel, pool: [kart, olds[0]!] })
      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')
      await settle(page)

      await button(page, 'Alt Eins aus dem Pool nehmen').trigger('click')
      expect(rowOf(page, 'Alt Eins')).toBeUndefined()
      await cta(page).trigger('click')

      await vi.waitFor(() => expect(patched).toHaveBeenCalledTimes(1))
      expect(patched.mock.calls[0]![0].pool).toEqual([kart.id])
    })
  })

  describe('the pool warning of a running Event (#234)', () => {
    const live = (poolWarning: SetGameView['poolWarning']): SetGameView => ({ rejection: null, spinRejection: null, respin: false, left: [], banned: [], poolWarning })

    it('shows the live warning under the Game pool instead of the setup hint', async () => {
      const { slug } = setUp({ settings: wheel, phase: 'running', setGame: live({ needed: 14, have: 4 }) })
      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')

      expect(page.text()).toContain('Wird knapp.')
      expect(page.text()).toContain('Im schlimmsten Fall brauchst du noch 14 Spiele, übrig sind 4.')
      expect(page.text()).not.toContain('im Pool sind 0.')
    })

    it('shows nothing under the Game pool while the games left cover the worst case, where the setup hint would warn', async () => {
      const { slug } = setUp({ settings: wheel, phase: 'running', setGame: live(null) })
      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')

      expect(page.text()).not.toContain('Wird knapp.')
      expect(page.text()).not.toContain('im Pool sind 0.')
    })

    it('keeps the Bonus Veto note under the Glücksrad next to the live warning', async () => {
      const { slug } = setUp({ settings: wheel, phase: 'running', setGame: live({ needed: 14, have: 4 }) })
      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')

      expect(page.text()).toContain('Plane ein paar Spiele mehr ein, falls du zwischendurch Bonus-Vetos vergibst.')
      expect(page.text()).toContain('Im schlimmsten Fall brauchst du noch 14 Spiele, übrig sind 4.')
    })

    it('keeps the setup hint before the first Session', async () => {
      const { slug } = setUp({ settings: wheel, phase: 'poll', setGame: live(null) })
      const page = await mountEditor(slug)
      await goTo(page, 'Spielepool')

      expect(page.text()).toContain('Wird knapp.')
      expect(page.text()).toContain('im Pool sind 0.')
    })
  })
})

// A draw's lock on the settings page lifts at its stop, not at the next poll (#261, spec N5): the page reads again when the instant passes.
describe('the settings editor during a draw', () => {
  const DRAWING = 'Gesperrt, solange ein Spiel gezogen wird'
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

  it('lifts the lock on „Pseudo-Games“ and the Veto allowance at the stop, without waiting for the poll', async () => {
    const { slug, set } = serveDraw({ stopAt: Date.now() + 1000 })
    const page = await mountEditor(slug)
    await goTo(page, 'Auswahlmodus')
    expect(page.text()).toContain(DRAWING)

    set(false)
    // The read before the stop still says so: only the page's read at the stop (+ INSTANT_MARGIN_MS) can lift it.
    expect(page.text()).toContain(DRAWING)
    await vi.waitFor(() => expect(page.text()).not.toContain(DRAWING), { timeout: 4000 })
  })

  // The Veto time is not locked while a game is drawn (#1123): a running window keeps its own, so a change only reaches the next one.
  it('leaves „Veto-Zeit“ open while a game is drawn', async () => {
    const { slug } = serveDraw({ stopAt: Date.now() + 60_000 })
    const page = await mountEditor(slug)
    await goTo(page, 'Auswahlmodus')

    expect(page.text()).toContain(DRAWING)
    expect(button(page, 'Veto-Zeit: mehr').attributes('aria-disabled')).toBeUndefined()
    expect(button(page, 'Veto-Zeit: weniger').attributes('aria-disabled')).toBeUndefined()
  })

  // Loser's Advantage is locked while a game is drawn (#666 LOCKED_WHILE_DRAWN, #1063), with the same reason as „Pseudo-Games“.
  it('locks „Loser’s Advantage“ with the reason while a game is drawn', async () => {
    const { slug } = serveDraw({ stopAt: Date.now() + 60_000 })
    const page = await mountEditor(slug)
    await goTo(page, 'Auswahlmodus')

    const advantage = page.findAll('[role="switch"]').find(sw => sw.get('b').text() === 'Loser’s Advantage')!
    expect(advantage.attributes('aria-disabled')).toBe('true')
    expect(advantage.text()).toContain(DRAWING)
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
