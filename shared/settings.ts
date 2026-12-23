// Event settings (#138, release 1.3): the values the stepper, the settings rules and the schema share.

import type { VetoChange } from './activity'
import type { Seats } from './board'
import { BRACKET_PARTIES_MIN, THIRD_PLACE_PARTIES_MIN, bracketGames } from './bracket'
import { LEAGUE_PARTIES_MIN, LEAGUE_POINTS_DEFAULT, leagueGames, leaguePointsValid } from './league'
import type { LeaguePoints, PairingPlan } from './pairing-plan'
import { beforeFinish, type Phase } from './phase'
import { isRecord } from './record'
import { TEAM_COUNT_MAX } from './team-position'

/** Formats (GLOSSARY: Format). Free-for-all (`ffa`) is Parties of one Player on the structure of teams (ADR 0021). */
export const FORMATS = ['teams', 'ffa'] as const
export type Format = (typeof FORMATS)[number]

/**
 * Selection modes (GLOSSARY: Selection mode). 1.3 offers `lucky_wheel` and `admin_pick`, 0.30 `losers_pick` (#665), 0.31 `pick_ban` (#664). Loser's Advantage is no mode:
 * it is an option of the Lucky Wheel (`loserAdvantage`, #666), and migration 0051 took the unused value `losers_advantage` out of the enum.
 */
export const SELECTION_MODES = ['lucky_wheel', 'admin_pick', 'pick_ban', 'losers_pick'] as const
export type SelectionMode = (typeof SELECTION_MODES)[number]

/** Points table presets (brief §5). */
export const POINTS_PRESETS = ['linear', 'winner_takes_all', 'custom'] as const
export type PointsPreset = (typeof POINTS_PRESETS)[number]

/** Points per place, first place first, one entry per team, stored with the preset it came from. */
export interface PointsTable {
  preset: PointsPreset
  values: number[]
}

// The settings rules (#144). The stepper and the server both use them; the server stores what parseSettings returns.

export const TEAM_COUNT_MIN = 2
// The constant's home is the leaf team-position.ts; settings and the server parsers keep importing it from here.
export { TEAM_COUNT_MAX }
export const TEAM_SIZE_MIN = 1
export const TEAM_SIZE_MAX = 6
/** Free-for-all has no Team size: every Party has one Seat, stored as a Team size of 1 (ADR 0021). */
export const FFA_TEAM_SIZE = 1
/** At most this many Players in teams (team count × Team size). */
export const TEAM_PLAYERS_MAX = 24
export const GAME_COUNT_MIN = 1
export const GAME_COUNT_MAX = 30
export const GAME_COUNT_DEFAULT = 10
export const VETO_ALLOWANCE_MIN = 0
export const VETO_ALLOWANCE_MAX = 9
/** The turn time of Pick & Ban (#664, GLOSSARY: Turn time): whole seconds from 15 to 180 in steps of 15, 60 by default. */
export const TURN_SECONDS_MIN = 15
export const TURN_SECONDS_MAX = 180
export const TURN_SECONDS_STEP = 15
export const TURN_SECONDS_DEFAULT = 60
/**
 * The Veto time of every mode with Vetoes (#1123, GLOSSARY: Veto time): whole seconds from 15 to 180 in steps of 15, 30 by default, the 30 seconds every
 * Veto window had before. The default is also what a Draw stored without a time of its own counts (shared/draw-timeline.ts, `windowVetoSeconds`).
 */
export const VETO_SECONDS_MIN = 15
export const VETO_SECONDS_MAX = 180
export const VETO_SECONDS_STEP = 15
export const VETO_SECONDS_DEFAULT = 30
/** Highest points one place can earn (UI sanity cap). */
export const POINTS_MAX = 99
/** Formats the rules accept; the others are „Bald verfügbar“. */
export const AVAILABLE_FORMATS: readonly Format[] = ['teams', 'ffa']

/** An Event's settings once set up (all-null columns = not set up → `null` everywhere in code). */
export interface EventSettings {
  format: Format
  /** The number of Parties: the teams, or in free-for-all the Players (ADR 0021). */
  teamCount: number
  /** Always FFA_TEAM_SIZE in free-for-all. */
  teamSize: number
  gameCount: number
  pointsTable: PointsTable
  selectionMode: SelectionMode
  /** Only with `lucky_wheel`; false otherwise (Loser's Pick spins a wheel too, and never a hidden one: its Game pool is open to every Member). */
  hiddenWheel: boolean
  /**
   * Loser's Advantage (#666, GLOSSARY: Loser's Advantage): before a Round is drawn, each Trailing Party may ban one game from the wheel. Only with
   * `lucky_wheel`, and never together with a Hidden wheel (nobody could see what is banned); false otherwise.
   */
  loserAdvantage: boolean
  /**
   * Vetoes per Party, 0 to 9, under both Selection modes (#816); 0 is Host pick's default. Settings the rules parsed or read from a row always hold
   * a number. Null only means „not chosen“ in a payload or a stepper's start (parseSettings gives the mode's default) and „hidden“ in a viewer's read (settingsForViewer).
   */
  vetoAllowance: number | null
  /**
   * The Handicap (#817, GLOSSARY: Handicap): null while it is off, else each Party's own Veto allowance, 0 to 9, index 0 = team 1, one entry per team.
   * The common number stays in `vetoAllowance` beside it: a team added by a raised team count and a switched-off Handicap fall back to it. What a
   * Party has is `partyVetoAllowances`, never one of the two keys alone. Null too in a viewer's read while the numbers are hidden (settingsForViewer).
   */
  handicap: number[] | null
  /** Pool preview (#225): whether Members other than the Host see the pools before the games come up. Always false under a Hidden wheel, and always true under Loser's Pick (#665) and Pick & Ban (#664). */
  poolPreview: boolean
  /**
   * The turn time (#664, GLOSSARY: Turn time): the most seconds a Ban turn or Pick turn runs. Only Pick & Ban has one, null under every other mode.
   * Null in a payload means „not chosen“: Pick & Ban starts at TURN_SECONDS_DEFAULT.
   */
  turnSeconds: number | null
  /**
   * The Veto time (#1123, GLOSSARY: Veto time): the seconds a Veto window stays open after the Clip, in every mode that knows Vetoes, null under Pick & Ban.
   * Null in a payload means „not chosen“: a mode with Vetoes starts at VETO_SECONDS_DEFAULT. A change applies from the next Veto window: a Draw stores its own.
   */
  vetoSeconds: number | null
  /**
   * The Pairing plan (#693, GLOSSARY: Pairing plan, ADR 0022): who plays whom, beside the Format, which says who a Party is. Null for an Event in which
   * every Party plays every Round. A plan brings its own Game count (one Round per Pairing) and Points table (a bracket's: one point per win; a League's: `leaguePointsTable`):
   * both are stored as any Event's are, and the parser takes no others.
   */
  pairingPlan: PairingPlan | null
}

