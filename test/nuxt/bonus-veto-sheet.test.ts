import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BonusVetoSheet from '~/components/rounds/BonusVetoSheet.vue'
import type { SeenSeat } from '~~/shared/board'
import type { BoardTeam } from '~~/shared/event'
import { ffaParties, playerId, withPartiesOf } from './ffa-parties'

// The Bonus Veto (#233, spec #218 § Bonus Vetoes): the sheet lists the Parties with their counts, holds each grant to confirm, and
// disables a Party's button at 9 with the reason. The Host's dock action opens it; a Member has neither.

const teams: BoardTeam[] = [
  { position: 1, name: null },
  { position: 2, name: 'Die Füchse' },
]

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] li')]
const buttonOf = (row: HTMLElement) => row.querySelector<HTMLButtonElement>('button')!

/** Holds the row's button with the keyboard, as the hold is started in these tests (keyup is never sent, so the hold completes). */
function hold(row: HTMLElement) {
  buttonOf(row).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('the Bonus Veto sheet', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    useState('toasts').value = []
  })

  it('keeps „Gegeben“ on the button when the refetch raises the count, then readies it for the next grant, which needs its own hold (F7)', async () => {
    const grant = vi.fn(async (_team: number) => true)
    const sheet = await mountSuspended(BonusVetoSheet, { props: { open: true, teams, granted: [0, 0], grant } })

    hold(rows()[1]!)
    await vi.waitFor(() => expect(grant).toHaveBeenCalledWith(2, undefined), { timeout: 3000 })
    // The page reads the Event again and the count follows, before the done state has painted for long.
    await sheet.setProps({ granted: [0, 1] })

    await vi.waitFor(() => expect(buttonOf(rows()[1]!).textContent).toContain('Gegeben'))
    expect(rows()[1]!.textContent).toContain('1 Bonus-Veto')
    await vi.waitFor(() => expect(buttonOf(rows()[1]!).textContent).not.toContain('Gegeben'), { timeout: 3000 })
    expect(buttonOf(rows()[1]!).textContent).toContain('Bonus-Veto geben')
    expect(grant).toHaveBeenCalledTimes(1)

    hold(rows()[1]!)
    await vi.waitFor(() => expect(grant).toHaveBeenCalledTimes(2), { timeout: 3000 })
  })
})

// Free-for-all (#1057): the Host gives a Bonus Veto to a Player.
describe('the Bonus Veto sheet in free-for-all', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  // #1120: a swap in another tab while the sheet is open puts another Player into a row.
  it('says whom the Host saw in the row, and after a refusal whom they see now', async () => {
    const sat = ffaParties(['Kiki', 'Bo'])
    const [kiki, bo] = sat.members
    const parties = shallowRef(sat)
    const grant = vi.fn(async (_team: number, _seen?: SeenSeat[]) => {
      parties.value = { ...sat, members: [{ ...bo!, team: 1 }, { ...kiki!, team: 2 }] }
      return false
    })
    await mountSuspended(BonusVetoSheet, { props: { open: true, teams: [...sat.teams], granted: [0, 0], grant }, global: withPartiesOf(() => parties.value) })

    hold(rows()[1]!)
    await vi.waitFor(() => expect(grant).toHaveBeenCalledWith(2, [{ team: 2, userId: playerId(2) }]), { timeout: 3000 })
    await vi.waitFor(() => expect(rows()[1]!.textContent).toContain('Kiki'))
    hold(rows()[1]!)
    await vi.waitFor(() => expect(grant).toHaveBeenLastCalledWith(2, [{ team: 2, userId: playerId(1) }]), { timeout: 3000 })
  })
})
