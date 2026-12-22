import { sql } from 'drizzle-orm'
import { boolean, check, type AnyPgColumn, doublePrecision, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { APPEARANCES } from '../../shared/appearance'
import { ACTIVITY_TYPES, type ActivityParams, type ActivityType } from '../../shared/activity'
import { PHASES } from '../../shared/event'
import { ZONES } from '../../shared/board'
import { PRICE_SOURCES, STORE_URL_MAX, SUITABILITIES } from '../../shared/game'
import type { NotesDoc } from '../../shared/notes-doc'
import { COIN_SIDES, DRAW_KINDS, DRAW_OUTCOMES, DRAW_SOURCES } from '../../shared/rounds'
import { TURN_KINDS } from '../../shared/catchup'
import { CHOICE_RESULTS, PICK_BAN_KINDS, PICK_BAN_OUTCOMES } from '../../shared/pick-ban'
import { CEREMONY_GAGS } from '../../shared/ceremony'
import type { PairingPlan, Walkover } from '../../shared/pairing-plan'
import { FORMATS, SELECTION_MODES, TURN_SECONDS_MAX, TURN_SECONDS_MIN, TURN_SECONDS_STEP, VETO_SECONDS_MAX, VETO_SECONDS_MIN, VETO_SECONDS_STEP, type PointsTable } from '../../shared/settings'

const TURN_SECONDS = { min: TURN_SECONDS_MIN, max: TURN_SECONDS_MAX, step: TURN_SECONDS_STEP }
const VETO_SECONDS = { min: VETO_SECONDS_MIN, max: VETO_SECONDS_MAX, step: VETO_SECONDS_STEP }

// MVP schema (#1). Every instant is timestamptz in UTC (ADR 0003); every id is a database-generated uuid.

const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()

// A CHECK takes no parameters, so one of our own constants goes in raw: a list of values as SQL literals, a number as its digits.
const literals = (values: readonly string[]) => sql.raw(values.map(value => `'${value}'`).join(', '))
const number = (value: number) => sql.raw(String(value))
/** Whole seconds in a setting's range and step (the turn time, the Veto time: shared/settings.ts), for a column that may be null. */
const secondsInRange = (column: AnyPgColumn, { min, max, step }: { min: number, max: number, step: number }) =>
  sql`${column} BETWEEN ${number(min)} AND ${number(max)} AND ${column} % ${number(step)} = 0`

// Better Auth's core user model, renamed to `users` (ADR 0004). `name` and `image` mirror the
// provider; `displayName` is ours and NULL until profile setup is done. `isAdmin` comes from the env
// admin list at every sign-in, which also switches `canHost` on; `canHost` is otherwise granted and
// taken in the app and stays as stored (ADR 0002, amendment of 2026-11-20).
export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  displayName: text('display_name'),
  canHost: boolean('can_host').default(false).notNull(),
  isAdmin: boolean('is_admin').default(false).notNull(),
  // The newest Release the User has seen in „Was ist neu“ (#184); null for a User who has seen none.
  newsSeen: text('news_seen_version'),
  // The Tour version the User last saw, 0 for never (#646, GLOSSARY: Tour). Better Auth's insert gets the default (ADR 0004).
  tourSeen: integer('tour_seen_version').default(0).notNull(),
  // The Host tour version the User last saw, 0 for never (#462, GLOSSARY: Host tour): beside the Members' Tour's, so each shows once. Better Auth's insert gets the default.
  hostTourSeen: integer('host_tour_seen_version').default(0).notNull(),
  // The demo chapter's version the User last finished, left or dismissed the offer of, 0 for never (#1098, spec #1095 § The offer): beside the Tours', so
  // the offer shows once and the first chapter's number stays as it is. Better Auth's insert gets the default.
  demoSeen: integer('demo_seen_version').default(0).notNull(),
  // Whether the notice „Du darfst jetzt hosten“ waits for the User (#461, spec #1092): the Admin page's grant sets it, taking the Host permission and closing
  // the dialog clear it, and a Platform admin's sign-in clears it. False for everyone the migration finds and for a new User (Better Auth's insert gets the default).
  hostNoticeWaiting: boolean('host_notice_waiting').default(false).notNull(),
  // The User's Appearance (#401, GLOSSARY): light unless they choose otherwise. Better Auth's insert gets the default (ADR 0004).
  appearance: text('appearance', { enum: APPEARANCES }).default('light').notNull(),
  // The time of the deletion; null for a User who is not deleted (ADR 0020, #915).
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  // The key of the User's uploaded Profile picture in the image store (#678, GLOSSARY: Profile picture); null = none. Better Auth never writes it (ADR 0004),
  // so a sign-in overwrites `image` (the provider's) and leaves the upload alone.
  profileImageKey: text('profile_image_key'),
}, table => [
  // The image route looks a User up by the key it is asked for (#678).
  uniqueIndex('users_profile_image_key_idx').on(table.profileImageKey),
  // The list is written once, in shared/appearance.ts (#603); raw because a CHECK takes no parameters, safe because the values are our own constants.
  check('users_appearance_check', sql`${table.appearance} IN (${literals(APPEARANCES)})`),
])

// Better Auth's login sessions, provider accounts and OAuth state, renamed so that a bare "session"
// is free for the sittings of an Event (ADR 0004, ADR 0011). Columns as `npx auth generate` emits them, but timestamptz.
export const authSessions = pgTable('auth_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
}, table => [index('auth_sessions_user_id_idx').on(table.userId)])

