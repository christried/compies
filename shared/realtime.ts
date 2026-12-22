// What the room and the app say to each other (spec #153 § Protocol, ADR 0012, ADR 0013). The app and the Worker
// (realtime/) import this file, so it holds types and tiny helpers only. No message carries a game's name, id,
// image or clip: `event.changed` has no payload and the client refetches the Event read, which filters per viewer (#258).
// The one exception is an Activity entry of a game everyone may know (`activity.added`, #228, #229). A Message's text is the second thing the room
// carries that a Member typed (`chat.added`, #758), and every Member may read every Message.

import type { ActivityEntry } from './activity'
import type { Place } from './board'
import type { LiveMessage, MessageDeleter } from './chat'
import type { EmoteId } from './emote'
import { asRecord } from './record'

export const ROOM_PROTOCOL_VERSION = 1

/**
 * The message types of the room: the union of every message the room sends; Nuxt adds a type without a Worker deploy,
 * since the Worker checks only `v` and `type`. A change of an Event queues these with `publish`. `event.changed`:
 * something about the Event changed, the client refetches the Event read.
 */
export type RoomMessage
  = | { type: 'event.changed' }
  /** A new entry of the Activity feed (#159); the feed adds it at once. */
    | { type: 'activity.added', entry: ActivityEntry }
  /**
   * A Member took a new place on the Game board; `by` moved them (#160). The board glides the avatar from `from` to `to`. `swapped` is the Player whose
   * free-for-all Seat they took and where that Player went (#1120), in the one message, so no page draws two people on a Seat.
   */
    | { type: 'member.moved', userId: string, from: Place, to: Place, by: string, swapped?: { userId: string, to: Place } }
  /** Sent to a socket that just connected: every user who is online right now, the newcomer included (#162). */
    | { type: 'presence.sync', userIds: string[] }
  /** A user's first socket opened (#162). */
    | { type: 'presence.join', userId: string }
  /** A user's last socket closed or went silent (#162). */
    | { type: 'presence.leave', userId: string }
  /** The answer to a `clock.ping`, to the asking socket only: `t0` is the client's own, the envelope's `serverTime` is the server's (#162). */
    | { type: 'clock.pong', t0: number }
  /**
   * A Player of `team` cast a Veto on `drawId` (#231, spec #218 § Realtime room). Sent to the Users of that Party only (the named
   * send, #227), the Host only when the Host plays in it; never broadcast, so no other Party learns that someone vetoed.
   */
    | { type: 'veto.cast', drawId: string, team: number }
  /**
   * A Player of `team` chose a game in the turn `turnId` of Pick & Ban (#1068, spec #1066 § Secrecy). Sent to the Users of that Party only (the named
   * send, #227), the Host only when the Host plays in it; never broadcast, so no other Party learns that it chose. It names no game and no Player: the
   * chooser's own read carries the game, a teammate's only that the Party has chosen.
   */
    | { type: 'turn.chosen', turnId: string, team: number }
  /** A Member's Emote (#767), passed on by the room to every socket, the sender's included. `userId` is the token's, `sound`: the room's mark that it may play a cue (at most three a second). */
    | { type: 'emote.sent', userId: string, emote: EmoteId, sound: boolean }
  /** A new Message of the Chat (#758, spec #719 § A): the stored Message, to every socket of the Event, the writer's included; the page shows each Message once, by id. No `event.changed` goes with it, since nothing in the Event read changes (the write sets `broadcast: false`). */
    | { type: 'chat.added', message: LiveMessage }
  /** A Message that was deleted (#760, spec #719 § A): its id and who deleted it, to every socket of the Event; the text is gone and nothing else of the Message travels. The page turns the Message into its line by id. No `event.changed` goes with it (the delete sets `broadcast: false`). */
    | { type: 'chat.deleted', id: string, deletedBy: MessageDeleter }
  /** The Event's rows are gone (its Host deleted their account, #917, ADR 0020): the next read would answer 404, so the page shows „Event gelöscht“ (the state of a 410) without reading again. No payload and no `event.changed` with it; it names nothing and goes to every socket of the room, so it is no secrecy surface (CODING_STANDARDS § Secrecy). */
    | { type: 'event.gone' }
  /** The last message of the room to a User the Host removed (#697): sent by the removal to that User's sockets only, which the room then closes (ADR 0013, amendment of 2026-11-20). It names nobody and carries no data, so it is no secrecy surface beyond that: it goes to one User, who learns only that they are out. */
    | { type: 'member.removed' }

