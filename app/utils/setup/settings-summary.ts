import { leagueDaysOff } from '~~/shared/league'
import { hasWheel, isFfa, isPickBan, knowsVetoes, turnSecondsOf, vetoSecondsOf, type EventSettings, type PointsPreset, type PointsTable, type SelectionMode } from '~~/shared/settings'

// The words for an Event's settings (#144): the sentence of the Fertig screen („4 Teams à 2, Glücksrad
// (verdeckt), 6 Spiele.“) and the key/value list under it (Format, Spiele, Auswahl, Vetos, Punkte, Pool, Termin).
// Pure, with vue-i18n's `t` passed in. „Fertig“ shows both; „So wird gespielt“ (#148) shows the list, from the same rows (#225).

export type Translate = (key: string, named?: Record<string, unknown>, plural?: number) => string

const MODE_NAME: Record<SelectionMode, string> = {
  lucky_wheel: 'setup.mode.wheel.name',
  admin_pick: 'setup.mode.admin.name',
  pick_ban: 'setup.mode.pickBan.name',
  losers_pick: 'setup.mode.loserPick.name',
}

const PRESET_NAME: Record<PointsPreset, string> = {
  linear: 'setup.points.linear.name',
  winner_takes_all: 'setup.points.wta.name',
  custom: 'setup.points.custom.name',
}

/**
 * „4 Teams à 2“, or in free-for-all „Alle gegen alle mit 5 Spielenden“ (#1055); under a Pairing plan its name with them, „Turnierbaum mit 4 Teams à 2“ and
 * „Turnierbaum mit 5 Spielenden“ (#693), „Liga mit 4 Teams à 2“ (#694). Without a Format (an Archive entry's) it is Teams' text.
 */
export function teamsText(settings: Pick<EventSettings, 'teamCount' | 'teamSize'> & Partial<Pick<EventSettings, 'format' | 'pairingPlan'>>, t: Translate): string {
  if (settings.pairingPlan) return t(`stepper.summary.${settings.pairingPlan.kind}${isFfa(settings) ? 'Ffa' : ''}`, { n: settings.teamCount, s: settings.teamSize })
  if (isFfa(settings)) return t('stepper.summary.ffa', { n: settings.teamCount })
  return t('stepper.summary.teams', { n: settings.teamCount, s: settings.teamSize })
}

/**
 * „Glücksrad (verdeckt)“, „Glücksrad · Loser’s Advantage“, „Glücksrad, Spiele erst am Rad“, „Host-Wahl, Spiele erst beim Setzen“, „Host-Wahl“ (#225).
 * A Hidden wheel is told apart from a Pool preview that is off: the pool is always unseen under it. Pick & Ban names its turn time: „Pick & Ban · 60 s pro Zug“ (#1071).
 */
export function modeText(settings: Pick<EventSettings, 'selectionMode' | 'hiddenWheel' | 'poolPreview'> & Partial<Pick<EventSettings, 'loserAdvantage' | 'turnSeconds'>>, t: Translate): string {
  // Loser's Advantage (#1063) is named with the wheel: „Glücksrad · Loser’s Advantage“. It never comes with a Hidden wheel.
  const name = t(MODE_NAME[settings.selectionMode])
  // Its Pool preview is always on (poolAlwaysShown), so nothing else is said of it.
  if (isPickBan(settings)) return t('stepper.summary.turnTime', { mode: name, s: turnSecondsOf(settings) })
  const mode = settings.loserAdvantage === true ? t('stepper.summary.withAdvantage', { mode: name }) : name
  if (hasWheel(settings.selectionMode) && settings.hiddenWheel) return t('stepper.summary.hidden', { mode })
  if (settings.poolPreview) return mode
  return t(hasWheel(settings.selectionMode) ? 'stepper.summary.previewOffWheel' : 'stepper.summary.previewOffPick', { mode })
}

/** „Linear 3 / 2 / 1 / 0“: the preset with the values it really has. */
export function pointsText(table: PointsTable, t: Translate): string {
  return t('stepper.summary.pointsValue', { preset: t(PRESET_NAME[table.preset]), values: table.values.join(' / ') })
}

/** „2 pro Partei“, or „Keine“ without Vetoes (#1049). */
function vetoText(allowance: number, t: Translate): string {
  return allowance === 0 ? t('stepper.summary.vetoNone') : t('stepper.summary.vetoValue', { n: allowance })
}

