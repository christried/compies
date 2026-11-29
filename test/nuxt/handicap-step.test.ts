import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import type { Component } from 'vue'
import StepFormat from '~/components/setup/StepFormat.vue'
import StepMode from '~/components/setup/StepMode.vue'
import { newDraft, type EventDraft, type StepLocks } from '~/utils/setup/event-draft'
import { TEAM_SIZE_MAX } from '~~/shared/settings'
import { TEAM_WORD_MAX } from '~~/shared/team-word'
import { memberView } from './event-page'
import { tooltipOf } from './tooltip'

// The Handicap in the Selection mode step (#1050, spec #1048 stories 16 to 21): the switch beside „Vetos pro Partei“, one stepper per team with
// its Team chip (the colour's name in the setup, the Team name in the settings), every team starting at the common number, each team's floor
// with the line that says why, and the one field back when the switch goes off.

type Page = VueWrapper

const mounted: Page[] = []
afterEach(() => {
  mounted.splice(0).forEach(page => page.unmount())
})

/** A Lucky Wheel draft of three teams à 2 with a common number of 2. */
function wheelDraft(over: Partial<EventDraft['settings']> = {}): EventDraft {
  const draft = newDraft()
  return { ...draft, settings: { ...draft.settings, selectionMode: 'lucky_wheel', teamCount: 3, teamSize: 2, ...over }, vetoAllowance: 2 }
}

/** The step on its own, with its draft as a v-model: `draft()` is the draft as the step last set it. */
async function mountStep(start: EventDraft, locks?: StepLocks, step: Component = StepMode) {
  let current = start
  const page: Page = await mountSuspended(step, {
    props: {
      'modelValue': start,
      locks,
      'onUpdate:modelValue': async (next: EventDraft) => {
        current = next
        await page.setProps({ modelValue: next })
      },
    },
    attachTo: document.body,
  })
  mounted.push(page)
  return { page, draft: () => current }
}

const handicapSwitch = (page: Page) => page.findAll('[role="switch"]').find(sw => sw.text().includes('Handicap'))!
const spinbuttons = (page: Page) => page.findAll('[role="spinbutton"]')
const spinOf = (page: Page, label: string) => spinbuttons(page).find(spin => spin.attributes('aria-label') === label)
const button = (page: Page, label: string) => page.get(`button[aria-label="${label}"]`)
/** Each team's row: the name on its chip and its number. */
const teamRows = (page: Page) => page.findAll('[data-team-vetoes]').map(row => [row.get('[data-team-name]').text(), row.get('[role="spinbutton"]').text()])

