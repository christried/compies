import type { BoardTeam, EventView, MemberView } from '~~/shared/event'
import { BRACKET_PARTIES_MIN, THIRD_PLACE_PARTIES_MIN, bracketGames } from '~~/shared/bracket'
import { LEAGUE_PARTIES_MIN, LEAGUE_POINTS_DEFAULT } from '~~/shared/league'
import type { LeaguePoints, PairingPlan, PairingPlanKind } from '~~/shared/pairing-plan'
import type { PoolWarning } from '~~/shared/rounds'
import { isFullPoolGame, type PoolGame } from '~~/shared/game'
import { FFA_TEAM_SIZE, HOST_PICK_VETO_ALLOWANCE, TEAM_COUNT_MIN, TEAM_PLAYERS_MAX, bracketPoints, defaultSettings, defaultVetoAllowance, handicapFor, hasWheel, hasWheelOptions, isPickBan, knowsVetoes, plannedSettings, poolAlwaysShown, turnSecondsOf, vetoSecondsOf, withTeams, type EventSettings, type Format, type SettingsFloors } from '~~/shared/settings'

// What the Host has entered in the stepper so far (#144). Nothing is sent until „Event erstellen“; then
// `draftBody` is the POST body of `/api/e`. The functions below return a new draft each; the stepper assigns it.

/** The Sessions and Dates step: the Date poll (up to 16 Slots) or one direct Date per Session. Times are Berlin wall-clock values. */
export interface SessionsDraft {
  mode: 'poll' | 'direct'
  sessionCount: number
  slots: string[]
  /** One Date per Session in direct mode; its rows follow the Session count. */
  direct: string[]
}

/** The steps the setup wizard can run (copy in `stepper.steps.<key>`); an entry page picks its own list. */
export type StepKey = 'name' | 'format' | 'games' | 'points' | 'mode' | 'pool' | 'sessions'

/** What a step reads about locked settings (the editor of a running Event, #147); every step takes it and may ignore it. */
export interface StepLocks {
  reason?: string
  /** The reason „Pseudo-Games“ and the Veto allowance are locked while a Round is being drawn (#231, LOCKED_WHILE_DRAWN); undefined when they are free. */
  drawing?: string
  floors?: SettingsFloors
  /** False when the Host may not browse the Game library (the Host permission was revoked, #173); the pool steps then offer no search. */
  library?: boolean
  /** The Host's live pool warning of a running Event (#234): null when the pool covers it, and absent (undefined) elsewhere, where the setup hint (poolHint) shows instead. */
  poolWarning?: PoolWarning | null
  /** The Format of the Event as it is saved (#1055): a draft in another Format sends every Player to the Stands, and the Format step says so. Absent in the setup. */
  format?: Format
  /** The Players per team of the Event as it is saved, index 0 = team 1, one entry per saved team (#163). The Format step counts the Stands hint from it. */
  teamPlayers?: number[]
  /** The saved teams with their Team names (the Event read's `teams`): the Handicap's rows name a team by it (#1050). Absent in the setup, where every team is its colour. */
  teams?: readonly BoardTeam[]
  /** The Members with their Seats (the Event read's `members`): in free-for-all the Handicap's rows name a Party by its Player (#1055). Absent in the setup. */
  members?: readonly MemberView[]
}

/**
 * The settings as the steps edit them. The Lucky Wheel's options and the Pool preview sit beside them in the draft; `settingsOf` joins them.
 * Loser's Advantage (`loserAdvantage`, #1063) stays inside: StepMode locks it and „Pseudo-Games“ against each other, and `settingsOf` sends it off without the wheel.
 * The turn time (`turnSeconds`, #1071) stays inside too: null until the Host sets one (Pick & Ban then starts at TURN_SECONDS_DEFAULT), kept while another
 * mode is chosen, and sent with Pick & Ban only. The Veto time (`vetoSeconds`, #1123) too: shared by every mode with Vetoes (VETO_SECONDS_DEFAULT until the Host sets
 * one, `vetoSecondsOf`), kept while Pick & Ban is chosen, and sent with the modes with Vetoes only.
 * Under a Pairing plan (#693) the Game count, the Points table and Loser's Advantage are the ones the Event had without it: `settingsOf` sends the plan's own, and they
 * are back when the plan goes. The match for third place stays on below four Parties too, where it is sent off.
 */
export type DraftSettings = Omit<EventSettings, 'hiddenWheel' | 'vetoAllowance' | 'poolPreview'>

