import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CreatePage from '~/pages/neu.vue'
import { kitty, signInAs } from './auth'
import { tooltipOf } from './tooltip'

// Step 5 of the stepper, the Selection mode (#145): the two open modes, the locked ones, the Glücksrad's
// options (Pseudo-Games, Vetos pro Partei) that follow the Team size until the Host sets them, and the
// Fertig summary. The other steps have their own cases in event-stepper.test.ts and create-event.test.ts.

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
const checked = (page: Page) => radios(page).map(radio => radio.attributes('aria-checked'))
const stepItems = (page: Page) => page.get('nav[aria-label="Schritte"]').findAll('li')
const switchOf = (page: Page, label: string) => page.findAll('[role="switch"]').find(sw => sw.get('b').text() === label)
const hideSwitch = (page: Page) => switchOf(page, 'Pseudo-Games')!
const previewSwitch = (page: Page) => switchOf(page, 'Pool vorher zeigen')
const vetoStepper = (page: Page) => page.findAll('[role="spinbutton"]').find(stepper => stepper.attributes('aria-label') === 'Vetos pro Partei')

async function next(page: Page, times = 1) {
  for (let i = 0; i < times; i++) await cta(page).trigger('click')
}

async function click(page: Page, label: string, times: number) {
  for (let i = 0; i < times; i++) await button(page, label).trigger('click')
}

/** Names the Session and stands on the Selection mode step (step 5 of 8). */
async function toModeStep(page: Page) {
  await page.get('input[type="text"]').setValue('Freitags-Zocken')
  await next(page, 4)
}

