import type { Place, PlaceZone } from './board'
import type { StartRejection } from './session-state'
import type { VoteRow, VoteValue } from './poll'
import { nameProblem } from './text'
import { beforeFinish, PHASES, type Phase } from './phase'
import type { EventSettings, SettingsFloors } from './settings'
import type { HostGameFacts, PoolGame, PoolGameFace } from './game'
import type { NotesDoc } from './notes-doc'
import type { UncoverRejection } from './uncover'
import type { BanView, BonusVetoView, CeremonyView, ClipView, CoinView, CountdownView, EndView, FinishedWheelView, PairingPlanView, PickBanView, PickView, ResultView, RoundView, SetGameView, StandingView, VetoView, WheelView } from './stage'

// Event limits shared by the create form and the server (#1 § Domain rules).

/** Event name: 1 to this many characters after trimming (an emoji counts as one, as the User sees it (characterCount)). */
export const EVENT_NAME_MAX = 60
/** The longest Event notes for one game, in visible characters (#731): the notes module counts them as it does the Game notes' limit. */
export const EVENT_NOTES_MAX = 2000
/**
 * The body of the save of a game's notes in the Event (#731, #835): `notes` are the Event notes, `gameNotes` the game's own (Game notes). A key that is absent stays as it is;
 * `null`, `''` and a document with no visible text clear. A `type`, not an interface: `send`'s body is a `Record<string, unknown>`.
 */
export type EventNotesChange = { notes?: NotesDoc | null, gameNotes?: NotesDoc | null }
/** The answer of that save: the game and the stored document of each field the request carried (`null` after a clear), a key only when it was in the request. */
export interface EventNotesSaved { gameId: string, notes?: NotesDoc | null, gameNotes?: NotesDoc | null }
/** Slots in a Date poll. */
export const SLOTS_MAX = 16
/** Sessions of one Event (ADR 0011, #49). */
export const SESSIONS_MAX = 8
/** How long a Session lasts in a calendar: 7 h (#1). The calendar file and the Google and Outlook links use it (#81). */
export const SESSION_DURATION_MS = 7 * 60 * 60_000

/** What is wrong with an Event name: empty after trimming, or longer than EVENT_NAME_MAX characters. Null when fine. */
export function eventNameProblem(raw: string): 'empty' | 'too_long' | null {
  return nameProblem(raw, EVENT_NAME_MAX)
}

export type SlotProblem = 'in_past' | 'duplicate_slot'

/**
 * The Slot rules (#1 § Domain rules): a Slot lies in the future and is unique per minute in its
 * Event. One answer per proposed Slot: `in_past`, `duplicate_slot` when an earlier proposed Slot or
 * an existing one starts at the same time, or null. Existing Slots are only checked for duplicates,
 * because a Slot that has become past is still a Slot. The server and the forms both use this.
 */
export function slotProblems(proposed: Date[], existing: Date[], now: Date): (SlotProblem | null)[] {
  const taken = new Set(existing.map(slot => slot.getTime()))
  return proposed.map((slot) => {
    if (slot <= now) return 'in_past'
    if (taken.has(slot.getTime())) return 'duplicate_slot'
    taken.add(slot.getTime())
    return null
  })
}

export { beforeFinish, PHASES, type Phase }

/** Sessions are added, removed and reopened in every Phase before the Event finishes (#55). */
export function sessionsEditable(phase: Phase): boolean {
  return beforeFinish(phase)
}

/**
 * Whether the Date poll is open (#1, #164): a Session waits for a Date (`missingDates`) in the poll Phase, or in a
 * running Event, where the poll of a later Session goes on after the first Session started. While the Event is not
 * running, `poll` already means a Session waits for a Date. Votes, Slot edits and setting a Date all ask this.
 */
export function datePollOpen(phase: Phase, missingDates: number): boolean {
  return missingDates > 0 && (phase === 'poll' || phase === 'running')
}

/** What `PUT /api/e/:slug/slots/:slotId/vote` returns: the Vote as saved, with its Note or null (#102). */
export interface SavedVote { slotId: string, value: VoteValue, note: string | null }

