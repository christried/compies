import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CreatePage from '~/pages/neu.vue'
import { kitty, signInAs } from './auth'
import { tooltipOf } from './tooltip'

// The stepper as the Host walks it (#144): steps 1 to 4, the Format and points rules, the info, and the
// Fertig screen. The Sessions and Dates step has its own cases in create-event.test.ts.

const host = { ...kitty, canHost: true }
const created = { slug: 'freitags-zocken-k7q2', inviteUrl: 'http://localhost/e/freitags-zocken-k7q2-AbCdEfGhIjKl' }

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
const button = (page: Page, label: string) => page.get(`button[aria-label="${label}"]`)
const radios = (page: Page) => page.findAll('[role="radio"]')
const stepItems = (page: Page) => page.get('nav[aria-label="Schritte"]').findAll('li')

async function next(page: Page, times = 1) {
  for (let i = 0; i < times; i++) await cta(page).trigger('click')
}

/** Names the Session and stands on the given step (0-based). */
async function stepTo(page: Page, step: number) {
  await page.get('input[type="text"]').setValue('Freitags-Zocken')
  await next(page, step)
}

async function click(page: Page, label: string, times: number) {
  for (let i = 0; i < times; i++) await button(page, label).trigger('click')
}

function recordPost() {
  const saved = vi.fn()
  registerEndpoint('/api/e', {
    method: 'POST',
    handler: async (event) => {
      saved(await readBody(event))
      return created
    },
  })
  return saved
}