/** „6 Spiele“, in a bracket whether third place is played for, „8 Spiele, mit Spiel um Platz 3“ (#693), and in a League its Matchdays, „6 Spiele an 3 Spieltagen“ (#694). */
function gamesText({ gameCount, pairingPlan, teamCount }: Pick<EventSettings, 'gameCount' | 'pairingPlan' | 'teamCount'>, t: Translate): string {
  const games = t('stepper.summary.games', { n: gameCount }, gameCount)
  if (pairingPlan?.kind === 'league') return t('stepper.summary.onMatchdays', { games, days: leagueDaysOff(teamCount).length })
  return pairingPlan?.kind === 'bracket' && pairingPlan.thirdPlace ? t('stepper.summary.withThirdPlace', { games }) : games
}

/** „4 Teams à 2, Glücksrad (verdeckt), 6 Spiele.“ */
export function settingsSentence(settings: EventSettings, t: Translate): string {
  return t('stepper.summary.sentence', {
    teams: teamsText(settings, t),
    mode: modeText(settings, t),
    games: gamesText(settings, t),
  })
}

/** One line of the summary. `settings` are the settings it shows: „So wird gespielt“ locks a row once the Event runs when any of them is fixed then (lockedWhenRunning). */
export interface SummaryRow { key: string, label: string, value: string, settings: readonly (keyof EventSettings)[] }

/**
 * The key/value list that „So wird gespielt“ and the stepper's „Fertig“ both show (#225): Format, Spiele, Auswahl, Vetos and Veto-Zeit
 * in a Selection mode that knows them (#1049, #1123), Punkte but in a bracket, then Pool and Termin when the caller has them (Fertig only).
 */
export function summaryRows(
  settings: EventSettings,
  t: Translate,
  extra: { pool?: number, dates?: string, vetoHidden?: boolean } = {},
): SummaryRow[] {
  const rows: SummaryRow[] = [
    { key: 'format', label: t('stepper.summary.format'), value: teamsText(settings, t), settings: ['format', 'teamCount', 'teamSize'] },
    // A Pairing plan sets the Game count (#693), and it is fixed with the plan.
    { key: 'games', label: t('stepper.summary.gamesLabel'), value: gamesText(settings, t), settings: settings.pairingPlan ? ['gameCount', 'pairingPlan'] : ['gameCount'] },
    { key: 'mode', label: t('stepper.summary.mode'), value: modeText(settings, t), settings: ['selectionMode', 'hiddenWheel', 'loserAdvantage', 'poolPreview'] },
  ]
  // The Lucky Wheel and Host pick have Vetoes (#145, #1049), „Keine“ at 0. A viewer who may not know the number yet reads that it comes at the start (#453).
  // Under a Handicap the row says that the Parties have different numbers and gives none (#1050); a viewer who may not know the numbers has no Handicap in the read.
  if (knowsVetoes(settings.selectionMode)) {
    const value = extra.vetoHidden
      ? t('stepper.summary.vetoHidden')
      : settings.handicap !== null ? t('stepper.summary.vetoHandicap') : vetoText(settings.vetoAllowance ?? 0, t)
    rows.push({ key: 'vetoes', label: t('stepper.summary.vetoes'), value, settings: ['vetoAllowance'] })
    // The Veto time (#1123) is a setting of the mode, not a secret: every Member reads it, at a Veto allowance of 0 too (a Bonus Veto opens a window).
    rows.push({ key: 'vetoTime', label: t('stepper.summary.vetoTime'), value: t('stepper.summary.vetoTimeValue', { s: vetoSecondsOf(settings) }), settings: ['vetoSeconds'] })
  }
  // Nobody earns points under a bracket: whoever wins goes on (#693). A League's three numbers are the plan's (#694).
  if (settings.pairingPlan?.kind === 'league') rows.push({ key: 'points', label: t('stepper.summary.points'), value: t('stepper.summary.leaguePoints', { ...settings.pairingPlan.points }), settings: ['pairingPlan'] })
  if (!settings.pairingPlan) rows.push({ key: 'points', label: t('stepper.summary.points'), value: pointsText(settings.pointsTable, t), settings: ['pointsTable'] })
  if (extra.pool !== undefined) rows.push({ key: 'pool', label: t('stepper.summary.pool'), value: t('stepper.summary.poolValue', { n: extra.pool }, extra.pool), settings: [] })
  if (extra.dates) rows.push({ key: 'dates', label: t('stepper.summary.dates'), value: extra.dates, settings: [] })
  return rows
}