/** A Note on a Vote, as listed with the Slot it belongs to (#102). */
export interface SessionNote { userId: string, value: VoteValue, note: string }

/** A Session with its Date (#48, #49). Times are UTC ISO strings. */
export interface DatedSessionView {
  id: string
  /**
   * The number the Session is shown with: 1…n (started Sessions in start order, then the rest by Date) while the Event has several Sessions, null for the
   * one Session of an Event (numberedSessions in server/domain/session.ts, #70). The client shows it as it is.
   */
  number: number | null
  startsAt: string
  /** Set Date and Reschedule clear the Date a Reopen withdrew. */
  previousStartsAt: null
  /** The Notes on the Slot this Session's Date came from (#102); none for a Date set directly. */
  notes: SessionNote[]
  /** When the Host started it (#164), null until then. A started Session is fixed: no remove, reschedule or reopen. */
  startedAt: string | null
  /** When the Host ended it (#164), null while it has not ended. Started and not ended = the Running Session. */
  endedAt: string | null
}

/** A Session still waiting for a Date from the Date poll. Times are UTC ISO strings. */
export interface UndatedSessionView {
  id: string
  number: null
  startsAt: null
  /** The Date a Reopen withdrew, until the next Date is set. Members see a notice for it. */
  previousStartsAt: string | null
  /** Only a dated Session starts (#164). */
  startedAt: null
  endedAt: null
}

/** One Session of an Event (#48, #49): it has its Date, or it waits for one. */
export type SessionView = DatedSessionView | UndatedSessionView

/** A Session the Host removed while it had, or had had, a Date (#65). Members see a notice for that Date. */
export interface RemovedSessionView {
  id: string
  /** The Date the removal (or an earlier Reopen) withdrew. */
  previousStartsAt: string
}

/** What `POST /api/e/:slug/move` returns: the Member and the place they stand in now (#160); after a swap (#1120) also whom they changed places with. */
export interface MovedMember { userId: string, to: Place, swapped?: { userId: string, to: Place } }

/** What `POST /api/e/:slug/remove-member` returns (#697): the removed User and, when the request asked to rotate the Invite link, the new link (else null). */
export interface RemovedMember { userId: string, inviteUrl: string | null }

/** What `POST /api/e/:slug/sessions/start` returns: the Session that started and the Phase, running from the first start on (#164). */
export interface SessionStarted { sessionId: string, phase: Phase }
/** What `POST /api/e/:slug/sessions/end` returns: the Session that ended and the Phase, which stays running (#164). */
export interface SessionEnded { sessionId: string, phase: Phase }
/** What `POST /api/e/:slug/finish` returns: the Phase, `finished`, and the team positions that won (one winner, or every Party of a Tie, #278). */
export interface EventFinished { phase: Phase, winners: number[] }
/**
 * What `POST /api/e/:slug/last-game` answers (#278): the Game count after the raise. The request has no body. `spin`: under Pick & Ban the Round and the
 * draw of the Glücksrad's spin that came with it (#1070), null without a game left and in every other mode.
 */
export interface LastGameAdded { gameCount: number, spin: { roundId: string, drawId: string } | null }
/** What `POST /api/e/:slug/uncover` answers (#957): the instant the Host uncovered the Hidden wheel (ISO). The request has no body. */
export interface WheelUncovered { uncoveredAt: string }
/** What `DELETE /api/e/:slug` answers (#333): the slug of the Event that is deleted now. The request has no body. */
export interface EventDeleted { slug: string }

/**
 * What the Host sees of the start rule (#164): the next Session (the earliest dated one that has not started), its
 * shown number, and why it cannot start now; null when it can. `sessionId` and `number` are null when no dated Session is left.
 */
export interface StartView { sessionId: string | null, number: number | null, rejection: StartRejection | null }

/** What `POST /api/e/:slug/team-word` returns: the team and the word as saved, null when it was removed (#161). */
export interface TeamWordSet { team: number, word: string | null }

/** What `POST /api/e/:slug/teams/:position/reset-name` returns: the team whose name is the colour name again (#161). */
export interface TeamNameReset { team: number }

/**
 * One team of the Game board (#160): its position, 1..team count, which is also its Team colour index. `name` is the
 * Team name composed from the words (a name stored in an Event finished before 0.12 is shown as it is, #438), null when
 * the team shows its colour's name (#161).
 */