/** Goes from the Selection mode step to the Sessions step (past the two pools) and fills the one Date, so „Event erstellen“ is ready. */
async function toLastStep(page: Page) {
  await next(page, 3)
  await page.get('[role="group"]').findAll('input')[0]!.setValue('30.10.2090')
  await page.get('[role="group"]').findAll('input')[1]!.setValue('2030')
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

describe('the Selection mode step', () => {
  beforeEach(() => {
    useState('toasts').value = []
  })

  it('is step 5 of 7, between the points and the pool', async () => {
    const page = await mountCreate()
    await toModeStep(page)

    expect(page.get('h1').text()).toContain('Schritt 5 von 7')
    expect(page.get('h1').text()).toContain('Wie wird das nächste Spiel bestimmt?')
    expect(stepItems(page).map(item => item.text())).toEqual(['✓ Name', '✓ Format', '✓ Anzahl Spiele', '✓ Punkte', '5 Auswahlmodus', '6 Spielepool', '7 Termin'])
  })

  // Loser's Advantage is no mode any more (#666): it is an option of the Lucky Wheel, and its card went with the Selection mode's value.
  it('offers all four modes in the design’s order, with Host-Wahl chosen', async () => {
    const page = await mountCreate()
    await toModeStep(page)

    expect(radios(page).map(radio => radio.get('b').text())).toEqual([
      'Host-Wahl',
      'Glücksrad',
      'Pick & Ban',
      'Loser’s Pick',
    ])
    expect(checked(page)).toEqual(['true', 'false', 'false', 'false'])
  })

  // Loser's Pick is open since #1064 (spec #1060 story 22); Pick & Ban stays „Bald verfügbar“.
  it('locks Pick & Ban alone as „Bald verfügbar“', async () => {
    const page = await mountCreate()
    await toModeStep(page)

    expect(radios(page).map(radio => radio.attributes('aria-disabled'))).toEqual([undefined, undefined, 'true', undefined])
    expect(radios(page)[2]!.text()).toContain('Bald verfügbar')
    expect(radios(page)[3]!.text()).not.toContain('Bald verfügbar')

    await radios(page)[2]!.trigger('click')
    expect(checked(page)).toEqual(['true', 'false', 'false', 'false'])
  })

  it('skips the locked mode with the arrow keys', async () => {
    const page = await mountCreate()
    await toModeStep(page)

    await radios(page)[0]!.trigger('keydown', { key: 'ArrowDown' })
    expect(checked(page)).toEqual(['false', 'true', 'false', 'false'])

    await radios(page)[1]!.trigger('keydown', { key: 'ArrowDown' })
    expect(checked(page)).toEqual(['false', 'false', 'false', 'true'])
  })

  // Loser's Pick (#1064, spec #1060 stories 22 to 24 and 39): the Game pool is open to every Member, so „Pool vorher zeigen“ is on and locked and
  // „Pseudo-Games“ is not offered, each with its reason; the Vetoes start as the Glücksrad's.
  describe('Loser’s Pick', () => {
    async function toLoserPick(page: Page) {
      await toModeStep(page)
      await radios(page)[3]!.trigger('click')
    }

    it('opens the card and chooses it', async () => {
      const page = await mountCreate()
      await toLoserPick(page)

      expect(checked(page)).toEqual(['false', 'false', 'false', 'true'])
    })

    it('keeps „Pool vorher zeigen“ on and locked, with the reason', async () => {
      const page = await mountCreate()
      await toLoserPick(page)

      expect(previewSwitch(page)!.attributes('aria-checked')).toBe('true')
      expect(previewSwitch(page)!.attributes('aria-disabled')).toBe('true')
      expect(previewSwitch(page)!.text()).toContain('Bei Loser’s Pick immer an: Wer aussucht, muss den Pool kennen.')
      await previewSwitch(page)!.trigger('click')
      expect(previewSwitch(page)!.attributes('aria-checked')).toBe('true')
    })

    it('offers no „Pseudo-Games“ and no „Loser’s Advantage“, and says why', async () => {
      const page = await mountCreate()
      await toLoserPick(page)

      expect(switchOf(page, 'Pseudo-Games')).toBeUndefined()
      expect(switchOf(page, 'Loser’s Advantage')).toBeUndefined()
      expect(page.text()).toContain('Pseudo-Games gibt es bei Loser’s Pick nicht: Wer aussucht, muss die echten Spiele sehen.')
    })

    it('starts the Vetoes as the Glücksrad does', async () => {
      const page = await mountCreate()
      await toLoserPick(page)

      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('3')
    })

    it('sends the mode with the Pool preview on, even after the Host turned it off for another mode, and without the wheel’s options', async () => {
      const saved = recordPost()
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')
      await hideSwitch(page).trigger('click')
      await radios(page)[3]!.trigger('click')
      await toLastStep(page)

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
      expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ settings: expect.objectContaining({ selectionMode: 'losers_pick', poolPreview: true, hiddenWheel: false, loserAdvantage: false, vetoAllowance: 3 }) }))
      expect(page.text()).toContain('Loser’s Pick')
    })

    it('explains the mode in the info column, without „letzten Platz“', async () => {
      const page = await mountCreate()
      await toLoserPick(page)

      const aside = page.get('aside[aria-label="Erklärung"]').text()
      expect(aside).toContain('Loser’s Pick')
      expect(aside).toContain('Das erste Spiel bestimmt das Glücksrad.')
      expect(aside).toContain('Danach sucht die Partei, die hinten liegt, das nächste Spiel aus dem Spielepool aus')
      expect(aside).not.toContain('letzten Platz')
      expect(aside).not.toContain('Pseudo-Games')
    })
  })

  // The locked modes carry „Bald verfügbar“ on their cards; the note that explained them is gone (#174).
  it('has no note under the group about the modes that are coming', async () => {
    const page = await mountCreate()
    await toModeStep(page)

    expect(page.text()).not.toContain('kommen bald')
    expect(page.text()).not.toContain('noch nicht wählen')
  })

  it('shows the hidden wheel switch only with the Glücksrad, and the Veto allowance with both modes', async () => {
    const page = await mountCreate()
    await toModeStep(page)

    expect(switchOf(page, 'Pseudo-Games')).toBeUndefined()
    expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('0')

    await radios(page)[1]!.trigger('click')

    expect(hideSwitch(page).attributes('aria-checked')).toBe('false')
    expect(hideSwitch(page).text()).toContain('Pseudo-Games')
    expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('3')

    await radios(page)[0]!.trigger('click')

    expect(switchOf(page, 'Pseudo-Games')).toBeUndefined()
    expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('0')
  })

  // Vetoes under Host pick (#1049, spec #1048 stories 1 and 2): the Glücksrad's field, from 0 to 9, starting at 0.
  describe('„Vetos pro Partei“ under Host-Wahl', () => {
    it('starts at 0 whatever the Team size, with the Glücksrad’s label and help, after „Pool vorher zeigen“', async () => {
      const page = await mountCreate()
      await page.get('input[type="text"]').setValue('Freitags-Zocken')
      await next(page)
      await click(page, 'Spielende pro Team: mehr', 2)
      await next(page, 3)

      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('0')
      expect(page.text()).toContain('Jede Partei hat ihre Vetos für das ganze Event.')
      const html = page.html()
      expect(html.indexOf('Pool vorher zeigen')).toBeLessThan(html.indexOf('Vetos pro Partei'))
    })

    it('stops at 0 and 9 and says why, as with the Glücksrad', async () => {
      const page = await mountCreate()
      await toModeStep(page)

      expect(await tooltipOf(button(page, 'Vetos pro Partei: weniger'))).toBe('Mindestens 0 Vetos.')

      await click(page, 'Vetos pro Partei: mehr', 12)
      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('9')
      expect(await tooltipOf(button(page, 'Vetos pro Partei: mehr'))).toBe('Höchstens 9 Vetos pro Partei.')
    })

    it('keeps its own number: the Glücksrad’s stays as the Host set it, and Host-Wahl’s comes back', async () => {
      const page = await mountCreate()
      await toModeStep(page)
      await click(page, 'Vetos pro Partei: mehr', 2)

      await radios(page)[1]!.trigger('click')
      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('3')
      await click(page, 'Vetos pro Partei: mehr', 1)

      await radios(page)[0]!.trigger('click')
      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('2')
      await radios(page)[1]!.trigger('click')
      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('4')
    })
  })

  // „Pool vorher zeigen“ (#225): on by default for Host-Wahl and the Glücksrad, off and disabled under „Pseudo-Games“.
  describe('Pool vorher zeigen', () => {
    it('is on by default, with Host-Wahl and with the Glücksrad, with its help', async () => {
      const page = await mountCreate()
      await toModeStep(page)

      expect(previewSwitch(page)!.attributes('aria-checked')).toBe('true')
      expect(previewSwitch(page)!.attributes('aria-disabled')).toBeUndefined()
      expect(previewSwitch(page)!.text()).toContain('Die Teilnehmenden sehen den Spielepool schon vorher.')

      await radios(page)[1]!.trigger('click')

      expect(previewSwitch(page)!.attributes('aria-checked')).toBe('true')
      expect(previewSwitch(page)!.text()).toContain('Die Teilnehmenden sehen den Spielepool schon vorher.')
    })

    it('sits right after „Pseudo-Games“ in the wheel’s box', async () => {
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')

      expect(page.findAll('[role="switch"]').map(sw => sw.get('b').text())).toEqual(['Pseudo-Games', 'Loser’s Advantage', 'Pool vorher zeigen', 'Handicap'])
      expect(hideSwitch(page).element.parentElement).toBe(previewSwitch(page)!.element.parentElement)
    })

    it('turns off and is disabled with the reason under „Pseudo-Games“', async () => {
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')

      await hideSwitch(page).trigger('click')

      expect(previewSwitch(page)!.attributes('aria-checked')).toBe('false')
      expect(previewSwitch(page)!.attributes('aria-disabled')).toBe('true')
      expect(previewSwitch(page)!.text()).toContain('Mit Pseudo-Games sieht niemand den Pool von Spielen.')
      await previewSwitch(page)!.trigger('click')
      expect(previewSwitch(page)!.attributes('aria-checked')).toBe('false')
    })

    it('stays off when „Pseudo-Games“ is turned off again, until the Host turns it on', async () => {
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')
      await hideSwitch(page).trigger('click')

      await hideSwitch(page).trigger('click')

      expect(hideSwitch(page).attributes('aria-checked')).toBe('false')
      expect(previewSwitch(page)!.attributes('aria-checked')).toBe('false')
      expect(previewSwitch(page)!.attributes('aria-disabled')).toBeUndefined()
      expect(previewSwitch(page)!.text()).not.toContain('Mit Pseudo-Games')

      await previewSwitch(page)!.trigger('click')
      expect(previewSwitch(page)!.attributes('aria-checked')).toBe('true')
    })

    it('stays off when „Pseudo-Games“ is turned off again after a detour through Host-Wahl, where the Host turned it on', async () => {
      const saved = recordPost()
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')
      await hideSwitch(page).trigger('click')
      await radios(page)[0]!.trigger('click')
      await previewSwitch(page)!.trigger('click')
      expect(previewSwitch(page)!.attributes('aria-checked')).toBe('true')
      await radios(page)[1]!.trigger('click')

      await hideSwitch(page).trigger('click')

      expect(previewSwitch(page)!.attributes('aria-checked')).toBe('false')
      await toLastStep(page)
      await cta(page).trigger('click')
      await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
      expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ settings: expect.objectContaining({ selectionMode: 'lucky_wheel', hiddenWheel: false, poolPreview: false }) }))
    })

    it('is sent with Host-Wahl and with the Glücksrad as the Host set it', async () => {
      const saved = recordPost()
      const page = await mountCreate()
      await toModeStep(page)
      await previewSwitch(page)!.trigger('click')
      await toLastStep(page)
      await cta(page).trigger('click')

      await vi.waitFor(() => expect(page.text()).toContain('Freitags-Zocken steht!'))
      expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ settings: expect.objectContaining({ selectionMode: 'admin_pick', poolPreview: false }) }))
      expect(page.text()).toContain('Host-Wahl, Spiele erst beim Setzen')
    })

    it('is sent on by default with the Glücksrad, and off under „Pseudo-Games“', async () => {
      const saved = recordPost()
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')
      await toLastStep(page)
      await cta(page).trigger('click')

      await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
      expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ settings: expect.objectContaining({ selectionMode: 'lucky_wheel', hiddenWheel: false, poolPreview: true }) }))
    })
  })

  // Loser's Advantage (#1063, spec #1060 stories 4 and 5): a switch of the Glücksrad beside „Pseudo-Games“. The two lock each other with the reason,
  // and neither is switched off by the other (decision 7).
  describe('Loser’s Advantage', () => {
    const advantageSwitch = (page: Page) => switchOf(page, 'Loser’s Advantage')

    it('is a switch of the Glücksrad only, off by default, right after „Pseudo-Games“', async () => {
      const page = await mountCreate()
      await toModeStep(page)
      expect(advantageSwitch(page)).toBeUndefined()

      await radios(page)[1]!.trigger('click')

      expect(page.findAll('[role="switch"]').map(sw => sw.get('b').text())).toEqual(['Pseudo-Games', 'Loser’s Advantage', 'Pool vorher zeigen', 'Handicap'])
      expect(advantageSwitch(page)!.attributes('aria-checked')).toBe('false')
      expect(advantageSwitch(page)!.text()).toContain('Wer hinten liegt, bannt vor jedem neuen Spiel eins vom Rad. Ab dem zweiten Spiel.')
    })

    it('locks „Pseudo-Games“ with the reason while it is on, and frees it again when it is off', async () => {
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')

      await advantageSwitch(page)!.trigger('click')

      expect(advantageSwitch(page)!.attributes('aria-checked')).toBe('true')
      expect(hideSwitch(page).attributes('aria-disabled')).toBe('true')
      expect(hideSwitch(page).text()).toContain('Geht nicht mit Loser’s Advantage: Wer bannt, muss sehen, was auf dem Rad ist.')
      await hideSwitch(page).trigger('click')
      expect(hideSwitch(page).attributes('aria-checked')).toBe('false')

      await advantageSwitch(page)!.trigger('click')

      expect(hideSwitch(page).attributes('aria-disabled')).toBeUndefined()
      expect(hideSwitch(page).text()).not.toContain('Geht nicht mit')
    })

    it('is locked with the reason while „Pseudo-Games“ is on, and stays off', async () => {
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')

      await hideSwitch(page).trigger('click')

      expect(advantageSwitch(page)!.attributes('aria-disabled')).toBe('true')
      expect(advantageSwitch(page)!.text()).toContain('Geht nicht mit Pseudo-Games: Wer bannt, muss sehen, was auf dem Rad ist.')
      await advantageSwitch(page)!.trigger('click')
      expect(advantageSwitch(page)!.attributes('aria-checked')).toBe('false')
      expect(hideSwitch(page).attributes('aria-checked')).toBe('true')
    })

    it('is sent with the Glücksrad, says so in the summary, and is not sent with Host-Wahl', async () => {
      const saved = recordPost()
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')
      await advantageSwitch(page)!.trigger('click')
      await toLastStep(page)

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
      expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ settings: expect.objectContaining({ selectionMode: 'lucky_wheel', hiddenWheel: false, loserAdvantage: true }) }))
      expect(page.text()).toContain('Glücksrad · Loser’s Advantage')
    })

    it('stays in the draft under Host-Wahl but is sent off there', async () => {
      const saved = recordPost()
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')
      await advantageSwitch(page)!.trigger('click')
      await radios(page)[0]!.trigger('click')
      expect(advantageSwitch(page)).toBeUndefined()
      await toLastStep(page)

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
      expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ settings: expect.objectContaining({ selectionMode: 'admin_pick', loserAdvantage: false }) }))
    })

    it('is explained in the Glücksrad’s info column', async () => {
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')

      const aside = page.get('aside[aria-label="Erklärung"]').text()
      expect(aside).toContain('Loser’s Advantage')
      expect(aside).toContain('Wer nach dem letzten Ergebnis hinten liegt, darf vor dem nächsten Spiel eins vom Glücksrad bannen')
      expect(aside).not.toContain('letzten Platz')
    })
  })

  it('shows the explanation of the chosen mode in the info column', async () => {
    const page = await mountCreate()
    await toModeStep(page)

    // Host-Wahl says what holds with and without Vetoes (#1049, spec #1048 story 14), no more „keine Vetos“.
    const admin = page.get('aside[aria-label="Erklärung"]').text()
    expect(admin).toContain('Du als Host bestimmst jedes Spiel selbst.')
    expect(admin).toContain('Ohne Vetos steht jedes Spiel, das du setzt.')
    expect(admin).toContain('Gibst du den Parteien Vetos, kann jede Partei ein Spiel, das du setzt, während des Clips und noch 30 Sekunden danach ablehnen.')
    expect(admin).toContain('Die Teilnehmenden sehen die Zahl der Vetos erst, wenn die erste Session startet.')
    expect(admin).not.toContain('keine Vetos')

    await radios(page)[1]!.trigger('click')

    const aside = page.get('aside[aria-label="Erklärung"]')
    expect(aside.text()).toContain('Glücksrad')
    expect(aside.text()).toContain('Du legst Spiele auf das Glücksrad und drehst es.')
    expect(aside.text()).toContain('Pseudo-Games')
    expect(aside.text()).toContain('Du als Host siehst bei Pseudo-Games die echten Spiele trotzdem, auch wenn du mitspielst.')
  })

  it('keeps the Glücksrad options while Host-Wahl is chosen, and restores them when the Glücksrad comes back', async () => {
    const page = await mountCreate()
    await toModeStep(page)
    await radios(page)[1]!.trigger('click')
    await hideSwitch(page).trigger('click')
    await page.get('button[aria-label="Vetos pro Partei: weniger"]').trigger('click')
    await page.get('button[aria-label="Vetos pro Partei: weniger"]').trigger('click')

    await radios(page)[0]!.trigger('click')
    await radios(page)[1]!.trigger('click')

    expect(hideSwitch(page).attributes('aria-checked')).toBe('true')
    expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('1')
  })

  describe('the Veto allowance follows the Team size until the Host sets it', () => {
    it('moves an untouched allowance from 3 to 5 with the Team size, and keeps it at 2 after the Host sets it', async () => {
      const page = await mountCreate()
      await page.get('input[type="text"]').setValue('Freitags-Zocken')
      await next(page)
      await click(page, 'Spielende pro Team: mehr', 2)
      expect(page.findAll('[role="spinbutton"]')[1]!.attributes('aria-valuenow')).toBe('5')

      await next(page, 3)
      await radios(page)[1]!.trigger('click')
      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('5')

      await click(page, 'Vetos pro Partei: weniger', 3)
      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('2')

      await stepItems(page)[1]!.get('button').trigger('click')
      await click(page, 'Spielende pro Team: weniger', 1)
      await next(page, 3)

      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('2')
    })

    it('still follows the Team size while the Host has not touched it', async () => {
      const page = await mountCreate()
      await page.get('input[type="text"]').setValue('Freitags-Zocken')
      await next(page)
      await click(page, 'Spielende pro Team: mehr', 3)
      await next(page, 3)

      await radios(page)[1]!.trigger('click')

      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('6')
    })

    it('stops the Veto allowance at 0 and 9 and says why', async () => {
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')

      await click(page, 'Vetos pro Partei: weniger', 5)
      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('0')
      expect(await tooltipOf(button(page, 'Vetos pro Partei: weniger'))).toBe('Mindestens 0 Vetos.')

      await click(page, 'Vetos pro Partei: mehr', 12)
      expect(vetoStepper(page)!.attributes('aria-valuenow')).toBe('9')
      expect(await tooltipOf(button(page, 'Vetos pro Partei: mehr'))).toBe('Höchstens 9 Vetos pro Partei.')
    })
  })

  describe('Event erstellen', () => {
    it('sends the Glücksrad with the hidden wheel and the Veto allowance the Host set', async () => {
      const saved = recordPost()
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')
      await hideSwitch(page).trigger('click')
      await click(page, 'Vetos pro Partei: weniger', 1)
      await toLastStep(page)

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(page.text()).toContain('Freitags-Zocken steht!'))
      expect(saved).toHaveBeenCalledWith(expect.objectContaining({
        settings: expect.objectContaining({ selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 2, poolPreview: false }),
      }))
      expect(page.text()).toContain('2 Teams à 3, Glücksrad (verdeckt), 10 Spiele.')
      const list = page.get('dl')
      expect(list.findAll('dt').map(term => term.text())).toEqual(['Format', 'Spiele', 'Auswahl', 'Vetos', 'Punkte', 'Pool', 'Termin'])
      expect(list.findAll('dd').map(value => value.text())).toEqual([
        '2 Teams à 3',
        '10 Spiele',
        'Glücksrad (verdeckt)',
        '2 pro Partei',
        'Linear 1 / 0',
        '0 Spiele',
        'Umfrage, 1 Vorschlag',
      ])
    })

    it('sends Host-Wahl without the Hidden wheel, and with no Vetoes until the Host sets some', async () => {
      const saved = recordPost()
      const page = await mountCreate()
      await toModeStep(page)
      await radios(page)[1]!.trigger('click')
      await hideSwitch(page).trigger('click')
      await radios(page)[0]!.trigger('click')
      await toLastStep(page)

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(page.text()).toContain('Freitags-Zocken steht!'))
      expect(saved).toHaveBeenCalledWith(expect.objectContaining({
        settings: expect.objectContaining({ selectionMode: 'admin_pick', hiddenWheel: false, vetoAllowance: 0 }),
      }))
      const list = page.get('dl')
      const row = list.findAll('dt').findIndex(term => term.text() === 'Vetos')
      expect(list.findAll('dd')[row]!.text()).toBe('Keine')
    })

    it('sends Host-Wahl with the Veto allowance the Host set (#1049)', async () => {
      const saved = recordPost()
      const page = await mountCreate()
      await toModeStep(page)
      await click(page, 'Vetos pro Partei: mehr', 2)
      await toLastStep(page)

      await cta(page).trigger('click')

      await vi.waitFor(() => expect(page.text()).toContain('Freitags-Zocken steht!'))
      expect(saved).toHaveBeenCalledWith(expect.objectContaining({
        settings: expect.objectContaining({ selectionMode: 'admin_pick', hiddenWheel: false, vetoAllowance: 2 }),
      }))
      expect(page.get('dl').findAll('dd').map(value => value.text())).toContain('2 pro Partei')
    })
  })
})
