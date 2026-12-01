import { audioContextClass, createCuePlayer, exposesCueLog, type CueLogEntry, type CuePlayer, type CuePlayerOptions } from '~/utils/sound/cue-player'
import { viewWheelHidden } from '~/utils/event/event-page'
import { reducedMotion } from '~/utils/common/motion'
import { arrivalOf, coinCuePlan, countdownCuePlan, cueFileUrl, cuesUntil, pickBanCuePlan, cueFilesOf, reachableGroups, vetoArrivalCues, vetoCuePlan, wheelCuePlan, wheelVoicePlan, type Cue, type GroupInput, type VetoArrivalState } from '~/utils/sound/sound-cues'
import type { EventView } from '~~/shared/event'
import { partyVetoAllowances } from '~~/shared/settings'
import { TOUR_CALM_MS, tourMayStart, tourStartInputOf, type TourSeen } from '~~/shared/tour'

// The sound of the Event page (#531, spec #504 § The cue player): the page's one Web Audio context, the cue player on it, and the plan the
// Event read gives it. The page's read is what carries a plan to a device, so a refetch (the room's `event.changed`, which reaches a hidden
// tab too) is all the player needs: the watch below runs on Vue's microtask queue and hands every cue to the audio clock ahead of time. No
// timer and no frame here, because a hidden tab runs none of them on time. The one `visibilitychange` listener only tells the player to look
// again at what it holds (#594, a slept laptop can have an audio clock and a `performance.now()` that stopped apart): no cue is scheduled
// from it, a timer or a frame.

/**
 * What the group rule reads of a read (#740): a few flags, so no file is requested from anything the viewer may not know. Which groups they
 * reach and which files each group holds are `reachableGroups` and `CUE_GROUPS` in sound-cues.ts (#531, #532).
 */
function groupInputOf(view: EventView | null | undefined, tourSeen: TourSeen | null = null): GroupInput {
  const phase = view?.event.phase
  // The Event is set up and not finished, the page's own rule of `useStandingsNews`: the Host's read and a Member's hold both fields (#741). The
  // Tour's start rule spells „set up“ as `settings !== null` (`tourStartInputOf`, #462): the same idea, since a read's Standings are null exactly when
  // its settings are. This one reads the Standings so the sounds' Secrecy rule (event-cues-board.test.ts) stays on the fields it names.
  const setUp = view?.standings != null && phase !== 'finished'
  // „A Session is running“, spelled as `tourStartInputOf` spells it: `runningSessionId` is `string | null`.
  const sessionRunning = view != null && view.runningSessionId !== null
  return {
    wheel: view?.wheel != null,
    vetoes: view?.vetoes != null,
    // The most Vetoes any Party has (#1050): under a Handicap with a common number of 0 a Party can still have some.
    vetoAllowance: view?.settings ? Math.max(0, ...partyVetoAllowances(view.settings)) : 0,
    vetoWindow: view?.vetoes?.draw != null,
    // Both are the same for every viewer's read; `view.coin` is only tested for null, its side is never read (#669).
    sessionRunning,
    toss: view?.coin != null,
    finished: phase === 'finished',
    standings: setUp,
    // The Game board's field is the same rule as `standings`, kept as its own field: the two groups may part later (#742).
    board: setUp,
    // The Emotes' sounds (#770): the same rule again, in its own field.
    emote: setUp,
    // A Tour may start for this viewer (#747; the Host tour, #462): the Tour's own rule, asked with the layer closed and the calm second over, so the files
    // are there before the greeting. It reads the User's stored versions and the Event's host flag, settings, phase and running Session, nothing of a draw, a
    // Result or a ceremony.
    tour: tourMayStart(tourStartInputOf(view, tourSeen, false, TOUR_CALM_MS)),
    // The Countdown (#958): every Member's read has it while a Session runs.
    countdown: view?.countdown != null,
    // Pick & Ban (#1069): every Member's read of a running Event of the mode has it; whether a turn runs is no part of it.
    pickBan: view?.pickBan != null,
  }
}

/**
 * The plan of a read: every cue the Event page has due, from the viewer's own read only (CODING_STANDARDS § Secrecy), so the five fields of the
 * spin go to the wheel's plan and its two instants to the voice's (#671), the window's four and the Clip's two are copied; the drawn game, `own`, `left` and `revealed` stay where they are. No spin and no
 * window give an empty plan. The two plans may overlap in time; the player diffs by key, so no sort across them is needed.
 */