export interface BoardTeam { position: number, name: string | null }

/** A Member as the Event read lists them. `team` is set exactly when `zone` is `team` (#160). */
export interface MemberView {
  id: string
  /** Empty for a Deleted User (`readPerson`); the client shows `shownPerson`. */
  name: string
  image: string | null
  /** Present, and true, only for a Deleted User (#915, ADR 0020): their name and picture are cut, their Seat and team stay as stored, and their Team word is cleared (a finished Event from before 0.12 keeps its Team names in `event_teams.frozen_name`, #920). */
  deleted?: true
  isHost: boolean
  zone: PlaceZone
  team: number | null
  /** The Member's Team word; null without one, and always null outside a team (#161). */
  teamWord: string | null
}

/** What `GET /api/e/:slug` returns to a Member (#11). Times are UTC ISO strings. */
export interface EventView {
  event: {
    slug: string
    name: string
    phase: Phase
    isHost: boolean
  }
  /** The Event's settings (#144); null for an Event from before 1.3 that was never set up. Members get them too, but the Veto allowance is the Host's until the first Session starts (#453): then it is null here, and so is the Handicap, on or off (#817). */
  settings: EventSettings | null
  /** Whether the Veto allowance is kept from this viewer (#453): true for every Member but the Host until the Event's first Session starts,
   *  under the Lucky Wheel and Host pick alike (#816). Then `settings.vetoAllowance` and `settings.handicap` are null and no other field carries a number (#817). */
  vetoAllowanceHidden: boolean
  /** The lowest Team size, Veto allowance and, per team, Handicap number the settings editor offers (#147, #817). Only the Host gets them; null for every other Member. */
  settingsFloors: SettingsFloors | null
  /**
   * The Event's Game pool (#146, #286): the games whole for the Host, the face only for every other Member (#224). The Host always
   * sees them, every other Member only while the Pool preview is on (canSeePoolGames, #148, #222, #225). Null = this viewer learns
   * nothing about the pool, not even how many games it holds.
   */
  pool: (PoolGame | PoolGameFace)[] | null
  /**
   * What the Host's game dialog needs beyond the tiles (#443): the Tags and the Game notes of every game the Host's read names as a tile, by game id:
   * the Game pool, the open Rounds' games and the latest spin's game. Only the Host gets it; null for every other Member, so no Tag and no Game notes reach one here.
   */
  hostGames: Record<string, HostGameFacts> | null
  /**
   * The Host's Event notes (#731, GLOSSARY: Event notes): the stored document of every game the Host wrote notes for in this Event, by game id (lower-case uuid). A key exists only for
   * a document with visible text. Only the Host gets it (`{}` when there are none); null for every other Member: no note reaches a Member, the feed or the room.
   */
  eventNotes: Record<string, NotesDoc> | null
  /** The Event's Sessions (ADR 0011): dated ones in Date order first. Each has its Date, and the Date a Reopen withdrew until the next Date is set. */
  sessions: SessionView[]
  /** The removed Sessions that had a Date, earliest first (#65): only for the notice with that Date; they count nowhere else. */
  removedSessions: RemovedSessionView[]
  /** How many Sessions still wait for a Date: the undated ones in `sessions`, counted by the server. */
  missingDates: number
  viewerId: string
  /** The open Slots only (#52): a Slot that became a Session's Date is left out, with its Votes. */
  slots: { id: string, startsAt: string, past: boolean }[]
  votes: VoteRow[]
  members: MemberView[]
  /** The teams of the Game board (#160): one per team count; none while the Event has no settings. */
  teams: BoardTeam[]
  /** Whether Players may move into and out of teams now (Team choice, shared/board.ts). */
  teamChoiceOpen: boolean
  /** The Running Session (started, not ended), or null (#164). */
  runningSessionId: string | null
  /** The start rule's answer for the next Session (#164). Only the Host gets it; null for every other Member. */
  start: StartView | null
  /**
   * The open Rounds in start order (#228). Their games are visible to every Member from the moment they are set, with the
   * Pool preview off and under a Hidden wheel alike; nothing else about the pools is.
   */
  rounds: RoundView[]
  /** The Rounds with a Result, by number (#274); empty before the first, and for an Event that is not set up. Every Member reads the same list. */
  results: ResultView[]
  /** The Standings (#274): every Party's rank and points, points descending then team ascending; null for an Event that is not set up. */
  standings: StandingView[] | null
  /** How far the Event is (#274): the Rounds with a Result out of the Game count, whether the Host may finish it (#277, the Host's `finish` only); null for an Event that is not set up. */
  end: EndView | null
  /** Setting the next game (#228). Only the Host gets it; null for every other Member. */
  setGame: SetGameView | null
  /** The Lucky Wheel (#229): in a running Session of a Lucky Wheel Event, else null. */
  wheel: WheelView | null
  /**
   * The Vetoes of the stage (#231, #816): each Party's Vetoes left, the viewer's own Party and the Veto window's draw, in a running Session of an
   * Event whose Selection mode knows Vetoes, the Lucky Wheel and Host pick alike; null otherwise. On a Lucky Wheel Event it is `wheel.vetoes`.
   */
  vetoes: VetoView | null
  /**
   * The ban turn of Loser's Advantage (#666): every Member gets it in a running Session of an Event that plays with the option, the Stands and the
   * Host too; null otherwise. While nobody may ban its `parties` are empty.
   */
  bans: BanView | null
  /** The pick turn of Loser's Pick (#665): for every Member while a Session runs in an Event of the mode; null otherwise. */
  picks: PickView | null
  /** Pick & Ban (#1068): the turns, the open, banned and waiting games and the places, for every Member of a running Event of the mode, between its Sessions too; null otherwise. */
  pickBan: PickBanView | null
  /** The Pairing plan (#693): its Pairings from the setup on, for every Member; null in an Event without one. */
  pairingPlan: PairingPlanView | null
  /**
   * Whether the Host has uncovered the Hidden wheel (#957): from then on it is a visible wheel for everyone (`wheelHidden` in shared/uncover.ts), while
   * `settings.hiddenWheel` keeps the setting. The same for every Member; false for an Event whose wheel was never uncovered.
   */
  wheelUncovered: boolean
  /**
   * The uncovered wheel of a finished Event (#1031): every Member gets it once the Host has uncovered its Hidden wheel, before or after the Finish;
   * null otherwise. The page holds it back while the viewer waits for the Award ceremony, like the Standings (#445).
   */
  finishedWheel: FinishedWheelView | null
  /** Uncovering the Hidden wheel (#957): why it cannot be done now, null when it can. Only the Host gets it; null for every other Member. */
  uncover: { rejection: UncoverRejection | null } | null
  /** Whether a game is being drawn now (#231): the wheel spins or its Veto window runs. „Pseudo-Games“ is locked meanwhile (LOCKED_WHILE_DRAWN). Only the Host's page needs it; false for every other Member. */
  roundBeingDrawn: boolean
  /** The clip that runs now (#230): while a Session runs, from a draw's stop to the end of its clip, unless the Host skipped it. Else null. */
  clip: ClipView | null
  /** The Countdown of the running Session (#236): every Member gets it while a Session runs, null otherwise. */
  countdown: CountdownView | null
  /** The Coin flip (#235): the latest toss of the running Session; every Member gets it, null otherwise. */
  coin: CoinView | null
  /** The Award ceremony (#309): the latest start of a finished Event, the same for every Member; null before the first start and for an Event that is not finished. */
  ceremony: CeremonyView | null
  /** Whether the Award ceremony has been started at least once (#445): the finished page shows its result only from then on. The same for every Member; false before the Finish. */
  ceremonyShown: boolean
  /** The Bonus Vetoes (#233): the Host gets them while the Event's Selection mode knows Vetoes (#816: Host pick too); null for everyone else. */
  bonusVetoes: BonusVetoView | null
  /** The Best slot, or null when no future Slot has a yes or maybe Vote. */
  bestSlotId: string | null
  /** Members who have a Vote on every votable (not past) Slot, out of all Members. */
  progress: { voted: number, total: number }
  /** The Invite link (#16). Only the Host gets it; null for every other Member. */
  inviteUrl: string | null
}

