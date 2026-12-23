import { describe, expect, it } from 'vitest'
import de from '~~/i18n/locales/de.json'
import { modeText, pointsText, settingsSentence, summaryRows, type Translate } from '../../app/utils/setup/settings-summary'
import { defaultSettings, lockedWhenRunning, type EventSettings } from '../../shared/settings'

// The sentence and the key/value list that the Fertig screen (#144) and later the Event page (#148) show.

/** vue-i18n's `t` for the cases the summary needs: named values and „einzahl | mehrzahl“. */
const t: Translate = (key, named = {}, plural) => {
  const message = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], de)
  if (typeof message !== 'string') throw new Error(`No copy for ${key}`)
  const forms = message.split(' | ')
  const form = forms.length > 1 ? forms[plural === 1 ? 0 : 1]! : message
  return form.replace(/\{(\w+)\}/g, (_, name: string) => String(named[name] ?? (name === 'n' ? plural : '')))
}

function settings(overrides: Partial<EventSettings> = {}): EventSettings {
  return { ...defaultSettings(), ...overrides }
}

describe('settingsSentence', () => {
  it('names the teams, the Selection mode and the Game count', () => {
    expect(settingsSentence(settings({ teamCount: 4, teamSize: 2, gameCount: 6 }), t)).toBe('4 Teams à 2, Host-Wahl, 6 Spiele.')
  })

  it('says „1 Spiel“ for one Game', () => {
    expect(settingsSentence(settings({ gameCount: 1 }), t)).toBe('2 Teams à 3, Host-Wahl, 1 Spiel.')
  })

  it('names the Glücksrad, and says when it is hidden', () => {
    expect(settingsSentence(settings({ selectionMode: 'lucky_wheel', vetoAllowance: 3 }), t)).toBe('2 Teams à 3, Glücksrad, 10 Spiele.')
    expect(settingsSentence(settings({ selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 3 }), t)).toBe('2 Teams à 3, Glücksrad (verdeckt), 10 Spiele.')
  })

  it('says when the Pool preview is off (#225)', () => {
    expect(settingsSentence(settings({ poolPreview: false }), t)).toBe('2 Teams à 3, Host-Wahl, Spiele erst beim Setzen, 10 Spiele.')
    expect(settingsSentence(settings({ selectionMode: 'lucky_wheel', vetoAllowance: 3, poolPreview: false }), t)).toBe('2 Teams à 3, Glücksrad, Spiele erst am Rad, 10 Spiele.')
  })
})

describe('a bracket (#693)', () => {
  const bracket = settings({ teamCount: 5, teamSize: 2, gameCount: 5, selectionMode: 'lucky_wheel', vetoAllowance: 2, pairingPlan: { kind: 'bracket', thirdPlace: true } })

  it('names the Turnierbaum with its teams or its Players', () => {
    expect(settingsSentence({ ...bracket, gameCount: 4, pairingPlan: { kind: 'bracket', thirdPlace: false } }, t)).toBe('Turnierbaum mit 5 Teams à 2, Glücksrad, 4 Spiele.')
    expect(settingsSentence({ ...bracket, format: 'ffa', teamCount: 3, teamSize: 1, gameCount: 2 }, t)).toMatch(/^Turnierbaum mit 3 Spielenden, /)
  })

  it('says that third place is played for, and has no row for the points', () => {
    const rows = summaryRows(bracket, t)

    expect(rows.find(row => row.key === 'games')).toMatchObject({ value: '5 Spiele, mit Spiel um Platz 3' })
    expect(rows.map(row => row.key)).toEqual(['format', 'games', 'mode', 'vetoes', 'vetoTime'])
  })

  it('locks the Format and the Game count once the Event runs', () => {
    const locked = summaryRows(bracket, t).filter(row => lockedWhenRunning(row.settings)).map(row => row.key)

    expect(locked).toEqual(['format', 'games', 'mode'])
  })
})

describe('a League (#694)', () => {
  const league = settings({ teamCount: 4, teamSize: 2, gameCount: 6, selectionMode: 'admin_pick', pairingPlan: { kind: 'league', points: { win: 3, level: 1, lost: 0 } } })

  it('names the Liga with its teams or its Players, and its Matchdays', () => {
    expect(settingsSentence(league, t)).toBe('Liga mit 4 Teams à 2, Host-Wahl, 6 Spiele an 3 Spieltagen.')
    expect(settingsSentence({ ...league, format: 'ffa', teamCount: 5, teamSize: 1, gameCount: 10 }, t)).toBe('Liga mit 5 Spielenden, Host-Wahl, 10 Spiele an 5 Spieltagen.')
  })

  it('says what a game brings, fixed with the plan', () => {
    const points = summaryRows(league, t).find(row => row.key === 'points')

    expect(points).toMatchObject({ label: 'Punkte', value: 'Sieg 3, Unentschieden 1, Niederlage 0' })
    expect(lockedWhenRunning(points!.settings)).toBe(true)
  })
})

