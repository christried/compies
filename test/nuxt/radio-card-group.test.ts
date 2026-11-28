import { Crown, Lock, Swords, Users } from '@lucide/vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import RadioCardGroup from '~/components/form/RadioCardGroup.vue'

// RadioCardGroup (02-components § RadioCardGroup): big choice cards in a radio group. A locked option shows
// „Bald verfügbar“, carries aria-disabled and can be chosen neither by click nor by keyboard.

const options = [
  { value: 'ffa', label: 'Jeder gegen jeden', desc: 'Jede Person ist eine eigene Partei.', icon: Users, locked: true },
  { value: 'teams', label: 'Teams', desc: '2 bis 8 gleich große Teams.', icon: Users },
  { value: 'bracket', label: 'Turnierbaum', desc: 'K.-o.-Runden.', icon: Swords, locked: true },
  { value: 'cup', label: 'Pokal', desc: 'Ein Pokal.', icon: Crown },
  { value: 'league', label: 'Liga', desc: 'Spieltage.', icon: Lock, locked: true },
]

function mountGroup(modelValue = 'teams') {
  return mountSuspended(RadioCardGroup, { props: { modelValue, options, label: 'Format' } })
}

const radios = (page: Awaited<ReturnType<typeof mountGroup>>) => page.findAll('[role="radio"]')

describe('RadioCardGroup', () => {
  it('is a radio group with the selected card checked and the others not', async () => {
    const page = await mountGroup()

    expect(page.get('[role="radiogroup"]').attributes('aria-label')).toBe('Format')
    expect(radios(page).map(radio => radio.attributes('aria-checked'))).toEqual(['false', 'true', 'false', 'false', 'false'])
    expect(radios(page)[1]!.text()).toContain('Teams')
    expect(radios(page)[1]!.text()).toContain('2 bis 8 gleich große Teams.')
  })

  it('selects an option by click', async () => {
    const page = await mountGroup('cup')

    await radios(page)[1]!.trigger('click')

    expect(page.emitted('update:modelValue')).toEqual([['teams']])
  })

  it('shows locked options with „Bald verfügbar“ and aria-disabled, and ignores a click on them', async () => {
    const page = await mountGroup()

    const locked = radios(page)[0]!
    expect(locked.attributes('aria-disabled')).toBe('true')
    expect(locked.text()).toContain('Bald verfügbar')
    expect(radios(page)[1]!.attributes('aria-disabled')).toBeUndefined()
    expect(radios(page)[1]!.text()).not.toContain('Bald verfügbar')
    expect(page.get(`[id="${locked.attributes('aria-describedby')}"]`).text()).toContain('Bald verfügbar')

    await locked.trigger('click')
    expect(page.emitted('update:modelValue')).toBeUndefined()
  })

  it('moves with the arrow keys, skipping locked options and wrapping around', async () => {
    const page = await mountGroup('teams')

    await radios(page)[1]!.trigger('keydown', { key: 'ArrowDown' })
    expect(page.emitted('update:modelValue')).toEqual([['cup']])

    await page.setProps({ modelValue: 'cup' })
    await radios(page)[3]!.trigger('keydown', { key: 'ArrowRight' })
    expect(page.emitted('update:modelValue')?.at(-1)).toEqual(['teams'])

    await radios(page)[3]!.trigger('keydown', { key: 'ArrowUp' })
    expect(page.emitted('update:modelValue')?.at(-1)).toEqual(['teams'])
    await radios(page)[1]!.trigger('keydown', { key: 'ArrowLeft' })
    expect(page.emitted('update:modelValue')?.at(-1)).toEqual(['cup'])
  })

  it('has the selected card as its one tab stop, never a locked one', async () => {
    const page = await mountGroup('cup')
    expect(radios(page).map(radio => radio.attributes('tabindex'))).toEqual(['-1', '-1', '-1', '0', '-1'])

    const none = await mountGroup('')
    expect(radios(none).map(radio => radio.attributes('tabindex'))).toEqual(['-1', '0', '-1', '-1', '-1'])
  })
})

// A locked group (#147): the Event is running, so the choice cannot change; the chosen card stays chosen.
describe('RadioCardGroup with a lockedReason', () => {
  function mountLocked() {
    return mountSuspended(RadioCardGroup, { props: { modelValue: 'teams', options: options.filter(option => !option.locked), label: 'Format', lockedReason: 'Gesperrt, weil es läuft.' } })
  }

  it('keeps the chosen card chosen, marks every card aria-disabled and describes them by the reason', async () => {
    const page = await mountLocked()

    expect(radios(page).map(radio => radio.attributes('aria-checked'))).toEqual(['true', 'false'])
    expect(radios(page).every(radio => radio.attributes('aria-disabled') === 'true')).toBe(true)
    const reasonId = radios(page)[0]!.attributes('aria-describedby')!
    expect(page.get(`#${reasonId}`).text()).toBe('Gesperrt, weil es läuft.')
  })

  it('chooses nothing by click or by arrow key', async () => {
    const page = await mountLocked()

    await radios(page)[1]!.trigger('click')
    await radios(page)[0]!.trigger('keydown', { key: 'ArrowRight' })

    expect(page.emitted('update:modelValue')).toBeUndefined()
  })
})

// A planned option shows „Bald verfügbar“ as a bold line under its title, lock included, not as a pill (#350).
describe('RadioCardGroup planned line (#350)', () => {
  it('shows no pill anywhere in the group', async () => {
    const page = await mountGroup()

    expect(page.findAll('.rounded-pill')).toHaveLength(0)
  })

  it('puts the bold lock line between the title and the description, with no border', async () => {
    const page = await mountGroup()

    const locked = radios(page)[0]!
    const line = page.get(`[id="${locked.attributes('aria-describedby')}"]`)
    expect(line.text()).toContain('Bald verfügbar')
    expect(line.classes()).toContain('font-bold')
    expect(line.classes().some(name => name.startsWith('border'))).toBe(false)
    expect(line.element.previousElementSibling).toBe(locked.get('b').element)
    expect(line.element.nextElementSibling!.textContent).toBe('Jede Person ist eine eigene Partei.')
    expect(line.find('svg').exists()).toBe(true)
  })

  it('gives the description the whole text column, under the line', async () => {
    const page = await mountGroup()

    const locked = radios(page)[0]!
    const description = locked.findAll('span').find(span => span.text() === 'Jede Person ist eine eigene Partei.')!
    expect(description.element.parentElement).toBe(locked.get('b').element.parentElement)
  })

  it('shows no line on a card that is open', async () => {
    const page = await mountGroup()

    const open = radios(page)[1]!
    expect(open.text()).not.toContain('Bald verfügbar')
    expect(open.attributes('aria-describedby')).toBeUndefined()
  })
})