/** A Home card's call to action: `open` for the Host, `vote` while the viewer still has to vote, `view` otherwise. */
export type HomeAction = 'open' | 'vote' | 'view'

/** One card on Home (`GET /api/e`, #12). Times are UTC ISO strings. */
export interface HomeEvent {
  slug: string
  name: string
  host: { name: string }
  phase: Phase
  /** How many Sessions the Event has (#54). */
  sessionCount: number
  /** How many Sessions still wait for a Date. */
  missingDates: number
  /**
   * The next upcoming Session, else the latest passed one; null while no Session has a Date. Its number is the one
   * it is shown with: null for the one Session of an Event (as in DatedSessionView, #70).
   */
  nextSession: { number: number | null, startsAt: string } | null
  /** When the Event was created; picks the latest open poll for the Construction page (#12). */
  createdAt: string
  /** The Best slot so far, or null. */
  bestSlot: { id: string, startsAt: string } | null
  /** Members who have a Vote on every votable Slot, out of all Members. */
  progress: { voted: number, total: number }
  /** Whether the viewer has a Vote on every votable Slot. */
  viewerVoted: boolean
  isHost: boolean
  action: HomeAction
  /**
   * A started Event that is not finished and has no Session left to start or running (noSessionLeft): the Event page says „Kein Termin“ for it,
   * and the card's pill says the same instead of „Läuft“ (review 0.8, N5).
   */
  noDate: boolean
}

