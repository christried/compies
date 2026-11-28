import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import EventStage from '~/components/event/EventStage.vue'
import FinishedWheel from '~/components/rounds/FinishedWheel.vue'
import { eventPageState } from '~/utils/event/event-page'
import type { StageInput } from '~/utils/event/event-stage'
import type { EventView } from '~~/shared/event'
import type { FinishedWheelView } from '~~/shared/stage'
import { defaultSettings } from '~~/shared/settings'
import { viewWithSessions } from './event-page'

// The finished stage's wheel, live (#1031, 21-spieleabend § FinishedWheel › Motion): the uncover broadcasts `event.changed`, the open page reads again, and the
// wheel arrives. A page that showed the finished Event with its wheel covered plays the uncover; a page that opens on the uncovered wheel shows it at once.

const SAT = '2026-10-30T19:00:00.000Z'
const WHEEL: FinishedWheelView = { slices: [{ id: 'g1', name: 'Gang Beasts' }], drawn: 2 }

function props(uncovered: boolean) {
  const view = viewWithSessions('fin', [{ number: 1, startsAt: SAT, startedAt: SAT, endedAt: SAT }], 0, {
    event: { phase: 'finished', isHost: false },
    settings: { ...defaultSettings(), selectionMode: 'lucky_wheel', hiddenWheel: true },
    wheelUncovered: uncovered,
    finishedWheel: uncovered ? WHEEL : null,
  }) as unknown as EventView
  return {
    slug: 'fin', view, pageState: eventPageState(view as unknown as StageInput, 0), news: null, standingsHeld: false, actions: {} as never, votes: {} as never,
    slots: [], room: { on: () => () => {} }, serverNow: () => Date.now(), online: () => undefined, pollOpen: false, canChangeSessions: false, vetoBarShown: false,
  }
}

let stage: Awaited<ReturnType<typeof mountSuspended>> | undefined
afterEach(() => {
  stage?.unmount()
  stage = undefined
})

describe('the finished wheel on the stage', () => {
  it('plays the uncover when the wheel arrives on an open page', async () => {
    stage = await mountSuspended(EventStage, { props: props(false) })
    expect(stage.findComponent(FinishedWheel).exists()).toBe(false)

    await stage.setProps(props(true))
    await flushPromises()

    expect(stage.findComponent(FinishedWheel).props('reveal')).toBe(true)
    expect(stage.get('[data-block="finishedWheel"] [aria-live="polite"]').text()).toBe('Das Rad ist aufgedeckt.')
  })

  it('shows the uncovered wheel at once to a page opened after the uncover', async () => {
    stage = await mountSuspended(EventStage, { props: props(true) })
    await flushPromises()

    expect(stage.findComponent(FinishedWheel).props('reveal')).toBe(false)
    expect(stage.get('[data-block="finishedWheel"] [aria-live="polite"]').text()).toBe('')
  })
})
