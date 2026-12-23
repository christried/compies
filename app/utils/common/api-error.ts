import type { ApiErrorCode } from '~~/shared/errors'
import { isRecord } from '~~/shared/record'
import { isFfa, type EventSettings } from '~~/shared/settings'

// What a failed API call tells the UI (shared/errors.ts). `$fetch` puts the answer's statusMessage in
// `data.statusMessage`; the status code is on the error itself.

export interface ApiFailure {
  status: number | undefined
  code: string | undefined
  /** The payload the server sent with the refusal (`apiError`'s `data`, e.g. the `winnerId` of a lost race), when it is an object (#237). */
  data: Record<string, unknown> | undefined
}

export function apiFailure(failure: unknown): ApiFailure {
  const error = failure as { statusCode?: number, statusMessage?: string, data?: { statusMessage?: string, data?: unknown } } | null
  const data = error?.data?.data
  return { status: error?.statusCode, code: error?.data?.statusMessage ?? error?.statusMessage, data: isRecord(data) ? data : undefined }
}

/** The shared words of every reason. `null` = no words on purpose: the caller's fallback shows (the thirteen codes at the end). The Record is total, so a new ApiErrorCode fails typecheck until it is worded or set to null here. */
const SHARED: Record<ApiErrorCode, string | null> = {
  in_past: 'error.slotPast',
  slot_past: 'error.slotPast',
  slot_taken: 'error.slotTakenDate',
  duplicate_slot: 'error.slotDuplicate',
  duplicate_date: 'error.dateDuplicate',
  too_few_slots: 'error.tooFewSlots',
  invalid_sessions: 'error.sessionsInvalid',
  sessions_max: 'error.sessionsMax',
  last_session: 'error.lastSession',
  slots_max: 'error.slotsMax',
  not_host: 'error.forbidden',
  no_host_permission: 'error.noHostRight',
  rate_limited: 'error.rateLimited',
  note_too_long: 'error.noteTooLong',
  invalid_message: 'error.messageInvalid',
  message_not_found: 'error.messageNotFound',
  not_your_message: 'error.messageNotYours',
  format_unavailable: 'error.formatUnavailable',
  team_count_range: 'error.teamCountRange',
  team_size_range: 'error.teamSizeRange',
  too_many_players: 'error.tooManyPlayers',
  game_count_range: 'error.gameCountRange',
  invalid_points: 'error.pointsInvalid',
  bracket_too_small: 'error.bracketTooSmall',
  league_too_small: 'error.leagueTooSmall',
  league_points: 'error.leaguePoints',
  nobody_trails: 'error.nobodyTrails',
  points_rising: 'error.pointsOrder',
  points_flat: 'error.pointsFlat',
  veto_allowance_range: 'error.vetoAllowanceRange',
  turn_time_range: 'error.turnTimeRange',
  veto_time_range: 'error.vetoTimeRange',
  pool_preview_hidden_wheel: 'error.poolPreviewHiddenWheel',
  loser_advantage_hidden_wheel: 'error.loserAdvantageHiddenWheel',
  invalid_game_name: 'error.gameNameInvalid',
  invalid_youtube: 'gameEdit.badLink',
  invalid_clip: 'error.clipInvalid',
  invalid_players: 'error.playersInvalid',
  invalid_suitabilities: 'error.suitabilitiesInvalid',
  invalid_game_notes: 'error.gameNotesInvalid',
  invalid_tags: 'error.tagsInvalid',
  invalid_price: 'error.priceInvalid',
  invalid_store_url: 'error.storeUrlInvalid',
  image_too_large: 'error.imageTooLarge',
  image_not_webp: 'error.imageNotWebp',
  image_unsupported: 'error.imageUnsupported',
  invalid_pools: 'error.poolsInvalid',
  unknown_game: 'error.unknownGame',
  invalid_share_games: 'error.shareGamesInvalid',
  share_games_too_many: 'error.shareGamesTooMany',
  share_games_gone: 'error.shareGamesGone',
  own_game_share: 'error.ownGameShare',
  setting_locked: 'error.settingLocked',
  team_size_below_fullest: 'error.teamSizeBelowFullest',
  veto_allowance_below_spent: 'error.vetoAllowanceBelowSpent',
  host_only: 'board.reason.hostOnly',
  member_not_found: 'error.memberNotFound',
  already_there: 'board.reason.already',
  no_such_team: 'error.noSuchTeam', // by a race only: the Host lowers the team count under an open board (#421)
  team_choice_closed: 'board.reason.pollLocked',
  teams_locked: 'board.reason.runningLocked',
  team_full: 'board.reason.full',
  seat_changed: 'board.reason.seatChanged', // by a race only: somebody left, moved or was moved while the Host swapped two Players, or had a sheet open that names Parties by position (#1120)
  invalid_team_word: 'team.word.noSpaces',
  not_in_team: 'team.word.noTeam',
  no_team_word: 'team.word.noneInFfa',
  session_started: 'error.sessionStarted',
  not_set_up: 'dock.startBlocked.not_set_up',
  session_running: 'dock.startBlocked.session_running',
  no_dated_session: 'dock.startBlocked.no_dated_session',
  teams_empty: 'dock.startBlocked.teams_empty',
  teams_uneven: 'dock.startBlocked.teams_uneven',
  no_running_session: 'error.noRunningSession',
  wrong_phase: 'error.wrongPhase',
  results_missing: 'error.resultsMissing',
  round_waiting: 'error.roundWaiting',
  standings_changed: 'error.standingsChanged',
  no_tie: 'error.noTie',
  no_last_game: 'error.noLastGame',
  wheel_not_hidden: 'error.wheelNotHidden',
  wheel_uncovered: 'error.wheelUncovered',
  wheel_empty: 'error.wheelEmpty',
  game_count_reached: 'dock.setBlocked.game_count_reached',
  round_being_drawn: 'dock.setBlocked.round_being_drawn',
  // The Pairing plan (#693): `pairing_waits` is the Host's disabled reason; the others are reached by a race or by a Veto of a Party that only watches.
  pairing_waits: 'dock.setBlocked.pairing_waits',
  pairing_not_found: 'error.pairingNotFound',
  pairing_begun: 'error.pairingBegun',
  not_in_pairing: 'error.notInPairing',
  not_a_player: 'error.notAPlayer',
  no_veto_window: 'error.noVetoWindow',
  veto_window_closed: 'error.vetoWindowClosed',
  veto_already_cast: 'error.vetoUsed',
  no_vetoes_left: 'error.noVetosLeft',
  locked_while_drawn: 'error.lockedWhileDrawn',
  game_already_drawn: 'error.gameAlreadyDrawn',
  game_banned: 'error.gameBanned',
  // The ban's refusals (#666): each is reached by a race only (the Host span, a teammate was faster, the Standings changed), since the panel offers the ban to nobody else.
  no_loser_advantage: 'error.noLoserAdvantage',
  respin_waiting: 'error.respinWaiting',
  result_awaited: 'error.resultAwaited',
  not_trailing: 'error.notTrailing',
  ban_already_made: 'error.banAlreadyMade',
  game_not_on_wheel: 'error.gameNotOnWheel',
  ban_empties_wheel: 'error.banEmptiesWheel',
  // The pick's refusals (#665): reached by a race (a teammate was faster, the Standings changed, the Host set a game), since only the picking Party is offered the pick.
  no_losers_pick: 'error.noLosersPick',
  wheel_decides: 'error.wheelDecides',
  not_picking: 'error.notPicking',
  game_not_in_pool: 'error.gameNotInPool',
  party_picks: 'dock.setBlocked.party_picks',
  own_pick: 'error.ownPick',
  pool_preview_fixed: 'error.poolPreviewFixed',
  // The turns of Pick & Ban (#1068). A start's reasons are the Host's disabled reasons; a choice's are reached by a race (a teammate was faster, the turn ended).
  turn_running: 'dock.setBlocked.turn_running',
  no_pick_ban: 'error.noPickBan',
  tie_game_pending: 'error.tieGamePending',
  no_party_playing: 'error.noPartyPlaying',
  places_full: 'error.placesFull',
  pick_waits: 'error.pickWaits',
  too_few_open_games: 'error.tooFewOpenGames',
  no_open_game: 'error.noOpenGame',
  turn_over: 'error.turnOver',
  party_not_counted: 'error.partyNotCounted',
  choice_already_made: 'error.choiceAlreadyMade',
  game_not_open: 'error.gameNotOpen',
  // „Herausnehmen“ (#1070): reached by a race only (the game was played or taken out meanwhile), since the page offers it for a waiting pick alone.
  not_waiting: 'error.notWaiting',
  no_wheel: 'dock.setBlocked.no_wheel',
  pool_empty: 'dock.setBlocked.pool_empty',
  bonus_veto_limit: 'error.bonusVetoLimit',
  no_clip: 'error.noClip',
  round_not_found: 'error.roundNotFound',
  game_count_below_started: 'error.gameCountBelowStarted',
  no_countdown: 'error.noCountdown',
  countdown_running: 'error.countdownRunning',
  countdown_not_running: 'error.countdownNotRunning',
  countdown_ended: 'error.countdownEnded',
  coin_in_air: 'error.coinInAir',
  ceremony_running: 'error.ceremonyRunning',
  ceremony_pending: 'error.ceremonyPending',
  platform_admin_hosts: 'admin.hostLocked',
  platform_admin_not_deletable: 'admin.delete.adminKept',
  last_provider_account: 'accounts.lastOne',
  round_not_open: 'error.roundNotOpen',
  invalid_result: 'error.resultInvalid',
  // Feedback (#1144): the dialog shows a refused text or Reply address at its field; any other refusal is a bug of the dialog (a missing key answers feedback_not_arrived), and the
  // sender learns only that it did not arrive.
  invalid_feedback: 'feedback.notArrived',
  foreign_origin: 'feedback.notArrived',
  feedback_not_arrived: 'feedback.notArrived',
  // The thirteen codes without words, each an intended fallback to the caller's line (#417): none is reached by a normal click.
  invalid_name: null, // create parser; the setup wizard validates the name first
  invalid_mode: null, // create parser; the wizard validates the date mode first
  invalid_slots: null, // create parser; the wizard validates the slots first
  invalid_time: null, // a malformed value only; the Slot editor has its own words (screen slotEditor), the wizard validates
  invalid_value: null, // fixed shapes from the client; a vote falls back to error.voteFailed by its own fallback
  invalid_settings: null, // the editor sends a complete draft
  wheel_options_without_wheel: null, // only a draft with wheel options in a mode without a wheel: a defensive refusal
  no_vetoes: null, // a Selection mode without Vetoes (#816): Pick & Ban (#664), whose page offers no Veto to allow and no Bonus Veto
  veto_allowance_without_vetoes: null, // only a draft with Vetoes in Pick & Ban (#664): a defensive refusal, its setup sends none
  turn_time_without_turns: null, // only a draft with a turn time in another mode than Pick & Ban (#664): a defensive refusal
  veto_time_without_vetoes: null, // only a draft with a Veto time in Pick & Ban (#1123): a defensive refusal, its setup sends none
  invalid_cursor: null, // the Activity feed's cursor is the id the client was given
  no_live_connection: null, // never copy: useEventRoom takes it as no live connection and polls
  account_games_held: null, // rare (ADR 0018 rules it out): the Profil page's „Konto löschen“ sheet shows its own line, `accountDelete.failed` (#918)
}

