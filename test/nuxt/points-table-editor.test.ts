import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import PointsTableEditor from '~/components/setup/PointsTableEditor.vue'
import type { Format, PointsTable } from '~~/shared/settings'

// PointsTableEditor (02-components § PointsTableEditor): the preset cards, one row per team, and for a custom
// table a NumberStepper per row with the rising-place error linked to its row.

function mountEditor(modelValue: PointsTable, teamCount: number, format?: Format) {
  return mountSuspended(PointsTableEditor, { props: { modelValue, teamCount, format } })
}

const radios = (page: Awaited<ReturnType<typeof mountEditor>>) => page.findAll('[role="radio"]')

describe('PointsTableEditor', () => {
  it('shows the presets with the values they really have for this team count', async () => {
    const page = await mountEditor({ preset: 'linear', values: [3, 2, 1, 0] }, 4)

    expect(radios(page).map(radio => radio.attributes('aria-checked'))).toEqual(['true', 'false', 'false'])
    expect(radios(page)[0]!.text()).toContain('Linear')
    expect(radios(page)[0]!.text()).toContain('3 / 2 / 1 / 0')
    expect(radios(page)[1]!.text()).toContain('Winner takes all')
    expect(radios(page)[1]!.text()).toContain('3 / 0 / 0 / 0. Nur der Sieg zählt.')
    expect(radios(page)[2]!.text()).toContain('Eigene Tabelle')
  })

  it('lists one row per team with its points', async () => {
    const page = await mountEditor({ preset: 'linear', values: [3, 2, 1, 0] }, 4)

    const rows = page.findAll('[data-testid="points-row"]')
    expect(rows.map(row => row.text())).toEqual(['11. Platz3', '22. Platz2', '33. Platz1', '44. Platz0'])
    expect(page.find('[role="spinbutton"]').exists()).toBe(false)
  })

  it('heads the table by the teams in Teams and by the Players in free-for-all (#1055)', async () => {
    expect((await mountEditor({ preset: 'linear', values: [3, 2, 1, 0] }, 4)).text()).toContain('So sieht’s aus bei 4 Teams')

    const ffa = await mountEditor({ preset: 'linear', values: [3, 2, 1, 0] }, 4, 'ffa')
    expect(ffa.text()).toContain('So sieht’s aus bei 4 Spielenden')
    expect(ffa.text()).not.toContain('Team')
  })

  it('emits the table of a chosen preset', async () => {
    const page = await mountEditor({ preset: 'linear', values: [3, 2, 1, 0] }, 4)

    await radios(page)[1]!.trigger('click')

    expect(page.emitted('update:modelValue')).toEqual([[{ preset: 'winner_takes_all', values: [3, 0, 0, 0] }]])
  })

  it('starts a custom table from the values on screen', async () => {
    const page = await mountEditor({ preset: 'linear', values: [3, 2, 1, 0] }, 4)

    await radios(page)[2]!.trigger('click')

    expect(page.emitted('update:modelValue')).toEqual([[{ preset: 'custom', values: [3, 2, 1, 0] }]])
  })

  it('edits a custom table with a stepper per place', async () => {
    const page = await mountEditor({ preset: 'custom', values: [3, 2, 1, 0] }, 4)

    const steppers = page.findAll('[role="spinbutton"]')
    expect(steppers.map(stepper => stepper.attributes('aria-label'))).toEqual(['Punkte für Platz 1', 'Punkte für Platz 2', 'Punkte für Platz 3', 'Punkte für Platz 4'])

    await page.get('button[aria-label="Punkte für Platz 2: mehr"]').trigger('click')

    expect(page.emitted('update:modelValue')).toEqual([[{ preset: 'custom', values: [3, 3, 1, 0] }]])
  })

  it('stops the points at 0 and 99', async () => {
    const page = await mountEditor({ preset: 'custom', values: [99, 0] }, 2)

    expect(page.get('button[aria-label="Punkte für Platz 1: mehr"]').attributes('aria-disabled')).toBe('true')
    expect(page.get('button[aria-label="Punkte für Platz 2: weniger"]').attributes('aria-disabled')).toBe('true')
  })

  it('says which place earns more than the place above, and links the message to that row', async () => {
    const page = await mountEditor({ preset: 'custom', values: [5, 3, 4, 0] }, 4)

    const alert = page.get('[role="alert"]')
    expect(alert.text()).toBe('Platz 3 kann nicht mehr Punkte bekommen als Platz 2.')
    const row = page.findAll('[data-testid="points-row"]')[2]!
    expect(row.get('[role="spinbutton"]').attributes('aria-describedby')).toBe(alert.attributes('id'))
    expect(page.findAll('[data-testid="points-row"]')[1]!.get('[role="spinbutton"]').attributes('aria-describedby')).toBeUndefined()
  })

  it('shows no error for equal places that still fall below the first, or for a preset', async () => {
    expect((await mountEditor({ preset: 'custom', values: [5, 5, 5, 4] }, 4)).find('[role="alert"]').exists()).toBe(false)
    expect((await mountEditor({ preset: 'linear', values: [2, 1, 0] }, 3)).find('[role="alert"]').exists()).toBe(false)
  })

  it('says when every place earns the same, and links the message to the last place (#175)', async () => {
    const page = await mountEditor({ preset: 'custom', values: [3, 3, 3] }, 3)

    const alert = page.get('[role="alert"]')
    expect(alert.text()).toBe('Mindestens ein Platz muss weniger Punkte bekommen als Platz 1, sonst zählt die Platzierung nicht.')
    const rows = page.findAll('[data-testid="points-row"]')
    expect(rows[2]!.get('[role="spinbutton"]').attributes('aria-describedby')).toBe(alert.attributes('id'))
    expect(rows[1]!.get('[role="spinbutton"]').attributes('aria-describedby')).toBeUndefined()
  })

  it('shows no flat error for a preset, whose places always fall', async () => {
    expect((await mountEditor({ preset: 'winner_takes_all', values: [2, 0, 0] }, 3)).find('[role="alert"]').exists()).toBe(false)
  })
})
