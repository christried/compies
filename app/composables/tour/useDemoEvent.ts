import type { InjectionKey } from 'vue'
import { roomListeners, type RoomState } from '~/composables/event/useEventRoom'
import { eventWriteRefusal, provideEventWrites, type EventWrite } from '~/composables/event/useEventWrites'
import type { EventSource } from '~/composables/event/useEventView'
import { serverClockReadyKey, type useServerClock } from '~/composables/event/useServerClock'
import { DEMO_START, DEMO_TEAM, demoSpan, demoTimeline, demoView, demoWrite, type DemoFacts, type DemoSpan, type DemoViewer } from '~/utils/tour/demo-round'
import { DEMO_STATES, type DemoState } from '~~/shared/tour'
import type { EventView } from '~~/shared/event'
import { envelope, type ClientMessage } from '~~/shared/realtime'

// The demo Event on this device (#624, spec #1095 § The demo Event): the Event page's source for the Tour's second chapter. It gives the page what
// the Event read, the room and the server clock give it, from the script of states in `demo-round.ts`, and takes the page's writes without sending
// them (`provideEventWrites`). No route, no room connection, nothing stored. Provided above the Event page (`DemoEventPage`), which then reads its
// Event from here instead of the server (`useDemoEvent`); the chapter moves it from state to state with `moveTo`.

/** The demo's clock: the server clock's shape, on the demo's own time. `until` is the instant it holds at, which no cue may pass. */
export type DemoClock = ReturnType<typeof useServerClock> & { until: () => number }

export interface DemoEvent {
  /** What the Event page reads its Event from: the demo's read, its room (no socket; it passes the demo's own messages) and no error. */
  source: EventSource
  clock: DemoClock
  /** The state the demo shows now. */
  state: Readonly<Ref<DemoState>>
  /** What the User did in it: their place, their Team word, their Party's Veto. The chapter's acting steps read them. */
  facts: Readonly<Ref<DemoFacts>>
  /** Moves the demo to a state: its read, and its clock to where that state runs and holds. The chapter calls it for each step. */
  moveTo: (state: DemoState) => void
  /** The demo takes the User's Seat in their team, as the board's move would (the acting step's „Überspringen“); resolves to whether it was taken. */
  seat: () => Promise<boolean>
  /** The demo casts the Veto of the User's Party in the open window, as the Veto bar's hold would; resolves to whether it was taken. */
  veto: () => Promise<boolean>
  /** Ends the demo, back on the page it was opened from: `how` it ended (default: the User left it). */
  leave: (how?: DemoEnd) => void
}

/**
 * How the demo ended (#1097): its chapter's last step was done („Fertig“), the User left it at a step („Demo beenden“, Esc, the browser's Back), or the
 * real Event stopped being calm (a Session of it starts, story 16). The offer's „seen“ (#1098) is told which.
 */
export type DemoEnd = 'finished' | 'left' | 'interrupted'

/** What the header shows as the demo's mark (#1097): the chapter's step from 1, how many there are, and its way out. */
export interface DemoMark {
  step: number
  total: number
  leave: () => void
}

const demoEventKey: InjectionKey<DemoEvent> = Symbol('demoEvent')

/** The demo Event the page below runs on, or null on a real Event page. */
export function useDemoEvent(): DemoEvent | null {
  return inject(demoEventKey, null)
}

/**
 * The demo's clock (spec § The demo Event: its clocks are the demo's own). It runs in real time over a state's span and holds at its end; every
 * jump counts as a move, so the cue player plans again. A move back in time also turns `ready` off for one tick, so every ticker of the page reads
 * the clock afresh: a ticker that saw its moment end would hold it ended otherwise.
 */
function demoClock(read: () => number): DemoClock & { set: (span: DemoSpan, back: boolean) => void } {
  let span: DemoSpan = { from: 0, to: 0 }
  let since = read()
  const moves = ref(0)
  const isReady = ref(true)
  const now = () => Math.min(span.to, span.from + (read() - since))
  function set(next: DemoSpan, back: boolean) {
    span = next
    since = read()
    moves.value += 1
    if (!back) return
    isReady.value = false
    void nextTick(() => {
      isReady.value = true
    })
  }
  return { synced: readonly(ref(true)), moves: readonly(moves), ready: computed(() => isReady.value), now, until: () => span.to, set }
}

