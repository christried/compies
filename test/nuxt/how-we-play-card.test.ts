import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import HowWePlayCard from '~/components/event/HowWePlayCard.vue'
import type { EventView } from '~~/shared/event'
import type { PoolGame } from '~~/shared/game'
import { defaultSettings, type EventSettings } from '~~/shared/settings'

// „So wird gespielt“ (#148): under a Hidden wheel a Player sees nothing about the pools (#222).

function poolGame(name: string, overrides: Partial<PoolGame> = {}): PoolGame {
  return {
    id: `id-${name}`, name, imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30,
    playersMin: null, playersMax: null, suitabilities: [], notes: null, price: null, storeUrl: null, archived: false, ...overrides,
  }
}

const wheel: EventSettings = { ...defaultSettings(), selectionMode: 'lucky_wheel', vetoAllowance: 3, gameCount: 6, teamCount: 4, teamSize: 2, pointsTable: { preset: 'linear', values: [3, 2, 1, 0] } }
const hiddenWheel: EventSettings = { ...wheel, hiddenWheel: true }

const visiblePool: EventView['pool'] = [poolGame('Mario Kart'), poolGame('Pong')]

type Props = { settings: EventSettings | null, vetoHidden?: boolean, pool: EventView['pool'], isHost?: boolean, editTo?: string | null, locked?: boolean, hostName?: string, hostGames?: EventView['hostGames'] }
function mountCard({ isHost = false, ...props }: Props) {
  return mountSuspended(HowWePlayCard, { props: { isHost, ...props } })
}

describe('HowWePlayCard (#148)', () => {
  it('shows a Player nothing about the pools under a Hidden wheel: no count, no game, no note', async () => {
    const card = await mountCard({ settings: hiddenWheel, pool: null })

    expect(card.text()).toContain('Glücksrad (verdeckt)')
    expect(card.find('ul').exists()).toBe(false)
    expect(card.text()).not.toContain('Spielepool')
    expect(card.text()).not.toContain('Tiebreaker-Pool')
    expect(card.text()).not.toContain('verrät')
    expect(card.text()).not.toContain('Das Rad ist verdeckt')
  })

  describe('the Host notice with the Pool preview off (#225)', () => {
    it('is not shown to a Member, with the Pool preview on, or instead of the Hidden wheel notice', async () => {
      const member = await mountCard({ settings: { ...wheel, poolPreview: false }, pool: null })
      const previewOn = await mountCard({ settings: wheel, pool: visiblePool, isHost: true })
      const hidden = await mountCard({ settings: hiddenWheel, pool: visiblePool, isHost: true })

      expect(member.text()).not.toContain('Pool vorher zeigen')
      expect(previewOn.text()).not.toContain('Pool vorher zeigen')
      expect(hidden.text()).toContain('Das Rad ist verdeckt')
      expect(hidden.text()).not.toContain('Pool vorher zeigen')
    })
  })
})