describe('the Handicap in the Selection mode step (#1050)', () => {
  it('has the switch „Handicap“ beside „Vetos pro Partei“, off, with the one field', async () => {
    const { page } = await mountStep(wheelDraft())

    const sw = handicapSwitch(page)
    expect(sw.attributes('aria-checked')).toBe('false')
    expect(spinOf(page, 'Vetos pro Partei')?.text()).toBe('2')
    expect(teamRows(page)).toEqual([])
  })

  it('shows one stepper per team with its chip once it is on, every team at the common number, and no common field', async () => {
    const { page, draft } = await mountStep(wheelDraft())

    await handicapSwitch(page).trigger('click')

    expect(handicapSwitch(page).attributes('aria-checked')).toBe('true')
    expect(teamRows(page)).toEqual([['Team Rot', '2'], ['Team Orange', '2'], ['Team Gelb', '2']])
    expect(spinOf(page, 'Vetos pro Partei')).toBeUndefined()
    expect(draft().settings.handicap).toEqual([2, 2, 2])
  })

  it('starts every team at Host-Wahl\'s own number under Host-Wahl, and brings that number back when turned off', async () => {
    const { page, draft } = await mountStep({ ...wheelDraft({ selectionMode: 'admin_pick' }), hostPickVetoAllowance: 1 })

    await handicapSwitch(page).trigger('click')
    expect(teamRows(page)).toEqual([['Team Rot', '1'], ['Team Orange', '1'], ['Team Gelb', '1']])
    await button(page, 'Vetos für Team Rot: mehr').trigger('click')
    expect(draft().settings.handicap).toEqual([2, 1, 1])

    await handicapSwitch(page).trigger('click')
    expect(draft().settings.handicap).toBeNull()
    expect(spinOf(page, 'Vetos pro Partei')?.text()).toBe('1')
  })

  it('changes one team\'s number from 0 to 9 and leaves the others', async () => {
    const { page, draft } = await mountStep(wheelDraft({ handicap: [2, 2, 2] }))

    await button(page, 'Vetos für Team Orange: mehr').trigger('click')
    await button(page, 'Vetos für Team Gelb: weniger').trigger('click')

    expect(draft().settings.handicap).toEqual([2, 3, 1])
    const orange = spinOf(page, 'Vetos für Team Orange')!
    expect([orange.attributes('aria-valuemin'), orange.attributes('aria-valuemax')]).toEqual(['0', '9'])
  })

  it('shows each team with its Team name in the settings, and the colour\'s name for a team without one', async () => {
    const { page } = await mountStep(wheelDraft({ handicap: [1, 2, 3] }), { teams: [{ position: 1, name: 'Die Kekse' }, { position: 2, name: null }, { position: 3, name: 'Nachteulen' }] })

    expect(teamRows(page)).toEqual([['Die Kekse', '1'], ['Team Orange', '2'], ['Nachteulen', '3']])
    expect(spinOf(page, 'Vetos für Die Kekse')?.text()).toBe('1')
  })

  it('shows the longest Team name allowed whole, on the chip, in the stepper\'s name and in the floor\'s line', async () => {
    // TEAM_SIZE_MAX words of TEAM_WORD_MAX characters, joined by spaces.
    const longest = Array.from({ length: TEAM_SIZE_MAX }, () => 'W'.repeat(TEAM_WORD_MAX)).join(' ')
    const floors = { teamSize: 1, vetoAllowance: 1, handicap: [1, 0, 0], gameCount: 0 }
    const { page } = await mountStep(wheelDraft({ handicap: [1, 2, 3] }), { floors, teams: [{ position: 1, name: longest }, { position: 2, name: null }, { position: 3, name: null }] })

    expect(teamRows(page)).toEqual([[longest, '1'], ['Team Orange', '2'], ['Team Gelb', '3']])
    expect(spinOf(page, `Vetos für ${longest}`)?.text()).toBe('1')
    expect(await tooltipOf(button(page, `Vetos für ${longest}: weniger`))).toBe(`${longest} hat schon 1 Veto eingesetzt.`)
  })

  it('keeps a team\'s number from going below the Vetoes that team has cast, and says why', async () => {
    const floors = { teamSize: 1, vetoAllowance: 2, handicap: [2, 1, 0], gameCount: 0 }
    const { page, draft } = await mountStep(wheelDraft({ handicap: [2, 3, 0] }), { floors })

    const red = button(page, 'Vetos für Team Rot: weniger')
    expect(red.attributes('aria-disabled')).toBe('true')
    expect(await tooltipOf(red)).toBe('Team Rot hat schon 2 Vetos eingesetzt.')
    await red.trigger('click')
    expect(draft().settings.handicap).toEqual([2, 3, 0])

    expect(spinOf(page, 'Vetos für Team Orange')!.attributes('aria-valuemin')).toBe('1')
    await button(page, 'Vetos für Team Orange: weniger').trigger('click')
    await button(page, 'Vetos für Team Orange: weniger').trigger('click')
    expect(draft().settings.handicap).toEqual([2, 1, 0])
    expect(await tooltipOf(button(page, 'Vetos für Team Orange: weniger'))).toBe('Team Orange hat schon 1 Veto eingesetzt.')
    expect(await tooltipOf(button(page, 'Vetos für Team Gelb: weniger'))).toBe('Mindestens 0 Vetos.')
  })

  it('brings back the one field at the common number when it is turned off', async () => {
    const { page, draft } = await mountStep(wheelDraft({ handicap: [4, 0, 1] }))

    await handicapSwitch(page).trigger('click')

    expect(draft().settings.handicap).toBeNull()
    expect(teamRows(page)).toEqual([])
    expect(spinOf(page, 'Vetos pro Partei')?.text()).toBe('2')
  })

  it('raises the common number to the most Vetoes a team has cast when it is turned off below it', async () => {
    const floors = { teamSize: 1, vetoAllowance: 3, handicap: [3, 0, 0], gameCount: 0 }
    const { page, draft } = await mountStep(wheelDraft({ handicap: [4, 0, 1] }), { floors })

    await handicapSwitch(page).trigger('click')

    expect(draft().settings.handicap).toBeNull()
    expect(spinOf(page, 'Vetos pro Partei')?.text()).toBe('3')
  })

  it('locks the switch and every team\'s number while a game is being drawn', async () => {
    const drawing = 'Gesperrt, solange ein Spiel gezogen wird.'
    const { page, draft } = await mountStep(wheelDraft({ handicap: [2, 2, 2] }), { drawing })

    expect(handicapSwitch(page).attributes('aria-disabled')).toBe('true')
    await handicapSwitch(page).trigger('click')
    await button(page, 'Vetos für Team Rot: mehr').trigger('click')

    expect(draft().settings.handicap).toEqual([2, 2, 2])
    expect(spinOf(page, 'Vetos für Team Rot')!.attributes('aria-disabled')).toBe('true')
  })
})