/** Words that differ from SHARED on one screen, as data. Each entry says where it shows. */
const SCREENS = {
  /** „Letztes Spiel“: its disabled reason and its toast (#278). */
  lastGame: { game_count_range: 'dock.lastGameBlocked.game_count_range' },
  /** „Event löschen“ (#333): its disabled reason and the toast of a refused delete. */
  deleteEvent: { session_running: 'dock.deleteBlocked' },
  /** The toasts of the Slot editor sheet (SlotEditSheet). */
  slotEditor: { invalid_time: 'mvp.slots.incomplete', wrong_phase: 'mvp.slots.locked' },
  /** The inline row error of the setup wizard's direct-dates mode: two Sessions on one Date is the Date rule, not a duplicate Slot (StepSessions). */
  directDates: { duplicate_slot: 'error.dateDuplicate' },
  /** The failure line of the settings editor (einstellungen.vue). */
  eventSettings: { wrong_phase: 'eventSettings.wrongPhase', seat_changed: 'eventSettings.seatChanged' },
  /** The refusal above the cards of a Game share's page (#1044): a malformed list is the receiver's pick, not a game of their library. */
  gameShareTake: { invalid_share_games: 'error.shareTakeInvalid' },
  /** The Feedback dialog's line (#1144): the limit says when to try again, in minutes the caller fills in as `n`. */
  feedback: { rate_limited: 'feedback.tooMany' },
  /**
   * Words that differ in free-for-all (#1056, spec #1053 story 28): a Party is one Player on a Seat, so the refusals speak of Slots, not teams.
   * Passed as the screen wherever the page knows the Format: the Game board's reasons, the dock's start reason and the Veto's toast (#1057). With one Seat per Party an
   * empty Seat is `teams_empty`; `teams_uneven` cannot happen and says the same.
   */
  ffa: {
    no_such_team: 'error.noSuchSeat',
    team_choice_closed: 'board.reason.pollLockedFfa',
    teams_locked: 'board.reason.runningLockedFfa',
    team_full: 'board.reason.fullFfa',
    teams_empty: 'dock.startBlocked.teams_emptyFfa',
    teams_uneven: 'dock.startBlocked.teams_emptyFfa',
    veto_already_cast: 'error.vetoUsedFfa',
    ban_already_made: 'error.banAlreadyMadeFfa',
    party_not_counted: 'error.partyNotCountedFfa',
    choice_already_made: 'error.choiceAlreadyMadeFfa',
    not_picking: 'error.notPickingFfa',
    party_picks: 'dock.setBlocked.party_picksFfa',
    not_a_player: 'error.notAPlayerFfa',
    not_in_pairing: 'error.notInPairingFfa',
  },
} as const satisfies Record<string, Partial<Record<ApiErrorCode, string>>>