describe('pointsText', () => {
  it('shows the preset with the real values', () => {
    expect(pointsText({ preset: 'linear', values: [3, 2, 1, 0] }, t)).toBe('Linear 3 / 2 / 1 / 0')
    expect(pointsText({ preset: 'winner_takes_all', values: [3, 0, 0, 0] }, t)).toBe('Winner takes all 3 / 0 / 0 / 0')
    expect(pointsText({ preset: 'custom', values: [5, 3, 3, 0] }, t)).toBe('Eigene Tabelle 5 / 3 / 3 / 0')
  })
})

describe('modeText (#225)', () => {
  const wheel = { selectionMode: 'lucky_wheel' as const, hiddenWheel: false, poolPreview: true }

  it('names the mode while the pools are previewed', () => {
    expect(modeText(wheel, t)).toBe('Glücksrad')
    expect(modeText({ selectionMode: 'admin_pick', hiddenWheel: false, poolPreview: true }, t)).toBe('Host-Wahl')
  })

  it('names Pick & Ban with its turn time, 60 while none is stored (#1071)', () => {
    expect(modeText({ selectionMode: 'pick_ban', hiddenWheel: false, poolPreview: true, turnSeconds: 45 }, t)).toBe('Pick & Ban · 45 s pro Zug')
    expect(modeText({ selectionMode: 'pick_ban', hiddenWheel: false, poolPreview: true }, t)).toBe('Pick & Ban · 60 s pro Zug')
    expect(settingsSentence(settings({ selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 60 }), t)).toBe('2 Teams à 3, Pick & Ban · 60 s pro Zug, 10 Spiele.')
  })

  it('says a Hidden wheel is hidden, whatever the Pool preview says', () => {
    expect(modeText({ ...wheel, hiddenWheel: true, poolPreview: false }, t)).toBe('Glücksrad (verdeckt)')
  })

  it('says when the games come up with the Pool preview off', () => {
    expect(modeText({ ...wheel, poolPreview: false }, t)).toBe('Glücksrad, Spiele erst am Rad')
    expect(modeText({ selectionMode: 'admin_pick', hiddenWheel: false, poolPreview: false }, t)).toBe('Host-Wahl, Spiele erst beim Setzen')
  })

  // „So wird gespielt“ and Fertig (#1063, 24-aufholjagd § ModeStep): Loser's Advantage is named with the wheel.
  it('names Loser’s Advantage with the Glücksrad, with the Pool preview off too', () => {
    expect(modeText({ ...wheel, loserAdvantage: true }, t)).toBe('Glücksrad · Loser’s Advantage')
    expect(modeText({ ...wheel, loserAdvantage: true, poolPreview: false }, t)).toBe('Glücksrad · Loser’s Advantage, Spiele erst am Rad')
    expect(modeText({ ...wheel, loserAdvantage: false }, t)).toBe('Glücksrad')
  })
})

