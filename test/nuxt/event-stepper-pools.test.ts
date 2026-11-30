import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RichNotesEditor from '~/components/notes/RichNotesEditor.vue'
import StepPool from '~/components/setup/StepPool.vue'
import CreatePage from '~/pages/neu.vue'
import EditorPage from '~/pages/e/[slug]/einstellungen.vue'
import { newDraft } from '~/utils/setup/event-draft'
import type { GameView } from '~~/shared/game'
import { notesFromLines, type NotesDoc } from '~~/shared/notes-doc'
import { defaultSettings } from '~~/shared/settings'
import { kitty, signInAs } from './auth'
import { serve, view } from './event-page'
import { FORMATTED_HREF, FORMATTED_NOTES, readFormatted } from './helpers/formatted-notes'
import { editorOf } from './helpers/notes-editor'

// Step 6 of the stepper, the Game pool (#146, #173; the Tiebreaker pool is gone, #279): the game browser over the library,
// the hint under the Game pool, „Neues Spiel“ in a sheet, and what is sent. The other steps have their own
// cases in event-stepper.test.ts, event-stepper-mode.test.ts and create-event.test.ts.

const host = { ...kitty, canHost: true }
const created = { slug: 'freitags-zocken-k7q2', inviteUrl: 'http://localhost/e/freitags-zocken-k7q2-AbCdEfGhIjKl' }

function game(n: number, name: string, overrides: Partial<GameView> = {}): GameView {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    name,
    imageUrl: null,
    youtubeId: null,
    clipStart: 0,
    clipLength: 30,
    // The step presets the browser to the default Event, Teams and 6 players (#690): a game with no count would be hidden.
    playersMin: 2,
    playersMax: 8,
    suitabilities: ['teams'],
    updatedAt: '2026-01-15T10:00:00.000Z',
    notes: null,
    tags: [],
    archived: false,
    price: null,
    storeUrl: null,
    ...overrides,
  }
}

const kart = game(1, 'Mario Kart')
const pong = game(2, 'Pong')
const chess = game(3, 'Schach')
const fresh = game(99, 'Frisch Angelegt')

// One endpoint per path and method for the file; each test sets the library and what the game form gets back.
let library: GameView[] = []
let libraryEventCounts: Record<string, number> = {}
let libraryLastPlayed: Record<string, string> = {}
const postedGame = vi.fn()
registerEndpoint('/api/games', {
  method: 'GET',
  handler: () => ({ games: library, tagsInUse: [{ key: 'retro', label: 'Retro' }], eventCounts: libraryEventCounts, lastPlayed: libraryLastPlayed }),
})
// The game form's suggestions come from the Tags in use (#365), the same Tag the list answers.
registerEndpoint('/api/games/tags', { method: 'GET', handler: () => [{ key: 'retro', label: 'Retro' }] })
registerEndpoint('/api/games', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    postedGame(body)
    // The server answers the game with the notes it stored (#223).
    const stored = { ...fresh, notes: body.notes || null }
    library = [...library, stored]
    return stored
  },
})

type Page = VueWrapper

const mounted: Page[] = []
afterEach(() => {
  mounted.splice(0).forEach(page => page.unmount())
})

async function mountCreate(): Promise<Page> {
  signInAs(host)
  const page = await mountSuspended(CreatePage, { route: '/neu', attachTo: document.body })
  mounted.push(page)
  return page
}

const cta = (page: Page) => page.get('button[type="submit"]')
const radios = (page: Page) => page.findAll('[role="radio"]')
const stepItems = (page: Page) => page.get('nav[aria-label="Schritte"]').findAll('li')
const picker = (page: Page) => page.get('ul[aria-label="Bibliothek"]')
const inPool = (page: Page) => page.find('ul[aria-label^="Spiele im"]')
const toggle = (page: Page, label: string) => picker(page).get(`button[aria-label="${label}"]`)
/** The card buttons of the picker that say a game is in the pool: the red ✕ (#173). */
const pressed = (page: Page) => picker(page).findAll('button[aria-label$="aus dem Pool nehmen"]').map(button => button.attributes('aria-label'))
/** The card button, or a wrapper that does not exist. */
const maybeToggle = (page: Page, label: string) => picker(page).find(`button[aria-label="${label}"]`)
const searchInput = (page: Page) => page.get('input[type="search"]')

async function next(page: Page, times = 1) {
  for (let i = 0; i < times; i++) await cta(page).trigger('click')
}

async function settle(page: Page) {
  await vi.waitFor(() => expect(page.find('[aria-busy="true"]').exists()).toBe(false))
  await vi.waitFor(() => expect(page.find('ul[aria-label="Bibliothek"]').exists() || page.text().includes('Die Bibliothek ist leer.')).toBe(true))
}

/** Names the Session and stands on the Game pool step (step 6 of 7). */
async function toPoolStep(page: Page) {
  await page.get('input[type="text"]').setValue('Freitags-Zocken')
  await next(page, 5)
  await settle(page)
}

async function toLastStep(page: Page) {
  await next(page)
  await page.get('[role="group"]').findAll('input')[0]!.setValue('30.10.2090')
  await page.get('[role="group"]').findAll('input')[1]!.setValue('2030')
}

// What the create request gets: the Event, or the refusal of an unknown game.
const savedEvent = vi.fn()
let refuseUnknownGame = false
registerEndpoint('/api/e', {
  method: 'POST',
  handler: async (event) => {
    savedEvent(await readBody(event))
    if (refuseUnknownGame) throw createError({ statusCode: 400, statusMessage: 'unknown_game' })
    return created
  },
})

/** The hint under the Game pool, or undefined. */
function hint(page: Page) {
  return page.findAll('[role="status"]').find(element => element.text().includes('Wird knapp.'))
}