export type SettingsError
  = 'invalid_settings' // missing / wrong type / unknown enum value / malformed (a free-for-all with a Team size other than 1 too)
    | 'format_unavailable' // a known Format the rules can't run; none today
    | 'team_count_range' | 'team_size_range' | 'too_many_players'
    | 'game_count_range'
    | 'invalid_points' // wrong length (≠ team count), non-integer, negative, > POINTS_MAX, preset values don't match the preset
    | 'points_rising' // a place earns more than the place above
    | 'points_flat' // every place earns the same (#175)
    | 'veto_allowance_range'
    | 'veto_allowance_without_vetoes' // a Veto allowance or a Handicap sent with a mode that knows no Vetoes: Pick & Ban (#664)
    | 'turn_time_range' // a turn time outside 15 to 180 seconds, or off the step of 15 (#664)
    | 'turn_time_without_turns' // a turn time sent with a mode other than Pick & Ban (#664)
    | 'veto_time_range' // a Veto time outside 15 to 180 seconds, or off the step of 15 (#1123)
    | 'veto_time_without_vetoes' // a Veto time sent with a mode that knows no Vetoes: Pick & Ban (#1123)
    | 'wheel_options_without_wheel' // hiddenWheel or loserAdvantage true with a mode other than lucky_wheel (#816: the Veto allowance is no wheel option any more)
    | 'loser_advantage_hidden_wheel' // Loser's Advantage together with a Hidden wheel (#666): each locks the other, neither is switched off for the Host
    | 'pool_preview_hidden_wheel' // poolPreview true together with a Hidden wheel (#225)
    | 'pool_preview_fixed' // poolPreview false under Loser's Pick (#665) or Pick & Ban (#664): the Parties have to see what they pick
    | 'bracket_too_small' // a bracket of two Parties (#693)
    | 'league_too_small' // a League of two Parties (#694)
    | 'league_points' // a League's points out of 0 to 99, or a level game worth as much as a win or less than a lost one (#694)
    | 'nobody_trails' // Loser's Pick or Loser's Advantage together with a bracket, in which nobody trails (#693)

/** The Selection modes in which a Lucky Wheel spins: the Lucky Wheel itself, and Loser's Pick, whose wheel decides while no single Party trails (#665). */
const WHEEL_MODES: readonly SelectionMode[] = ['lucky_wheel', 'losers_pick']

/**
 * Whether a Lucky Wheel spins in the Selection mode: the Host may spin, the stage has a wheel, and the Veto allowance starts as the Lucky Wheel's.
 * It says nothing of the wheel's options (the Hidden wheel, Loser's Advantage): those ask `hasWheelOptions`.
 */
export function hasWheel(mode: SelectionMode): boolean {
  return WHEEL_MODES.includes(mode)
}

/**
 * Whether the Selection mode has the Lucky Wheel's options (#666): the Hidden wheel and Loser's Advantage belong to the Lucky Wheel itself. It is
 * not `hasWheel`, which says that a wheel spins: Loser's Pick spins one without these options (#665).
 */
export function hasWheelOptions(mode: SelectionMode): boolean {
  return mode === 'lucky_wheel'
}

/**
 * Whether the Selection mode fixes the Pool preview to on (#665, GLOSSARY: Loser's Pick; #664, Pick & Ban): the Parties pick from the Game pool, so every
 * Member sees it. The parser refuses to turn it off and refuses a Hidden wheel, so every stored row of the mode has the preview on: the readers
 * of the columns (settingsFromRow, the image route's `gameEventsOf`) need no rule of their own.
 */
export function poolAlwaysShown(mode: SelectionMode): boolean {
  return mode === 'losers_pick' || mode === 'pick_ban'
}

/** The Selection modes that know Vetoes (#816): the Lucky Wheel, Host pick and Loser's Pick (#665). Pick & Ban has none (#664). */
const VETO_MODES: readonly SelectionMode[] = ['lucky_wheel', 'admin_pick', 'losers_pick']

/**
 * Whether the Selection mode knows Vetoes (#816): a Veto allowance, a Veto on a set game, Bonus Vetoes and their part of the pool warning.
 * What asked `hasWheel` for a Veto asks here; `hasWheel` stays for the wheel itself (the spin, the Hidden wheel).
 */
export function knowsVetoes(mode: SelectionMode): boolean {
  return VETO_MODES.includes(mode)
}

/** Whether the Event plays with Vetoes: set up, and a Selection mode that knows them. Not a type predicate, as `eventHasWheel`. */
export function eventKnowsVetoes(settings: Pick<EventSettings, 'selectionMode'> | null): boolean {
  return settings !== null && knowsVetoes(settings.selectionMode)
}

/** Whether the Event plays with a Lucky Wheel: set up, and a Selection mode that spins one. Not a type predicate: its false branch would narrow `settings` to null (#256). */
export function eventHasWheel(settings: Pick<EventSettings, 'selectionMode'> | null): boolean {
  return settings !== null && hasWheel(settings.selectionMode)
}

/**
 * Whether an Event's settings are free-for-all (#663, ADR 0021): every Player is their own Party. The one spelling of the check on settings (an Event
 * read's, a draft's, an Archive entry's, the state's); without settings an Event is Teams. Below the Event page a component asks `useParties().ffa`.
 */
export function isFfa<S extends { format?: Format | null }>(settings: S | null | undefined): settings is S & { format: 'ffa' } {
  return settings?.format === 'ffa'
}

/**
 * Whether an Event's settings are Loser's Pick (#665, GLOSSARY: Loser's Pick): the one spelling of the check on settings (an Event read's, a draft's,
 * the state's, a merged change's), beside `isFfa`. Without settings an Event is no Loser's Pick.
 */
export function isLosersPick(settings: { selectionMode?: unknown } | null | undefined): boolean {
  return settings?.selectionMode === 'losers_pick'
}