/**
 * Makes the demo Event for the Event page below and provides it, with its write sink and its clock's readiness. `viewer` is the signed-in User, the
 * one real person in the demo; `leave` goes back where the demo was opened. `read` is the clock it runs on (`performance.now`, a test's own).
 */
export function provideDemoEvent(options: { viewer: () => DemoViewer | null, leave: (how: DemoEnd) => void, read?: () => number }): DemoEvent {
  const openedAt = Date.now()
  const clock = demoClock(options.read ?? (() => performance.now()))
  const state = ref<DemoState>('teamChoice')
  const facts = ref<DemoFacts>(DEMO_START)
  const timeline = () => demoTimeline(openedAt, facts.value)
  const view = shallowRef<EventView>()

  /** The read at the clock's now: the demo's `refresh`, which the page calls where it would read the Event again. */
  const at = (viewer: DemoViewer) => ({ state: state.value, facts: facts.value, viewer, timeline: timeline(), now: clock.now() })
  async function refresh() {
    const viewer = options.viewer()
    view.value = viewer ? demoView(at(viewer)) : undefined
  }

  const listeners = roomListeners()
  const room: EventSource['room'] = {
    enabled: false,
    state: readonly(ref<RoomState>('closed')),
    retry: () => {},
    stop: () => {},
    on: listeners.on,
    onAny: listeners.onAny,
    // Only the Emote is said to the room (ADR 0013): the demo passes it back to this page as the room would, to nobody else.
    send: (message: ClientMessage) => {
      const viewer = options.viewer()
      if (message.type !== 'emote.send' || !viewer) return
      const sent = envelope({ type: 'emote.sent', userId: viewer.id, emote: message.emote, sound: true }, clock.now())
      void Promise.resolve().then(() => listeners.deliver(sent))
    },
  }

  /** Takes one of the page's writes (`demoWrite`): the facts after it and the room's message on this page, or the refusal the route would give. */
  async function take(write: EventWrite): Promise<unknown> {
    const viewer = options.viewer()
    if (!viewer) throw eventWriteRefusal('unauthorized', 401)
    const result = demoWrite(write, at(viewer))
    if (!result.taken) throw eventWriteRefusal(result.code)
    facts.value = result.facts
    if (result.message) listeners.deliver(envelope(result.message, clock.now()))
    await refresh()
    return result.answer
  }
  provideEventWrites(take)
  provide(serverClockReadyKey, () => clock.ready.value)

  /** Reads once more where a running span ends: the read follows the clock's last instant. */
  let spanEnd: ReturnType<typeof setTimeout> | undefined
  function moveTo(next: DemoState) {
    const back = DEMO_STATES.indexOf(next) < DEMO_STATES.indexOf(state.value)
    state.value = next
    // From the Session's start on, the User plays in their team: the demo seats them if they have not taken the Seat themselves.
    if (next !== 'teamChoice' && facts.value.place.zone !== 'team') facts.value = { ...facts.value, place: { zone: 'team', team: DEMO_TEAM } }
    const span = demoSpan(next, timeline())
    clock.set(span, back)
    clearTimeout(spanEnd)
    if (span.to > span.from) spanEnd = setTimeout(() => void refresh(), span.to - span.from + 50)
    void refresh()
  }
  onScopeDispose(() => clearTimeout(spanEnd))

  async function act(write: EventWrite): Promise<boolean> {
    try {
      await take(write)
      return true
    }
    catch {
      return false
    }
  }

  const demo: DemoEvent = {
    source: {
      data: computed(() => view.value),
      error: computed(() => undefined),
      refresh,
      room,
      removed: readonly(ref(false)),
    },
    clock,
    state: readonly(state),
    facts: readonly(facts) as Readonly<Ref<DemoFacts>>,
    moveTo,
    seat: () => act({ method: 'POST', path: 'move', body: { userId: options.viewer()?.id, to: { zone: 'team', team: DEMO_TEAM } } }),
    veto: () => act({ method: 'POST', path: `draws/${view.value?.vetoes?.draw?.drawId ?? ''}/veto` }),
    leave: (how = 'left') => options.leave(how),
  }
  moveTo('teamChoice')
  provide(demoEventKey, demo)
  return demo
}