export const authAccounts = pgTable('auth_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, table => [index('auth_accounts_user_id_idx').on(table.userId)])

export const authVerifications = pgTable('auth_verifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, table => [index('auth_verifications_identifier_idx').on(table.identifier)])

// A device's registration for Push messages (#672, spec #1085, GLOSSARY: Push message): the User, the push service's address and the device's two keys, as the
// browser's `PushSubscription` hands them over (`parsePushRegistration` in shared/push.ts checks them). One row per address: registering the same address again
// replaces its row. Nothing else about the device is stored. The row of a User is never deleted (ADR 0020), so `deleteUser` deletes these rows itself; `userId`
// has its index for that and for the sender, which reads the registrations of an Event's Members.
export const pushRegistrations = pgTable('push_registrations', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: createdAt(),
}, table => [index('push_registrations_user_id_idx').on(table.userId)])

export const eventPhase = pgEnum('event_phase', PHASES)
export const eventFormat = pgEnum('event_format', FORMATS)
export const selectionMode = pgEnum('selection_mode', SELECTION_MODES)
export const ceremonyGag = pgEnum('ceremony_gag', CEREMONY_GAGS)

export const events = pgTable('events', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  inviteToken: text('invite_token').notNull().unique(),
  hostId: uuid('host_id').notNull().references(() => users.id),
  name: text('name').notNull(),
  phase: eventPhase('phase').notNull(),
  // Event settings (#138, 1.3), set in the stepper. All null = not set up: only Events created before 1.3.
  // `hiddenWheel` belongs to the Lucky Wheel; with another Selection mode it is false. `vetoAllowance` belongs to both built modes (#816); a Host pick
  // Event from before 0.28 has null, which settingsFromRow reads as 0.
  format: eventFormat('format'),
  teamCount: integer('team_count'),
  teamSize: integer('team_size'),
  gameCount: integer('game_count'),
  pointsTable: jsonb('points_table').$type<PointsTable>(),
  selectionMode: selectionMode('selection_mode'),
  hiddenWheel: boolean('hidden_wheel'),
  // 0051 (#666): Loser's Advantage, an option of the Lucky Wheel. Null = off: every row from before 0.30, and what the previous deployment keeps writing (it does
  // not know the column, ADR 0007); settingsFromRow reads it.
  loserAdvantage: boolean('loser_advantage'),
  // Pool preview (#225): null only for Events not set up and rows the code before 0.6 wrote (storedPoolPreview reads it as on unless the wheel is hidden).
  poolPreview: boolean('pool_preview'),
  vetoAllowance: integer('veto_allowance'),
  // 0049 (#817): the Handicap, each Party's own Veto allowance (index 0 = team 1), beside the common number in `vetoAllowance`. Null = off: every row from before 0.28,
  // and what the previous deployment keeps writing (it does not know the column, ADR 0007); settingsFromRow fits a stored list to the team count.
  handicap: jsonb('handicap').$type<number[]>(),
  // 0052 (#664): the turn time of Pick & Ban in seconds (GLOSSARY: Turn time). Null under every other mode, and what the previous deployment keeps writing (it does
  // not know the column, ADR 0007): settingsFromRow reads a null as 60 under Pick & Ban and ignores the column under another mode.
  turnSeconds: integer('turn_seconds'),
  // 0054 (#1123): the Veto time in seconds (GLOSSARY: Veto time). Null under Pick & Ban, on every row from before 0.31, and what the previous deployment keeps writing
  // (it does not know the column, ADR 0007): settingsFromRow reads a null as 30 in a mode with Vetoes and ignores the column under Pick & Ban.
  vetoSeconds: integer('veto_seconds'),
  // 0060 (#693, ADR 0022): the Pairing plan, a setting beside the Format. Null = none: every row from before 0.39, and what the previous deployment keeps writing (it does
  // not know the column, ADR 0007). A bracket's Game count and Points table are in their own columns, so a reader that knows no plan still finds them.
  pairingPlan: jsonb('pairing_plan').$type<PairingPlan>(),
  // 0060 (#693): what the plan's Pairings are worked out from besides the Results (shared/bracket.ts): the team positions by Seed, drawn at the first Session start, and the
  // Walkovers the Host gave. Null = none. Both are written under the Event lock alone.
  seeding: integer('seeding').array(),
  walkovers: jsonb('walkovers').$type<Walkover[]>(),
  // 0053 (#1068, for #1070): the instant the Host last took „Letztes Spiel“ in Pick & Ban (the request's clock, ADR 0013); null before the first. The game it brought decides
  // a Tie: until a Round has its Result at or after this instant, no turn starts and no waiting pick is offered (`tieGamePending` in shared/pick-ban.ts). Nothing clears it.
  lastGameAt: timestamp('last_game_at', { withTimezone: true }),
  // 0041 (#957): the instant the Host uncovered the Hidden wheel (the request's clock, ADR 0013); null while it is not uncovered. From then on the wheel reads as a
  // visible wheel for everyone (`wheelHidden` in shared/uncover.ts); `hiddenWheel` keeps the setting, so the Pool preview stays off.
  wheelUncoveredAt: timestamp('wheel_uncovered_at', { withTimezone: true }),
  // 0023 (#277): the instant the Host finished the Event (the request's clock, ADR 0013). Home keeps a finished Event listed for 24 h from it (`eventStaysOnHome`, #282).
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  // 0025 (#309): the Award ceremony's latest start (the request's clock plus the lead, ADR 0013) and its gag. The run's end is not stored: shared/ceremony.ts derives it. A restart overwrites both.
  ceremonyStartsAt: timestamp('ceremony_starts_at', { withTimezone: true }),
  ceremonyGag: ceremonyGag('ceremony_gag'),
  // 0033 (#445): true once the Host has started the Award ceremony at least once; ceremonyShownOf also counts a stored start (the previous deployment writes only the start). A restart changes nothing.
  ceremonyShown: boolean('ceremony_shown').default(false).notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, table => [
  // A stored end belongs to a finished Event, never to a running one (#277). The converse is not checked: the code under the Event lock is the one writer.
  check('events_finished_at_phase_check', sql`${table.finishedAt} IS NULL OR ${table.phase} = 'finished'`),
  // The ceremony's start and gag are set together, and only in a finished Event (#309).
  check('events_ceremony_pair_check', sql`(${table.ceremonyStartsAt} IS NULL) = (${table.ceremonyGag} IS NULL)`),
  check('events_ceremony_phase_check', sql`${table.ceremonyStartsAt} IS NULL OR ${table.phase} = 'finished'`),
  // The turn time's range and step (#664, TURN_SECONDS_* in shared/settings.ts). It is not tied to the Selection mode: the previous deployment changes a mode without
  // knowing the column, and the readers ask the mode first.
  check('events_turn_seconds_check', sql`${table.turnSeconds} IS NULL OR (${secondsInRange(table.turnSeconds, TURN_SECONDS)})`),
  // The Veto time's range and step (#1123, VETO_SECONDS_* in shared/settings.ts), not tied to the Selection mode for the turn time's reason.
  check('events_veto_seconds_check', sql`${table.vetoSeconds} IS NULL OR (${secondsInRange(table.vetoSeconds, VETO_SECONDS)})`),
])

// A sitting of an Event on one Date (ADR 0011, #48). The Date lives here, not on the Event.
// `slotId` is the Slot the Date came from, if any: a Slot a Session refers to is no longer open.
// `previousStartsAt` is the Date the last Reopen or removal withdrew (for the notice); `icsSequence` is this
// Session's own calendar SEQUENCE. `removedAt` is set when the Host removed a Session that has, or had, a
// Date (#65): the row stays only for its notice and counts nowhere else. `startedAt` and `endedAt` (#164) are the
// Host's start and end: a Session with `startedAt` and no `endedAt` is the Running Session, at most one per Event.
// `remindedFor` is the Date whose reminder went out (#1088): the Session is due again only once its Date differs, so a Reschedule needs no clearing.
export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  previousStartsAt: timestamp('previous_starts_at', { withTimezone: true }),
  slotId: uuid('slot_id').references(() => pollSlots.id, { onDelete: 'set null' }),
  icsSequence: integer('ics_sequence').default(0).notNull(),
  removedAt: timestamp('removed_at', { withTimezone: true }),
  startedAt: timestamp('started_at', { withTimezone: true }),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  remindedFor: timestamp('reminded_for', { withTimezone: true }),
}, table => [
  check('sessions_ended_after_started_check', sql`${table.endedAt} IS NULL OR ${table.startedAt} IS NOT NULL`),
  uniqueIndex('sessions_one_running_per_event_idx').on(table.eventId).where(sql`${table.startedAt} IS NOT NULL AND ${table.endedAt} IS NULL AND ${table.removedAt} IS NULL`),
  // The reminder's search (#1088): the Dates of the Sessions that have not started.
  index('sessions_reminder_due_idx').on(table.startsAt).where(sql`${table.startedAt} IS NULL AND ${table.removedAt} IS NULL`),
])