/**
 * Whether an Event's settings are Pick & Ban (#664, GLOSSARY: Pick & Ban): the one spelling of the check on settings, beside `isFfa` and `isLosersPick`.
 * Without settings an Event is no Pick & Ban.
 */
export function isPickBan(settings: { selectionMode?: unknown } | null | undefined): boolean {
  return settings?.selectionMode === 'pick_ban'
}

/**
 * The Veto allowance a Lucky Wheel starts with: in Teams at least 3, or one per Player of a team; in free-for-all 1, so that eight Players do not
 * reject game after game (#663).
 */
export function defaultVetoAllowance(format: Format, teamSize: number): number {
  return format === 'ffa' ? 1 : Math.max(3, teamSize)
}

/**
 * The Veto time a new Veto window of the Event gets (#1123): the setting, read at the commit, so a change applies from the next window. A mode without Vetoes
 * has none, and opens no window: its Draws are written with the default, which they ignore.
 */
export function vetoSecondsOf(settings: { vetoSeconds?: number | null }): number {
  return settings.vetoSeconds ?? VETO_SECONDS_DEFAULT
}

/** The turn time of Pick & Ban (#664) on any settings (an Event's, a draft's): the Host's, or TURN_SECONDS_DEFAULT until they set one. */
export function turnSecondsOf(settings: { turnSeconds?: number | null }): number {
  return settings.turnSeconds ?? TURN_SECONDS_DEFAULT
}

/** The Veto allowance Host pick starts with (#816): none, so Host pick without Vetoes stays the default. */
export const HOST_PICK_VETO_ALLOWANCE = 0

/**
 * A Handicap's numbers for `teamCount` teams (#817): the numbers it has, cut to the team count, and the common number for every team it has none
 * for. With no numbers it is what turning the Handicap on gives: every team at the common number.
 */
export function handicapFor(teamCount: number, common: number, current: readonly number[] = []): number[] {
  return Array.from({ length: teamCount }, (_, index) => current[index] ?? common)
}

/**
 * Each Party's Veto allowance (index 0 = team 1; #817): its own number under a Handicap, else the common number. The Veto ledger, the pool hint and
 * the Activity feed's „which Party's number changed“ all read the allowance here.
 */
export function partyVetoAllowances(settings: Pick<EventSettings, 'teamCount' | 'vetoAllowance'> & Partial<Pick<EventSettings, 'handicap'>>): number[] {
  return handicapFor(settings.teamCount, settings.vetoAllowance ?? 0, settings.handicap ?? [])
}

/**
 * What a save changed of the Vetoes (#1051), for the Activity feed: whether a Handicap is on after it, and each Party whose number changed with its
 * number now, ascending by team. Null when it changed none of them and left the Handicap's switch as it was: the common number under a Handicap is
 * no Party's number, so changing it alone changes no Veto. `before` null (an Event set up for the first time) changes nothing.
 */
export function changedVetoes(before: EventSettings | null, after: EventSettings): VetoChange | null {
  if (before === null) return null
  const was = partyVetoAllowances(before)
  const parties = partyVetoAllowances(after).flatMap((vetoes, index) => (vetoes === was[index] ? [] : [{ team: index + 1, vetoes }]))
  const handicap = after.handicap !== null
  if (parties.length === 0 && handicap === (before.handicap !== null)) return null
  return { handicap, parties }
}

/** One point fewer per place, last place 0: [n-1, …, 1, 0]. */
export function linearPoints(teamCount: number): number[] {
  return Array.from({ length: teamCount }, (_, place) => teamCount - 1 - place)
}

/** The first place gets what linear gives it, everyone else 0: [n-1, 0, …, 0]. */
export function winnerTakesAllPoints(teamCount: number): number[] {
  return Array.from({ length: teamCount }, (_, place) => (place === 0 ? teamCount - 1 : 0))
}

/** The table for a preset at this team count; `custom` resizes the given values (cut, or pad with 0). */
export function pointsFor(preset: PointsPreset, teamCount: number, custom: number[] = []): number[] {
  if (preset === 'linear') return linearPoints(teamCount)
  if (preset === 'winner_takes_all') return winnerTakesAllPoints(teamCount)
  return Array.from({ length: teamCount }, (_, place) => custom[place] ?? 0)
}

/** The 1-based place that earns more than the place above it, or null (for „Platz 3 kann nicht mehr Punkte bekommen als Platz 2.“). */
export function risingPlace(values: number[]): number | null {
  for (let place = 1; place < values.length; place++) {
    if (values[place]! > values[place - 1]!) return place + 1
  }
  return null
}

/** A bracket's Points table (#693): one point per win, so a Party's points are the games it has won. */
export function bracketPoints(teamCount: number): PointsTable {
  return { preset: 'custom', values: pointsFor('custom', teamCount, [1]) }
}

/**
 * The Points table stored with a League (#694): what a win and a lost game bring. The League itself counts its plan's points (shared/league.ts), which know a
 * level game too; the table only keeps the row valid for whoever reads an Event without its plan.
 */
function leaguePointsTable(teamCount: number, { win, lost }: LeaguePoints): PointsTable {
  return { preset: 'custom', values: pointsFor('custom', teamCount, [win, lost]) }
}

/** The Game count and the Points table a Pairing plan brings: one Round per Pairing, and its own points. */
export function plannedSettings(plan: PairingPlan, teamCount: number): Pick<EventSettings, 'gameCount' | 'pointsTable'> {
  return plan.kind === 'bracket'
    ? { gameCount: bracketGames(teamCount, plan.thirdPlace), pointsTable: bracketPoints(teamCount) }
    : { gameCount: leagueGames(teamCount), pointsTable: leaguePointsTable(teamCount, plan.points) }
}

/** Two or more places and every one earns what the first place earns: the table does not rank anyone (#175). */
export function isFlat(values: number[]): boolean {
  return values.length >= 2 && values.every(value => value === values[0])
}

/** Defaults for a new Event: 2 teams × 3 (a 3v3), Game count 10, linear, Host pick (`admin_pick`), visible wheel, no Veto allowance, Pool preview on, no turn time, a Veto time of 30 s, no Pairing plan. */
export function defaultSettings(): EventSettings {
  return {
    format: 'teams',
    teamCount: 2,
    teamSize: 3,
    gameCount: GAME_COUNT_DEFAULT,
    pointsTable: { preset: 'linear', values: linearPoints(2) },
    selectionMode: 'admin_pick',
    hiddenWheel: false,
    loserAdvantage: false,
    vetoAllowance: null,
    handicap: null,
    poolPreview: true,
    turnSeconds: null,
    vetoSeconds: VETO_SECONDS_DEFAULT,
    pairingPlan: null,
  }
}