function planOf(view: EventView): Cue[] {
  const spin = view.wheel?.spin
  const draw = view.vetoes?.draw
  // An uncovered Hidden wheel spins as a visible one (#957): no morph, the visible removal and cheer.
  const hiddenWheel = viewWheelHidden(view)
  const reduced = reducedMotion()
  return [
    ...wheelCuePlan({
      spin: spin ? { spinStartAt: spin.spinStartAt, stopAt: spin.stopAt, slices: spin.slices, resultIndex: spin.resultIndex, resultOffset: spin.resultOffset } : null,
      hiddenWheel,
      isHost: view.event.isHost,
      reducedMotion: reduced,
    }),
    ...wheelVoicePlan({
      spin: spin ? { spinStartAt: spin.spinStartAt, stopAt: spin.stopAt } : null,
      hiddenWheel,
      reducedMotion: reduced,
    }),
    ...vetoCuePlan({
      draw: draw ? { drawId: draw.drawId, kind: draw.kind, stopAt: draw.stopAt, vetoEndsAt: draw.vetoEndsAt } : null,
      clip: view.clip ? { drawId: view.clip.drawId, endsAt: view.clip.endsAt } : null,
      reducedMotion: reduced,
    }),
    // The Coin flip: the toss's two instants only, never its side (ADR 0013 amendment).
    ...coinCuePlan({ toss: view.coin ? { startedAt: view.coin.startedAt, landsAt: view.coin.landsAt } : null, reducedMotion: reduced }),
    // The Countdown's zero (#958): its start and the time left only.
    ...countdownCuePlan({ countdown: view.countdown ? { startedAt: view.countdown.startedAt, remainingMs: view.countdown.remainingMs } : null, reducedMotion: reduced }),
    // Pick & Ban (#1069): a turn's two instants and the latest reveal's draw, never a choice; the spin of „Letztes Spiel“ (#1070).
    ...pickBanCuePlan({
      turn: view.pickBan?.turn ? { startedAt: view.pickBan.turn.startedAt, endsAt: view.pickBan.turn.endsAt } : null,
      draw: view.pickBan?.last?.outcome === 'revealed' && view.pickBan.last.draw ? { at: view.pickBan.last.at, draw: view.pickBan.last.draw } : null,
      tieSpin: view.pickBan?.tieSpin ?? null,
      reducedMotion: reduced,
    }),
  ]
}

/** The longest the demo's chapter waits for the Tour's files before it opens without them (`tourLoaded`): a slow request never holds it. */
const TOUR_SOUND_WAIT_MS = 1500