// The names the first Session start froze (#164), read only in an Event finished before 0.12 (#438): one row per team
// position. `frozenName` null means the Team colour's name. A Team name is composed from the Team words otherwise; the
// previous deployment may still write rows during the switch-over (ADR 0007), the new code ignores them until the
// Finish, which deletes them.
export const eventTeams = pgTable('event_teams', {
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  frozenName: text('frozen_name'),
}, table => [
  primaryKey({ columns: [table.eventId, table.position] }),
  check('event_teams_position_check', sql`${table.position} >= 1`),
])

export const memberZone = pgEnum('member_zone', ZONES)

export const eventMembers = pgTable('event_members', {
  eventId: uuid('event_id').notNull().references(() => events.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
  /** `bench` is legacy: only the deployment before 0.12 writes it (ADR 0007 switch-over, #437); the code reads it as the Stands. */
  zone: memberZone('zone').default('stands').notNull(),
  /** The team position (1..team count) while the zone is `team`, else null (#160). */
  team: integer('team'),
  /** When the Member took this team seat; the latest one wins the race for a last place (#160). Null outside a team. */
  teamJoinedAt: timestamp('team_joined_at', { withTimezone: true }),
  /** The Member's contribution to their team's name: one word without whitespace, at most 12 characters (checked in code, not here: Postgres counts code points). Null outside a team (#161). */
  teamWord: text('team_word'),
}, table => [
  primaryKey({ columns: [table.eventId, table.userId] }),
  index('event_members_event_id_team_idx').on(table.eventId, table.team),
  check('event_members_team_zone_check', sql`(${table.zone} = 'team') = (${table.team} IS NOT NULL)`),
  check('event_members_team_joined_at_check', sql`(${table.team} IS NULL) = (${table.teamJoinedAt} IS NULL)`),
  check('event_members_team_word_team_check', sql`${table.teamWord} IS NULL OR ${table.team} IS NOT NULL`),
  check('event_members_team_word_form_check', sql`${table.teamWord} IS NULL OR ${table.teamWord} ~ '^\\S+$'`),
])

export const pollSlots = pgTable('poll_slots', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, table => [unique().on(table.eventId, table.startsAt)])

export const voteValue = pgEnum('vote_value', ['yes', 'maybe', 'no'])

export const pollVotes = pgTable('poll_votes', {
  slotId: uuid('slot_id').notNull().references(() => pollSlots.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id),
  value: voteValue('value').notNull(),
  /** A short remark on the Vote, read by every Member (#102). */
  note: text('note'),
  updatedAt: updatedAt(),
}, table => [primaryKey({ columns: [table.slotId, table.userId] })])

// A game's Suitability (#171): an Event's Format stays teams or free-for-all; a game can suit more kinds of play.
export const gameSuitability = pgEnum('game_suitability', SUITABILITIES)
// A game's Price source (#337, GLOSSARY: Price): an enum of its own, since the glossary term is its own.
export const priceSource = pgEnum('price_source', PRICE_SOURCES)

// The Game library (#141, brief §15): one library per Host (ADR 0018). Games are never deleted, so
// Events that used them keep working. `imageKey` names the image in the image store (#143); `youtubeId`
// is the clip's video id, played from `clipStart` for `clipLength` seconds.
export const games = pgTable('games', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  imageKey: text('image_key'),
  youtubeId: text('youtube_id'),
  clipStart: integer('clip_start').default(0).notNull(),
  clipLength: integer('clip_length').default(30).notNull(),
  playersMin: integer('players_min'),
  playersMax: integer('players_max'),
  /** What kind of play the game works for, any number of them (#171). Was `formats` until 0007. */
  suitabilities: gameSuitability('suitabilities').array().default(sql`'{}'`).notNull(),
  // Game notes (#223, #727, ADR 0019): the document (a NotesDoc), at most GAME_NOTES_MAX visible characters; null = none.
  notes: jsonb('notes_doc').$type<NotesDoc>(),
  // The 0.15 text column (ADR 0007): the new code neither reads nor writes it. The Release after 0.16 drops it with the trigger that fills `notes_doc` from it.
  notesLegacy: text('notes'),
  // The Price (#337, GLOSSARY: Price): amount in cents, where it is bought, the day it was last checked. All null = no Price.
  priceCents: integer('price_cents'),
  priceSource: priceSource('price_source'),
  priceCheckedAt: timestamp('price_checked_at', { withTimezone: true }),
  // The Store link (#1025, GLOSSARY: Store link): an https address as the URL parser writes it, at most STORE_URL_MAX characters; null = none.
  storeUrl: text('store_url'),
  // When the owner archived the game (#467, spec #717 § B); null = not archived. The library list carries every own game flagged.
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdBy: uuid('created_by').notNull().references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, table => [
  index('games_created_by_idx').on(table.createdBy),
  // Lookups by image key (#171, review S6).
  index('games_image_key_idx').on(table.imageKey),
  // The day and the source are set together; an amount only for a paid source, and an amount is 0,01 to 999,99 (#337).
  check('games_price_checked_pair_check', sql`(${table.priceCheckedAt} IS NULL) = (${table.priceSource} IS NULL)`),
  check('games_price_cents_source_check', sql`${table.priceCents} IS NULL OR (${table.priceSource} IS NOT NULL AND ${table.priceSource} NOT IN ('free_to_play', 'subscription'))`),
  check('games_price_cents_range_check', sql`${table.priceCents} IS NULL OR ${table.priceCents} BETWEEN 1 AND 99999`),
  // The Store link is an https address of at most STORE_URL_MAX characters (#1025); the server's parser writes it so. Raw because a CHECK takes no
  // parameters, safe because the number is our own constant (as the Appearance's list above).
  check('games_store_url_check', sql`${table.storeUrl} IS NULL OR (left(${table.storeUrl}, 8) = 'https://' AND char_length(${table.storeUrl}) <= ${number(STORE_URL_MAX)})`),
])

// The games of an Event's Game pool (#146, ADR 0014): one pool, so a game is in it once. The Tiebreaker pool's column and
// type went in two steps (#286 stopped reading them, #301 dropped them once 0.9 served).
export const eventPoolGames = pgTable('event_pool_games', {
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  gameId: uuid('game_id').notNull().references(() => games.id),
}, table => [
  primaryKey({ columns: [table.eventId, table.gameId] }),
  // Lookups by game (#171, review S6). The primary key serves the lookups by Event.
  index('event_pool_games_game_id_idx').on(table.gameId),
])

// The Tags of a game (#335, GLOSSARY: Tag). `key` is the normalised spelling that makes two Tags one (normaliseTag), `label` the
// spelling shown; `position` is the order the editor sent them. The Tags in use are the keys some row carries, each with the label of
// its earliest row (`createdAt`, then game): a Tag no game carries has no row left. Rows go with their game.
export const gameTags = pgTable('game_tags', {
  gameId: uuid('game_id').notNull().references(() => games.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  label: text('label').notNull(),
  position: integer('position').notNull(),
  createdAt: createdAt(),
}, table => [
  primaryKey({ columns: [table.gameId, table.key] }),
  check('game_tags_position_check', sql`${table.position} >= 0`),
  // Lookups by key: the label a new row takes and the Tags in use (#335). The primary key serves lookups by game.
  index('game_tags_key_idx').on(table.key),
])

// A Game share (#715, spec #1042, GLOSSARY: Game share): games a Host offers from their library through a link with `token`, until they end it, which
// deletes the row. The token is stored plain, as the Invite token is, so the owner's list shows the link again. Nothing about the share's use is stored.
// `owner_id` has no cascade: users rows are never deleted (ADR 0020), and the deletion of a User removes their shares with their library.
export const gameShares = pgTable('game_shares', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerId: uuid('owner_id').notNull().references(() => users.id),
  token: text('token').notNull().unique(),
  createdAt: createdAt(),
}, table => [
  // The owner's list filters on it. The unique constraint serves the lookups by token.
  index('game_shares_owner_id_idx').on(table.ownerId),
])

// The games of a Game share (#715): the ids picked when it was made, so a game added to the library later is not in it. An Archived game stays in the row and
// is left out at read time, so restoring it brings it back. Rows go with their share and with their game (a deletion of the library deletes its games).
export const gameShareGames = pgTable('game_share_games', {
  shareId: uuid('share_id').notNull().references(() => gameShares.id, { onDelete: 'cascade' }),
  gameId: uuid('game_id').notNull().references(() => games.id, { onDelete: 'cascade' }),
}, table => [
  primaryKey({ columns: [table.shareId, table.gameId] }),
  // Lookups by game. The primary key serves the lookups by share.
  index('game_share_games_game_id_idx').on(table.gameId),
])

// The Host's Event notes (#731, GLOSSARY: Event notes): one document per Event and game, in the editor's document format (ADR 0019). It belongs to the Event
// and the game, not to the Game pool row, so it stays when the game leaves the pool and exists for a game the Host set directly. A cleared note has no row.
// The game is in the Event's Host's library (the route checks, ADR 0018); games are never deleted, so the key has no cascade. Rows go with their Event.
export const eventGameNotes = pgTable('event_game_notes', {
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  gameId: uuid('game_id').notNull().references(() => games.id),
  notes: jsonb('notes').$type<NotesDoc>().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, table => [
  primaryKey({ columns: [table.eventId, table.gameId] }),
  // Lookups by game (#656's game page). The primary key serves the lookups by Event.
  index('event_game_notes_game_id_idx').on(table.gameId),
])

// The Chat's Messages (#757, spec #719 § A, GLOSSARY: Message): what a Member wrote in an Event's Chat. A Message goes with its Event and is not an
// Activity entry (ADR 0016). `id` has no database default: the page that writes it makes the id (0.18-3), so a retry is told from a new Message. `text` is
// NULL once deleted, and the line says who deleted it: `deleted_by` is `host` or `writer`, and the Host's own Message records `writer`, which the schema
// cannot check (the write does). The read filters by Event and orders by the instant, so that is the index.
export const messageDeleter = pgEnum('message_deleter', ['host', 'writer'])

export const messages = pgTable('messages', {
  id: uuid('id').primaryKey(),
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  // `writerId` has no index, as `vetoes.userId` has none: deleting a User scans this table, which is rare and small. A User with a Message is not deleted
  // (no cascade, no null), as with every reference to a User.
  writerId: uuid('writer_id').notNull().references(() => users.id),
  text: text('text'),
  writtenAt: timestamp('written_at', { withTimezone: true }).notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: messageDeleter('deleted_by'),
}, table => [
  index('messages_event_id_written_at_idx').on(table.eventId, table.writtenAt),
  // A deleted Message holds no text, and a live one holds text: the text of a deleted Message is gone from the row, not hidden (spec § A).
  check('messages_deleted_text_check', sql`(${table.deletedAt} IS NULL) = (${table.text} IS NOT NULL)`),
  check('messages_deleted_pair_check', sql`(${table.deletedAt} IS NULL) = (${table.deletedBy} IS NULL)`),
])

export const activityType = pgEnum('activity_type', ACTIVITY_TYPES)

// The Activity feed (#159, GLOSSARY: Activity feed): what happened in an Event, written in the same transaction as the
// change it records (server/utils/activity.ts). `actorId` is null when the app did it. `params` holds ids, numbers and
// instants only, never a game's name (ActivityParams checks it); the one wide string is `teamNames`, the Team names an entry that names a
// team stores (#440, ADR 0016). The feed reads one Event's entries by time, so that is the index. Entries go with their Event.
export const activity = pgTable('activity', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  type: activityType('type').$type<ActivityType>().notNull(),
  actorId: uuid('actor_id').references(() => users.id),
  params: jsonb('params').$type<ActivityParams[ActivityType]>().default({}).notNull(),
  at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
}, table => [index('activity_event_id_at_idx').on(table.eventId, table.at)])

// The game round of Glücksrad (0.7, spec #218 § Schema, #228): Rounds, their draws, Vetoes, Bonus Vetoes, coin tosses and
// the Countdown. One migration (0017) adds all six tables, though #228 uses only the first two: the later tickets (#229
// spin, #231 Vetoes, #233 Bonus Vetoes, #235 coin, #236 Countdown) then need no schema change. The tables are new, so the
// code that serves during the switch-over (ADR 0007) neither reads nor writes them. Every instant a rule compares with
// "now" is written from `useClock(event).now()`, never the database's `now()`: Nuxt stamps each instant and tests move
// the clock past it (ADR 0013, amended 2026-10-31).

export const drawSource = pgEnum('draw_source', DRAW_SOURCES)
export const drawKind = pgEnum('draw_kind', DRAW_KINDS)
export const drawOutcome = pgEnum('draw_outcome', DRAW_OUTCOMES)
export const coinSide = pgEnum('coin_side', COIN_SIDES)

// One of the games an Event plays (GLOSSARY: Round). It begins with a spin or with the Host setting a game and keeps going
// through vetoed draws until no Veto stops its game. `gameId` and `setAt` are null while it is being drawn and set
// together; `setAt` is when the game was set (the end of the Veto window for a draw that had one). `putBackAt` is the Host's
// put-back: a soft removal, because Vetoes spent in a put-back Round stay spent and the history stays. 0.8 adds the Result
// (0022, #273): the Round's number and `resultAt`, and `correctedAt` for #275; its Places are in `round_places`. Only one Round per
// Event can be in its draw at a time (the partial unique index).
export const rounds = pgTable('rounds', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  gameId: uuid('game_id').references(() => games.id),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  setAt: timestamp('set_at', { withTimezone: true }),
  putBackAt: timestamp('put_back_at', { withTimezone: true }),
  // 0022 (#273): the Result. `number` is the Round's number („Spiel 3“), given when its Result is entered (the highest in the Event + 1,
  // under the Event lock); `resultAt` is that moment (the request's clock, ADR 0013); `correctedAt` is the instant of the latest Correction (#275), null until one.
  number: integer('number'),
  resultAt: timestamp('result_at', { withTimezone: true }),
  correctedAt: timestamp('corrected_at', { withTimezone: true }),
  // 0060 (#693, ADR 0022): the number of the Pairing the Round plays under a Pairing plan, given with its first draw; null in every other Event. One Round stands per Pairing.
  pairing: integer('pairing'),
}, table => [
  check('rounds_set_game_check', sql`(${table.setAt} IS NULL) = (${table.gameId} IS NULL)`),
  // Only a Round with its game is put back; a Walkover (#693) also takes along the Pairing's Round that waits for a respin.
  check('rounds_put_back_after_set_check', sql`${table.putBackAt} IS NULL OR ${table.setAt} IS NOT NULL OR ${table.pairing} IS NOT NULL`),
  check('rounds_pairing_check', sql`${table.pairing} IS NULL OR ${table.pairing} >= 1`),
  uniqueIndex('rounds_one_per_pairing_idx').on(table.eventId, table.pairing).where(sql`${table.putBackAt} IS NULL`),
  uniqueIndex('rounds_one_drawn_per_event_idx').on(table.eventId).where(sql`${table.setAt} IS NULL AND ${table.putBackAt} IS NULL`),
  // The Event read lists an Event's Rounds in start order; the image route and the feed look a Round up by its game.
  index('rounds_event_id_started_at_idx').on(table.eventId, table.startedAt),
  index('rounds_game_id_idx').on(table.gameId),
  check('rounds_number_result_check', sql`(${table.number} IS NULL) = (${table.resultAt} IS NULL)`),
  check('rounds_number_positive_check', sql`${table.number} IS NULL OR ${table.number} >= 1`),
  // A Round with a Result is set and was not put back (the code enforces it under the Event lock; this is the backstop).
  check('rounds_result_stands_check', sql`${table.resultAt} IS NULL OR (${table.setAt} IS NOT NULL AND ${table.putBackAt} IS NULL)`),
  check('rounds_corrected_after_result_check', sql`${table.correctedAt} IS NULL OR ${table.resultAt} IS NOT NULL`),
  unique('rounds_event_id_number_unique').on(table.eventId, table.number),
])