export interface EventDraft {
  name: string
  settings: DraftSettings
  /** „Pseudo-Games“, kept while Host-Wahl is chosen so switching back restores it (#145). */
  hiddenWheel: boolean
  /** „Pool vorher zeigen“ (#225): on by default, kept while Host-Wahl is chosen, and off under „Pseudo-Games“. */
  poolPreview: boolean
  /** The Lucky Wheel's Veto allowance, kept while Host-Wahl is chosen; null follows the Team size until the Host touches it (#145). */
  vetoAllowance: number | null
  /** Host-Wahl's Veto allowance (#1049): its own number, 0 until the Host sets one, kept while the Lucky Wheel is chosen. */
  hostPickVetoAllowance: number
  /** The games of the Game pool, in the order they were added (#146, #286). Games, not ids, so the step and Fertig can show them. */
  pool: PoolGame[]
  dates: SessionsDraft
}

export function newDraft(): EventDraft {
  const { hiddenWheel, vetoAllowance, poolPreview, ...settings } = defaultSettings()
  return {
    name: '',
    settings,
    hiddenWheel,
    poolPreview,
    vetoAllowance,
    hostPickVetoAllowance: HOST_PICK_VETO_ALLOWANCE,
    pool: [],
    dates: { mode: 'poll', sessionCount: 1, slots: [''], direct: [''] },
  }
}

/**
 * The Veto allowance of the chosen Selection mode: the Lucky Wheel's is the Host's, or the Format's default (defaultVetoAllowance) until they set one;
 * Host-Wahl's is its own, 0 until the Host sets one (#1049).
 */
export function vetoAllowanceOf(draft: Pick<EventDraft, 'vetoAllowance' | 'hostPickVetoAllowance' | 'settings'>): number {
  if (!hasWheel(draft.settings.selectionMode)) return draft.hostPickVetoAllowance
  return draft.vetoAllowance ?? defaultVetoAllowance(draft.settings.format, draft.settings.teamSize)
}

/** The draft with the Veto allowance of the chosen Selection mode set; the other mode's stays as it was (#1049). Pick & Ban has none (#1071): nothing changes. */
export function withVetoAllowance(draft: EventDraft, allowance: number): EventDraft {
  if (!knowsVetoes(draft.settings.selectionMode)) return draft
  return hasWheel(draft.settings.selectionMode) ? { ...draft, vetoAllowance: allowance } : { ...draft, hostPickVetoAllowance: allowance }
}

/** The draft with Pick & Ban's turn time set; it stays while another mode is chosen. */
export function withTurnSeconds(draft: EventDraft, seconds: number): EventDraft {
  return { ...draft, settings: { ...draft.settings, turnSeconds: seconds } }
}

/** The draft with the Veto time set (#1123): one for every mode with Vetoes, kept while Pick & Ban is chosen. */
export function withVetoSeconds(draft: EventDraft, seconds: number): EventDraft {
  return { ...draft, settings: { ...draft.settings, vetoSeconds: seconds } }
}

/**
 * The draft in another Format (#1055). Free-for-all has one Seat per Party (FFA_TEAM_SIZE) and keeps the number of Parties; Teams gets `teamSize`
 * back, the Format step's last Team size or the default one, at most what 24 Players allow at the number of Parties. The Lucky Wheel's Veto allowance follows the new Format's default unless the Host
 * chose a number: a null, and a number at the old Format's default (what the editor holds for a stored default), follow; any other stays.
 * Host pick's starts at 0 in both Formats, so it stays as it is.
 */
export function withFormat(draft: EventDraft, format: Format, teamSize: number = defaultSettings().teamSize): EventDraft {
  const { settings } = draft
  if (settings.format === format) return draft
  const atDefault = draft.vetoAllowance === defaultVetoAllowance(settings.format, settings.teamSize)
  const vetoAllowance = atDefault ? null : draft.vetoAllowance
  const resized = withTeams(settings, settings.teamCount, format === 'ffa' ? FFA_TEAM_SIZE : Math.min(teamSize, Math.floor(TEAM_PLAYERS_MAX / settings.teamCount)), vetoAllowanceOf(draft))
  return { ...draft, vetoAllowance, settings: { ...resized, format } }
}

/** The fewest Parties the draft's Format allows: a bracket (#693) and a League (#694) need one more than the others. */
export function partyCountMin({ pairingPlan }: Pick<EventSettings, 'pairingPlan'>): number {
  if (!pairingPlan) return TEAM_COUNT_MIN
  return pairingPlan.kind === 'bracket' ? BRACKET_PARTIES_MIN : LEAGUE_PARTIES_MIN
}

