import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DemoEventPage from '~/components/tour/DemoEventPage.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { DemoEvent } from '~/composables/tour/useDemoEvent'
import { defaultSettings } from '~~/shared/settings'
import { cueLog, filesReady, serveCueFiles, setUpCuePage, tearDownCuePage } from './cue-harness'
import { serve, viewWithSessions } from './event-page'
import { members, team } from './event-page-states'

// The demo's sound (#624, spec #1095 story 15): the real page's cue player on the demo's clock. A state that holds holds its sound too: no cue past the
// instant the clock holds at is planned, so a Veto window held open never drums its end; the reveal the demo plays is heard.

serveCueFiles()

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined

beforeEach(() => {
  setUpCuePage({ staging: true })
})

afterEach(() => {
  page?.unmount()
  page = undefined
  tearDownCuePage()
})

async function mountDemo() {
  const { slug } = serve(slug => viewWithSessions(slug, [{ number: null, startsAt: new Date(Date.now() + 86_400_000).toISOString() }], 0, {
    event: { phase: 'date_set' }, settings: defaultSettings(), teams: [team(1), team(2)], teamChoiceOpen: true, members: members(),
  }))
  page = await mountSuspended(EventPage, { route: `/e/${slug}?demo=1` })
  await vi.waitFor(() => expect(page!.findComponent(DemoEventPage).exists()).toBe(true))
  return page.findComponent(DemoEventPage).vm.demo as DemoEvent
}

describe('the demo\'s cues', () => {
  it('plans no cue past the held Veto window, and plays the reveal once the demo runs into it', async () => {
    const demo = await mountDemo()
    demo.moveTo('veto')
    await filesReady('veto')

    const held = demo.clock.until()
    expect(cueLog().length).toBeGreaterThan(0)
    expect(cueLog().filter(entry => entry.at > held)).toEqual([])
    expect(cueLog().map(entry => entry.id)).not.toContain('veto-drumroll')

    demo.moveTo('reveal')
    await flushPromises()
    await vi.waitFor(() => expect(cueLog().filter(entry => entry.id === 'veto-reveal' && entry.outcome === 'scheduled')).toHaveLength(1))
  })
})