/**
 * The settings after the teams change: a preset points table follows the team count, a custom one is cut or padded with 0 (#144). A Handicap
 * follows it too (#817): a removed team's number goes, an added team starts at the common number, which is the settings' own Veto allowance or,
 * for a stepper that keeps that number beside its settings, the `common` it passes.
 */
export function withTeams<S extends Pick<EventSettings, 'teamCount' | 'teamSize' | 'pointsTable'> & Partial<Pick<EventSettings, 'vetoAllowance' | 'handicap'>>>(
  settings: S,
  teamCount: number,
  teamSize: number,
  common: number = settings.vetoAllowance ?? 0,
): S {
  const { preset, values } = settings.pointsTable
  const resized = { ...settings, teamCount, teamSize, pointsTable: { preset, values: pointsFor(preset, teamCount, values) } }
  return settings.handicap ? { ...resized, handicap: handicapFor(teamCount, common, settings.handicap) } : resized
}

/** An Event can end in a Tie (GLOSSARY: Tie): at an even Game count, or whenever more than two Parties play (ADR 0014, #279). */
export function tiePossible(gameCount: number, teamCount: number): boolean {
  return gameCount % 2 === 0 || teamCount > 2
}

/** The settings the recommended Game pool size is counted from; no `handicap` counts as a Handicap that is off. */
type PoolSettings = Pick<EventSettings, 'gameCount' | 'teamCount' | 'selectionMode' | 'vetoAllowance'> & Partial<Pick<EventSettings, 'handicap' | 'loserAdvantage' | 'pairingPlan'>>

/**
 * The parts of the recommended Game pool size (#288): the Game count, the vetoes of all Parties (every Party's Veto allowance added up:
 * the common number × team count, or the teams' own numbers under a Handicap, #817) in a Selection mode that knows Vetoes (#816: Host pick too),
 * the bans under Loser's Advantage (#666: one per Round after the first, the Game count less one; a Round in which several Parties trail together
 * brings more, which the live pool warning counts), and one game when a Tie is possible (the last game of ADR 0014), which no Pairing plan has (#693, #694).
 */
export function poolNeed(settings: PoolSettings): { games: number, vetoes: number, bans: number, extra: 0 | 1 } {
  const vetoes = knowsVetoes(settings.selectionMode) ? partyVetoAllowances(settings).reduce((sum, allowance) => sum + allowance, 0) : 0
  const bans = settings.loserAdvantage ? settings.gameCount - 1 : 0
  return { games: settings.gameCount, vetoes, bans, extra: !settings.pairingPlan && tiePossible(settings.gameCount, settings.teamCount) ? 1 : 0 }
}

/**
 * Recommended Game pool size: the Game count, plus the vetoes of all Parties and the bans of Loser's Advantage (poolNeed), plus one game
 * when a Tie is possible (the last game of ADR 0014).
 */
export function recommendedPoolSize(settings: PoolSettings): number {
  const { games, vetoes, bans, extra } = poolNeed(settings)
  return games + vetoes + bans + extra
}

/**
 * The hint under the Game pool (#146, #279): null while the pool has the recommended size, else the numbers behind
 * „Wird knapp“. `vetoes` are the vetoes of all Parties (every Party's Veto allowance added up, poolNeed);
 * `bans` are the bans Loser's Advantage brings (#666); `extra` is the possible last game of a Tie (1) or none (0). It never blocks anything.
 */
export function poolHint(
  settings: PoolSettings,
  poolSize: number,
): null | { games: number, vetoes: number, bans: number, extra: 0 | 1, needed: number, have: number } {
  const needed = recommendedPoolSize(settings)
  if (poolSize >= needed) return null
  return { ...poolNeed(settings), needed, have: poolSize }
}

type Parsed = { ok: true, settings: EventSettings } | { ok: false, error: SettingsError }

function fail(error: SettingsError): Parsed {
  return { ok: false, error }
}

function isInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

/** A time in whole seconds from `min` to `max` on the step: the turn time's rule (#664) and the Veto time's (#1123). */
function onSecondsStep(seconds: number, min: number, max: number, step: number): boolean {
  return seconds >= min && seconds <= max && (seconds - min) % step === 0
}

function oneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
}

/** The Pairing plan of a payload (#693): absent or null is none. A League without points gets the suggested ones (#694). */
function parsePairingPlan(input: unknown): { ok: true, plan: PairingPlan | null } | { ok: false, error: SettingsError } {
  if (input === undefined || input === null) return { ok: true, plan: null }
  if (!isRecord(input)) return { ok: false, error: 'invalid_settings' }
  if (input.kind === 'league') {
    const { points = LEAGUE_POINTS_DEFAULT } = input
    if (!isRecord(points)) return { ok: false, error: 'invalid_settings' }
    const { win, level, lost } = points
    if (!isInt(win) || !isInt(level) || !isInt(lost)) return { ok: false, error: 'invalid_settings' }
    const numbers = { win, level, lost }
    return leaguePointsValid(numbers) ? { ok: true, plan: { kind: 'league', points: numbers } } : { ok: false, error: 'league_points' }
  }
  const { kind, thirdPlace = false } = input
  if (kind !== 'bracket' || typeof thirdPlace !== 'boolean') return { ok: false, error: 'invalid_settings' }
  return { ok: true, plan: { kind, thirdPlace } }
}

/**
 * Validates a full settings payload (create, and „Event einrichten“ in #147). Names the first broken rule, in
 * the order Format, teams (free-for-all's one Seat per Party with them), Game count, points table, Selection mode, wheel options (the Hidden wheel, the
 * Pool preview, then Loser's Advantage), Veto allowance, Handicap, turn time, Veto time. A Pairing plan (#693) is checked with the teams, and gives the Game
 * count and the Points table itself: another one that is sent is a malformed payload.
 */