/** The draft with another number of Parties; the Points table and the Handicap follow it (`withTeams`). */
export function withPartyCount(draft: EventDraft, teamCount: number): EventDraft {
  return { ...draft, settings: withTeams(draft.settings, teamCount, draft.settings.teamSize, vetoAllowanceOf(draft)) }
}

/** What each plan starts with. */
const newPlan = (kind: PairingPlanKind): PairingPlan => (kind === 'bracket' ? { kind, thirdPlace: false } : { kind, points: LEAGUE_POINTS_DEFAULT })

/**
 * The draft with a Pairing plan, or without one (null, #693). The plan raises the number of Parties to the fewest it needs and leaves the Format, which says who
 * plays. Nobody trails in a bracket, so Loser's Pick gives way to the Lucky Wheel, the mode nearest to it; a League (#694) has every mode.
 */
export function withPairingPlan(draft: EventDraft, kind: PairingPlanKind | null): EventDraft {
  if ((draft.settings.pairingPlan?.kind ?? null) === kind) return draft
  const planned = { ...draft, settings: { ...draft.settings, pairingPlan: kind && newPlan(kind) } }
  if (!kind) return planned
  const { selectionMode, teamCount } = planned.settings
  const possible = kind === 'bracket' && selectionMode === 'losers_pick' ? 'lucky_wheel' : selectionMode
  return withPartyCount({ ...planned, settings: { ...planned.settings, selectionMode: possible } }, Math.max(teamCount, partyCountMin(planned.settings)))
}

/** The draft with a League's points for a win, a level game and a lost one (#694); without a League nothing changes. */
export function withLeaguePoints(draft: EventDraft, points: LeaguePoints): EventDraft {
  return draft.settings.pairingPlan?.kind === 'league' ? { ...draft, settings: { ...draft.settings, pairingPlan: { kind: 'league', points } } } : draft
}

/** The draft with the bracket's match for third place on or off; without a bracket nothing changes. */
export function withThirdPlace(draft: EventDraft, on: boolean): EventDraft {
  const { pairingPlan } = draft.settings
  return pairingPlan?.kind === 'bracket' ? { ...draft, settings: { ...draft.settings, pairingPlan: { ...pairingPlan, thirdPlace: on } } } : draft
}

/** The settings that are stored: the chosen mode's (`modeSettings`), and under a Pairing plan the Game count and the Points table that follow from it (#693). */
export function settingsOf(draft: EventDraft): EventSettings {
  const settings = modeSettings(draft)
  const { pairingPlan, teamCount } = settings
  if (!pairingPlan) return settings
  // A League keeps its points and Loser's Advantage (#694).
  if (pairingPlan.kind === 'league') return { ...settings, ...plannedSettings(pairingPlan, teamCount) }
  const thirdPlace = pairingPlan.thirdPlace && teamCount >= THIRD_PLACE_PARTIES_MIN
  return { ...settings, pairingPlan: { ...pairingPlan, thirdPlace }, gameCount: bracketGames(teamCount, thirdPlace), pointsTable: bracketPoints(teamCount), loserAdvantage: false }
}

/**
 * The settings with what the chosen Selection mode has: only the Lucky Wheel has the Hidden wheel (#145); the modes with Vetoes have their Veto allowance (#1049) and Veto time (#1123), Pick & Ban
 * its turn time (#1071).
 * The Pool preview is the Host's choice, except under a Hidden wheel, where it is always off (#225).
 */
function modeSettings(draft: EventDraft): EventSettings {
  // Loser's Advantage (#1063) is an option of the Lucky Wheel like the Hidden wheel: kept in the draft while another mode is chosen, sent off there.
  // Loser's Pick sends the Pool preview on whatever the draft keeps for the other modes (#1064, `poolAlwaysShown`): the server refuses it off.
  // Pick & Ban (#1071) sends its turn time and no Veto allowance, Handicap or Veto time, which the server refuses there; every other mode sends no turn time.
  const mode = draft.settings.selectionMode
  if (isPickBan(draft.settings)) return { ...draft.settings, hiddenWheel: false, loserAdvantage: false, vetoAllowance: null, handicap: null, poolPreview: true, turnSeconds: turnSecondsOf(draft.settings), vetoSeconds: null }
  const settings = { ...draft.settings, turnSeconds: null, vetoSeconds: vetoSecondsOf(draft.settings) }
  if (!hasWheelOptions(mode)) return { ...settings, hiddenWheel: false, loserAdvantage: false, vetoAllowance: vetoAllowanceOf(draft), poolPreview: poolAlwaysShown(mode) || draft.poolPreview }
  return { ...settings, hiddenWheel: draft.hiddenWheel, vetoAllowance: vetoAllowanceOf(draft), poolPreview: draft.hiddenWheel ? false : draft.poolPreview }
}