// A Round's Result (GLOSSARY: Result, Place, Score; 0022, #273): one row per Party. `team` is the Party's team position (from 1),
// `place` its Place (from 1; a Shared place repeats), `score` the optional Score as trimmed text (null = none). Entering a Result
// writes the rows once; a Correction (#275) replaces them whole. The table is new, so the code that serves during the switch-over (ADR 0007) neither reads nor writes it.
export const roundPlaces = pgTable('round_places', {
  roundId: uuid('round_id').notNull().references(() => rounds.id, { onDelete: 'cascade' }),
  team: integer('team').notNull(),
  place: integer('place').notNull(),
  score: text('score'),
}, table => [
  primaryKey({ columns: [table.roundId, table.team] }),
  check('round_places_team_check', sql`${table.team} >= 1`),
  check('round_places_place_check', sql`${table.place} >= 1`),
])

// A Round's draws: a spin, a set or a pick (Loser's Pick, #665: timed like a set, with its Party in `team`); vetoed ones stay in their Round. `source` says where the game came from (a library game
// never returns to a pool). The instants: `committedAt` (the server drew or the Host set it), `spinStartAt` (a spin only: the
// wheel starts a short lead after the commit), `stopAt` (the wheel's stop; for a set draw the commit itself; the clip starts
// here) and `vetoEndsAt` (the end of the Veto window, null when no window opens; the Host's skip of the clip may move it earlier,
// to 30 s after the skip, never later, #506). A draw settles at the first read or write
// after its last instant: `outcome` and `settledAt` are null until then. A spin keeps what #229 needs to replay it
// identically on reload: the games of the slices in order, the placeholder labels shuffled for that spin (null on a visible
// wheel), the result index and the offset within the slice (a fraction from 0 up to 1). `clipSkippedAt` (0018, #230) is when the
// Host skipped the draw's clip for everyone: the clip is a read of the instants, so the skip has to be stored to reach Members who
// join later. It is nullable and new, so the code that serves during the switch-over (ADR 0007) neither reads nor writes it.
export const draws = pgTable('draws', {
  id: uuid('id').defaultRandom().primaryKey(),
  roundId: uuid('round_id').notNull().references(() => rounds.id, { onDelete: 'cascade' }),
  gameId: uuid('game_id').notNull().references(() => games.id),
  source: drawSource('source').notNull(),
  kind: drawKind('kind').notNull(),
  committedAt: timestamp('committed_at', { withTimezone: true }).notNull(),
  spinStartAt: timestamp('spin_start_at', { withTimezone: true }),
  stopAt: timestamp('stop_at', { withTimezone: true }).notNull(),
  vetoEndsAt: timestamp('veto_ends_at', { withTimezone: true }),
  clipSkippedAt: timestamp('clip_skipped_at', { withTimezone: true }),
  outcome: drawOutcome('outcome'),
  settledAt: timestamp('settled_at', { withTimezone: true }),
  sliceGameIds: uuid('slice_game_ids').array(),
  sliceLabels: text('slice_labels').array(),
  resultIndex: integer('result_index'),
  resultOffset: doublePrecision('result_offset'),
  // 0051 (#666, for #665): the Party that picked the game, on a `pick` draw and on no other. A team number, never a Player (spec #1060 story 37).
  team: integer('team'),
  // 0054 (#1123): the Event's Veto time at the commit, on a draw with a Veto window and on no other. The window keeps it: a skip ends the window this long after
  // it, and a card without a video shows for at most this long (shared/draw-timeline.ts, `windowVetoSeconds`). Null on a draw with a window from before 0.31 and
  // on one the previous deployment writes: they count the fixed 30 s they were written with.
  vetoSeconds: integer('veto_seconds'),
}, table => [
  // The kind is compared as text: migration 0051 adds the value `pick` and this check in one transaction, and Postgres refuses a new enum value there.
  check('draws_pick_team_check', sql`(${table.kind}::text = 'pick') = (${table.team} IS NOT NULL)`),
  check('draws_team_check', sql`${table.team} IS NULL OR ${table.team} >= 1`),
  check('draws_veto_seconds_check', sql`${table.vetoSeconds} IS NULL OR (${table.vetoEndsAt} IS NOT NULL AND ${secondsInRange(table.vetoSeconds, VETO_SECONDS)})`),
  check('draws_settled_check', sql`(${table.outcome} IS NULL) = (${table.settledAt} IS NULL)`),
  check('draws_instants_check', sql`${table.stopAt} >= ${table.committedAt} AND (${table.spinStartAt} IS NULL OR (${table.spinStartAt} >= ${table.committedAt} AND ${table.stopAt} >= ${table.spinStartAt})) AND (${table.vetoEndsAt} IS NULL OR ${table.vetoEndsAt} >= ${table.stopAt})`),
  // A spin has its slices and its result, a set has none of them; the result slice is the drawn game.
  check('draws_spin_check', sql`CASE WHEN ${table.kind} = 'spin' THEN ${table.spinStartAt} IS NOT NULL AND ${table.sliceGameIds} IS NOT NULL AND ${table.resultIndex} IS NOT NULL AND ${table.resultOffset} IS NOT NULL ELSE ${table.spinStartAt} IS NULL AND ${table.sliceGameIds} IS NULL AND ${table.sliceLabels} IS NULL AND ${table.resultIndex} IS NULL AND ${table.resultOffset} IS NULL END`),
  check('draws_result_check', sql`${table.kind} <> 'spin' OR (${table.resultIndex} >= 0 AND ${table.resultIndex} < cardinality(${table.sliceGameIds}) AND ${table.sliceGameIds}[${table.resultIndex} + 1] = ${table.gameId} AND (${table.sliceLabels} IS NULL OR cardinality(${table.sliceLabels}) = cardinality(${table.sliceGameIds})) AND ${table.resultOffset} >= 0 AND ${table.resultOffset} < 1)`),
  index('draws_round_id_idx').on(table.roundId),
  // The Rounds rules ask which draws take a game (gameTaken, the pool's games left), and a game cannot be deleted while a draw names it (F18).
  index('draws_game_id_idx').on(table.gameId),
])

