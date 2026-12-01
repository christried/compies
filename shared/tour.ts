import type { SavedTourSeen } from './auth'
import { beforeFinish, type Phase } from './phase'

// The Tour (#647, ADR 0017): steps are data, and which of them a run holds and when it starts are pure functions of that list and the page's state.

/**
 * The two Tours (#462, GLOSSARY: Tour, Host tour): the Members' Tour on an Event the viewer does not host, and the Host tour on one they host. The
 * kind is the viewer's role on the page, so a page calls for exactly one of them.
 */
export type TourKind = 'member' | 'host'

/** The Members' Tour's current version (#646, GLOSSARY: Tour): a User's stored number says which version they last saw, 0 for never. */
export const TOUR_VERSION = 1

/** The Host tour's current version (#462, GLOSSARY: Host tour): its own stored number, so a reworked Host tour shows once more without the Members'. */
export const HOST_TOUR_VERSION = 1

/** The current version of each Tour. */
export const TOUR_VERSIONS: Readonly<Record<TourKind, number>> = { member: TOUR_VERSION, host: HOST_TOUR_VERSION }

/**
 * The field that holds the User's stored number of each Tour, the same name on `AuthUser` and on the `users` table (#462): `useTourSeen` and the
 * routes that save and reset a number read this one map.
 */
export const TOUR_SEEN_FIELDS = { member: 'tourSeen', host: 'hostTourSeen' } as const satisfies Record<TourKind, keyof SavedTourSeen>

/** The User's stored number of each Tour (`AuthUser.tourSeen` and `.hostTourSeen`): the version last seen or skipped, 0 for never. */
export type TourSeen = Readonly<Record<TourKind, number>>

/**
 * The Tour a client names in a save or a reset: no kind is the Members' Tour, which is all a client built before the Host tour sends (#462, so a tab
 * still open on the old client keeps working during the switch-over, ADR 0007). Anything else is null.
 */
export function parseTourKind(raw: unknown): TourKind | null {
  if (raw === undefined) return 'member'
  return raw === 'member' || raw === 'host' ? raw : null
}

/** The page's calm for this long before the Tour starts (about one second, spec #622). */
export const TOUR_CALM_MS = 1000

/**
 * A version a client reports as seen: a whole number from 1 up to the current version of that Tour, else null. Above the current
 * version only a client built for a newer Tour sends one, and its save failing means the Tour shows again (#646).
 */
export function parseTourVersion(raw: unknown, kind: TourKind): number | null {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= TOUR_VERSIONS[kind] ? raw : null
}

/** What a run reads of the page it opens on. */
export interface TourPage {
  phase: Phase
  role: TourKind
  /** The `data-tour` values of the things on the page that can be seen now. */
  present: ReadonlySet<string>
  /** From md (980 px) up: `useEventTabs`' `wide`. */
  wide: boolean
  /** `EventView.teamChoiceOpen`: the Game board's text depends on it (#648). */
  teamChoiceOpen: boolean
}

export interface TourStep {
  /** Names the step's texts: `tour.<id>.title` and `tour.<id>.text`. */
  id: string
  /** The value of the `data-tour` attribute of the thing it points at; null points at nothing. */
  target: string | null
  /** Below TOUR_NARROW_BELOW (600 px) the step points at the `data-tour` value of this child instead of `target` (#648). */
  targetNarrow?: string
  /** The value of a `data-tour-anchor` inside the thing: the tail aims at its centre. Without one, or when it is not found: the thing's centre. */
  anchor?: string
  /** A further rule beyond the target being on the page: the phone's tabs against the panel, the Game board's three texts by state (#648). */
  applies?: (page: TourPage) => boolean
  /** Compibert's face at the bubble (#460): `hello` waves, `points` looks at the thing, `cheers` hops. Default: see `tourFace`. */
  face?: TourFace
  /**
   * The key of the side panel's tab the step shows on a computer: the page opens that tab while the step shows and puts the Member's own back after (#766).
   * `EventTabKey` lives in `app/` and `shared/` imports nothing of it, so this is a string.
   */
  panelTab?: string
}

export type TourFace = 'hello' | 'points' | 'cheers'

/** The face a step shows: its own, else pointing when it has a thing and hello when it has none. */
export function tourFace(step: TourStep): TourFace {
  return step.face ?? (step.target === null ? 'hello' : 'points')
}

/**
 * The Member's Tour: the greeting, the pointing steps in the order the spec names them (not the page's: a compact poll below the board in a running
 * Event still comes before it), then the end; the Host tour (#462) is a second list, HOST_TOUR. Exactly one of `board`, `boardOpen` and `boardLocked` applies,
 * and `activity` (the side panel) or `tabs` (the phone's tab bar), so a run holds at most eight steps (#648).
 */
export const MEMBER_TOUR: readonly TourStep[] = [
  { id: 'greeting', target: null },
  { id: 'head', target: 'head' },
  { id: 'poll', target: 'poll', targetNarrow: 'poll-card', anchor: 'vote' },
  { id: 'board', target: 'board', anchor: 'me', applies: page => !page.teamChoiceOpen && page.phase !== 'running' },
  { id: 'boardOpen', target: 'board', anchor: 'me', applies: page => page.teamChoiceOpen },
  { id: 'boardLocked', target: 'board', anchor: 'me', applies: page => !page.teamChoiceOpen && page.phase === 'running' },
  { id: 'how', target: 'how' },
  { id: 'activity', target: 'panel', anchor: 'tab-activity', applies: page => page.wide, panelTab: 'activity' },
  { id: 'tabs', target: 'tab-activity', applies: page => !page.wide },
  { id: 'sound', target: 'sound' },
  { id: 'end', target: null, face: 'cheers' },
]