export function parseSettings(input: unknown): Parsed {
  if (!isRecord(input)) return fail('invalid_settings')

  const { format, teamCount, teamSize, selectionMode } = input
  if (!oneOf(FORMATS, format)) return fail('invalid_settings')
  if (!oneOf(AVAILABLE_FORMATS, format)) return fail('format_unavailable')

  if (!isInt(teamCount)) return fail('invalid_settings')
  if (teamCount < TEAM_COUNT_MIN || teamCount > TEAM_COUNT_MAX) return fail('team_count_range')
  if (!isInt(teamSize)) return fail('invalid_settings')
  // Free-for-all has no Team size to choose (ADR 0021): another one is a malformed payload, not a number out of the teams' range.
  if (format === 'ffa' && teamSize !== FFA_TEAM_SIZE) return fail('invalid_settings')
  if (teamSize < TEAM_SIZE_MIN || teamSize > TEAM_SIZE_MAX) return fail('team_size_range')
  if (teamCount * teamSize > TEAM_PLAYERS_MAX) return fail('too_many_players')

  const parsedPlan = parsePairingPlan(input.pairingPlan)
  if (!parsedPlan.ok) return fail(parsedPlan.error)
  const { plan } = parsedPlan
  if (plan?.kind === 'bracket' && teamCount < BRACKET_PARTIES_MIN) return fail('bracket_too_small')
  if (plan?.kind === 'bracket' && plan.thirdPlace && teamCount < THIRD_PLACE_PARTIES_MIN) return fail('invalid_settings')
  if (plan?.kind === 'league' && teamCount < LEAGUE_PARTIES_MIN) return fail('league_too_small')
  const planned = plan && plannedSettings(plan, teamCount)
  if (planned && ((input.gameCount !== undefined && input.gameCount !== planned.gameCount) || (input.pointsTable !== undefined && !sameValue(input.pointsTable, planned.pointsTable)))) return fail('invalid_settings')
  const { gameCount, pointsTable } = planned ?? input

  if (!isInt(gameCount)) return fail('invalid_settings')
  if (gameCount < GAME_COUNT_MIN || gameCount > GAME_COUNT_MAX) return fail('game_count_range')

  if (!isRecord(pointsTable) || !oneOf(POINTS_PRESETS, pointsTable.preset) || !Array.isArray(pointsTable.values)) return fail('invalid_settings')
  const preset = pointsTable.preset
  const values: unknown[] = pointsTable.values
  if (values.length !== teamCount || !values.every(value => isInt(value) && value >= 0 && value <= POINTS_MAX)) return fail('invalid_points')
  const points = values as number[]
  if (preset === 'custom') {
    if (risingPlace(points) !== null) return fail('points_rising')
    // Presets always give first place more than last, so only a custom table can be flat (#175).
    if (isFlat(points)) return fail('points_flat')
  }
  else if (points.some((value, place) => value !== pointsFor(preset, teamCount)[place])) {
    return fail('invalid_points')
  }

  if (!oneOf(SELECTION_MODES, selectionMode)) return fail('invalid_settings')
  // Whoever is still in a bracket has won everything, so no Party trails (#693). In a League one of a Pairing's two can (#694).
  if (plan?.kind === 'bracket' && (selectionMode === 'losers_pick' || input.loserAdvantage === true)) return fail('nobody_trails')

  const base = { format, teamCount, teamSize, gameCount, pointsTable: { preset, values: points }, selectionMode }
  const { hiddenWheel, loserAdvantage, vetoAllowance, poolPreview } = input
  if (poolPreview !== undefined && typeof poolPreview !== 'boolean') return fail('invalid_settings')
  const wheel = hasWheel(selectionMode)
  const options = hasWheelOptions(selectionMode)
  if (!options && hiddenWheel !== undefined && hiddenWheel !== false) return fail('wheel_options_without_wheel')
  if (hiddenWheel !== undefined && typeof hiddenWheel !== 'boolean') return fail('invalid_settings')
  // A Hidden wheel has no Pool preview: asking for both is refused, leaving it out means off (#225).
  if (hiddenWheel === true && poolPreview === true) return fail('pool_preview_hidden_wheel')
  // Loser's Pick (#665) and Pick & Ban (#664) have it fixed to on: the Parties have to see the Game pool. Turning it off is refused, leaving it out means on.
  if (poolAlwaysShown(selectionMode) && poolPreview === false) return fail('pool_preview_fixed')
  const hidden = hiddenWheel ?? false
  const preview = hidden ? false : poolPreview ?? true
  // Loser's Advantage (#666) is the Lucky Wheel's option, as the Hidden wheel is, and the two exclude each other: under a Hidden wheel nobody
  // could see what is banned. Asking for both is refused; neither is switched off in the Host's place.
  if (!options && loserAdvantage !== undefined && loserAdvantage !== false) return fail('wheel_options_without_wheel')
  if (loserAdvantage !== undefined && typeof loserAdvantage !== 'boolean') return fail('invalid_settings')
  if (loserAdvantage === true && hidden) return fail('loser_advantage_hidden_wheel')
  const advantage = loserAdvantage ?? false

  // A mode without Vetoes (Pick & Ban, #664) refuses a Veto allowance and a Handicap that are sent. Null is none: a change merged over the stored
  // settings carries their nulls, and mergeSettings drops the numbers a change of mode carries over.
  const vetoes = knowsVetoes(selectionMode)
  if (!vetoes && ((vetoAllowance !== undefined && vetoAllowance !== null) || (input.handicap !== undefined && input.handicap !== null))) return fail('veto_allowance_without_vetoes')
  // The Veto allowance belongs to every mode that knows Vetoes (#816); every built mode does. An absent or null one means „not chosen“: the mode's
  // default applies, the Lucky Wheel's in every mode that spins one (Loser's Pick too, #665).
  const allowance = vetoAllowance ?? (wheel ? defaultVetoAllowance(format, teamSize) : HOST_PICK_VETO_ALLOWANCE)
  if (!isInt(allowance)) return fail('invalid_settings')
  if (allowance < VETO_ALLOWANCE_MIN || allowance > VETO_ALLOWANCE_MAX) return fail('veto_allowance_range')

  // The Handicap (#817): absent or null is off; on, it is one number per team in the allowance's range. A list of another length is malformed, not out of range.
  const { handicap } = input
  let partyAllowances: number[] | null = null
  if (handicap !== undefined && handicap !== null) {
    if (!Array.isArray(handicap) || handicap.length !== teamCount || !handicap.every(isInt)) return fail('invalid_settings')
    if (handicap.some(value => value < VETO_ALLOWANCE_MIN || value > VETO_ALLOWANCE_MAX)) return fail('veto_allowance_range')
    partyAllowances = [...handicap]
  }

  // The turn time (#664) is Pick & Ban's alone: absent or null is 60 there and none elsewhere, and one sent with another mode is refused.
  const { turnSeconds } = input
  const turns = isPickBan(base)
  if (!turns && turnSeconds !== undefined && turnSeconds !== null) return fail('turn_time_without_turns')
  const seconds = turns ? (turnSeconds ?? TURN_SECONDS_DEFAULT) : null
  if (seconds !== null) {
    if (!isInt(seconds)) return fail('invalid_settings')
    if (!onSecondsStep(seconds, TURN_SECONDS_MIN, TURN_SECONDS_MAX, TURN_SECONDS_STEP)) return fail('turn_time_range')
  }

  // The Veto time (#1123) belongs to every mode that knows Vetoes: absent or null is 30 there and none elsewhere, and one sent with Pick & Ban is refused.
  const { vetoSeconds } = input
  if (!vetoes && vetoSeconds !== undefined && vetoSeconds !== null) return fail('veto_time_without_vetoes')
  const vetoTime = vetoes ? (vetoSeconds ?? VETO_SECONDS_DEFAULT) : null
  if (vetoTime !== null) {
    if (!isInt(vetoTime)) return fail('invalid_settings')
    if (!onSecondsStep(vetoTime, VETO_SECONDS_MIN, VETO_SECONDS_MAX, VETO_SECONDS_STEP)) return fail('veto_time_range')
  }
  return { ok: true, settings: { ...base, hiddenWheel: hidden, loserAdvantage: advantage, vetoAllowance: vetoes ? allowance : null, handicap: vetoes ? partyAllowances : null, poolPreview: preview, turnSeconds: seconds, vetoSeconds: vetoTime, pairingPlan: plan } }
}