// A Party's Veto on a draw (GLOSSARY: Veto): the Party is a team number, `userId` is the Player who cast it. A Party casts at
// most one per draw, which the primary key enforces in the database. Vetoes cast on a draw are used up when it settles as
// vetoed; the allowance spent is counted from these rows.
// `userId` has no index, as `activity.actorId` has none (1.4): deleting a User scans this table, which is rare and small (Q17).
export const vetoes = pgTable('vetoes', {
  drawId: uuid('draw_id').notNull().references(() => draws.id, { onDelete: 'cascade' }),
  team: integer('team').notNull(),
  userId: uuid('user_id').notNull().references(() => users.id),
  castAt: timestamp('cast_at', { withTimezone: true }).notNull(),
}, table => [
  primaryKey({ columns: [table.drawId, table.team] }),
  check('vetoes_team_check', sql`${table.team} >= 1`),
])

// A Party's ban or pass under Loser's Advantage (GLOSSARY: Ban, Loser's Advantage; 0051, #666): one row per Party and Round. `forRound` is the Round it was made
// for, which does not exist yet: the Rounds the Event had begun, put-back ones too, plus one (`comingRound` in shared/catchup.ts), so never the first. `gameId` is
// the banned game, null for a pass („Kein Ban“). A banned game is out of the Game pool for the whole Event (`readPool` leaves it out), also when Loser's Advantage
// is switched off later; a ban cannot be withdrawn, so there is no update and no delete. No Player is stored: a ban names its Party only (spec #1060 story 37),
// so a User's deletion finds nothing here. Two Parties may ban the same game for one Round (both rows stand). The game's row goes with its game, which only
// leaves with its Host's library, and that takes the Event too.
export const bans = pgTable('bans', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  team: integer('team').notNull(),
  forRound: integer('for_round').notNull(),
  gameId: uuid('game_id').references(() => games.id, { onDelete: 'cascade' }),
  madeAt: timestamp('made_at', { withTimezone: true }).notNull(),
}, table => [
  check('bans_team_check', sql`${table.team} >= 1`),
  check('bans_for_round_check', sql`${table.forRound} >= 2`),
  // One ban or pass per Party and Round: the second Player of a Party is refused under the Event lock, and this is the backstop. It serves every read by Event.
  uniqueIndex('bans_event_id_for_round_team_idx').on(table.eventId, table.forRound, table.team),
  // The Game pool leaves out a banned game (readPool), and the feed names one (namedGames): both look a ban up by its game.
  index('bans_game_id_idx').on(table.gameId),
])