/**
 * The draft with the Handicap on or off (#1050, spec #1048 stories 18 and 21). On, every team starts at the common number; off, the common number
 * is back, raised to `floor` (the most Vetoes a Party has cast) when it is below it, since the server refuses a common number below that.
 */
export function withHandicap(draft: EventDraft, on: boolean, floor = 0): EventDraft {
  const common = vetoAllowanceOf(draft)
  if (on) return { ...draft, settings: { ...draft.settings, handicap: handicapFor(draft.settings.teamCount, common) } }
  const withoutHandicap = { ...draft, settings: { ...draft.settings, handicap: null } }
  return common < floor ? withVetoAllowance(withoutHandicap, floor) : withoutHandicap
}

/** The draft with one team's number of the Handicap set (index 0 = team 1, #1050). */
export function withTeamVetoes(draft: EventDraft, index: number, allowance: number): EventDraft {
  const handicap = handicapFor(draft.settings.teamCount, vetoAllowanceOf(draft), draft.settings.handicap ?? []).map((value, at) => (at === index ? allowance : value))
  return { ...draft, settings: { ...draft.settings, handicap } }
}

/** How many pool games stand for the wheel (#726): an Archived game is listed in the pool and kept, but it is not on the wheel, so no count of the pool includes it. */
export function wheelPoolSize(draft: Pick<EventDraft, 'pool'>): number {
  return draft.pool.filter(game => !game.archived).length
}

/** A game into a pool, or out of it when it is in already (the picker's toggle button, #146). */
export function togglePoolGame(draft: EventDraft, game: PoolGame): EventDraft {
  const games = draft.pool
  const next = games.some(entry => entry.id === game.id) ? games.filter(entry => entry.id !== game.id) : [...games, game]
  return { ...draft, pool: next }
}

/** A game into a pool; nothing changes when it is in already (a game just created in the sheet, #146). */
export function addPoolGame(draft: EventDraft, game: PoolGame): EventDraft {
  return draft.pool.some(entry => entry.id === game.id)
    ? draft
    : { ...draft, pool: [...draft.pool, game] }
}

/** The body of `POST /api/e`. */
export function draftBody(draft: EventDraft) {
  const { dates } = draft
  const base = { name: draft.name.trim(), sessions: dates.sessionCount, settings: settingsOf(draft), pool: poolIds(draft) }
  return dates.mode === 'poll'
    ? { ...base, dateMode: 'poll' as const, slots: dates.slots }
    : { ...base, dateMode: 'direct' as const, startsAt: dates.direct }
}

/**
 * The draft of the settings editor (#147), made from the Event as the Host reads it. A stored Veto allowance is the
 * Host's choice for the Event's Selection mode, so a Team size change must not overwrite it. The other mode starts as in a new
 * draft (#1049): a Host pick Event switched to the Lucky Wheel follows the Team size, a Lucky Wheel Event switched to Host pick has 0.
 * Name and dates are not edited here.
 */
export function draftFromEvent(view: Pick<EventView, 'settings' | 'pool'>): EventDraft {
  const { hiddenWheel, vetoAllowance, poolPreview, ...stored } = view.settings ?? defaultSettings()
  const wheel = hasWheel(stored.selectionMode)
  // A bracket's stored Game count and Points table are the plan's (#693): what is behind them in the draft starts as in a new one.
  const { gameCount, pointsTable } = defaultSettings()
  const settings = stored.pairingPlan ? withTeams({ ...stored, gameCount, pointsTable }, stored.teamCount, stored.teamSize) : stored
  return {
    ...newDraft(),
    settings,
    hiddenWheel,
    poolPreview,
    vetoAllowance: wheel ? vetoAllowance : null,
    hostPickVetoAllowance: wheel ? HOST_PICK_VETO_ALLOWANCE : (vetoAllowance ?? HOST_PICK_VETO_ALLOWANCE),
    // The Host always gets the games whole; null and the face only (a Member's) only narrow the type, a Member has no editor.
    pool: view.pool?.filter(isFullPoolGame) ?? [],
  }
}

/** The body of `PATCH /api/e/:slug/settings`: all settings (a full payload also sets up an Event) and the Game pool. */
export function settingsBody(draft: EventDraft) {
  return { settings: settingsOf(draft), pool: poolIds(draft) }
}

function poolIds(draft: EventDraft): string[] {
  return draft.pool.map(game => game.id)
}