/** The Hidden wheel of a stored row: a null counts as hidden, so a row that lost the value never shows a pool it should hide (N11). */
export function storedHiddenWheel(stored: boolean | null): boolean {
  return stored ?? true
}

/**
 * The Pool preview of a stored row (#225). A Hidden wheel always has it off. Otherwise a null column is what the code
 * before 0.6 writes (it creates Events and changes settings without the column, ADR 0007), and that code showed the pools
 * whenever the wheel was not hidden: null reads as on. A Loser's Pick row always holds a visible wheel and the preview on: the parser stores
 * nothing else (`poolAlwaysShown`), and the mode did not exist before the column did.
 */
export function storedPoolPreview(stored: boolean | null, hiddenWheel: boolean | null): boolean {
  if (storedHiddenWheel(hiddenWheel)) return false
  return stored ?? true
}

/**
 * Settings from the stored columns; null when the Event is not set up (any required column null). A Veto allowance that is not stored reads
 * as 0 (#816): a Host pick Event from before 0.28 has none, and plays without Vetoes until the Host changes the number. No stored Handicap is a
 * Handicap that is off (#817). Stored numbers are fitted to the team count (handicapFor): the code before 0.28 changes a team count without
 * knowing them (ADR 0007), and no reader may meet a list of another length. Loser's Advantage that is not stored is off (#666): every row from
 * before 0.30, and what the previous deployment keeps writing; it counts only with the Selection mode it belongs to. A turn time that is not stored
 * reads as 60 under Pick & Ban (#664): what the previous deployment writes when it changes the settings (it does not know the column); another mode
 * has none, whatever the column holds. A Veto time that is not stored reads as 30 in a mode with Vetoes (#1123): every row from before 0.31, and what the
 * previous deployment writes; Pick & Ban has none, whatever the column holds. No stored Pairing plan is none (#693): every row from before 0.39.
 */
export function settingsFromRow(row: {
  format: Format | null
  teamCount: number | null
  teamSize: number | null
  gameCount: number | null
  pointsTable: PointsTable | null
  selectionMode: SelectionMode | null
  hiddenWheel: boolean | null
  loserAdvantage?: boolean | null
  vetoAllowance: number | null
  handicap?: number[] | null
  poolPreview: boolean | null
  turnSeconds?: number | null
  vetoSeconds?: number | null
  pairingPlan?: PairingPlan | null
}): EventSettings | null {
  const { format, teamCount, teamSize, gameCount, pointsTable, selectionMode } = row
  if (format === null || teamCount === null || teamSize === null || gameCount === null || pointsTable === null || selectionMode === null) return null
  const vetoes = knowsVetoes(selectionMode)
  const vetoAllowance = vetoes ? (row.vetoAllowance ?? 0) : null
  const handicap = vetoes && row.handicap ? handicapFor(teamCount, vetoAllowance ?? 0, row.handicap) : null
  const loserAdvantage = hasWheelOptions(selectionMode) && row.loserAdvantage === true
  const turnSeconds = isPickBan(row) ? turnSecondsOf(row) : null
  const vetoSeconds = vetoes ? vetoSecondsOf(row) : null
  return { format, teamCount, teamSize, gameCount, pointsTable, selectionMode, hiddenWheel: storedHiddenWheel(row.hiddenWheel), loserAdvantage, vetoAllowance, handicap, poolPreview: storedPoolPreview(row.poolPreview, row.hiddenWheel), turnSeconds, vetoSeconds, pairingPlan: row.pairingPlan ?? null }
}

// Changing the settings of an Event that exists (#147).

/** Settings that stay fixed once the first Session has started (spec): games already played keep their rules. */
export const LOCKED_WHEN_RUNNING = ['format', 'teamCount', 'pointsTable', 'selectionMode', 'pairingPlan'] as const

/** Whether any of the settings stays fixed once the first Session has started: the lock a row of „So wird gespielt“ carries (#225). */
export function lockedWhenRunning(keys: readonly (keyof EventSettings)[]): boolean {
  return keys.some(key => (LOCKED_WHEN_RUNNING as readonly string[]).includes(key))
}

/** Phase running or later: the first Session has started. The Phase rule; it equals `hasStarted` (shared/session-state.ts) because the first start sets the Phase in its transaction. */
export function settingsLocked(phase: Phase): boolean {
  return phase === 'running' || phase === 'finished'
}

/**
 * The settings as a viewer reads them (#453, GLOSSARY: Veto allowance). The Host always knows the Veto allowance; every other Member
 * from the first Session start on (Phase running or later). Before that the number is null and `vetoAllowanceHidden` says so, so the
 * client tells „hidden“ from „no Vetoes“. The number itself is never looked at: an allowance of 0 is hidden like any other, under Host pick too (#816).
 * A Handicap's numbers are hidden with it (#817), and so is the Handicap itself: before the first start a Member reads the same with and without one.
 * The Event read goes through this; the state and the rules keep the true numbers.
 */