// A catch-up turn the Activity feed has announced (0051, #666): one row per turn, so its entry („… dürfen bannen“) is written once per Party and Round however often
// the turn closes and opens again. `kind` is one of TURN_KINDS: a Party's ban turn (#666), and for Loser's Pick (#665) a Party's pick turn and the wheel's turn while
// several Parties trail together, which has no Party (`team` null). `forRound` counts as on `bans`. A turn is derived from the Standings and never stored: this table
// only remembers what the feed has said.
export const catchupTurns = pgTable('catchup_turns', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  forRound: integer('for_round').notNull(),
  kind: text('kind', { enum: TURN_KINDS }).notNull(),
  team: integer('team'),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull(),
}, table => [
  // Raw because a CHECK takes no parameters, safe because the list is our own constant (as the Appearance's list).
  check('catchup_turns_kind_check', sql`${table.kind} IN (${literals(TURN_KINDS)})`),
  check('catchup_turns_team_check', sql`(${table.kind} = 'wheel') = (${table.team} IS NULL) AND (${table.team} IS NULL OR ${table.team} >= 1)`),
  check('catchup_turns_for_round_check', sql`${table.forRound} >= 1`),
  // Once per Party and Round, and the wheel's turn once per Round: two partial indexes, since a null team never clashes with another in a plain one.
  uniqueIndex('catchup_turns_party_idx').on(table.eventId, table.forRound, table.kind, table.team).where(sql`${table.team} IS NOT NULL`),
  uniqueIndex('catchup_turns_wheel_idx').on(table.eventId, table.forRound, table.kind).where(sql`${table.team} IS NULL`),
])