describe('the pool steps', () => {
  beforeEach(async () => {
    useState('toasts').value = []
    library = [kart, pong, chess]
    postedGame.mockClear()
    savedEvent.mockClear()
    refuseUnknownGame = false
    await clearNuxtData('games')
    useState('game-library').value = null
  })

  it('are steps 6 and 7 of 8, between the Selection mode and the Sessions', async () => {
    const page = await mountCreate()
    await toPoolStep(page)

    expect(page.get('h1').text()).toContain('Schritt 6 von 7')
    expect(page.get('h1').text()).toContain('Welche Spiele?')
    expect(stepItems(page).map(item => item.text())).toEqual([
      '✓ Name', '✓ Format', '✓ Anzahl Spiele', '✓ Punkte', '✓ Auswahlmodus', '6 Spielepool', '7 Termin',
    ])
    await next(page)

    expect(page.get('h1').text()).toContain('Schritt 7 von 7')
    expect(page.get('h1').text()).toContain('Wann ist es soweit?')
  })

  describe('the Game pool', () => {
    it('lists the library as cards, none of them in the pool, and says the pool is empty', async () => {
      const page = await mountCreate()
      await toPoolStep(page)

      expect(picker(page).findAll('li').map(card => card.get('b').text())).toEqual(['Mario Kart', 'Pong', 'Schach'])
      expect(pressed(page)).toEqual([])
      expect(page.text()).toContain('Im Pool: 0 Spiele')
      expect(page.text()).toContain('Noch leer. Du kannst auch ohne Spiele weitermachen.')
      expect(inPool(page).exists()).toBe(false)
    })

    it('puts a game in the pool with its button and takes it out again', async () => {
      const page = await mountCreate()
      await toPoolStep(page)

      await toggle(page, 'Pong in den Pool').trigger('click')

      expect(pressed(page)).toEqual(['Pong aus dem Pool nehmen'])
      expect(maybeToggle(page, 'Mario Kart in den Pool').exists()).toBe(true)
      expect(page.text()).toContain('Im Pool: 1 Spiel')
      expect(page.text()).not.toContain('Noch leer.')
      expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Pong'])

      await toggle(page, 'Pong aus dem Pool nehmen').trigger('click')

      expect(pressed(page)).toEqual([])
      expect(page.text()).toContain('Im Pool: 0 Spiele')
      expect(inPool(page).exists()).toBe(false)
    })

    it('shows the Price line on the picker row of a library game with a Price (#337)', async () => {
      library = [game(1, 'Mario Kart', { price: { cents: 1999, source: 'steam', checkedAt: '2026-11-03T10:00:00.000Z' } }), pong, chess]
      const page = await mountCreate()
      await toPoolStep(page)

      const row = picker(page).findAll('li').find(card => card.get('b').text() === 'Mario Kart')!
      expect(row.text()).toContain('19,99 € bei Steam · Stand 3. Nov.')
      expect(picker(page).findAll('li').find(card => card.get('b').text() === 'Pong')!.text()).not.toContain('· Stand')
    })

    it('lists the games of the pool in the order they were added, each with a button to take it out', async () => {
      const page = await mountCreate()
      await toPoolStep(page)
      await toggle(page, 'Schach in den Pool').trigger('click')
      await toggle(page, 'Mario Kart in den Pool').trigger('click')

      const rows = inPool(page)!.findAll('li')
      expect(rows.map(row => row.get('b').text())).toEqual(['Schach', 'Mario Kart'])
      expect(page.text()).toContain('Im Pool: 2 Spiele')

      await rows[0]!.get('button[aria-label="Schach aus dem Pool nehmen"]').trigger('click')

      expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Mario Kart'])
      expect(pressed(page)).toEqual(['Mario Kart aus dem Pool nehmen'])
    })

    it('searches the library by name, ignoring case', async () => {
      const page = await mountCreate()
      await toPoolStep(page)

      const input = searchInput(page)

      await input.setValue('MARIO')
      expect(picker(page).findAll('li').map(card => card.get('b').text())).toEqual(['Mario Kart'])

      await input.setValue('ch')
      expect(picker(page).findAll('li').map(card => card.get('b').text())).toEqual(['Schach'])

      await input.setValue('zzz')
      expect(page.find('ul[aria-label="Bibliothek"]').exists()).toBe(false)
      expect(page.text()).toContain('„zzz“ kennen wir noch nicht.')

      await input.setValue('')
      expect(picker(page).findAll('li')).toHaveLength(3)
    })

    it('keeps a game in the pool while the search hides its card', async () => {
      const page = await mountCreate()
      await toPoolStep(page)
      await toggle(page, 'Pong in den Pool').trigger('click')

      await searchInput(page).setValue('mario')

      expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Pong'])
    })

    it('says so when the library is empty, and still offers „Neues Spiel“', async () => {
      library = []
      const page = await mountCreate()
      await toPoolStep(page)

      expect(page.text()).toContain('Die Bibliothek ist leer.')
      expect(page.findAll('button').some(button => button.text().includes('Neues Spiel'))).toBe(true)
    })

    describe('the hint', () => {
      const seventeen = Array.from({ length: 17 }, (_, index) => game(100 + index, `Spiel ${String(index + 1).padStart(2, '0')}`, { playersMax: 24 }))

      async function chooseLuckyWheel(page: Page) {
        await page.get('input[type="text"]').setValue('Freitags-Zocken')
        await next(page, 4)
        await radios(page)[1]!.trigger('click')
        await next(page)
        await settle(page)
      }

      it('shows the numbers of the worst case with the Glücksrad, and goes away at the recommended size', async () => {
        library = seventeen
        const page = await mountCreate()
        await chooseLuckyWheel(page)

        // 10 Games, plus 3 vetoes for each of the 2 Parties, plus the possible last game of a Tie (10 is even): 17 games to be safe.
        expect(hint(page)!.text()).toBe('Wird knapp. 10 Spiele plus bis zu 6 Vetos plus 1 Spiel für einen möglichen Gleichstand: Im schlimmsten Fall brauchst du 17 Spiele, im Pool sind 0.')

        for (let n = 1; n <= 12; n++) await toggle(page, `Spiel ${String(n).padStart(2, '0')} in den Pool`).trigger('click')
        expect(hint(page)!.text()).toBe('Wird knapp. 10 Spiele plus bis zu 6 Vetos plus 1 Spiel für einen möglichen Gleichstand: Im schlimmsten Fall brauchst du 17 Spiele, im Pool sind 12.')

        for (let n = 13; n <= 16; n++) await toggle(page, `Spiel ${n} in den Pool`).trigger('click')
        expect(hint(page)!.text()).toContain('im Pool sind 16.')

        await toggle(page, 'Spiel 17 in den Pool').trigger('click')
        expect(hint(page)).toBeUndefined()

        await toggle(page, 'Spiel 17 aus dem Pool nehmen').trigger('click')
        expect(hint(page)!.text()).toContain('im Pool sind 16.')
      })

      // Loser's Advantage (#1063, spec #1060 story 4): one ban per game after the first, so the Game count less one.
      describe('with Loser’s Advantage', () => {
        async function chooseAdvantage(page: Page, gameCount = 10, vetoesLess = 0) {
          await page.get('input[type="text"]').setValue('Freitags-Zocken')
          await next(page, 2)
          for (let n = 10; n > gameCount; n--) await page.get('button[aria-label="Anzahl Spiele: weniger"]').trigger('click')
          await next(page, 2)
          await radios(page)[1]!.trigger('click')
          await page.findAll('[role="switch"]').find(sw => sw.get('b').text() === 'Loser’s Advantage')!.trigger('click')
          for (let n = 0; n < vetoesLess; n++) await page.get('button[aria-label="Vetos pro Partei: weniger"]').trigger('click')
          await next(page)
          await settle(page)
        }

        it('counts one ban per game after the first', async () => {
          library = seventeen
          const page = await mountCreate()
          await chooseAdvantage(page)

          // 10 Games, 6 vetoes, 9 bans and the possible last game of a Tie: 26.
          expect(hint(page)!.text()).toBe('Wird knapp. 10 Spiele plus bis zu 6 Vetos und 9 Bans plus 1 Spiel für einen möglichen Gleichstand: Im schlimmsten Fall brauchst du 26 Spiele, im Pool sind 0.')
          await toggle(page, 'Spiel 01 in den Pool').trigger('click')
          expect(hint(page)!.text()).toContain('im Pool ist 1.')
        })

        it('leaves the Vetoes out when there are none', async () => {
          library = seventeen
          const page = await mountCreate()
          await chooseAdvantage(page, 3, 3)

          // 3 Games at an odd count with 2 teams (no last game), no vetoes, 2 bans: 5.
          expect(hint(page)!.text()).toBe('Wird knapp. 3 Spiele plus bis zu 2 Bans: Im schlimmsten Fall brauchst du 5 Spiele, im Pool sind 0.')
        })

        it('says „1 Ban“ with two games', async () => {
          library = seventeen
          const page = await mountCreate()
          await chooseAdvantage(page, 2)

          expect(hint(page)!.text()).toBe('Wird knapp. 2 Spiele plus bis zu 6 Vetos und 1 Ban plus 1 Spiel für einen möglichen Gleichstand: Im schlimmsten Fall brauchst du 10 Spiele, im Pool sind 0.')
        })

        it('has no bans with one game', async () => {
          library = seventeen
          const page = await mountCreate()
          await chooseAdvantage(page, 1)

          expect(hint(page)!.text()).toBe('Wird knapp. 1 Spiel plus bis zu 6 Vetos: Im schlimmsten Fall brauchst du 7 Spiele, im Pool sind 0.')
        })
      })

      it('counts the Vetoes under Host-Wahl once the Host gives some (#1049)', async () => {
        library = seventeen
        const page = await mountCreate()
        await page.get('input[type="text"]').setValue('Freitags-Zocken')
        await next(page, 4)
        await page.get('button[aria-label="Vetos pro Partei: mehr"]').trigger('click')
        await page.get('button[aria-label="Vetos pro Partei: mehr"]').trigger('click')
        await next(page)
        await settle(page)

        // 10 Games, plus 2 vetoes for each of the 2 Parties, plus the possible last game of a Tie: 15 games to be safe.
        expect(hint(page)!.text()).toBe('Wird knapp. 10 Spiele plus bis zu 4 Vetos plus 1 Spiel für einen möglichen Gleichstand: Im schlimmsten Fall brauchst du 15 Spiele, im Pool sind 0.')
      })

      it('asks only for the Game count with Host-Wahl', async () => {
        library = seventeen
        const page = await mountCreate()
        await toPoolStep(page)

        expect(hint(page)!.text()).toBe('Wird knapp. Für 10 Spiele plus 1 Spiel für einen möglichen Gleichstand brauchst du 11 Spiele im Pool, im Pool sind 0.')

        for (let n = 1; n <= 9; n++) await toggle(page, `Spiel ${String(n).padStart(2, '0')} in den Pool`).trigger('click')
        expect(hint(page)!.text()).toContain('im Pool sind 9.')

        await toggle(page, 'Spiel 10 in den Pool').trigger('click')
        expect(hint(page)!.text()).toContain('im Pool sind 10.')

        await toggle(page, 'Spiel 11 in den Pool').trigger('click')
        expect(hint(page)).toBeUndefined()
      })

      /** Names the Session, sets the Game count and walks on to the Selection mode step. */
      async function toModeStepWith(page: Page, gameCount: number) {
        await page.get('input[type="text"]').setValue('Freitags-Zocken')
        await next(page, 2)
        for (let n = 10; n > gameCount; n--) await page.get('button[aria-label="Anzahl Spiele: weniger"]').trigger('click')
        await next(page, 2)
      }

      it('reads right for one Game and one game in the pool with Host-Wahl', async () => {
        library = seventeen
        const page = await mountCreate()
        await toModeStepWith(page, 1)
        await next(page, 1)
        await settle(page)

        expect(hint(page)!.text()).toBe('Wird knapp. Für 1 Spiel brauchst du 1 Spiel im Pool, im Pool sind 0.')
      })

      it('says „ist 1“ for a single game in the pool', async () => {
        library = seventeen
        const page = await mountCreate()
        await toModeStepWith(page, 2)
        await next(page, 1)
        await settle(page)
        await toggle(page, 'Spiel 01 in den Pool').trigger('click')

        expect(hint(page)!.text()).toBe('Wird knapp. Für 2 Spiele plus 1 Spiel für einen möglichen Gleichstand brauchst du 3 Spiele im Pool, im Pool ist 1.')
      })

      it('reads right for one Game with the Glücksrad', async () => {
        library = seventeen
        const page = await mountCreate()
        await toModeStepWith(page, 1)
        await radios(page)[1]!.trigger('click')
        await next(page)
        await settle(page)

        expect(hint(page)!.text()).toBe('Wird knapp. 1 Spiel plus bis zu 6 Vetos: Im schlimmsten Fall brauchst du 7 Spiele, im Pool sind 0.')

        await toggle(page, 'Spiel 01 in den Pool').trigger('click')
        expect(hint(page)!.text()).toContain('im Pool ist 1.')
      })

      it('keeps the old copy at an odd Game count with 2 teams, with no possible last game (#279)', async () => {
        library = seventeen
        const page = await mountCreate()
        await toModeStepWith(page, 9)
        await next(page, 1)
        await settle(page)

        expect(hint(page)!.text()).toBe('Wird knapp. Für 9 Spiele brauchst du 9 Spiele im Pool, im Pool sind 0.')
      })

      it('adds the possible last game at 1 game with 3 teams, in the singular (#279)', async () => {
        library = seventeen
        const page = await mountCreate()
        await page.get('input[type="text"]').setValue('Freitags-Zocken')
        await next(page, 1)
        await page.get('button[aria-label="Anzahl Teams: mehr"]').trigger('click')
        await next(page, 1)
        for (let n = 10; n > 1; n--) await page.get('button[aria-label="Anzahl Spiele: weniger"]').trigger('click')
        await next(page, 3)
        await settle(page)

        expect(hint(page)!.text()).toBe('Wird knapp. Für 1 Spiel plus 1 Spiel für einen möglichen Gleichstand brauchst du 2 Spiele im Pool, im Pool sind 0.')
      })

      // Pick & Ban (#1071, spec #1066 story 5; 25-pick-und-ban § PoolStep): a warning of its own while the pool is smaller than the Game count, with no
      // Vetoes and no possible last game in it, and it never blocks.
      describe('with Pick & Ban', () => {
        const warning = (page: Page) => page.findAll('[role="status"]').find(element => element.text().includes('Pick & Ban kann dann nicht jeden Platz füllen'))
        /** The big number and the words beside it. */
        const count = (page: Page) => warning(page)!.get('[data-pool-count]').findAll('b, span').map(element => element.text())

        async function choosePickBan(page: Page) {
          await page.get('input[type="text"]').setValue('Freitags-Zocken')
          await next(page, 2)
          for (let n = 10; n > 3; n--) await page.get('button[aria-label="Anzahl Spiele: weniger"]').trigger('click')
          await next(page, 2)
          await radios(page)[2]!.trigger('click')
          await next(page)
          await settle(page)
        }

        it('warns while the pool is smaller than the Game count, with the numbers, and goes away at the Game count', async () => {
          library = [kart, pong, chess]
          const page = await mountCreate()
          await choosePickBan(page)

          expect(hint(page)).toBeUndefined()
          expect(count(page)).toEqual(['0', 'Spiele im Pool, die Session hat 3'])
          expect(warning(page)!.text()).toContain('Im Pool sind weniger Spiele, als die Session hat. Pick & Ban kann dann nicht jeden Platz füllen; fehlende Spiele setzt du während der Session direkt. Du kannst trotzdem weiter.')

          await toggle(page, 'Mario Kart in den Pool').trigger('click')
          expect(count(page)).toEqual(['1', 'Spiel im Pool, die Session hat 3'])
          await toggle(page, 'Pong in den Pool').trigger('click')
          expect(count(page)).toEqual(['2', 'Spiele im Pool, die Session hat 3'])

          await toggle(page, 'Schach in den Pool').trigger('click')
          expect(warning(page)).toBeUndefined()
          expect(hint(page)).toBeUndefined()
        })

        it('never blocks Weiter', async () => {
          library = [kart]
          const page = await mountCreate()
          await choosePickBan(page)

          expect(warning(page)).toBeDefined()
          expect(cta(page).attributes('aria-disabled')).toBeUndefined()
          await next(page)

          expect(page.get('h1').text()).toContain('Schritt 7 von 7')
        })
      })

      it('is a status, not an error, and never blocks Weiter', async () => {
        const page = await mountCreate()
        await toPoolStep(page)

        expect(hint(page)!.attributes('role')).toBe('status')
        expect(page.find('[role="alert"]').exists()).toBe(false)
        expect(cta(page).attributes('aria-disabled')).toBeUndefined()

        await next(page)

        expect(page.get('h1').text()).toContain('Schritt 7 von 7')
      })
    })
  })

  describe('the Bonus Veto note (#279)', () => {
    const note = (page: Page) => page.findAll('[role="status"]').find(element => element.text().includes('Plane ein paar Spiele mehr ein'))

    async function chooseLuckyWheel(page: Page) {
      await page.get('input[type="text"]').setValue('Freitags-Zocken')
      await next(page, 4)
      await radios(page)[1]!.trigger('click')
      await next(page)
      await settle(page)
    }

    it('shows under the Glücksrad, between the pool and the search, also with an empty pool', async () => {
      const page = await mountCreate()
      await chooseLuckyWheel(page)

      expect(note(page)!.text()).toBe('Plane ein paar Spiele mehr ein, falls du zwischendurch Bonus-Vetos vergibst.')
      const html = page.html()
      expect(html.indexOf('Noch leer.')).toBeLessThan(html.indexOf('Plane ein paar Spiele'))
      expect(html.indexOf('Plane ein paar Spiele')).toBeLessThan(html.indexOf('type="search"'))
    })

    it('stays with games in the pool', async () => {
      const page = await mountCreate()
      await chooseLuckyWheel(page)
      await toggle(page, 'Pong in den Pool').trigger('click')

      expect(note(page)).toBeDefined()
    })

    it('is not shown under Host-Wahl without Vetoes', async () => {
      const page = await mountCreate()
      await toPoolStep(page)

      expect(note(page)).toBeUndefined()
      expect(page.text()).not.toContain('Bonus-Vetos')
    })

    it('shows under Host-Wahl with Vetoes (#1049)', async () => {
      const page = await mountCreate()
      await page.get('input[type="text"]').setValue('Freitags-Zocken')
      await next(page, 4)
      await page.get('button[aria-label="Vetos pro Partei: mehr"]').trigger('click')
      await next(page)
      await settle(page)

      expect(note(page)!.text()).toBe('Plane ein paar Spiele mehr ein, falls du zwischendurch Bonus-Vetos vergibst.')
    })

    // Under a Handicap a Party has its own number (#1050): the note reads every Party's, never the common number alone.
    async function mountHostPick(handicap: number[]): Promise<Page> {
      signInAs(host)
      const draft = { ...newDraft(), hostPickVetoAllowance: 0, settings: { ...newDraft().settings, selectionMode: 'admin_pick' as const, teamCount: 2, handicap } }
      const page = await mountSuspended(StepPool, { props: { modelValue: draft } })
      mounted.push(page)
      await settle(page)
      return page
    }

    it('shows under Host-Wahl with a Handicap where one Party has Vetoes and the common number is 0', async () => {
      const page = await mountHostPick([0, 3])

      expect(note(page)!.text()).toBe('Plane ein paar Spiele mehr ein, falls du zwischendurch Bonus-Vetos vergibst.')
    })

    it('is not shown under Host-Wahl with a Handicap where no Party has Vetoes', async () => {
      const page = await mountHostPick([0, 0])

      expect(note(page)).toBeUndefined()
    })
  })

  describe('Neues Spiel', () => {
    const newGameButton = (page: Page) => page.findAll('button').find(button => button.text().includes('Neues Spiel'))!
    const dialog = () => document.body.querySelector('[role="dialog"]')

    async function createInSheet(page: Page, notes?: NotesDoc) {
      await newGameButton(page).trigger('click')
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      const label = [...dialog()!.querySelectorAll('label')].find(element => element.textContent === 'Titel')!
      const input = dialog()!.querySelector<HTMLInputElement>(`[id="${label.getAttribute('for')}"]`)!
      input.value = 'Frisch Angelegt'
      input.dispatchEvent(new Event('input'))
      if (notes !== undefined) {
        // The editor is a lazy chunk (#454): it mounts after the sheet is open.
        await vi.waitFor(() => expect(dialog()!.querySelector('[role="textbox"]')).not.toBeNull())
        editorOf(page.findComponent(RichNotesEditor)).commands.setContent(notes as never, { emitUpdate: true })
      }
      dialog()!.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    }

    it('opens the game form in a sheet', async () => {
      const page = await mountCreate()
      await toPoolStep(page)

      await newGameButton(page).trigger('click')

      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      expect(dialog()!.querySelector('h2')!.textContent).toBe('Neues Spiel')
      expect(dialog()!.querySelector('form')).not.toBeNull()
      // The sheet's form is not asked for „Speichern und noch eins“ (the stepper puts one game in the pool).
      expect([...dialog()!.querySelectorAll('button')].some(button => button.textContent?.trim() === 'Speichern und noch eins')).toBe(false)
    })

    it('has Start, Ende and Länge in the sheet, and Ende gives Länge (#508)', async () => {
      const page = await mountCreate()
      await toPoolStep(page)

      await newGameButton(page).trigger('click')

      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      const input = (label: string) => {
        const element = [...dialog()!.querySelectorAll('label')].find(el => el.textContent === label)
        expect(element, `no field "${label}"`).toBeDefined()
        return dialog()!.querySelector<HTMLInputElement>(`[id="${element!.getAttribute('for')}"]`)!
      }
      expect(input('Start')).not.toBeNull()
      expect(input('Länge')).not.toBeNull()
      expect(input('Ende').value).toBe('0:30')
      input('Ende').value = '2:00'
      input('Ende').dispatchEvent(new Event('input'))
      await vi.waitFor(() => expect(input('Länge').value).toBe('120'))
    })

    it('shows no Free-to-play hint line in the sheet (#804)', async () => {
      const page = await mountCreate()
      await toPoolStep(page)

      await newGameButton(page).trigger('click')

      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      expect(dialog()!.textContent).not.toContain('Ohne Preis bekommt das Spiel')
    })

    it('puts the new game in the pool, closes the sheet and keeps what the Host typed in the other steps', async () => {
      const page = await mountCreate()
      await toPoolStep(page)

      await createInSheet(page)

      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(postedGame).toHaveBeenCalledWith(expect.objectContaining({ name: 'Frisch Angelegt' }))
      expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Frisch Angelegt'])
      expect(page.text()).toContain('Im Pool: 1 Spiel')
      await vi.waitFor(() => expect(maybeToggle(page, 'Frisch Angelegt aus dem Pool nehmen').exists()).toBe(true))

      await stepItems(page)[0]!.get('button').trigger('click')
      expect((page.get('input[type="text"]').element as HTMLInputElement).value).toBe('Freitags-Zocken')
    })

    it('Strg + Enter in the sheet\'s name saves the game and closes the sheet (#465)', async () => {
      const page = await mountCreate()
      await toPoolStep(page)
      await newGameButton(page).trigger('click')
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      const label = [...dialog()!.querySelectorAll('label')].find(element => element.textContent === 'Titel')!
      const input = dialog()!.querySelector<HTMLInputElement>(`[id="${label.getAttribute('for')}"]`)!
      input.value = 'Frisch Angelegt'
      input.dispatchEvent(new Event('input'))

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))

      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(postedGame).toHaveBeenCalledWith(expect.objectContaining({ name: 'Frisch Angelegt' }))
      expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Frisch Angelegt'])
    })

    // Guard (#573): the form stays locked after a success, so the next sheet must mount a new one, not reuse the locked one.
    it('opens a new form after the sheet was used: the name is empty and the button usable', async () => {
      const page = await mountCreate()
      await toPoolStep(page)
      await createInSheet(page)
      await vi.waitFor(() => expect(dialog()).toBeNull())

      await newGameButton(page).trigger('click')

      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      const label = [...dialog()!.querySelectorAll('label')].find(element => element.textContent === 'Titel')!
      const input = dialog()!.querySelector<HTMLInputElement>(`[id="${label.getAttribute('for')}"]`)!
      expect(input.value).toBe('')
      input.value = 'Noch eins'
      input.dispatchEvent(new Event('input'))
      const submit = dialog()!.querySelector('button[type="submit"]')!
      await vi.waitFor(() => expect(submit.getAttribute('aria-disabled')).not.toBe('true'))
      expect(submit.textContent).not.toContain('Speichert')
    })

    it('offers a Tag in use in the sheet\'s form (#335, #365)', async () => {
      const page = await mountCreate()
      await toPoolStep(page)
      await newGameButton(page).trigger('click')
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      const label = [...dialog()!.querySelectorAll('label')].find(element => element.textContent === 'Tags')!
      const input = dialog()!.querySelector<HTMLInputElement>(`[id="${label.getAttribute('for')}"]`)!

      input.value = 'ret'
      input.dispatchEvent(new Event('input'))

      await vi.waitFor(() => expect([...dialog()!.querySelectorAll('[role="listbox"] [role="option"]')].map(option => option.textContent?.trim())).toEqual(['Retro']))
    })

    it('posts the notes written in the sheet and puts the game in the pool (#223, #454)', async () => {
      const page = await mountCreate()
      await toPoolStep(page)

      await createInSheet(page, FORMATTED_NOTES)

      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(postedGame).toHaveBeenCalledWith(expect.objectContaining({ name: 'Frisch Angelegt', notes: FORMATTED_NOTES }))
      expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Frisch Angelegt'])
    })

    it('closes only the link control on Esc: the sheet and the form in it stay open (#454)', async () => {
      const page = await mountCreate()
      await toPoolStep(page)
      await newGameButton(page).trigger('click')
      await vi.waitFor(() => expect(dialog()!.querySelector('[role="textbox"]')).not.toBeNull())

      dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Link"]')!.click()
      await vi.waitFor(() => expect(dialog()!.querySelector('[aria-label="Link"] input[type="url"]')).not.toBeNull())
      dialog()!.querySelector('[aria-label="Link"] input[type="url"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))

      await vi.waitFor(() => expect(dialog()!.querySelector('[aria-label="Link"] input[type="url"]')).toBeNull())
      expect(dialog()).not.toBeNull()
      expect(dialog()!.querySelector('form')).not.toBeNull()
    })
  })

  // An Archived game (#726) is never offered here, so a new Event's pool holds none: its rows carry no mark and the count is the rows.
  describe('the duplicate hint in the sheet (#860)', () => {
    const newGameButton = (page: Page) => page.findAll('button').find(button => button.text().includes('Neues Spiel'))!
    const dialog = () => document.body.querySelector('[role="dialog"]')
    const takeButton = () => [...dialog()!.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Das nehmen')
    const hintIn = () => [...dialog()!.querySelectorAll('[role="status"]')].find(element => element.textContent!.includes('vielleicht schon'))

    /** Opens the sheet on the Game pool step and types the name; the hint shows once the library has answered. */
    async function typeNameInSheet(page: Page, name: string) {
      await newGameButton(page).trigger('click')
      await vi.waitFor(() => expect(dialog()).not.toBeNull())
      const label = [...dialog()!.querySelectorAll('label')].find(element => element.textContent === 'Titel')!
      const input = dialog()!.querySelector<HTMLInputElement>(`[id="${label.getAttribute('for')}"]`)!
      input.value = name
      input.dispatchEvent(new Event('input'))
      await vi.waitFor(() => expect(hintIn()).toBeDefined())
    }

    it('puts the existing game into the pool on „Das nehmen“, closes the sheet and posts nothing', async () => {
      const page = await mountCreate()
      await toPoolStep(page)
      await typeNameInSheet(page, 'mario kart')
      expect(hintIn()!.textContent).toContain('Gibt’s vielleicht schon: „Mario Kart“.')

      await takeButton()!.click()

      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(postedGame).not.toHaveBeenCalled()
      expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Mario Kart'])
      expect(page.text()).toContain('Im Pool: 1 Spiel')
    })

    it('leaves a game that is in the pool already there once, and closes the sheet', async () => {
      const page = await mountCreate()
      await toPoolStep(page)
      await toggle(page, 'Mario Kart in den Pool').trigger('click')
      await typeNameInSheet(page, 'mario kart')

      await takeButton()!.click()

      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Mario Kart'])
      expect(page.text()).toContain('Im Pool: 1 Spiel')
    })

    it('shows the Archived match with its link and no „Das nehmen“, and keeps the sheet open', async () => {
      library = [kart, pong, chess, game(7, 'Counter-Strike 2', { archived: true })]
      const page = await mountCreate()
      await toPoolStep(page)
      await typeNameInSheet(page, 'counter strike 2')

      expect(hintIn()!.textContent).toContain('Gibt’s vielleicht schon, aber archiviert: „Counter-Strike 2“.')
      expect(takeButton()).toBeUndefined()
      expect(dialog()).not.toBeNull()
      expect(inPool(page)!.exists()).toBe(false)
    })
  })

  describe('Archived library games (#726)', () => {
    it('offers none, marks no game added from the library, and counts the pool on the Fertig screen', async () => {
      library = [kart, pong, game(4, 'Altes Spiel', { archived: true })]
      const page = await mountCreate()
      await toPoolStep(page)

      expect(picker(page).findAll('li').map(card => card.get('b').text())).toEqual(['Mario Kart', 'Pong'])
      await toggle(page, 'Pong in den Pool').trigger('click')
      await toggle(page, 'Mario Kart in den Pool').trigger('click')

      expect(inPool(page)!.text()).not.toContain('Archiviert')
      expect(page.text()).toContain('Im Pool: 2 Spiele')
      await toLastStep(page)
      await cta(page).trigger('click')

      await vi.waitFor(() => expect(page.text()).toContain('Freitags-Zocken steht!'))
      const rows = new Map(page.get('dl').findAll('dt').map((term, index) => [term.text(), page.get('dl').findAll('dd')[index]!.text()]))
      expect(rows.get('Pool')).toBe('2 Spiele')
      expect(page.text()).not.toContain('Altes Spiel')
    })
  })

  describe('Event erstellen', () => {
    it('sends the ids of the Game pool and shows its count on the Fertig screen', async () => {
      const page = await mountCreate()
      await toPoolStep(page)
      await toggle(page, 'Pong in den Pool').trigger('click')
      await toggle(page, 'Mario Kart in den Pool').trigger('click')
      await toLastStep(page)

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(page.text()).toContain('Freitags-Zocken steht!'))
      expect(savedEvent).toHaveBeenCalledWith(expect.objectContaining({ pool: [pong.id, kart.id] }))
      const rows = new Map(page.get('dl').findAll('dt').map((term, index) => [term.text(), page.get('dl').findAll('dd')[index]!.text()]))
      expect(rows.get('Pool')).toBe('2 Spiele')
    })

    it('creates the Event with empty pools', async () => {
      const page = await mountCreate()
      await toPoolStep(page)
      await toLastStep(page)

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(page.text()).toContain('Freitags-Zocken steht!'))
      expect(savedEvent).toHaveBeenCalledWith(expect.objectContaining({ pool: [] }))
    })

    it('says so when a game of the pool is gone from the library, and keeps the draft', async () => {
      refuseUnknownGame = true
      const page = await mountCreate()
      await toPoolStep(page)
      await toggle(page, 'Pong in den Pool').trigger('click')
      await toLastStep(page)

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toBe('Ein Spiel aus dem Pool gibt es nicht mehr.'))
    })
  })
})