/** What `GET /api/e` returns, already in Home order (open polls to vote on, other open polls, Dates upcoming first). */
export interface HomeView {
  events: HomeEvent[]
  /**
   * True when the User is a Player of an Event in which a Session has ended, its Finish included (#676). Independent of what Home
   * lists: an Event that left Home still counts. The install hint shows only to a User who has played.
   */
  hasPlayed: boolean
}

/** What `POST /api/e` returns: the new Event's link and its Invite link (#1, #16). */
export interface CreatedEvent {
  slug: string
  inviteUrl: string
}

/** What `PATCH /api/e/:slug/slots/:slotId` returns: the Slot the Host moved and its new time, a UTC ISO string (#85). */
export interface ChangedSlot {
  slotId: string
  startsAt: string
}

/** What `POST /api/e/:slug/confirm` returns: the Date the Session took from its Slot, a UTC ISO string, and the Phase (#52). */
export interface DateConfirmed { startsAt: string, phase: Phase }
/** What `POST /api/e/:slug/sessions` returns: the new Session's id and the Phase (#55). */
export interface SessionAdded { id: string, phase: Phase }
/** What `DELETE /api/e/:slug/sessions/:id` returns: the removed Session's id and the Phase (#55). */
export interface SessionRemoved { id: string, phase: Phase }
/** What `POST /api/e/:slug/sessions/:id/reopen` returns: the Phase only (#14, #55). */
export interface SessionReopened { phase: Phase }
/** What `POST /api/e/:slug/sessions/:id/reschedule` returns: the Session's new Date, a UTC ISO string, and the Phase (#53). */
export interface SessionRescheduled { startsAt: string, phase: Phase }
/** What `POST /api/e/:slug/slots` returns: the new Slot's id and its time, a UTC ISO string (#15). */
export interface SlotAdded { slotId: string, startsAt: string }
/** What `DELETE /api/e/:slug/slots/:slotId` returns: the removed Slot's id and how many Votes went with it (#15). */
export interface SlotRemoved { slotId: string, votesDeleted: number }

/** What `POST /api/e/:slug/rotate` returns: the new Invite link (#16). The old one answers 404 from now on. */
export interface RotatedInvite {
  inviteUrl: string
}

/**
 * What `GET /api/invite/:invite` returns to anyone, signed out too (screen 07, ADR 0006): the Event name and the
 * Host's Display name and avatar, nothing else.
 */
export interface InvitePreview {
  eventName: string
  host: { name: string, image: string | null }
}

/** What `POST /api/invite/:invite` returns: the Event the User is a Member of now, and whether this call added them (#10). */
export interface JoinedEvent {
  slug: string
  joined: boolean
}