/**
 * The Host tour (#462, spec #1092 § The Host tour): the greeting, the dock's main button, „Einladen“, the Sessions, the Date poll, „Einstellungen“, the
 * end. Every step only points: none asks the Host to act. The dock is split by the window's width (HostDock): a wide window has the pill, with
 * „Einladen“ in it and „Einstellungen“ behind „Mehr“, which the step points at without opening; a narrow one has the crown, whose step names them
 * all. A run holds at most seven steps. The ids differ from the Members' list: the texts are keyed by id (`tour.<id>.*`).
 */
export const HOST_TOUR: readonly TourStep[] = [
  { id: 'hostGreeting', target: null },
  { id: 'hostDock', target: 'dock', anchor: 'primary', applies: page => page.wide },
  { id: 'hostCrown', target: 'dock-crown', applies: page => !page.wide },
  { id: 'hostInvite', target: 'dock-invite', applies: page => page.wide },
  { id: 'hostSessions', target: 'sessions' },
  { id: 'hostPoll', target: 'poll', targetNarrow: 'poll-card' },
  { id: 'hostSettings', target: 'dock-more', applies: page => page.wide },
  { id: 'hostEnd', target: null, face: 'cheers' },
]

/** The steps of each Tour. */
export const TOURS: Readonly<Record<TourKind, readonly TourStep[]>> = { member: MEMBER_TOUR, host: HOST_TOUR }

/** The `data-tour` value a step points at on a window that is `narrow` or not: the narrow child where the step has one and it is narrow. */
export function tourThing(step: TourStep, narrow: boolean): string | null {
  return narrow && step.targetNarrow ? step.targetNarrow : step.target
}

/**
 * The steps of this run, in list order: a step stays when what it points at is on the page and its own rule agrees. A run with no pointing step
 * left is no run (#648): the greeting and the end alone are not a Tour, and `useTour` then starts nothing and saves nothing.
 */
export function tourRun(steps: readonly TourStep[], page: TourPage): TourStep[] {
  const run = steps.filter(step => (step.target === null || page.present.has(step.target)) && step.applies?.(page) !== false)
  return run.some(step => step.target !== null) ? run : []
}

export interface TourStartInput {
  /** The User's stored version of the Tour the role calls for; null when nobody is signed in. */
  storedVersion: number | null
  /** The viewer's role, which is also the kind of Tour the page calls for. */
  role: TourKind
  /**
   * The Event has its settings (the page is past `setup`, #462): only the Host tour asks for it. The cue player's groups spell „set up“ as
   * `standings != null` (`groupInputOf`): the same idea, since a read's Standings are null exactly when its settings are (`stage-read.ts`).
   */
  setUp: boolean
  /** The Event's Phase; null when there is no Event to read (deleted, not readable). */
  phase: Phase | null
  sessionRunning: boolean
  /** A sheet, dialog, menu or the Clip is open. */
  layerOpen: boolean
  /** How long the page has been calm, in ms. */
  calmFor: number
}

/**
 * The start rule, and the rule that ends a shown Tour by itself: a viewer who has not seen this version of the Tour their role calls for, on an
 * Event that is not finished, with no Session running and no layer open for the calm second. The Host tour also waits for the Event's setup (#462).
 */
export function tourMayStart(input: TourStartInput): boolean {
  return input.storedVersion !== null
    && input.storedVersion < TOUR_VERSIONS[input.role]
    && (input.role === 'member' || input.setUp)
    && input.phase !== null
    && beforeFinish(input.phase)
    && !input.sessionRunning
    && !input.layerOpen
    && input.calmFor >= TOUR_CALM_MS
}

/** What the start rule reads of the Event read: `EventView` has it (`shared/` imports nothing of `app/`, and `event.ts` is not needed for four fields). */
export interface TourStartView {
  event: { isHost: boolean, phase: Phase }
  runningSessionId: string | null
  /** Null until the Host sets the Event up (#462): only whether there are any is read. */
  settings: object | null
}

/**
 * The start rule's inputs from the Event read (#829, review S2): the one place that maps the read to `TourStartInput`, so the Tour (`useTour`) and
 * the files the cue player requests for it (`useCuePlayer`) cannot drift when the rule gains an input. The role picks which of the User's two
 * numbers is read (#462). No read (not loaded, deleted, not readable) gives a Member on no Event; the two values the page itself holds come in as they are.
 */
export function tourStartInputOf(view: TourStartView | null | undefined, seen: TourSeen | null, layerOpen: boolean, calmFor: number): TourStartInput {
  const role: TourKind = view?.event.isHost ? 'host' : 'member'
  return {
    storedVersion: seen?.[role] ?? null,
    role,
    setUp: view != null && view.settings !== null,
    phase: view?.event.phase ?? null,
    sessionRunning: view != null && view.runningSessionId !== null,
    layerOpen,
    calmFor,
  }
}

/** One move of a run of `count` steps standing at `at`: the next index, or how the Tour is over. */
export function tourMove(count: number, at: number, action: 'next' | 'back' | 'skip'): { at: number } | { over: 'finished' | 'skipped' } {
  if (action === 'skip') return { over: 'skipped' }
  if (action === 'back') return { at: Math.max(at - 1, 0) }
  return at >= count - 1 ? { over: 'finished' } : { at: at + 1 }
}