// The same step in the settings editor (#860): the Event's settings use the same sheet as /neu.
describe('the duplicate hint in the settings editor\'s Game pool (#860)', () => {
  beforeEach(() => {
    useState('toasts').value = []
    library = [kart, pong, chess]
    postedGame.mockClear()
    useState('game-library').value = null
  })

  async function mountSettings(): Promise<Page> {
    const { slug } = serve(s => view(s, [], { event: { isHost: true, phase: 'poll' }, settings: defaultSettings(), pool: [] }))
    signInAs({ ...kitty, canHost: true })
    const page = await mountSuspended(EditorPage, { route: `/e/${slug}/einstellungen`, attachTo: document.body })
    mounted.push(page)
    await goToPool(page)
    return page
  }

  async function goToPool(page: Page) {
    await page.get('nav[aria-label="Schritte"]').findAll('li').find(item => item.text().endsWith('Spielepool'))!.get('button').trigger('click')
    await settle(page)
  }

  const dialog = () => document.body.querySelector('[role="dialog"]')
  const takeButton = () => [...dialog()!.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Das nehmen')
  const hintIn = () => [...dialog()!.querySelectorAll('[role="status"]')].find(element => element.textContent!.includes('vielleicht schon'))

  async function typeNameInSheet(page: Page, name: string) {
    await page.findAll('button').find(button => button.text().includes('Neues Spiel'))!.trigger('click')
    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    const label = [...dialog()!.querySelectorAll('label')].find(element => element.textContent === 'Titel')!
    const input = dialog()!.querySelector<HTMLInputElement>(`[id="${label.getAttribute('for')}"]`)!
    input.value = name
    input.dispatchEvent(new Event('input'))
    await vi.waitFor(() => expect(hintIn()).toBeDefined())
  }

  it('„Das nehmen“ puts the existing game into the pool and closes the sheet', async () => {
    const page = await mountSettings()
    await typeNameInSheet(page, 'mario kart')

    await takeButton()!.click()

    await vi.waitFor(() => expect(dialog()).toBeNull())
    expect(postedGame).not.toHaveBeenCalled()
    expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Mario Kart'])
  })

  it('an Archived match has no „Das nehmen“', async () => {
    library = [kart, pong, chess, game(7, 'Counter-Strike 2', { archived: true })]
    const page = await mountSettings()
    await typeNameInSheet(page, 'counter strike 2')

    expect(hintIn()!.textContent).toContain('aber archiviert')
    expect(takeButton()).toBeUndefined()
    expect(dialog()).not.toBeNull()
  })
})

describe('the game browser in the pool steps (#173)', () => {
  beforeEach(async () => {
    useState('toasts').value = []
    library = [kart, pong, chess]
    await clearNuxtData('games')
    useState('game-library').value = null
  })

  it('is the step\'s browser: the search, „Alle“, „Spielerzahl“, „Passt zu“ and the Tag, without „Archiviert“ (#336, #724, #690)', async () => {
    const page = await mountCreate()
    await toPoolStep(page)

    expect(page.find('input[type="search"]').exists()).toBe(true)
    const chips = picker(page).element.parentElement!.querySelectorAll('button[aria-pressed]')
    expect([...chips].map(chip => chip.textContent!.trim())).toEqual(['Alle'])
    const tag = page.get('select[aria-label="Tag"]')
    expect([...tag.element.querySelectorAll('option')].map(option => option.textContent!.trim())).toEqual(['Tag', 'Retro'])
    const all = [...chips].find(chip => chip.textContent!.trim() === 'Alle')!
    expect(all.compareDocumentPosition(tag.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(page.find('select[aria-label="Spielerzahl"]').exists()).toBe(true)
    expect(page.find('select[aria-label="Passt zu"]').exists()).toBe(true)
    expect(page.findAll('button').map(button => button.text())).not.toContain('Archiviert')
  })

  it('shows no „in 2 Events“ on a card: the marker is the library page\'s (#733)', async () => {
    libraryEventCounts = { [kart.id]: 2 }
    const page = await mountCreate()
    await toPoolStep(page)

    expect(picker(page).text()).toContain('Mario Kart')
    expect(page.text()).not.toContain('in 2 Events')
    libraryEventCounts = {}
  })

  it('shows „zuletzt am“ on the card of a played game, and still not „in 2 Events“ (#900)', async () => {
    libraryEventCounts = { [kart.id]: 2 }
    libraryLastPlayed = { [kart.id]: '2026-11-02T23:30:00.000Z' }
    const page = await mountCreate()
    await toPoolStep(page)

    const cards = picker(page).findAll('li').map(card => card.text())
    expect(cards.find(text => text.includes('Mario Kart'))).toContain('zuletzt am 3. Nov. 2026')
    expect(cards.filter(text => text.includes('zuletzt'))).toHaveLength(1)
    expect(page.text()).not.toContain('in 2 Events')
    libraryEventCounts = {}
    libraryLastPlayed = {}
  })

  it('shows no „zuletzt am“ on a game that was never played (#900)', async () => {
    const page = await mountCreate()
    await toPoolStep(page)

    expect(picker(page).text()).toContain('Mario Kart')
    expect(page.text()).not.toContain('zuletzt')
  })

  it('picks a Tag and shows only the cards of the games carrying it, a ＋ still adds a hidden game, and „Alle“ resets the Tag (#336)', async () => {
    const retroKart = game(4, 'Retro Kart', { tags: [{ key: 'retro', label: 'Retro' }] })
    library = [kart, pong, chess, retroKart]
    const page = await mountCreate()
    await toPoolStep(page)

    await page.get('select[aria-label="Tag"]').setValue('retro')

    expect(picker(page).findAll('li').map(card => card.get('b').text())).toEqual(['Retro Kart'])
    await toggle(page, 'Retro Kart in den Pool').trigger('click')
    expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Retro Kart'])
    expect(pressed(page)).toEqual(['Retro Kart aus dem Pool nehmen'])

    await page.findAll('button[aria-pressed]').find(button => button.text() === 'Alle')!.trigger('click')

    expect(picker(page).findAll('li')).toHaveLength(4)
    expect((page.get('select[aria-label="Tag"]').element as HTMLSelectElement).value).toBe('')
  })

  it('keeps the Tag out of the address too (#336)', async () => {
    const page = await mountCreate()
    await toPoolStep(page)
    const before = useRouter().currentRoute.value.fullPath

    await page.get('select[aria-label="Tag"]').setValue('retro')

    await new Promise(resolve => setTimeout(resolve, 400))
    expect(useRouter().currentRoute.value.fullPath).toBe(before)
  })

  it('stretches the picker\'s cards to the row\'s height, the ＋ on the bottom edge (#351)', async () => {
    const longCard = game(5, 'Ein sehr langer Spielname über zwei Zeilen hinweg, damit die Karte höher wird', {
      playersMin: 2, playersMax: 6, suitabilities: ['teams'], tags: [{ key: 'retro', label: 'Retro' }, { key: 'koop', label: 'Koop' }, { key: 'party', label: 'Party' }],
      price: { cents: 1999, source: 'steam', checkedAt: '2026-11-01T10:00:00.000Z' },
      storeUrl: null,
    })
    library = [kart, pong, chess, longCard]
    const page = await mountCreate()
    await toPoolStep(page)

    expect(picker(page).classes()).toContain('sm:grid')
    expect(picker(page).classes()).toContain('sm:items-stretch')
    for (const item of picker(page).findAll('li')) {
      const card = item.element.firstElementChild as HTMLElement
      expect(card.className).toContain('h-full')
      expect(card.lastElementChild!.querySelector('button')).not.toBeNull()
    }
    const plus = toggle(page, 'Mario Kart in den Pool').element
    const kartCard = plus.closest('li')!.firstElementChild as HTMLElement
    expect(kartCard.lastElementChild!.contains(plus)).toBe(true)
  })

  it('sets the chosen games in two columns from 600 px (sm) and in one below, the library in its grid from 600 px too (#707)', async () => {
    const page = await mountCreate()
    await toPoolStep(page)
    await toggle(page, 'Mario Kart in den Pool').trigger('click')
    await toggle(page, 'Pong in den Pool').trigger('click')

    const classes = inPool(page)!.classes()
    expect(classes).toEqual(expect.arrayContaining(['grid-cols-1', 'sm:grid-cols-2']))
    expect(classes.filter(token => token.startsWith('md:'))).toEqual([])
    expect(picker(page).classes().filter(token => token.startsWith('md:'))).toEqual([])
  })

  it('keeps its filters out of the address', async () => {
    const page = await mountCreate()
    await toPoolStep(page)
    const before = useRouter().currentRoute.value.fullPath

    await searchInput(page).setValue('mario')
    expect(picker(page).findAll('li').map(card => card.get('b').text())).toEqual(['Mario Kart'])
    await new Promise(resolve => setTimeout(resolve, 400))
    expect(useRouter().currentRoute.value.fullPath).toBe(before)
  })

  it('shows a red ✕ on a game in the pool and a ＋ on the others, and a click on the ✕ takes it out, chip and all', async () => {
    const page = await mountCreate()
    await toPoolStep(page)
    await toggle(page, 'Pong in den Pool').trigger('click')

    const remove = toggle(page, 'Pong aus dem Pool nehmen')
    expect(remove.classes()).toContain('bg-error')
    expect(toggle(page, 'Mario Kart in den Pool').classes()).not.toContain('bg-error')
    expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Pong'])
    expect(inPool(page)!.get('button[aria-label="Pong aus dem Pool nehmen"]').classes()).toContain('bg-error')

    await remove.trigger('click')

    expect(inPool(page).exists()).toBe(false)
    expect(maybeToggle(page, 'Pong in den Pool').exists()).toBe(true)
  })

  describe('paging (#369)', () => {
    const moreButton = (page: Page) => page.findAll('button').find(button => button.text() === 'Mehr laden')!
    const forty = Array.from({ length: 41 }, (_, index) => game(index + 1, `Spiel ${index + 1}`))

    it('draws 40 cards, and „Mehr laden“ draws the 41st, which a ＋ puts in the pool', async () => {
      library = forty
      const page = await mountCreate()
      await toPoolStep(page)
      expect(picker(page).findAll('li')).toHaveLength(40)

      await moreButton(page).trigger('click')
      await vi.waitFor(() => expect(picker(page).findAll('li')).toHaveLength(41))
      await toggle(page, 'Spiel 41 in den Pool').trigger('click')

      expect(page.findAll('h2').map(heading => heading.text())).toContain('Im Pool: 1 Spiel')
      expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Spiel 41'])
      expect(toggle(page, 'Spiel 41 aus dem Pool nehmen').classes()).toContain('bg-error')
    })

    it('keeps a game in the pool while paging hides its card', async () => {
      library = forty
      const page = await mountCreate()
      await toPoolStep(page)
      await moreButton(page).trigger('click')
      await vi.waitFor(() => expect(picker(page).findAll('li')).toHaveLength(41))
      await toggle(page, 'Spiel 41 in den Pool').trigger('click')

      await searchInput(page).setValue('Spiel')

      expect(picker(page).findAll('li')).toHaveLength(40)
      expect(moreButton(page)).toBeDefined()
      expect(inPool(page)!.findAll('li').map(row => row.get('b').text())).toEqual(['Spiel 41'])
    })
  })
})

// The Notes button of a game in the pool steps (#436): on a game with Notes, in the compact browser and on the chosen games, and on no
// other. The ＋ and the ✕ stay where they are.
describe('the Notes button of a game in the pool steps (#436)', () => {
  const withNotes = game(1, 'Mario Kart', { notes: notesFromLines(['Settings: 3 Runden', 'Warmup: Lobby']) })
  const notesButtons = (root: { element: Element }) => root.element.querySelectorAll('button[aria-label^="Notizen zu "]')
  const cardOf = (page: Page, name: string) => picker(page).findAll('li').find(card => card.get('b').text() === name)!

  beforeEach(async () => {
    useState('toasts').value = []
    library = [withNotes, pong, chess]
    await clearNuxtData('games')
    useState('game-library').value = null
  })

  it('shows a Notes button on the library game with Notes, and none on the others, in the compact browser', async () => {
    const page = await mountCreate()
    await toPoolStep(page)

    expect(notesButtons(picker(page))).toHaveLength(1)
    expect(notesButtons(cardOf(page, 'Mario Kart'))).toHaveLength(1)
    expect(notesButtons(cardOf(page, 'Pong'))).toHaveLength(0)
    expect(maybeToggle(page, 'Mario Kart in den Pool').exists()).toBe(true)
  })

  it('shows the Notes button on a chosen game with Notes, next to its ✕', async () => {
    const page = await mountCreate()
    await toPoolStep(page)
    await toggle(page, 'Mario Kart in den Pool').trigger('click')
    await toggle(page, 'Pong in den Pool').trigger('click')

    const rows = inPool(page)!.findAll('li')
    const kartRow = rows.find(row => row.get('b').text() === 'Mario Kart')!
    const pongRow = rows.find(row => row.get('b').text() === 'Pong')!
    expect(notesButtons(kartRow)).toHaveLength(1)
    expect(kartRow.element.querySelector('button[aria-label="Mario Kart aus dem Pool nehmen"]')).not.toBeNull()
    expect(notesButtons(pongRow)).toHaveLength(0)
    expect(pongRow.element.querySelector('button[aria-label="Pong aus dem Pool nehmen"]')).not.toBeNull()
  })

  it('shows it on the only chosen game when that game has Notes', async () => {
    const page = await mountCreate()
    await toPoolStep(page)
    await toggle(page, 'Mario Kart in den Pool').trigger('click')

    expect(inPool(page)!.findAll('li')).toHaveLength(1)
    expect(notesButtons(inPool(page)!)).toHaveLength(1)
  })

  it('shows no Notes button anywhere when no library game has Notes, and the ＋ and ✕ stay', async () => {
    library = [pong, chess]
    const page = await mountCreate()
    await toPoolStep(page)
    await toggle(page, 'Pong in den Pool').trigger('click')

    expect(notesButtons(page)).toHaveLength(0)
    expect(maybeToggle(page, 'Schach in den Pool').exists()).toBe(true)
    expect(maybeToggle(page, 'Pong aus dem Pool nehmen').exists()).toBe(true)
  })

  it('shows the formatted notes of a library game when the Notes button is pressed (#728)', async () => {
    library = [game(1, 'Mario Kart', { notes: FORMATTED_NOTES }), pong, chess]
    const page = await mountCreate()
    await toPoolStep(page)

    ;(notesButtons(picker(page))[0] as HTMLButtonElement).click()
    await flushPromises()

    expect(readFormatted(document.body).bold).toBe('Wichtig')
    expect(document.querySelector(`a[href="${FORMATTED_HREF}"]`)?.getAttribute('target')).toBe('_blank')
  })

  it('shows the Notes button in the browser while the pool is empty', async () => {
    const page = await mountCreate()
    await toPoolStep(page)

    expect(page.text()).toContain('Noch leer. Du kannst auch ohne Spiele weitermachen.')
    expect(notesButtons(picker(page))).toHaveLength(1)
  })

  // The button is the card's own, in the card's place (#859): not beside the ✕ or the ＋, and no footer „Bearbeiten“.
  it('is not beside the ✕ of a chosen game, nor beside the ＋ of a library game', async () => {
    const page = await mountCreate()
    await toPoolStep(page)
    await toggle(page, 'Mario Kart in den Pool').trigger('click')

    const chosen = inPool(page)!.findAll('li').find(row => row.get('b').text() === 'Mario Kart')!
    expect(notesButtons(chosen)[0]!.parentElement!.querySelector('button[aria-label="Mario Kart aus dem Pool nehmen"]')).toBeNull()
    expect(chosen.element.querySelector('button[aria-label="Mario Kart aus dem Pool nehmen"]')).not.toBeNull()
    expect(notesButtons(cardOf(page, 'Mario Kart'))[0]!.parentElement!.querySelector('button[aria-label="Mario Kart in den Pool"]')).toBeNull()
  })

  it('has no „Bearbeiten“ footer in the popover of a chosen game', async () => {
    const page = await mountCreate()
    await toPoolStep(page)
    await toggle(page, 'Mario Kart in den Pool').trigger('click')

    ;(notesButtons(inPool(page)!)[0] as HTMLButtonElement).click()
    await flushPromises()

    const popover = document.querySelector('[role="dialog"]:not([data-sheet])')!
    expect(popover.textContent).toContain('Settings: 3 Runden')
    expect(popover.textContent).not.toContain('Bearbeiten')
  })
})