/** The screen a reason shows on, where it is worded differently from the shared words (not a Place: GLOSSARY). Absent (undefined) = the shared words. */
export type ReasonScreen = keyof typeof SCREENS

/** The screen of an Event's Format: free-for-all has its own words for Seats (#1056), Teams the shared ones. */
export function formatScreen(settings: Pick<EventSettings, 'format'> | null | undefined): ReasonScreen | undefined {
  return isFfa(settings) ? 'ffa' : undefined
}

const FALLBACK = 'error.saveFailed'

function words(code: string, screen?: ReasonScreen): string | null | undefined {
  const own: Partial<Record<ApiErrorCode, string>> = screen === undefined ? {} : SCREENS[screen]
  return own[code as ApiErrorCode] ?? SHARED[code as ApiErrorCode] // undefined for a code the contract does not know
}

/** The i18n key of a rule's reason on a screen. A code without words answers 'error.saveFailed' (the thirteen nulls of SHARED). */
export function reasonKey(code: ApiErrorCode, screen?: ReasonScreen): string {
  return words(code, screen) ?? FALLBACK
}

/** The i18n key of a failed call: the failure's code on `screen`, else `fallback`. Placeholders such as `{max}` are the caller's to fill. */
export function apiErrorKey(failure: unknown, fallback = FALLBACK, screen?: ReasonScreen): string {
  const code = apiFailure(failure).code
  return (code ? words(code, screen) : null) ?? fallback
}