// A Veto the Host granted a Party on top of the Veto allowance (GLOSSARY: Bonus Veto), at most 9 per Party over the Event
// (checked in code under the Event lock). Nobody takes one away, so there is no undo and no update.
// `grantedBy` has no index, as `activity.actorId` has none (1.4): deleting a User scans this table, which is rare and small (Q17).
export const bonusVetoes = pgTable('bonus_vetoes', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  team: integer('team').notNull(),
  grantedBy: uuid('granted_by').notNull().references(() => users.id),
  grantedAt: timestamp('granted_at', { withTimezone: true }).notNull(),
}, table => [
  check('bonus_vetoes_team_check', sql`${table.team} >= 1`),
  index('bonus_vetoes_event_id_team_idx').on(table.eventId, table.team),
])

// A toss of the Coin flip (GLOSSARY: Coin flip): the server picks `side`; the toss runs from `startedAt` and lands at
// `landsAt`. The side reaches clients with the toss, but the UI and the feed show it only at the landing. A toss belongs to the
// Session it was made in (`sessionId`, 0020, #259); no time comparison decides it. Nullable: tosses from before and those the code
// that serves during the switch-over writes (ADR 0007) have none, and are shown in no Session.
// `tossedBy` has no index, as `activity.actorId` has none (1.4): deleting a User scans this table, which is rare and small (Q17).
export const coinTosses = pgTable('coin_tosses', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').references(() => sessions.id, { onDelete: 'cascade' }),
  side: coinSide('side').notNull(),
  tossedBy: uuid('tossed_by').notNull().references(() => users.id),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  landsAt: timestamp('lands_at', { withTimezone: true }).notNull(),
}, table => [
  check('coin_tosses_lands_after_start_check', sql`${table.landsAt} >= ${table.startedAt}`),
  index('coin_tosses_event_id_started_at_idx').on(table.eventId, table.startedAt),
  index('coin_tosses_session_id_started_at_idx').on(table.sessionId, table.startedAt),
])