describe('the Handicap in the Format step (#1050)', () => {
  it('starts a team added by a raised team count at the common number, and drops a removed team\'s number', async () => {
    const { page, draft } = await mountStep({ ...wheelDraft({ handicap: [0, 5, 1] }), vetoAllowance: null }, undefined, StepFormat)

    await button(page, 'Anzahl Teams: mehr').trigger('click')
    // The common number follows the Team size until the Host sets it: max(3, 2) = 3.
    expect(draft().settings.handicap).toEqual([0, 5, 1, 3])

    await button(page, 'Anzahl Teams: weniger').trigger('click')
    await button(page, 'Anzahl Teams: weniger').trigger('click')
    expect(draft().settings.handicap).toEqual([0, 5])
  })
})

// Free-for-all (#1055, spec #1053 stories 8 and 28): one row per Player, named by the Player, or by the colour's name while the Seat is free.
describe('the Handicap in free-for-all', () => {
  const ffaDraft = (handicap: number[]): EventDraft => wheelDraft({ format: 'ffa', teamSize: 1, handicap })
  const floors = { teamSize: 1, vetoAllowance: 1, handicap: [0, 1, 0], gameCount: 0 }

  it('names each Party by its colour in the setup, and calls the list „Vetos pro Person“', async () => {
    const { page } = await mountStep(ffaDraft([1, 1, 1]))

    expect(teamRows(page)).toEqual([['Rot', '1'], ['Orange', '1'], ['Gelb', '1']])
    expect(page.find('ul[aria-label="Vetos pro Person"]').exists()).toBe(true)
    expect(page.text()).not.toContain('Team')
  })

  it('names each Party by its Player in the settings, a free Seat by its colour, and says the Player\'s floor', async () => {
    const members = [memberView({ id: 'a1', name: 'Kiki', zone: 'team', team: 2 }), memberView({ id: 'b2', name: 'Lou', zone: 'stands', team: null })]
    const { page } = await mountStep(ffaDraft([1, 1, 0]), { format: 'ffa', floors, members, teams: [1, 2, 3].map(position => ({ position, name: null })) })

    expect(teamRows(page)).toEqual([['Rot', '1'], ['Kiki', '1'], ['Gelb', '0']])
    expect(await tooltipOf(button(page, 'Vetos für Kiki: weniger'))).toBe('Kiki hat schon 1 Veto eingesetzt.')
  })

  it('names the Parties by their colours while the draft switches to free-for-all, since every Seat empties on the save', async () => {
    const members = [memberView({ id: 'a1', name: 'Kiki', zone: 'team', team: 2 })]
    const { page } = await mountStep(ffaDraft([1, 1, 1]), { format: 'teams', members, teams: [1, 2, 3].map(position => ({ position, name: null })) })

    expect(teamRows(page)).toEqual([['Rot', '1'], ['Orange', '1'], ['Gelb', '1']])
  })
})