describe('the stepper', () => {
  beforeEach(() => {
    useState('toasts').value = []
  })

  it('starts on step 1 of 7 and sends nothing', async () => {
    const saved = recordPost()
    const page = await mountCreate()

    expect(page.get('h1').text()).toContain('Schritt 1 von 7')
    expect(page.get('h1').text()).toContain('Wie soll das Event heißen?')
    expect(stepItems(page).map(item => item.text())).toEqual(['1 Name', '2 Format', '3 Anzahl Spiele', '4 Punkte', '5 Auswahlmodus', '6 Spielepool', '7 Termin'])
    expect(saved).not.toHaveBeenCalled()
  })

  // The line „Sehen alle in der Einladung und im Archiv.“ is gone (#796): the field is its label and nothing more.
  it('shows the Event name field without a help line', async () => {
    const page = await mountCreate()

    expect(page.text()).not.toContain('Sehen alle in der Einladung')
    expect(page.get('input[type="text"]').attributes('aria-describedby')).toBeUndefined()
  })

  it('walks the steps one after the other, with the titles of the design, and sends nothing on the way', async () => {
    const saved = recordPost()
    const page = await mountCreate()
    await stepTo(page, 0)

    const titles: string[] = []
    for (let step = 1; step <= 6; step++) {
      await next(page)
      titles.push(page.get('h1').text())
    }

    expect(titles).toEqual([
      expect.stringContaining('Wer gegen wen und wie?'),
      expect.stringContaining('Wie viele Spiele?'),
      expect.stringContaining('Wer kriegt wie viele Punkte?'),
      expect.stringContaining('Wie wird das nächste Spiel bestimmt?'),
      expect.stringContaining('Welche Spiele?'),
      expect.stringContaining('Wann ist es soweit?'),
    ])
    expect(cta(page).text()).toContain('Event erstellen')
    expect(saved).not.toHaveBeenCalled()
  })

  it('blocks Weiter on an empty name with no red anywhere until Weiter is pressed (#797)', async () => {
    const page = await mountCreate()

    expect(cta(page).attributes('aria-disabled')).toBe('true')
    expect(cta(page).attributes('aria-describedby')).toBeUndefined()
    expect(page.text()).not.toContain('Gib dem Event einen Namen.')
    expect(page.get('input[type="text"]').attributes('aria-invalid')).toBeUndefined()
  })

  it('shows the empty name red, in the field and above Weiter, after a press, and hides it on a step change (#797)', async () => {
    const page = await mountCreate()

    await next(page)

    expect(page.get('h1').text()).toContain('Schritt 1 von 7')
    const reason = page.get(`[id="${cta(page).attributes('aria-describedby')}"]`)
    expect(reason.text()).toBe('Gib dem Event einen Namen.')
    expect(reason.classes()).toContain('text-error-fg')
    expect(page.get('input[type="text"]').attributes('aria-invalid')).toBe('true')
    expect(page.findAll('span').filter(el => el.text() === 'Gib dem Event einen Namen.').length).toBe(2)

    await page.get('input[type="text"]').setValue('Freitags-Zocken')
    await next(page)
    await page.findAll('button').find(item => item.text().includes('Zurück') && item.attributes('type') === 'button')!.trigger('click')
    await page.get('input[type="text"]').setValue('')

    // A step change took the try away: the dock reason is gone, the field shows its own message after the edit.
    expect(cta(page).attributes('aria-describedby')).toBeUndefined()
  })

  it('blocks Weiter on an empty name with the reason, and goes on once there is one', async () => {
    const page = await mountCreate()

    await next(page)
    expect(cta(page).attributes('aria-disabled')).toBe('true')
    expect(page.get(`[id="${cta(page).attributes('aria-describedby')}"]`).text()).toBe('Gib dem Event einen Namen.')
    expect(page.get('h1').text()).toContain('Schritt 1 von 7')

    await page.get('input[type="text"]').setValue('  ')
    expect(cta(page).attributes('aria-disabled')).toBe('true')

    await page.get('input[type="text"]').setValue('Freitags-Zocken')
    expect(cta(page).attributes('aria-disabled')).toBeUndefined()
    await next(page)
    expect(page.get('h1').text()).toContain('Schritt 2 von 7')
  })

  it('goes back with Zurück and keeps what was entered', async () => {
    const page = await mountCreate()
    await stepTo(page, 1)
    await click(page, 'Anzahl Teams: mehr', 2)

    await page.findAll('button').find(item => item.text().includes('Zurück') && item.attributes('type') === 'button')!.trigger('click')
    expect((page.get('input[type="text"]').element as HTMLInputElement).value).toBe('Freitags-Zocken')
    await next(page)

    expect(page.get('output').text()).toBe('4')
  })

  it('makes finished steps clickable on desktop, and the current and later ones not', async () => {
    const page = await mountCreate()
    await stepTo(page, 3)

    expect(stepItems(page).map(item => item.find('button').exists())).toEqual([true, true, true, false, false, false, false])
    expect(stepItems(page).map(item => item.attributes('aria-current'))).toEqual([undefined, undefined, undefined, 'step', undefined, undefined, undefined])

    await stepItems(page)[1]!.get('button').trigger('click')

    expect(page.get('h1').text()).toContain('Schritt 2 von 7')
    expect(stepItems(page)[1]!.attributes('aria-current')).toBe('step')
    expect(stepItems(page)[3]!.find('button').exists()).toBe(true)
  })

  describe('Format', () => {
    // The options that cannot be chosen yet carry their line and no note about it (#174).
    it('has no note under the Format cards about the options that are coming', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)

      expect(page.text()).not.toContain('noch nicht wählbar')
      expect(page.text()).not.toContain('kommen bald')
      expect(page.text()).not.toContain('schon sichtbar')
    })

    it('offers free-for-all, Teams, the bracket (#693) and the League (#694)', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)

      expect(radios(page).map(radio => radio.get('b').text())).toEqual(['Alle gegen alle (FFA)', 'Teams', 'Turnierbaum', 'Liga'])
      expect(radios(page).map(radio => radio.attributes('aria-disabled'))).toEqual([undefined, undefined, undefined, undefined])
      expect(radios(page).map(radio => radio.attributes('aria-checked'))).toEqual(['false', 'true', 'false', 'false'])
      expect(page.text()).not.toContain('Bald verfügbar')
    })

    // The Tournament bracket (#693): who plays, from three Parties on, the match for third place and the number of games.
    describe('the bracket', () => {
      const stepper = (page: Page, label: string) => page.get(`[role="spinbutton"][aria-label="${label}"]`)
      const thirdPlace = (page: Page) => page.findAll('[role="switch"]').find(toggle => toggle.text().includes('Spiel um Platz 3'))!
      async function mountBracket() {
        const page = await mountCreate()
        await stepTo(page, 1)
        await radios(page)[2]!.trigger('click')
        return page
      }

      it('asks who plays, starts at three Teams and says how many games it takes', async () => {
        const page = await mountBracket()

        expect(page.get('[role="radiogroup"][aria-label="Wer spielt?"]').findAll('[role="radio"]').map(radio => [radio.get('b').text(), radio.attributes('aria-checked')])).toEqual([['Einzelne', 'false'], ['Teams', 'true']])
        expect(stepper(page, 'Anzahl Teams').attributes('aria-valuenow')).toBe('3')
        expect(page.text()).toContain('2 Spiele, los geht’s im Halbfinale.')
        expect(page.text()).toContain('1 Partei hat ein Freilos und steigt erst im Finale ein.')
        expect(page.get('aside').text()).toContain('Gezählt werden Siege')
      })

      it('counts Einzelne instead of Teams, and keeps the number', async () => {
        const page = await mountBracket()
        await radios(page)[4]!.trigger('click')

        expect(stepper(page, 'Anzahl Spielende').attributes('aria-valuenow')).toBe('3')
        expect(page.text()).not.toContain('Spielende pro Team')
        expect(radios(page)[2]!.attributes('aria-checked')).toBe('true')
      })

      it('offers the match for third place from four Parties on, as one more game', async () => {
        const page = await mountBracket()
        expect(thirdPlace(page).attributes('aria-disabled')).toBe('true')

        await click(page, 'Anzahl Teams: mehr', 2)
        expect(page.text()).toContain('4 Spiele, los geht’s im Viertelfinale.')
        expect(page.text()).toContain('3 Parteien haben ein Freilos und steigen erst im Halbfinale ein.')

        await thirdPlace(page).trigger('click')
        expect(page.text()).toContain('5 Spiele, los geht’s im Viertelfinale.')
      })

      it('skips the steps for the number of games and the points, and sends the bracket', async () => {
        const saved = recordPost()
        const page = await mountBracket()
        expect(stepItems(page).map(item => item.text())).not.toContainEqual(expect.stringMatching(/Anzahl Spiele|Punkte/))

        await next(page)
        expect(page.get('h1').text()).toContain('Wie wird das nächste Spiel bestimmt?')
        expect(radios(page).map(radio => radio.get('b').text())).toEqual(['Host-Wahl', 'Glücksrad', 'Pick & Ban'])

        await next(page, 2)
        await page.get('[role="group"]').findAll('input')[0]!.setValue('30.10.2090')
        await page.get('[role="group"]').findAll('input')[1]!.setValue('2030')
        await cta(page).trigger('click')
        await vi.waitFor(() => expect(saved).toHaveBeenCalled())
        expect(saved.mock.calls[0]![0]).toMatchObject({ settings: { format: 'teams', teamCount: 3, gameCount: 2, pairingPlan: { kind: 'bracket', thirdPlace: false } } })
      })

      it('gives the two Teams back when the Host goes back to Teams', async () => {
        const page = await mountBracket()
        await radios(page)[1]!.trigger('click')

        expect(stepper(page, 'Anzahl Teams').attributes('aria-valuenow')).toBe('2')
        expect(stepItems(page)).toHaveLength(7)
      })
    })

    // The League (#694): the three point numbers with their limits, the games on their Matchdays, and every Selection mode.
    describe('the League', () => {
      const points = (page: Page) => ['Sieg', 'Unentschieden', 'Niederlage'].map(outcome => page.get(`[role="spinbutton"][aria-label="Punkte: ${outcome}"]`).attributes('aria-valuenow'))
      async function mountLeague() {
        const page = await mountCreate()
        await stepTo(page, 1)
        await radios(page)[3]!.trigger('click')
        return page
      }

      it('suggests 3, 1 and 0 points from three Teams on, and says how many games on how many Matchdays that makes', async () => {
        const page = await mountLeague()

        expect(points(page)).toEqual(['3', '1', '0'])
        expect(page.get('[role="spinbutton"][aria-label="Anzahl Teams"]').attributes('aria-valuenow')).toBe('3')
        expect(page.text()).toContain('3 Spiele an 3 Spieltagen.')
        expect(page.text()).toContain('An jedem Spieltag hat eine Partei spielfrei.')
        expect(page.get('aside').text()).toContain('Jede Partei spielt einmal gegen jede andere')
        expect(page.text()).not.toContain('Spiel um Platz 3')
      })

      it('says plainly that eight Parties play 28 games, a lot for one evening', async () => {
        const page = await mountLeague()
        await radios(page)[4]!.trigger('click')
        await click(page, 'Anzahl Spielende: mehr', 2)
        expect(page.text()).toContain('10 Spiele an 5 Spieltagen.')
        expect(page.text()).not.toContain('viel für einen Abend')

        await click(page, 'Anzahl Spielende: mehr', 3)
        expect(page.text()).toContain('28 Spiele an 7 Spieltagen.')
        expect(page.text()).toContain('28 Spiele sind viel für einen Abend.')
        expect(page.text()).not.toContain('An jedem Spieltag hat eine Partei spielfrei.')
      })

      it('keeps a win above a level game and a level game no lower than a lost one', async () => {
        const page = await mountLeague()
        await click(page, 'Punkte: Sieg: weniger', 3)
        expect(points(page)).toEqual(['2', '1', '0'])

        await click(page, 'Punkte: Unentschieden: mehr', 1)
        await click(page, 'Punkte: Niederlage: mehr', 3)
        expect(points(page)).toEqual(['2', '1', '1'])

        await click(page, 'Punkte: Unentschieden: weniger', 1)
        expect(points(page)).toEqual(['2', '1', '1'])
      })

      it('offers every Selection mode, skips the steps for games and points, and sends the League', async () => {
        const saved = recordPost()
        const page = await mountLeague()
        await click(page, 'Punkte: Sieg: weniger', 1)
        expect(stepItems(page).map(item => item.text())).not.toContainEqual(expect.stringMatching(/Anzahl Spiele|Punkte/))

        await next(page)
        expect(radios(page).map(radio => radio.get('b').text())).toEqual(['Host-Wahl', 'Glücksrad', 'Pick & Ban', 'Loser’s Pick'])
        expect(page.text()).not.toContain('In der Liga zählt')
        await radios(page)[3]!.trigger('click')
        expect(page.text()).toContain('In der Liga zählt für die nächste Begegnung, wer von den beiden in der Tabelle hinten liegt.')

        await next(page, 2)
        await page.get('[role="group"]').findAll('input')[0]!.setValue('30.10.2090')
        await page.get('[role="group"]').findAll('input')[1]!.setValue('2030')
        await cta(page).trigger('click')
        await vi.waitFor(() => expect(saved).toHaveBeenCalled())
        expect(saved.mock.calls[0]![0]).toMatchObject({ settings: { teamCount: 3, gameCount: 3, selectionMode: 'losers_pick', pairingPlan: { kind: 'league', points: { win: 2, level: 1, lost: 0 } } } })
      })
    })

    // Free-for-all (#1055, spec #1053 stories 1 and 2): the number of Players, 2 to 8, and no Team size.
    describe('free-for-all', () => {
      it('asks for the number of Players, 2 at the start, and shows no Team size', async () => {
        const page = await mountCreate()
        await stepTo(page, 1)

        await radios(page)[0]!.trigger('click')

        expect(radios(page)[0]!.attributes('aria-checked')).toBe('true')
        expect(page.findAll('[role="spinbutton"]').map(stepper => [stepper.attributes('aria-label'), stepper.attributes('aria-valuenow')])).toEqual([['Anzahl Spielende', '2']])
        expect(page.text()).not.toContain('Spielende pro Team')
        expect(page.text()).not.toContain('Leute in Teams')
        expect(page.text()).not.toContain('Anzahl Teams')
      })

      it('stops the number at 8 and at 2, and says why', async () => {
        const page = await mountCreate()
        await stepTo(page, 1)
        await radios(page)[0]!.trigger('click')

        expect(await tooltipOf(button(page, 'Anzahl Spielende: weniger'))).toBe('Mindestens 2 Spielende.')
        await click(page, 'Anzahl Spielende: mehr', 7)

        const plus = button(page, 'Anzahl Spielende: mehr')
        expect(page.get('[role="spinbutton"]').attributes('aria-valuenow')).toBe('8')
        expect(plus.attributes('aria-disabled')).toBe('true')
        expect(await tooltipOf(plus)).toBe('Höchstens 8 Spielende.')
      })

      // Hand-off 23-alle-gegen-alle § G: what the Game board will look like, in free-for-all alone.
      const previewHeading = (page: Page) => page.findAll('span').find(el => el.text() === 'So sieht das Spielbrett aus')
      // The preview's Seats: the list its heading names.
      const previewSeats = (page: Page) => page.get(`ul[aria-labelledby="${previewHeading(page)!.attributes('id')}"]`).findAll('li')
      const allColours = ['Rot', 'Orange', 'Gelb', 'Himmel', 'Grün', 'Blau', 'Pink', 'Nacht']

      it('previews one empty Seat per Player in position order, by its colour name, as the number changes', async () => {
        const page = await mountCreate()
        await stepTo(page, 1)
        await radios(page)[0]!.trigger('click')
        const seats = () => previewSeats(page).map(seat => seat.text())

        expect(seats()).toEqual(allColours.slice(0, 2))
        await click(page, 'Anzahl Spielende: mehr', 3)
        expect(seats()).toEqual(allColours.slice(0, 5))
        await click(page, 'Anzahl Spielende: mehr', 3)
        expect(seats()).toEqual(allColours)
        await click(page, 'Anzahl Spielende: weniger', 3)
        expect(seats()).toEqual(allColours.slice(0, 5))
      })

      it('draws a previewed Seat dashed, with its Seat colour’s band, pattern and mark, four a row on phones', async () => {
        const page = await mountCreate()
        await stepTo(page, 1)
        await radios(page)[0]!.trigger('click')
        await click(page, 'Anzahl Spielende: mehr', 1)

        const seat = previewSeats(page)[2]!
        expect(seat.classes()).toContain('border-dashed')
        const [band, mark] = [seat.get('[data-testid="seat-band"]'), seat.get('path')]
        expect(band.classes()).toContain('h-2.5')
        expect(band.attributes('style')).toContain('background-color: var(--cp-team-3)')
        expect(band.attributes('style')).toContain('background-image: var(--cp-team-3-pattern)')
        expect(mark.attributes('fill')).toBe('var(--cp-team-3-ink)')
        expect(seat.get('[aria-hidden="true"][style*="width"]').attributes('style')).toContain('width: 18px')
        expect(seat.element.parentElement!.classList).toContain('grid-cols-4')
        expect(seat.element.parentElement!.classList).toContain('md:grid-cols-[repeat(auto-fill,minmax(96px,1fr))]')
      })

      it('previews the Game board in free-for-all, and not in Teams', async () => {
        const page = await mountCreate()
        await stepTo(page, 1)
        expect(previewHeading(page)).toBeUndefined()

        await radios(page)[0]!.trigger('click')
        expect(previewHeading(page)).toBeDefined()

        await radios(page)[1]!.trigger('click')
        expect(previewHeading(page)).toBeUndefined()
      })

      it('describes free-for-all in the info column', async () => {
        const page = await mountCreate()
        await stepTo(page, 1)
        await radios(page)[0]!.trigger('click')

        const aside = page.get('aside[aria-label="Erklärung"]')
        expect(aside.text()).toContain('Alle gegen alle')
        expect(aside.text()).toContain('2 bis 8')
        expect(aside.text()).not.toContain('Bald verfügbar')
      })

      it('gives Teams its Team size back when the Host switches back', async () => {
        const page = await mountCreate()
        await stepTo(page, 1)
        await click(page, 'Spielende pro Team: mehr', 1)

        await radios(page)[0]!.trigger('click')
        await click(page, 'Anzahl Spielende: mehr', 2)
        await radios(page)[1]!.trigger('click')

        expect(page.findAll('[role="spinbutton"]').map(stepper => stepper.attributes('aria-valuenow'))).toEqual(['4', '4'])
        expect(page.text()).toContain('4 Teams à 4 = 16 Leute in Teams (max. 24)')
      })

      it('creates a free-for-all Event with one Seat per Party and the Points table of its Players', async () => {
        const saved = recordPost()
        const page = await mountCreate()
        await stepTo(page, 1)
        await radios(page)[0]!.trigger('click')
        await click(page, 'Anzahl Spielende: mehr', 3)
        await next(page, 5)
        await page.get('[role="group"]').findAll('input')[0]!.setValue('30.10.2090')
        await page.get('[role="group"]').findAll('input')[1]!.setValue('2030')

        await cta(page).trigger('click')

        await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
        expect(saved.mock.calls[0]![0].settings).toMatchObject({ format: 'ffa', teamCount: 5, teamSize: 1, pointsTable: { preset: 'linear', values: [4, 3, 2, 1, 0] }, vetoAllowance: 0 })
        await vi.waitFor(() => expect(page.text()).toContain('Freitags-Zocken steht!'))
        expect(page.text()).toContain('Alle gegen alle mit 5 Spielenden, Host-Wahl, 10 Spiele.')
      })
    })

    it('starts at 2 teams of 3 and counts the Players in teams', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)

      expect(page.findAll('[role="spinbutton"]').map(stepper => stepper.attributes('aria-valuenow'))).toEqual(['2', '3'])
      expect(page.text()).toContain('2 Teams à 3 = 6 Leute in Teams (max. 24)')

      await click(page, 'Anzahl Teams: mehr', 2)
      await click(page, 'Spielende pro Team: weniger', 1)

      expect(page.text()).toContain('4 Teams à 2 = 8 Leute in Teams (max. 24)')
    })

    it('stops the team plus button at 8 teams and says why', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)

      await click(page, 'Anzahl Teams: mehr', 7)

      const plus = button(page, 'Anzahl Teams: mehr')
      expect(page.findAll('[role="spinbutton"]')[0]!.attributes('aria-valuenow')).toBe('8')
      expect(plus.attributes('aria-disabled')).toBe('true')
      expect(await tooltipOf(plus)).toBe('Höchstens 8 Teams.')
    })

    it('stops the size plus button at 6 per team and says why', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)

      await click(page, 'Spielende pro Team: mehr', 5)

      const plus = button(page, 'Spielende pro Team: mehr')
      expect(page.findAll('[role="spinbutton"]')[1]!.attributes('aria-valuenow')).toBe('6')
      expect(plus.attributes('aria-disabled')).toBe('true')
      expect(await tooltipOf(plus)).toBe('Höchstens 6 pro Team.')
    })

    it('stops the team plus button at 24 Players in teams and says why', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)
      await click(page, 'Spielende pro Team: mehr', 3)

      await click(page, 'Anzahl Teams: mehr', 6)

      expect(page.findAll('[role="spinbutton"]')[0]!.attributes('aria-valuenow')).toBe('4')
      expect(button(page, 'Anzahl Teams: mehr').attributes('aria-disabled')).toBe('true')
      expect(await tooltipOf(button(page, 'Anzahl Teams: mehr'))).toBe('Höchstens 24 Leute in Teams.')
      expect(page.text()).toContain('4 Teams à 6 = 24 Leute in Teams (max. 24)')
    })

    it('stops the size plus button at 24 Players in teams and says why', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)
      await click(page, 'Anzahl Teams: mehr', 6)

      expect(page.findAll('[role="spinbutton"]')[0]!.attributes('aria-valuenow')).toBe('8')
      expect(button(page, 'Spielende pro Team: mehr').attributes('aria-disabled')).toBe('true')
      expect(await tooltipOf(button(page, 'Spielende pro Team: mehr'))).toBe('Höchstens 24 Leute in Teams.')
      await click(page, 'Spielende pro Team: mehr', 1)
      expect(page.findAll('[role="spinbutton"]')[1]!.attributes('aria-valuenow')).toBe('3')
    })

    it('stops the minus buttons at 2 teams and 1 per team', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)
      await click(page, 'Spielende pro Team: weniger', 2)

      expect(await tooltipOf(button(page, 'Anzahl Teams: weniger'))).toBe('Mindestens 2 Teams.')
      expect(await tooltipOf(button(page, 'Spielende pro Team: weniger'))).toBe('Mindestens 1 pro Team.')
      expect(button(page, 'Spielende pro Team: weniger').attributes('aria-disabled')).toBe('true')
    })
  })

  describe('info', () => {
    it('explains the chosen Format in a column beside the form on desktop', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)

      const aside = page.get('aside[aria-label="Erklärung"]')
      expect(aside.text()).toContain('Teams')
      expect(aside.text()).toContain('Du legst fest, wie viele Teams es gibt (2 bis 8).')
      expect(aside.text()).toContain('Gut für')
    })

    it('has the info only where there is something to explain', async () => {
      const page = await mountCreate()

      expect(page.find('aside').exists()).toBe(false)
      expect(page.find('button[aria-label="Info"]').exists()).toBe(false)
      await stepTo(page, 1)
      expect(page.find('button[aria-label="Info"]').exists()).toBe(true)
      await next(page)
      expect(page.get('aside[aria-label="Erklärung"]').text()).toContain('So endet das Event')
      await next(page)
      expect(page.find('aside').exists()).toBe(false)
    })

    it('opens the info in a sheet on a phone', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)

      await page.get('button[aria-label="Info"]').trigger('click')

      const dialog = document.body.querySelector('[role="dialog"]')
      expect(dialog?.textContent).toContain('Du legst fest, wie viele Teams es gibt (2 bis 8).')
    })
  })

  describe('on phones', () => {
    it('shows a progress bar of 7 segments and a fixed footer with the kicker in the heading', async () => {
      const page = await mountCreate()
      await stepTo(page, 2)

      expect(page.get('[data-testid="progress"]').findAll('span')).toHaveLength(7)
      expect(page.get('[data-testid="progress"]').attributes('aria-hidden')).toBe('true')
      expect(page.get('[data-testid="stepper-footer"]').element.parentElement!.className.split(' ')).toContain('fixed')
      expect(page.get('h1').text()).toContain('Schritt 3 von 7')
    })
  })

  describe('Game count', () => {
    it('starts at 10 and counts between 1 and 30', async () => {
      const page = await mountCreate()
      await stepTo(page, 2)

      expect(page.get('output').text()).toBe('10')
      expect(page.text()).toContain('Nach 10 Spielen mit Ergebnis kannst du das Event abschließen')

      await click(page, 'Anzahl Spiele: mehr', 20)
      expect(page.get('output').text()).toBe('30')
      expect(await tooltipOf(button(page, 'Anzahl Spiele: mehr'))).toBe('Höchstens 30 Spiele.')

      await click(page, 'Anzahl Spiele: weniger', 29)
      expect(page.get('output').text()).toBe('1')
      expect(await tooltipOf(button(page, 'Anzahl Spiele: weniger'))).toBe('Mindestens 1 Spiel.')
      expect(page.text()).toContain('Nach 1 Spiel mit Ergebnis kannst du das Event abschließen')
    })
  })

  describe('the Tie hint (#279)', () => {
    const tieHint = (page: Page) => page.findAll('[role="status"]').find(element => element.text().includes('Gleichstand möglich.'))

    it('shows at the default 10 games with 2 teams, and says what the Host then chooses', async () => {
      const page = await mountCreate()
      await stepTo(page, 2)

      expect(tieHint(page)!.text()).toBe('Gleichstand möglich. Das Event kann unentschieden enden. Dann entscheidest du: „Unentschieden“ oder „Letztes Spiel“.')
    })

    it('is hidden at an odd Game count with 2 teams', async () => {
      const page = await mountCreate()
      await stepTo(page, 2)
      await click(page, 'Anzahl Spiele: weniger', 1)

      expect(page.get('output').text()).toBe('9')
      expect(tieHint(page)).toBeUndefined()
    })

    it('shows at an odd Game count with 3 teams', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)
      await click(page, 'Anzahl Teams: mehr', 1)
      await next(page)
      await click(page, 'Anzahl Spiele: weniger', 1)

      expect(page.get('output').text()).toBe('9')
      expect(tieHint(page)).toBeDefined()
    })

    it('shows at 30 games, and at 1 game with 3 teams, but not at 1 game with 2 teams', async () => {
      const page = await mountCreate()
      await stepTo(page, 2)
      await click(page, 'Anzahl Spiele: mehr', 20)
      expect(tieHint(page)).toBeDefined()
      await click(page, 'Anzahl Spiele: weniger', 29)
      expect(tieHint(page)).toBeUndefined()

      const threeTeams = await mountCreate()
      await stepTo(threeTeams, 1)
      await click(threeTeams, 'Anzahl Teams: mehr', 1)
      await next(threeTeams)
      await click(threeTeams, 'Anzahl Spiele: weniger', 9)
      expect(threeTeams.get('output').text()).toBe('1')
      expect(tieHint(threeTeams)).toBeDefined()
    })

    it('follows the Game count live: gone at 9, back at 8', async () => {
      const page = await mountCreate()
      await stepTo(page, 2)
      expect(tieHint(page)).toBeDefined()

      await click(page, 'Anzahl Spiele: weniger', 1)
      expect(tieHint(page)).toBeUndefined()

      await click(page, 'Anzahl Spiele: weniger', 1)
      expect(tieHint(page)).toBeDefined()
    })
  })

  describe('points table', () => {
    it('shows the linear table of the team count and follows it when the teams change', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)
      await click(page, 'Anzahl Teams: mehr', 2)
      await next(page, 2)

      expect(page.get('h1').text()).toContain('Wer kriegt wie viele Punkte?')
      expect(radios(page)[0]!.text()).toContain('3 / 2 / 1 / 0')
      expect(page.findAll('[data-testid="points-row"]')).toHaveLength(4)
    })

    it('refuses a custom table that rises, with the designed message, and blocks Weiter', async () => {
      const page = await mountCreate()
      await stepTo(page, 1)
      await click(page, 'Anzahl Teams: mehr', 2)
      await next(page, 2)
      await radios(page)[2]!.trigger('click')

      await click(page, 'Punkte für Platz 3: mehr', 3)

      expect(page.get('[role="alert"]').text()).toBe('Platz 3 kann nicht mehr Punkte bekommen als Platz 2.')
      expect(cta(page).attributes('aria-disabled')).toBe('true')
      // The dock reason waits for a press of Weiter (#797); the table's own row message is the User's edit already.
      expect(cta(page).attributes('aria-describedby')).toBeUndefined()
      await next(page)
      expect(page.get(`[id="${cta(page).attributes('aria-describedby')}"]`).text()).toBe('Platz 3 kann nicht mehr Punkte bekommen als Platz 2.')
      expect(page.get('h1').text()).toContain('Schritt 4 von 7')

      await click(page, 'Punkte für Platz 3: weniger', 3)
      expect(page.find('[role="alert"]').exists()).toBe(false)
      expect(cta(page).attributes('aria-disabled')).toBeUndefined()
    })

    it('refuses a custom table in which every place earns the same, and blocks Weiter until a place falls (#175)', async () => {
      const page = await mountCreate()
      await stepTo(page, 3)
      await radios(page)[2]!.trigger('click')

      await click(page, 'Punkte für Platz 2: mehr', 1)

      expect(page.get('[role="alert"]').text()).toBe('Mindestens ein Platz muss weniger Punkte bekommen als Platz 1, sonst zählt die Platzierung nicht.')
      expect(cta(page).attributes('aria-disabled')).toBe('true')
      expect(cta(page).attributes('aria-describedby')).toBeUndefined()
      await next(page)
      expect(page.get(`[id="${cta(page).attributes('aria-describedby')}"]`).text()).toBe('Mindestens ein Platz muss weniger Punkte bekommen als Platz 1, sonst zählt die Platzierung nicht.')
      expect(page.get('h1').text()).toContain('Schritt 4 von 7')

      await click(page, 'Punkte für Platz 2: weniger', 1)
      expect(page.find('[role="alert"]').exists()).toBe(false)
      expect(cta(page).attributes('aria-disabled')).toBeUndefined()
    })

    it('resizes a custom table when the teams change', async () => {
      const page = await mountCreate()
      await stepTo(page, 3)
      await radios(page)[2]!.trigger('click')
      expect(page.findAll('[role="spinbutton"]')).toHaveLength(2)

      await stepItems(page)[1]!.get('button').trigger('click')
      await click(page, 'Anzahl Teams: mehr', 1)
      await next(page, 2)

      expect(page.findAll('[role="spinbutton"]').map(stepper => stepper.attributes('aria-valuenow'))).toEqual(['1', '0', '0'])
    })
  })

  describe('Event erstellen', () => {
    it('sends what the Host chose and shows the Fertig screen with the sentence, the list and the Invite link', async () => {
      const saved = recordPost()
      const page = await mountCreate()
      await stepTo(page, 1)
      await click(page, 'Anzahl Teams: mehr', 2)
      await click(page, 'Spielende pro Team: weniger', 1)
      await next(page)
      await click(page, 'Anzahl Spiele: weniger', 4)
      await next(page)
      await radios(page)[1]!.trigger('click')
      await next(page, 4)
      await page.get('[role="group"]').findAll('input')[0]!.setValue('30.10.2090')
      await page.get('[role="group"]').findAll('input')[1]!.setValue('2030')

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(page.text()).toContain('Freitags-Zocken steht!'))
      expect(saved).toHaveBeenCalledTimes(1)
      expect(saved).toHaveBeenCalledWith({
        name: 'Freitags-Zocken',
        dateMode: 'poll',
        sessions: 1,
        slots: ['2090-10-30T20:30'],
        pool: [],
        settings: {
          format: 'teams',
          handicap: null,
          teamCount: 4,
          teamSize: 2,
          gameCount: 6,
          pointsTable: { preset: 'winner_takes_all', values: [3, 0, 0, 0] },
          selectionMode: 'admin_pick',
          hiddenWheel: false,
          loserAdvantage: false,
          vetoAllowance: 0,
          poolPreview: true,
          turnSeconds: null,
          vetoSeconds: 30,
          pairingPlan: null,
        },
      })
      expect(page.text()).not.toContain('Geschafft')
      expect(page.get('h1').text()).toBe('Freitags-Zocken steht!')
      const back = page.findAll('a').find(a => a.text() === 'Zurück')!
      expect(back.attributes('href')).toBe('/')
      expect(page.text()).toContain('4 Teams à 2, Host-Wahl, 6 Spiele.')
      const list = page.get('dl')
      expect(list.findAll('dt').map(term => term.text())).toEqual(['Format', 'Spiele', 'Auswahl', 'Vetos', 'Veto-Zeit', 'Punkte', 'Pool', 'Termin'])
      expect(list.findAll('dd').map(value => value.text())).toEqual(['4 Teams à 2', '6 Spiele', 'Host-Wahl', 'Keine', '30 s nach dem Clip', 'Winner takes all 3 / 0 / 0 / 0', '0 Spiele', 'Umfrage, 1 Vorschlag'])
      expect((page.get('input[readonly]').element as HTMLInputElement).value).toBe(created.inviteUrl)
      expect(page.find('nav[aria-label="Schritte"]').exists()).toBe(false)
    })
  })
})