export function settingsForViewer(
  settings: EventSettings | null,
  viewer: { isHost: boolean, phase: Phase },
): { settings: EventSettings | null, vetoAllowanceHidden: boolean } {
  const knows = viewer.isHost || settingsLocked(viewer.phase)
  if (settings === null || !eventKnowsVetoes(settings) || knows) return { settings, vetoAllowanceHidden: false }
  return { settings: { ...settings, vetoAllowance: null, handicap: null }, vetoAllowanceHidden: true }
}

/** Settings can change in every Phase before the Event is finished. */
export function settingsEditable(phase: Phase): boolean {
  return beforeFinish(phase)
}

/**
 * The lowest values the Event allows now: Team size never below the fullest team, Veto allowance never below the most
 * Vetoes a Party has spent, a Handicap's number never below the Vetoes its own Party has spent (#817), Game count never below the Rounds started (#228).
 */
export interface SettingsFloors {
  teamSize: number
  /** The common number's floor, which holds while the Handicap is off: the most Vetoes any Party has cast. */
  vetoAllowance: number
  /** Each team's floor under a Handicap (index 0 = team 1, one entry per team): the Vetoes that Party has cast. */
  handicap: readonly number[]
  gameCount: number
}

/** What the floors are read from: the Players seated in each team (index 0 = team 1), the Rounds started and the Vetoes each Party has cast. */
export interface FloorFacts {
  playersPerTeam: readonly number[]
  roundsStarted: number
  /** The Vetoes each Party has cast in the Event (index 0 = team 1; a team past the list has cast none), counted as `floorsOf` counts them (#231, #817). */
  vetoesCast: readonly number[]
}

/** The Players per team, index 0 = team 1, for `teamCount` teams: the server's seats and the editor's members both count here (#195). */
export function playersPerTeam(seats: Seats, teamCount: number): number[] {
  return Array.from({ length: teamCount }, (_, index) => seats[index + 1] ?? 0)
}

/**
 * The lowest Team size `teamCount` teams allow (#163, #197): the fullest of the teams that remain, never below
 * TEAM_SIZE_MIN. `playersPerTeam[i]` holds the Players seated in team i + 1. A lowered team count sends the Players of
 * the teams past it to the Stands, so those teams don't count. The settings editor and the server both ask here.
 */
export function teamSizeFloor(playersPerTeam: readonly number[], teamCount: number): number {
  return Math.max(TEAM_SIZE_MIN, ...playersPerTeam.slice(0, teamCount))
}

/**
 * The floors at `teamCount` teams (#195, #228). Without a team count (an Event that is not set up) every team counts,
 * so no Team size is offered below the fullest one. The Veto allowance floor is the most Vetoes any Party has cast (#231); under a Handicap each
 * team has its own, the Vetoes that Party has cast (#817).
 */
export function floorsAt({ playersPerTeam: players, roundsStarted, vetoesCast }: FloorFacts, teamCount: number = players.length): SettingsFloors {
  return { teamSize: teamSizeFloor(players, teamCount), vetoAllowance: Math.max(0, ...vetoesCast), handicap: handicapFor(teamCount, 0, vetoesCast), gameCount: roundsStarted }
}

/**
 * Settings that stay fixed while a Round is being drawn (#231, review 1.4 A3): the wheel spins or a Veto window runs. „Pseudo-Games“
 * would change what the Players see of a draw that is under way; the Veto allowance decides who may veto in the open
 * window, and may never fall below a sealed Veto (the floor counts the casts only once their window is over); a Handicap's numbers are
 * Veto allowances and stay fixed with it (#817). Loser's Advantage stays fixed too (#666), as „Pseudo-Games“ does: it decides what happens before
 * the next spin.
 */
export const LOCKED_WHILE_DRAWN = ['hiddenWheel', 'vetoAllowance', 'handicap', 'loserAdvantage'] as const

export type SettingsChangeError = SettingsError | 'setting_locked' | 'locked_while_drawn' | 'team_size_below_fullest' | 'veto_allowance_below_spent' | 'game_count_below_started' | 'wrong_phase'

/**
 * The change put over the current settings, ready for parseSettings. A Hidden wheel left over from the Lucky Wheel (from
 * `current`) never fails a Host pick Event, so it is dropped; one the change itself sends stays and does fail, as on create.
 * A change of the Selection mode that sends no Veto allowance drops the carried-over one, so the new mode starts at its own
 * default (#816); while the mode stays, the number stays. A Handicap goes with the allowance it belongs to (#817): a changed mode drops the
 * carried-over one, and a changed team count fits it to the new count (a removed team's number goes, an added team starts at the common number).
 * Numbers the change itself sends stay as sent, so parseSettings refuses a list of the wrong length.
 * A change of the Format (#663) is a new start for both: without a Veto allowance of its own it drops the carried-over one and the Handicap, so
 * the new Format starts at its own default. Free-for-all has no Team size: a change to it that sends none gets FFA_TEAM_SIZE in place of the
 * teams' one, and one that sends another stays and fails. Back to Teams the Team size of 1 is carried over, which Teams allows.
 * A change to a Hidden wheel that does not say anything about the Pool preview drops the carried-over one, so it defaults to
 * off (#225); a change that itself sends `poolPreview: true` with a Hidden wheel stays and fails.
 * Loser's Advantage left over from the Lucky Wheel is dropped like the Hidden wheel when the mode leaves it (#666); one the change itself sends
 * stays and fails. It is never dropped for a Hidden wheel: the two lock each other, so that change is refused.
 * A change to Loser's Pick (#665) drops the Hidden wheel as a change to Host pick does (every mode without the Lucky Wheel's options), and a Pool
 * preview that was off: the mode fixes it to on. What the change itself sends against the mode stays and fails. A change to Pick & Ban (#664) does the
 * same, and drops the Veto allowance and the Handicap with the mode before (it has none). A change from Pick & Ban drops its turn time.
 * The Veto time (#1123) stays while the mode knows Vetoes, from one such mode to another too; a change to Pick & Ban drops it, so a change back starts at 30.
 * A Pairing plan (#693) brings its own Game count and Points table, so those carried over go with every change; a change that takes the plan away starts
 * at a new Event's. A match for third place carried over goes when the Parties are too few for one.
 */