describe('summaryRows', () => {
  it('lists Format, Spiele, Auswahl, Vetos and Punkte for Host pick (#1049)', () => {
    const rows = summaryRows(settings({ teamCount: 4, teamSize: 2, gameCount: 6, vetoAllowance: 0, pointsTable: { preset: 'linear', values: [3, 2, 1, 0] } }), t)

    expect(rows).toEqual([
      { key: 'format', label: 'Format', value: '4 Teams à 2', settings: ['format', 'teamCount', 'teamSize'] },
      { key: 'games', label: 'Spiele', value: '6 Spiele', settings: ['gameCount'] },
      { key: 'mode', label: 'Auswahl', value: 'Host-Wahl', settings: ['selectionMode', 'hiddenWheel', 'loserAdvantage', 'poolPreview'] },
      { key: 'vetoes', label: 'Vetos', value: 'Keine', settings: ['vetoAllowance'] },
      { key: 'vetoTime', label: 'Veto-Zeit', value: '30 s nach dem Clip', settings: ['vetoSeconds'] },
      { key: 'points', label: 'Punkte', value: 'Linear 3 / 2 / 1 / 0', settings: ['pointsTable'] },
    ])
  })

  it('adds the Veto allowance after the Auswahl with the Glücksrad and with Host-Wahl (#145, #1049)', () => {
    const wheel = summaryRows(settings({ selectionMode: 'lucky_wheel', vetoAllowance: 2 }), t)
    expect(wheel.map(row => row.key)).toEqual(['format', 'games', 'mode', 'vetoes', 'vetoTime', 'points'])
    expect(wheel[3]).toEqual({ key: 'vetoes', label: 'Vetos', value: '2 pro Partei', settings: ['vetoAllowance'] })

    const admin = summaryRows(settings({ selectionMode: 'admin_pick', vetoAllowance: 2 }), t)
    expect(admin.map(row => row.key)).toEqual(['format', 'games', 'mode', 'vetoes', 'vetoTime', 'points'])
    expect(admin[3]).toEqual({ key: 'vetoes', label: 'Vetos', value: '2 pro Partei', settings: ['vetoAllowance'] })
  })

  it('says „Keine“ for no Vetoes, in both modes (#1049)', () => {
    expect(summaryRows(settings({ selectionMode: 'admin_pick', vetoAllowance: 0 }), t)[3]).toMatchObject({ key: 'vetoes', value: 'Keine' })
    expect(summaryRows(settings({ selectionMode: 'lucky_wheel', vetoAllowance: 0 }), t)[3]).toMatchObject({ key: 'vetoes', value: 'Keine' })
  })

  it('says in the Vetos row that the number comes at the start, where the viewer may not know it (#453)', () => {
    const hidden = summaryRows(settings({ selectionMode: 'lucky_wheel', vetoAllowance: null }), t, { vetoHidden: true })
    expect(hidden.map(row => row.key)).toEqual(['format', 'games', 'mode', 'vetoes', 'vetoTime', 'points'])
    expect(hidden[3]).toEqual({ key: 'vetoes', label: 'Vetos', value: 'Anzahl erst zum Start', settings: ['vetoAllowance'] })
    // Shown as before when nothing is hidden.
    expect(summaryRows(settings({ selectionMode: 'lucky_wheel', vetoAllowance: 2 }), t, { vetoHidden: false })[3]).toMatchObject({ value: '2 pro Partei' })
    // Host pick keeps it from the viewer the same way (#816, #1049).
    expect(summaryRows(settings({ selectionMode: 'admin_pick', vetoAllowance: null }), t, { vetoHidden: true })[3]).toMatchObject({ key: 'vetoes', value: 'Anzahl erst zum Start' })
  })

  it('names the Veto time after the Vetos in every mode with Vetoes, also while the number is hidden, and none under Pick & Ban (#1123)', () => {
    for (const selectionMode of ['admin_pick', 'lucky_wheel', 'losers_pick'] as const) {
      expect(summaryRows(settings({ selectionMode, vetoAllowance: 1, vetoSeconds: 90 }), t)[4]).toEqual({ key: 'vetoTime', label: 'Veto-Zeit', value: '90 s nach dem Clip', settings: ['vetoSeconds'] })
    }
    expect(summaryRows(settings({ selectionMode: 'lucky_wheel', vetoAllowance: null, vetoSeconds: 15 }), t, { vetoHidden: true })[4]).toMatchObject({ key: 'vetoTime', value: '15 s nach dem Clip' })
    expect(summaryRows(settings({ selectionMode: 'pick_ban', vetoAllowance: null, vetoSeconds: null, turnSeconds: 60 }), t).map(row => row.key)).toEqual(['format', 'games', 'mode', 'points'])
  })

  it('tells in the Auswahl row when the Pool preview is off or the wheel is hidden', () => {
    const modeOf = (overrides: Partial<EventSettings>) => summaryRows(settings(overrides), t).find(row => row.key === 'mode')?.value
    expect(modeOf({ selectionMode: 'lucky_wheel', vetoAllowance: 3, poolPreview: false })).toBe('Glücksrad, Spiele erst am Rad')
    expect(modeOf({ poolPreview: false })).toBe('Host-Wahl, Spiele erst beim Setzen')
    expect(modeOf({ selectionMode: 'lucky_wheel', vetoAllowance: 3, hiddenWheel: true, poolPreview: false })).toBe('Glücksrad (verdeckt)')
  })

  it('says „1 Spiel“ for one Game', () => {
    expect(summaryRows(settings({ gameCount: 1 }), t)[1]).toMatchObject({ key: 'games', value: '1 Spiel' })
  })

  it('says „1 Spiel“ for a pool of one game, and „0 Spiele“ for an empty one', () => {
    expect(summaryRows(settings(), t, { pool: 1 }).at(-1)).toEqual({ key: 'pool', label: 'Pool', value: '1 Spiel', settings: [] })
    expect(summaryRows(settings(), t, { pool: 0 }).at(-1)).toMatchObject({ value: '0 Spiele' })
    expect(summaryRows(settings(), t, { pool: 2 }).at(-1)).toMatchObject({ value: '2 Spiele' })
  })

  it('adds the Game pool and the Date, which show no setting, when it is given them (#279: no Tiebreaker count)', () => {
    const rows = summaryRows(settings(), t, { pool: 9, dates: 'Umfrage, 4 Vorschläge' })

    expect(rows.slice(-2)).toEqual([
      { key: 'pool', label: 'Pool', value: '9 Spiele', settings: [] },
      { key: 'dates', label: 'Termin', value: 'Umfrage, 4 Vorschläge', settings: [] },
    ])
  })
})
