import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import TeamChip from '~/components/common/TeamChip.vue'
import { tooltipOf } from './tooltip'

// A Team's label (02-components § TeamChip) names its Team in the app's tooltip (#1039): the chip with the name shows it only while the name is
// cut with „…“; the compact chip, the mark alone, always, as it shows no name.
const NAME = 'Wilde Gurken'

describe('TeamChip\'s tooltip (#1039)', () => {
  it('shows a cut name in full, and a whole one in none', async () => {
    const chip = await mountSuspended(TeamChip, { props: { team: 3, name: NAME } })
    const name = chip.get('[data-team-name]')

    expect(await tooltipOf(name, { cut: true })).toBe(NAME)
    expect(await tooltipOf(name)).toBeNull()
  })

  it('names the Team on the compact chip, which shows the mark alone', async () => {
    const chip = await mountSuspended(TeamChip, { props: { team: 3, name: NAME, compact: true } })

    expect(chip.find('[data-team-name]').exists()).toBe(false)
    expect(chip.attributes('aria-label')).toBe(NAME)
    expect(await tooltipOf(chip)).toBe(NAME)
  })
})