export function mergeSettings(current: EventSettings, change: Record<string, unknown>): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...current, ...change }
  if (change.hiddenWheel === true && !('poolPreview' in change)) delete merged.poolPreview
  if (merged.selectionMode !== 'lucky_wheel' && !('hiddenWheel' in change)) delete merged.hiddenWheel
  if (oneOf(SELECTION_MODES, merged.selectionMode) && poolAlwaysShown(merged.selectionMode) && !('poolPreview' in change)) delete merged.poolPreview
  if (isPickBan(current) && !isPickBan(merged) && !('turnSeconds' in change)) delete merged.turnSeconds
  if (oneOf(SELECTION_MODES, merged.selectionMode) && !knowsVetoes(merged.selectionMode) && !('vetoSeconds' in change)) delete merged.vetoSeconds
  if (merged.selectionMode !== 'lucky_wheel' && !('loserAdvantage' in change)) delete merged.loserAdvantage
  if (merged.format === 'ffa' && !('teamSize' in change)) merged.teamSize = FFA_TEAM_SIZE
  const freshVetoes = merged.selectionMode !== current.selectionMode || merged.format !== current.format
  if (freshVetoes && !('vetoAllowance' in change)) delete merged.vetoAllowance
  if (current.handicap !== null && !('handicap' in change)) {
    if (freshVetoes) delete merged.handicap
    else if (isInt(merged.teamCount) && isInt(merged.vetoAllowance)) merged.handicap = handicapFor(merged.teamCount, merged.vetoAllowance, current.handicap)
  }
  const teamCount = isInt(merged.teamCount) ? merged.teamCount : current.teamCount
  if (merged.pairingPlan) {
    if (!('gameCount' in change)) delete merged.gameCount
    if (!('pointsTable' in change)) delete merged.pointsTable
    if (current.pairingPlan?.kind === 'bracket' && !('pairingPlan' in change) && teamCount < THIRD_PLACE_PARTIES_MIN) merged.pairingPlan = { ...current.pairingPlan, thirdPlace: false }
  }
  else if (current.pairingPlan) {
    if (!('gameCount' in change)) merged.gameCount = GAME_COUNT_DEFAULT
    if (!('pointsTable' in change)) merged.pointsTable = { preset: 'linear', values: linearPoints(teamCount) }
  }
  return merged
}

/**
 * How many of the teams before a save keep their Players after it (#163, #663): the teams up to the new team count, and none when the Format
 * changed, because a Party of the one Format is not a Party of the other. The Players of every team past it go to the Stands in the save's
 * transaction, and the Team size floor counts only the teams up to it. `before` null (an Event that is not set up) keeps every team.
 */
export function teamsKept(before: Pick<EventSettings, 'format'> | null, after: Pick<EventSettings, 'format' | 'teamCount'>): number {
  return before !== null && before.format !== after.format ? 0 : after.teamCount
}

/**
 * Checks a change of an Event's settings. `current` null = not set up: the change must then be a full payload (parseSettings).
 * Otherwise the change is merged over `current` (only keys present in `change`), then: wrong_phase when the Phase is not
 * settingsEditable; in a settingsLocked Phase any LOCKED_WHEN_RUNNING key whose value differs → setting_locked; while a Round
 * is being drawn any LOCKED_WHILE_DRAWN key whose value differs → locked_while_drawn (#231); then
 * parseSettings on the merged settings; then the floors (a Handicap's numbers each against their own Party's casts, the common number against the
 * highest cast count only while the Handicap is off, #817). The floors come as a function of the team count, called with the
 * teams that keep their Players (teamsKept): a change that lowers the team count is measured against the teams that remain (#197), and a
 * change of the Format against none, since it empties every Seat (#663).
 */
export function checkSettingsChange(
  current: EventSettings | null,
  change: unknown,
  context: { phase: Phase, floors: (teamsKept: number) => SettingsFloors, roundBeingDrawn: boolean },
): { ok: true, settings: EventSettings } | { ok: false, error: SettingsChangeError } {
  if (!settingsEditable(context.phase)) return { ok: false, error: 'wrong_phase' }
  if (!isRecord(change)) return { ok: false, error: 'invalid_settings' }

  let merged: Record<string, unknown> = change
  if (current !== null) {
    if (settingsLocked(context.phase) && LOCKED_WHEN_RUNNING.some(key => key in change && !sameValue(change[key], current[key]))) {
      return { ok: false, error: 'setting_locked' }
    }
    if (context.roundBeingDrawn && LOCKED_WHILE_DRAWN.some(key => key in change && !sameValue(change[key], current[key]))) {
      return { ok: false, error: 'locked_while_drawn' }
    }
    merged = mergeSettings(current, change)
  }

  const parsed = parseSettings(merged)
  if (!parsed.ok) return parsed
  const { settings } = parsed
  const floors = context.floors(teamsKept(current, settings))
  if (settings.teamSize < floors.teamSize) return { ok: false, error: 'team_size_below_fullest' }
  // Under a Handicap each team is measured against its own casts, and the common number against nothing: no Party plays with it (#817).
  if (settings.handicap !== null) {
    if (settings.handicap.some((allowance, index) => allowance < (floors.handicap[index] ?? 0))) return { ok: false, error: 'veto_allowance_below_spent' }
  }
  else if (settings.vetoAllowance !== null && settings.vetoAllowance < floors.vetoAllowance) return { ok: false, error: 'veto_allowance_below_spent' }
  if (settings.gameCount < floors.gameCount) return { ok: false, error: 'game_count_below_started' }
  return parsed
}

/**
 * The settings whose value differs between `before` and `after` (#183). `before` null = the Event was not set up, so
 * every setting is new. The activity feed writes its "Game count changed" lines from this (#159).
 */
export function changedKeys(before: EventSettings | null, after: EventSettings): (keyof EventSettings)[] {
  const keys = Object.keys(after) as (keyof EventSettings)[]
  return before === null ? keys : keys.filter(key => !sameValue(before[key], after[key]))
}

/** Same value; a points table or a Pairing plan counts as the same with the same parts, whatever its key order. `b` is a value of the settings: a key only `a` has does not count. */
function sameValue(a: unknown, b: unknown): boolean {
  if (isRecord(a) && isRecord(b)) return Object.keys(b).every(key => sameValue(a[key], b[key]))
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, index) => value === b[index])
  return a === b
}
