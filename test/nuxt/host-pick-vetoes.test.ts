import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import VetoBar from '~/components/rounds/VetoBar.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { VetoView } from '~~/shared/stage'
import { defaultSettings } from '~~/shared/settings'
import { kitty, signInAs } from './auth'
import { serve, viewWithSessions } from './event-page'
import { FIRST, STARTED, halo, members, team } from './event-page-states'

// The Veto window of a game the Host set under Host pick (#1049, spec #1048 stories 8 and 9): the Event read carries the Vetoes in `vetoes`
// (#816) and no wheel, and a Player sees the window and the Veto bar as with the Lucky Wheel; the wheel itself stays away.

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

beforeEach(() => {
  signInAs(kitty)
  document.body.innerHTML = ''
})

afterEach(() => {
  page?.unmount()
  page = undefined
})

/** The Vetoes of Kitty's Party (team 1), with the window of a set game open (`draw`) or none. */
function vetoesOf(open: boolean): VetoView {
  const now = Date.now()
  return {
    left: [2, 1],
    own: { team: 1, cast: false, rejection: null },
    revealed: null,
    draw: open ? { drawId: 'd1', kind: 'set', team: null, stopAt: new Date(now - 1000).toISOString(), vetoEndsAt: new Date(now + 60_000).toISOString(), game: halo } : null,
  }
}

function serveHostPick(vetoes: VetoView) {
  return serve(slug => viewWithSessions(slug, [{ number: null, startsAt: FIRST, startedAt: STARTED }], 0, {
    event: { isHost: false, phase: 'running' },
    settings: { ...defaultSettings(), vetoAllowance: 2 },
    runningSessionId: `session-${slug}-0`,
    members: members({ kitty: { zone: 'team', team: 1 }, larsi: { zone: 'team', team: 2 } }),
    teams: [team(1), team(2)],
    vetoes,
  }))
}

const headings = () => [...page!.element.querySelectorAll('h2')].map(heading => heading.textContent?.trim())

describe('the Veto window under Host pick', () => {
  it('shows a Player the window of the set game with every Party’s Vetoes left, and the Veto bar, without a wheel', async () => {
    const { slug } = serveHostPick(vetoesOf(true))
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    await flushPromises()

    expect(headings()).toContain('Veto-Fenster')
    expect(headings()).not.toContain('Glücksrad')
    const tiles = [...page.element.querySelectorAll('[data-testid="veto-tile"]')].map(tile => tile.textContent?.replace(/\s+/g, ' '))
    expect(tiles).toHaveLength(2)
    expect(tiles[0]).toContain('Noch 2 Vetos')
    expect(page.findComponent(VetoBar).exists()).toBe(true)
    expect(page.element.querySelector('[data-testid="veto-bar"]')).not.toBeNull()
  })

  it('shows no window while the latest draw has none', async () => {
    const { slug } = serveHostPick(vetoesOf(false))
    page = await mountSuspended(EventPage, { route: `/e/${slug}` })
    await flushPromises()

    expect(headings()).not.toContain('Veto-Fenster')
    expect(page.element.querySelector('[data-testid="veto-bar"]')).toBeNull()
  })
})