export function useCuePlayer(input: {
  view: () => EventView | null | undefined
  serverNow: () => number
  /** The server clock's readiness: nothing is planned before it, a device clock running ahead would start the cues early. */
  ready: () => boolean
  /** Grows when the server clock's offset changed (`useServerClock().moves`): the pending cues are looked at again (#594). */
  moved: () => number
  /** The Award ceremony's plan (#743), from the layer's own run: the synced start or a viewer's replay. Its own source in the player, so a read never replaces it. */
  ceremony?: () => readonly Cue[]
  /** Told of every cue `playNow` scheduled (#670): the Event page's Clip duck listens. */
  onSounding?: CuePlayerOptions['onSounding']
  /** The latest instant a cue of the read's plan may have (#624): the demo's clock holds there while a step waits, so a cue beyond it waits for its next move. */
  until?: () => number
}): { suspended: Readonly<Ref<boolean>>, resume: () => Promise<void>, playNow: CuePlayer['playNow'], tourLoaded: () => Promise<void> } {
  // Order matters: `useSound` registers its read of the stored switch first, so Ton has its stored value when `mounted` turns true.
  const { enabled, volumes } = useSound()
  // The User's stored Tour versions: the one thing of the Tour's start rule that is not in the Event read (#747, #462).
  const { stored: tourSeen } = useTourSeen()
  const mounted = ref(false)
  onMounted(() => {
    mounted.value = true
  })
  /** True until the player says it runs; true too with no context (Ton off, no Web Audio). #533 reads it with Ton and a running Session. */
  const suspended = ref(true)

  let context: AudioContext | null = null
  let player: CuePlayer | null = null
  // The log for the browser check (#537) is the page's own data: dev and staging builds only, never production.
  const exposeLog = exposesCueLog(import.meta.dev, Boolean(useRuntimeConfig().public.staging))
  const globals = globalThis as { __compiesCueLog?: () => readonly CueLogEntry[] }

  /** The page's one context and player, made on the first moment the page is mounted and Ton is on: never on the server, never with Ton off. */
  function ensure(): CuePlayer | null {
    if (player) return player
    if (!import.meta.client || !mounted.value || !enabled.value) return null
    const Context = audioContextClass()
    if (!Context) return null
    let made: CuePlayer | null = null
    try {
      context = new Context()
      made = createCuePlayer({
        context,
        serverNow: input.serverNow,
        loadFile: id => $fetch<ArrayBuffer>(cueFileUrl(id), { responseType: 'arrayBuffer' }),
        onChange: () => {
          suspended.value = made?.suspended ?? true
        },
        enabled: enabled.value,
        volumes: volumes.value,
        onSounding: input.onSounding,
      })
    }
    catch {
      // A browser that refuses a context: no sound, no error.
      context = null
      return null
    }
    player = made
    suspended.value = made.suspended
    if (exposeLog) globals.__compiesCueLog = () => made.log
    return made
  }

  /** Gives the player the plan of the current read, and the files of the groups the read reaches. */
  function sync() {
    if (!mounted.value || !input.ready()) return
    if (!enabled.value) {
      player?.setEnabled(false)
      return
    }
    const made = ensure()
    if (!made) return
    made.setEnabled(true)
    const view = input.view()
    made.preload(cueFilesOf(reachableGroups(groupInputOf(view, tourSeen.value))))
    made.setPlan(cuesUntil(view ? planOf(view) : [], input.until?.()))
    made.setPlan(input.ceremony?.() ?? [], 'ceremony')
  }

  // Not a sync watch: a refetch of the same read is a new object every time, and the player diffs the plan, so it schedules nothing twice.
  watch([() => input.view(), () => input.ready(), () => enabled.value, mounted, () => input.ceremony?.(), () => tourSeen.value], sync)

  // The Volume (#1024): a changed level reaches the bus at once and the next cue; a player made later starts with the levels as they are.
  watch(volumes, next => player?.setVolumes(next))

  // The server clock's offset changed (the first answer, a re-sync): a cue scheduled on the old reading moves with it (#594).
  watch(input.moved, () => player?.refresh())
  const onVisibility = () => {
    if (document.visibilityState === 'visible') player?.refresh()
  }
  if (import.meta.client) {
    onMounted(() => document.addEventListener('visibilitychange', onVisibility))
    onScopeDispose(() => document.removeEventListener('visibilitychange', onVisibility))
  }

  // What the arrival of a read causes (#532): the own Party's cast, the stamps, a set game's opening. After `sync`, so the player exists. The
  // state is kept with Ton off or a suspended context too, so switching either on later replays nothing; `playNow` is the gate.
  let previous: VetoArrivalState | null = null
  watch(() => input.view(), (view) => {
    if (!view) return
    const next = arrivalOf(view)
    if (input.ready()) {
      for (const cue of vetoArrivalCues(previous, next, input.serverNow())) player?.playNow(cue.id, cue.delayMs)
    }
    previous = next
  }, { immediate: true })

  onScopeDispose(() => {
    player?.dispose()
    player = null
    if (exposeLog) Reflect.deleteProperty(globals, '__compiesCueLog')
    try {
      void context?.close().catch(() => {})
    }
    catch {
      // Closed already, or no `close`: the page is going anyway.
    }
    context = null
  })

  /** For #533's page-wide gesture listener: starts the context (made here when the gesture is the first moment it can be), inside the gesture. */
  async function resume() {
    sync()
    await ensure()?.resume()
  }

  /** The player's immediate play, for what the page hands down (`useImmediateCue`, #741): with Ton off there is no player, so nothing is scheduled or logged. */
  const playNow: CuePlayer['playNow'] = (...args) => player?.playNow(...args)

  /**
   * Resolves once the Tour's files are loaded (decoded, or failed), at most `TOUR_SOUND_WAIT_MS` on: the demo's chapter opens after it, so its
   * greeting's chirp sounds instead of being skipped as a file not there yet (review 0.36). At once with no player (Ton off, no Web Audio).
   */
  function tourLoaded(): Promise<void> {
    const made = ensure()
    if (!made) return Promise.resolve()
    return Promise.race([made.loaded(cueFilesOf(['tour'])), new Promise<void>(resolve => setTimeout(resolve, TOUR_SOUND_WAIT_MS))])
  }

  return { suspended: readonly(suspended), resume, playNow, tourLoaded }
}