// The Countdown (GLOSSARY: Countdown): one per Event, during a running Session; ending the Session deletes it. `durationMs`
// is what the Host set (5 s to 99:59). `remainingMs` is the time left, and `startedAt` is set while it runs: it then ends at
// `startedAt + remainingMs`; paused (no `startedAt`) it stands at `remainingMs`, and a reset sets `remainingMs` back to the
// duration.
export const countdowns = pgTable('countdowns', {
  eventId: uuid('event_id').primaryKey().references(() => events.id, { onDelete: 'cascade' }),
  durationMs: integer('duration_ms').notNull(),
  remainingMs: integer('remaining_ms').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }),
  // Last started or resumed (#441): the stage block of the Countdown rises at it. Pause, reset and zero leave it, so a paused Countdown keeps its place; nothing filters on it.
  lastStartedAt: timestamp('last_started_at', { withTimezone: true }),
  // The Countdown title (#1026, spec #1029 § Countdown title): set with the Countdown, kept by start, pause and reset; null for none. Its
  // length is counted in graphemes by `countdownTitle` (shared/countdown.ts), which SQL cannot count, so the CHECK holds only its form.
  title: text('title'),
}, table => [
  check('countdowns_title_form_check', sql`${table.title} IS NULL OR (${table.title} <> '' AND ${table.title} = btrim(${table.title}))`),
  check('countdowns_duration_check', sql`${table.durationMs} BETWEEN 5000 AND 5999000`),
  check('countdowns_remaining_check', sql`${table.remainingMs} BETWEEN 0 AND ${table.durationMs}`),
])

// A turn of Pick & Ban (GLOSSARY: Ban turn, Pick turn; 0053, #1068): the Host starts it in the Running Session (`sessionId`), and it runs from `startedAt` to
// `endsAt`, the Event's turn time later. `parties` are the Parties that count in it: those with a Player when it started. `outcome` and `settledAt` are null while it
// runs: it is revealed when every counted Party that still has a Player has chosen or at `endsAt` (the first read or write after it settles it, stamped with
// `endsAt`), cancelled by the Host, discarded by its Session's end or the Finish, or dropped when its Pairing changed (0061, #694). A pick turn's reveal stores the `places` it counted, and `drawn` when there
// were more different picks than places: the games the server drew, in order, so every device shows the same draw. Only one turn per Event runs at a time
// (the partial unique index, which also serves the search for the running turn). `pairing` (0060, #693) is the number of the Pairing the turn is for, null without
// a Pairing plan: the turn and the pick that waits from it stay that Pairing's.
export const pickbanTurns = pgTable('pickban_turns', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').notNull().references(() => sessions.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: PICK_BAN_KINDS }).notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  parties: integer('parties').array().notNull(),
  outcome: text('outcome', { enum: PICK_BAN_OUTCOMES }),
  settledAt: timestamp('settled_at', { withTimezone: true }),
  places: integer('places'),
  drawn: uuid('drawn').array(),
  pairing: integer('pairing'),
}, table => [
  check('pickban_turns_kind_check', sql`${table.kind} IN (${literals(PICK_BAN_KINDS)})`),
  check('pickban_turns_outcome_check', sql`${table.outcome} IS NULL OR ${table.outcome} IN (${literals(PICK_BAN_OUTCOMES)})`),
  check('pickban_turns_settled_check', sql`(${table.outcome} IS NULL) = (${table.settledAt} IS NULL)`),
  check('pickban_turns_instants_check', sql`${table.endsAt} > ${table.startedAt}`),
  // Only a revealed pick turn counted places, and only one with places drew.
  check('pickban_turns_places_check', sql`${table.places} IS NULL OR (${table.places} >= 0 AND ${table.kind} = 'pick' AND ${table.outcome} = 'revealed')`),
  check('pickban_turns_drawn_check', sql`${table.drawn} IS NULL OR ${table.places} IS NOT NULL`),
  check('pickban_turns_pairing_check', sql`${table.pairing} IS NULL OR ${table.pairing} >= 1`),
  uniqueIndex('pickban_turns_one_running_per_event_idx').on(table.eventId).where(sql`${table.outcome} IS NULL`),
  // The Event state reads an Event's turns in start order.
  index('pickban_turns_event_id_started_at_idx').on(table.eventId, table.startedAt),
  index('pickban_turns_session_id_idx').on(table.sessionId),
])

// A Party's choice in a turn (GLOSSARY: Ban, Pick; 0053, #1068): the game it banned or picked. The primary key makes the Party's first choice final. `userId` is the
// Player who chose, kept only so that this person reads their own choice while the turn runs: the reveal sets it to null, and a cancelled or discarded turn deletes
// its rows, so nothing of it stays (spec #1066 § Secrecy). `result` is what the reveal made of the choice (CHOICE_RESULTS), null until then. A banned game is out of
// the Game pool for the whole Event (`bannedIn` in server/utils/library.ts); a picked one waits until it is played (`waitingPicks`, never stored).
// `leftPoolAt` is the one thing stored about waiting: the instant a picked game left the Event's Game pool while it waited („Herausnehmen“, or the Host's edit of the
// pool). That pick is gone for good (decision 10 on #1066): a game the Host puts back into the pool is an open game. `result` stays `picked`: the reveal happened.
// `userId` has its index for the deletion of a User (deleteUser), which looks a running choice up by its chooser.
export const pickbanChoices = pgTable('pickban_choices', {
  turnId: uuid('turn_id').notNull().references(() => pickbanTurns.id, { onDelete: 'cascade' }),
  team: integer('team').notNull(),
  gameId: uuid('game_id').notNull().references(() => games.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  chosenAt: timestamp('chosen_at', { withTimezone: true }).notNull(),
  result: text('result', { enum: CHOICE_RESULTS }),
  leftPoolAt: timestamp('left_pool_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.turnId, table.team] }),
  check('pickban_choices_team_check', sql`${table.team} >= 1`),
  check('pickban_choices_result_check', sql`${table.result} IS NULL OR ${table.result} IN (${literals(CHOICE_RESULTS)})`),
  // Who chose is gone once the choice has its result.
  check('pickban_choices_chooser_check', sql`${table.result} IS NULL OR ${table.userId} IS NULL`),
  // Only a pick that was taken can stop waiting.
  check('pickban_choices_left_pool_check', sql`${table.leftPoolAt} IS NULL OR ${table.result} = 'picked'`),
  // The Game pool leaves out a banned game (bannedIn), and the feed names a revealed one (namedGames): both look a choice up by its game.
  index('pickban_choices_game_id_idx').on(table.gameId),
  index('pickban_choices_user_id_idx').on(table.userId),
])