export type RoomMessageType = RoomMessage['type']

/** What the room sends: every message in an envelope that carries the version and the server's clock. */
export type Envelope<M extends RoomMessage = RoomMessage> = M & {
  v: typeof ROOM_PROTOCOL_VERSION
  /** Milliseconds since the epoch on the server, the moment it sent the message. */
  serverTime: number
}

export function envelope<M extends RoomMessage>(message: M, serverTime: number): Envelope<M> {
  return { ...message, v: ROOM_PROTOCOL_VERSION, serverTime }
}

/** What a client says to the room. Moves, words and Session actions are HTTP calls to Nuxt, never socket messages; the Emote is the one exception (ADR 0013, amendment of 2026-11-16), and it names no sender: the room knows it from the token. */
export type ClientMessage
  = | { type: 'clock.ping', t0: number }
    | { type: 'emote.send', emote: EmoteId }

// The heartbeat is plain text, not JSON, so the runtime answers it without waking the room (#162): the client sends
// `ping` every HEARTBEAT_MS and the room's auto-response says `pong`.
export const HEARTBEAT_PING = 'ping'
export const HEARTBEAT_PONG = 'pong'
export const HEARTBEAT_MS = 10_000

/** A socket with no heartbeat for this long is dead: the room's sweep closes it, and its user may go offline (#162).
 * 75 s, not 30: a hidden tab's throttled heartbeat fires about once a minute, so 30 s dropped such tabs and the dot flapped. */
export const SILENT_AFTER_MS = 75_000

/**
 * The body of a call to a room (Nuxt to Worker): the messages for every socket of the Event, or (#227) for the
 * sockets of the named Users only. The named send is its own shape, not `messages` + `to`: the Worker that runs in
 * production ignores unknown keys and would broadcast `messages`, so if Nuxt shipped first a sealed Veto would reach
 * every Party. With `direct`, the old Worker answers 400 (no `messages` array) and sends nothing: it fails closed.
 *
 * The third shape (#913, ADR 0013 amendment of 2026-11-20) sends `last` to every socket of the Users in `close`, then
 * closes those sockets: Nuxt cuts a User off who is no Member any more (a Deleted User, a removed Member). It has its
 * own keys for the same reason: neither `to` nor `messages` is in it, so an older Worker answers 400 and sends and
 * closes nothing, and a Worker that half understood it could never send the last message to every Member.
 */
export type RoomPublishBody
  = | { messages: Envelope[] }
    | { to: string[], direct: Envelope[] }
    | { close: string[], last: Envelope[] }

/** PartyServer's name for the room class: the kebab-case of its binding `EventRoom` (partyserver's routing). */
export const ROOM_PARTY = 'event-room'

/** The path of an Event's room on the Worker, for sockets and for the signed publish call alike. */
export function roomPath(eventId: string): string {
  return `/parties/${ROOM_PARTY}/${encodeURIComponent(eventId)}`
}

/**
 * The one call the other way (#1088, ADR 0013): when the next reminder is due, the Worker's timer posts to this route of the app, signed like a call to a
 * room (`signRoomCall` with PUSH_REMINDER_SECRET) over an empty body. Nuxt decides which Sessions get their reminder, and its answer (`PushRemindersSent`)
 * says when the next one is due, which is when the timer calls again.
 */
export const PUSH_REMINDERS_PATH = '/api/push/reminders'

/**
 * The Worker's timer of the reminders (ADR 0013, amendment of 2026-12-10): Nuxt posts a `ReminderWake` here, signed like a call to a room (with
 * ROOM_INTERNAL_SECRET), after a write that set a Date whose reminder is due before the timer would call.
 */
export const REMINDER_TIMER_PATH = '/reminders'

/** What a write tells the timer: call the reminder route at `at` (ms since the epoch) at the latest. */
export interface ReminderWake {
  at: number
}

/** A `ReminderWake` read from a body, or null when the body is no such thing. */
export function reminderWakeOf(value: unknown): ReminderWake | null {
  const { at } = asRecord(value)
  return typeof at === 'number' && Number.isSafeInteger(at) && at > 0 ? { at } : null
}

/**
 * What the room token endpoint answers: the Worker to connect to, the room's name (the Event id, which the Event read
 * does not carry) and the 60-second token to connect with.
 */
export interface RoomTicket {
  url: string
  room: string
  token: string
}
