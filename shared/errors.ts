// The error contract of the Event API (#1 § URLs and API). A refused request answers with an HTTP
// status and one of these codes as its statusMessage; the UI turns the code into copy
// (app/utils/common/api-error.ts). Links that lead nowhere keep their generic wording instead ("Event not
// found", "Event deleted"), because every such link must look the same (ADR 0006).

export const API_ERROR_STATUS = {
  invalid_name: 400,
  invalid_mode: 400,
  invalid_sessions: 400,
  invalid_slots: 400,
  invalid_time: 400,
  invalid_value: 400,
  /** A Note on a Vote is longer than NOTE_MAX characters (#102). */
  note_too_long: 400,
  /** A Message's text is empty after trimming or longer than MESSAGE_MAX characters (#758). */
  invalid_message: 400,
  /** No Message with this id in this Event, or the id is no uuid: an unknown, a foreign and a malformed id answer alike (#760). */
  message_not_found: 404,
  /** The Message is another Member's, and the User is not the Host (#760). */
  not_your_message: 403,
  /** A game name is empty or longer than GAME_NAME_MAX characters (#141). */
  invalid_game_name: 400,
  /** A game's YouTube link is not a link to a video (#141). */
  invalid_youtube: 400,
  /** A game's clip start or length is not a whole number in range (#141). */
  invalid_clip: 400,
  /** A game's player count is not a whole number from 1 to 99, or min is above max (#142). */
  invalid_players: 400,
  /** A game's Suitabilities are unknown or repeated (#171). */
  invalid_suitabilities: 400,
  /** A game's notes are refused: not a valid document, or longer than GAME_NOTES_MAX visible characters (#223, #727). */
  invalid_game_notes: 400,
  /** A game's Tags are not a list of at most 8 Tags of 1 to 20 characters, none twice (#335). */
  invalid_tags: 400,
  /** A game's Price is not a source with a whole amount (or none), or „Preis stimmt noch“ is no flag or has no Price to confirm (#337). */
  invalid_price: 400,
  /** A game's Store link is no https address of at most STORE_URL_MAX characters (#1025). */
  invalid_store_url: 400,
  /** A game image is larger than GAME_IMAGE_MAX_BYTES (#143). */
  image_too_large: 413,
  /** A game image is not a WebP file (#143). */
  image_not_webp: 415,
  /** A profile picture that is animated or not 256 × 256 (#678). */
  image_unsupported: 415,
  /** The pools of a new Event are not lists of unique game ids, or a list is longer than 200 (#146). */
  invalid_pools: 400,
  /** A game in a pool is not in the library (#146). */
  unknown_game: 400,
  /**
   * The games of a Game share's request are not a list of unique uuids (#715, #1044), or the games of a new share are not all the Host's own and not
   * Archived (#715). The owner's picker and the receiver's page word it each for their own screen.
   */
  invalid_share_games: 400,
  /** A Game share's request names more than GAME_SHARE_GAMES_MAX games (server/domain/game-share.ts), far more than any library holds (spec #1042). */
  share_games_too_many: 400,
  /** A game picked on a Game share's page left the share or was Archived since the page loaded (#1044): nothing is added. */
  share_games_gone: 409,
  /** The owner adds from their own Game share (#1045): their page offers nothing to add, and the server refuses it too. */
  own_game_share: 403,
  too_few_slots: 400,
  in_past: 400,
  slot_past: 400,
  /** The Slot became a Session's Date: it is no longer open, and its Votes are frozen (#52). */
  slot_taken: 409,
  duplicate_slot: 400,
  duplicate_date: 400,
  slots_max: 400,
  /** An Event has at most 8 Sessions (#55). */
  sessions_max: 400,
  /** The last Session of an Event cannot be removed (#55). */
  last_session: 409,
  /** The User is a Member, but only the Host of this Event may do this. */
  not_host: 403,
  /** Creating an Event needs the Host permission (ADR 0002). */
  no_host_permission: 403,
  /** The settings are missing, of the wrong type or malformed (#144). */
  invalid_settings: 400,
  /** A known Format the rules cannot run yet (#144); none since free-for-all is one (#663). */
  format_unavailable: 400,
  /** 2 to 8 teams. */
  team_count_range: 400,
  /** 1 to 6 Players per team. */
  team_size_range: 400,
  /** At most 24 Players in teams. */
  too_many_players: 400,
  /** 1 to 30 Games. */
  game_count_range: 400,
  /** The points table has the wrong length, bad values, or values that are not its preset. */
  invalid_points: 400,
  /** A Tournament bracket with fewer than 3 Parties (#693). */
  bracket_too_small: 400,
  /** A League with fewer than 3 Parties (#694). */
  league_too_small: 400,
  /** A League's points out of 0 to 99, or a level game that brings as much as a win or less than a lost one (#694). */
  league_points: 400,
  /** Loser's Pick or Loser's Advantage together with a Tournament bracket: nobody trails in one (#693). */
  nobody_trails: 400,
  /** A place earns more points than the place above it. */
  points_rising: 400,
  /** Every place earns the same points, so the table does not rank anyone (#175). */
  points_flat: 400,
  /** 0 to 9 Vetos per Party. */
  veto_allowance_range: 400,
  /** A Veto allowance or a Handicap sent with a Selection mode that knows no Vetoes: Pick & Ban (#664). */
  veto_allowance_without_vetoes: 400,
  /** The turn time of Pick & Ban: whole seconds from 15 to 180 in steps of 15 (#664). */
  turn_time_range: 400,
  /** A turn time sent with a Selection mode other than Pick & Ban, which alone has turns (#664). */
  turn_time_without_turns: 400,
  /** The Veto time: whole seconds from 15 to 180 in steps of 15 (#1123). */
  veto_time_range: 400,
  /** A Veto time sent with a Selection mode that knows no Vetoes: Pick & Ban (#1123). */
  veto_time_without_vetoes: 400,
  /** A hidden wheel or a Veto allowance with a Selection mode that has no wheel. */
  wheel_options_without_wheel: 400,
  /** Pool preview on together with a Hidden wheel: under a Hidden wheel nobody sees the pool (#225). */
  pool_preview_hidden_wheel: 400,
  /** Loser's Advantage together with a Hidden wheel: under a Hidden wheel nobody could see what is banned (#666). */
  loser_advantage_hidden_wheel: 400,
  /** The Event is running: Format, team count, points table and Selection mode no longer change (#147). */
  setting_locked: 409,
  /** A Team size below the number of Players in the fullest team (#147). */
  team_size_below_fullest: 409,
  /** A Veto allowance below the most Vetoes a Party has spent (#147). */
  veto_allowance_below_spent: 409,
  /** A Game count below the Rounds already started (#228). */
  game_count_below_started: 409,
  /** The Activity feed's `before` is not the id of an entry of this Event, or its `limit` is not a whole number from 1 to 100 (#159). */
  invalid_cursor: 400,
  /** Only the Host moves another Member on the Game board (#160). */
  host_only: 403,
  /** The id a move names is no Member of the Event (#160). */
  member_not_found: 404,
  /** The Member is in that place already (#160). */
  already_there: 409,
  /** A team the Event does not have: no settings, or a position above the team count (#160). */
  no_such_team: 400,
  /** Players move into and out of teams only once a Session has a Date (#160). */
  team_choice_closed: 409,
  /** Teams are locked for Players since the first Session started (#160, #164). */
  teams_locked: 409,
  /** The team has Team size Players; the error's data names the Player who took the last place (#160). */
  team_full: 409,
  /** A swap of two Players of a free-for-all Event whose Seats changed since the Host saw them (#1120): somebody left, moved or was moved. */
  seat_changed: 409,
  /** A Team word with a space, or longer than TEAM_WORD_MAX characters (#161). */
  invalid_team_word: 400,
  /** Only a Player in a team has a Team word (#161). */
  not_in_team: 409,
  /** Free-for-all has no Team word: a Party's name is its Player's Display name (#663, ADR 0021). */
  no_team_word: 409,
  /** The Session has started: it is not removed, rescheduled or reopened any more (#164). */
  session_started: 409,
  /** The Event has no settings, so no Session can start (#164, start rule). */
  not_set_up: 409,
  /** A Session is running already (#164, start rule). */
  session_running: 409,
  /** No dated Session is left to start (#164, start rule). */
  no_dated_session: 409,
  /** A team has no Player (#164, start rule). */
  teams_empty: 409,
  /** The teams differ in size (#164, start rule). */
  teams_uneven: 409,
  /** No Session is running, so none can end (#164), and no game can be set (#228). */
  no_running_session: 409,
  /** The Event has started as many Rounds as its Game count: no game can be set (#228). */
  game_count_reached: 409,
  /** Under a Pairing plan: the Pairings that are left wait for a Result, or a Pairing's Parties are not known yet (#693). */
  pairing_waits: 409,
  /** The Event has no Pairing with this number, or no Pairing plan (#693). */
  pairing_not_found: 404,
  /** The Pairing has its Round, or one it leads to has begun: a Walkover or another winner is refused (#693). */
  pairing_begun: 409,
  /** A Round is being drawn: no game can be set, and that Round cannot be put back (#228). */
  round_being_drawn: 409,
  /** No Result can be entered on the Round: it is being drawn, waits for a respin, was put back, or has its Result already (#273). */
  round_not_open: 409,
  /** The Places are no Result of the Event: a Party missing, doubled or out of range, a Place that skips, or a Score too long (#273). */
  invalid_result: 400,
  /** The Veto is for a viewer who plays in no Party: on the Stands or without a team (#231). */
  not_a_player: 403,
  /** The draw has no Veto window (no Party had a Veto left when it was drawn, or the Host set it), or the Event has no such draw (#231). */
  no_veto_window: 409,
  /** The Veto window is not open: it has ended, or the wheel has not stopped yet (#231). */
  veto_window_closed: 409,
  /** Under a Pairing plan: the Party does not play the Pairing the draw is for, so it casts no Veto (#693). */
  not_in_pairing: 409,
  /** The Party cast its Veto on this draw already (#231). */
  veto_already_cast: 409,
  /** The Party has no Veto left: the allowance and its Bonus Vetoes are used up (#231). */
  no_vetoes_left: 409,
  /** Pseudo-Games and the Veto allowance cannot change while a Round is being drawn (#231, review 1.4 A3). */
  locked_while_drawn: 409,
  /** The game has a draw in a Round that was not put back: it was drawn, set or vetoed already, and cannot be set again (review 0.7, F14). */
  game_already_drawn: 409,
  /** The game was banned in this Event (GLOSSARY: Ban): it is out of the Game pool for good, and the Host cannot set it either (#666). */
  game_banned: 409,
  /** The Event does not play with Loser's Advantage, so there is nothing to ban (#666). */
  no_loser_advantage: 409,
  /** A Round waits for a respin: the repeated spin goes into it, and a catch-up turn belongs to a Round that has not begun (#666). */
  respin_waiting: 409,
  /** A drawn game awaits its Result: no ban and no pick is open until it is in, since the Result decides who trails (0.30, #665). */
  result_awaited: 409,
  /** The ban is for a Party that does not trail (#666). */
  not_trailing: 409,
  /** The Party has banned or passed for the coming Round already: the first Player to confirm decided for it (#666). */
  ban_already_made: 409,
  /** The game to ban is not on the wheel: it was drawn, vetoed, banned before or never in the Game pool (#666). */
  game_not_on_wheel: 409,
  /** The ban would take the last game off the wheel (#666). */
  ban_empties_wheel: 409,
  /** The Event does not play Loser's Pick, so there is no game to pick (#665). */
  no_losers_pick: 409,
  /** Loser's Pick: the Lucky Wheel decides this game, since no Party trails or several do (#665). */
  wheel_decides: 409,
  /** Loser's Pick: another Party trails and picks this game (#665). */
  not_picking: 409,
  /** The game to pick is not left in the Game pool: it was played, vetoed or drawn, or never in the pool (#665). */
  game_not_in_pool: 409,
  /** Loser's Pick: the spin is refused while exactly one Party trails, because that Party picks the game (#665). */
  party_picks: 409,
  /** The Veto is on the Party's own pick: every other Party may cast one (#665). */
  own_pick: 409,
  /** Loser's Pick (#665) and Pick & Ban (#664) have the Pool preview fixed to on: the Parties have to see the Game pool. */
  pool_preview_fixed: 400,
  /** A turn of Pick & Ban runs: no other turn starts, and the Host sets no game until it has ended (#1068). */
  turn_running: 409,
  /** The Event does not play Pick & Ban, so it has no turns (#1068). */
  no_pick_ban: 409,
  /** Pick & Ban: the game that decides a Tie is still to be played, so no turn starts until it has its Result (#1068, decision 4 on #1066). */
  tie_game_pending: 409,
  /** Pick & Ban: no Party has a Player, so nobody could choose in a turn (#1068). */
  no_party_playing: 409,
  /** Pick & Ban: every place is filled: the Rounds started and the waiting picks reach the Game count (#1068). */
  places_full: 409,
  /** Pick & Ban under a Pairing plan: a pick waits for the next Pairing, which is played before the next turn (#693). */
  pick_waits: 409,
  /** Pick & Ban: a Ban turn needs one more open game than there are Parties with a Player (#1068). */
  too_few_open_games: 409,
  /** Pick & Ban: a Pick turn needs an open game (#1068). */
  no_open_game: 409,
  /** Pick & Ban: the turn a choice or a cancel names does not run any more: it has ended, or it is an earlier turn (#1068). */
  turn_over: 409,
  /** Pick & Ban: the Party got its first Player while the turn ran, so it counts from the next turn on (#1068, decision 1 on #1066). */
  party_not_counted: 409,
  /** Pick & Ban: the Party has chosen in this turn already: the first Player to confirm chose for it (#1068). */
  choice_already_made: 409,
  /** Pick & Ban: the chosen game is not open: it is banned, waits, was played or is not in the Game pool (#1068). */
  game_not_open: 409,
  /** Pick & Ban: the game to take out is no waiting pick: it was played or taken out already, or never picked (#1070). */
  not_waiting: 409,
  /** The Selection mode has no wheel to spin (#229). */
  no_wheel: 409,
  /** The Selection mode knows no Vetoes, so there is no Veto to allow and no Bonus Veto to grant (#816): Pick & Ban (#664), whose page offers neither. */
  no_vetoes: 409,
  /** No game is left on the wheel (#229). */
  pool_empty: 409,
  /** No clip is running, so the Host has none to skip (#230). */
  no_clip: 409,
  /** A Round id the Event does not hold, or one that was put back already (#228). */
  round_not_found: 404,
  /** No Countdown is set in this Event, so there is none to start, pause or reset (#236). */
  no_countdown: 409,
  /** The Countdown runs already: it cannot be set again, nor started (#236). */
  countdown_running: 409,
  /** The Countdown has run out: start is refused until the Host resets it (#236). */
  countdown_ended: 409,
  /** The Countdown does not run, so there is nothing to pause (#236). */
  countdown_not_running: 409,
  /** The Coin flip has a toss in the air: one coin at a time, the next toss waits for the landing (#235). */
  coin_in_air: 409,
  /** The Host starts the Award ceremony while the current run has not reached its end (#309). */
  ceremony_running: 409,
  /** The Share image is asked for before the Host first started the Award ceremony (#445). */
  ceremony_pending: 409,
  /** The Party has its 9 Bonus Vetoes already: the Host cannot grant it another (#233). */
  bonus_veto_limit: 409,
  wrong_phase: 409,
  /** The Host finishes before every Round up to the Game count has its Result (#277); the last game (#278) uses it too. */
  results_missing: 409,
  /** The Host finishes a decided Event early while a Round still waits for its Result (#953). */
  round_waiting: 409,
  /** The outcome the Host saw is no longer the Standings' outcome: a Tie arose or ended since (#277). */
  standings_changed: 409,
  /** The Host asks for the last game while no Tie stands (#278): the Standings have one sole leader. */
  no_tie: 409,
  /** The Host asks for the last game in a League (#694), whose Pairings are all its games: a Tie there ends with several Winners. */
  no_last_game: 409,
  /** The Host uncovers a wheel that is not hidden (#957): a visible wheel, or no Lucky Wheel. */
  wheel_not_hidden: 409,
  /** The Host uncovers a Hidden wheel that is uncovered already (#957): a second press. */
  wheel_uncovered: 409,
  /** The Host uncovers a finished Event's Hidden wheel that had no game left on it at the Finish (#1028): there is nothing to show. */
  wheel_empty: 409,
  /** A game of the User is named by another Host's Event, which ADR 0018 rules out since 0.16, so `DELETE /api/me` refuses (#681, #917); the operator's check before the Release counts those games. */
  account_games_held: 409,
  /** The Admin page takes the Host permission from a Platform admin, who always hosts (#682, ADR 0002): refused whoever asks, the page's locked switch included. */
  platform_admin_hosts: 409,
  /** The Admin page deletes the account of a Platform admin, the admin's own included (#941): refused whoever asks, the row menu shows no such item. */
  platform_admin_not_deletable: 409,
  /** „Trennen“ of the User's last Provider account (#1082): one service has to stay, or the User could never sign in again. */
  last_provider_account: 409,
  /** Too many requests in the window. A Feedback's refusal says in `data.retryAfter` the seconds until the next one may go (#1144). */
  rate_limited: 429,
  /** A Feedback from another site's page, or without an `Origin` (#1145): only COMPIES' own pages send one. */
  foreign_origin: 403,
  /** A Feedback breaks a rule of shared/feedback.ts; `data.field` names the field, for the dialog to show it there (#1144). */
  invalid_feedback: 400,
  /** The Feedback did not arrive: christried-feedback answered anything but its 200, timed out or was not reached, or this deployment has no key for it (FEEDBACK_KEY) and called nothing (#1144). */
  feedback_not_arrived: 502,
  /** This deployment has no realtime Worker (no REALTIME_URL): the client takes it as "no live connection" and polls (#156). */
  no_live_connection: 503,
} as const

export type ApiErrorCode = keyof typeof API_ERROR_STATUS
