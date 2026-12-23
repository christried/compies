import { describe, expect, it } from 'vitest'
import { addPoolGame, draftBody, draftFromEvent, newDraft, settingsBody, settingsOf, togglePoolGame, vetoAllowanceOf, wheelPoolSize, withFormat, withLeaguePoints, withPairingPlan, withPartyCount, withThirdPlace, withTurnSeconds, withVetoAllowance, withVetoSeconds, type EventDraft } from '../../app/utils/setup/event-draft'
import type { EventView } from '../../shared/event'
import type { PoolGame } from '../../shared/game'
import { defaultSettings, parseSettings, turnSecondsOf, type EventSettings } from '../../shared/settings'

// The stepper's draft (#144): what the Host has entered so far, and the body that „Event erstellen“ sends.

/** The default settings as the draft sends them: Host pick with its Veto allowance of 0 (#1049), where the stored default has none. */
const sentDefaults: EventSettings = { ...defaultSettings(), vetoAllowance: 0 }

describe('newDraft', () => {
  it('starts with no name, the default settings and one empty Slot in a Date poll', () => {
    expect(newDraft()).toEqual({
      name: '',
      settings: { format: 'teams', teamCount: 2, teamSize: 3, gameCount: 10, pointsTable: { preset: 'linear', values: [1, 0] }, selectionMode: 'admin_pick', loserAdvantage: false, handicap: null, turnSeconds: null, vetoSeconds: 30, pairingPlan: null },
      hiddenWheel: false,
      poolPreview: true,
      vetoAllowance: null,
      hostPickVetoAllowance: 0,
      pool: [],
      dates: { mode: 'poll', sessionCount: 1, slots: [''], direct: [''] },
    })
  })

  it('gives every draft its own lists', () => {
    expect(newDraft().dates.slots).not.toBe(newDraft().dates.slots)
    expect(newDraft().pool).not.toBe(newDraft().pool)
  })
})

describe('draftBody', () => {
  it('sends a Date poll with its Slots, the trimmed name and the settings', () => {
    const draft = newDraft()
    draft.name = '  Freitags-Zocken '
    draft.dates.slots = ['2090-10-30T20:30', '2090-10-31T19:00']
    draft.dates.sessionCount = 2

    expect(draftBody(draft)).toEqual({
      name: 'Freitags-Zocken',
      dateMode: 'poll',
      sessions: 2,
      slots: ['2090-10-30T20:30', '2090-10-31T19:00'],
      settings: sentDefaults,
      pool: [],
    })
  })

  it('sends direct Dates as startsAt, one per Session', () => {
    const draft = newDraft()
    draft.name = 'Abend'
    draft.dates = { mode: 'direct', sessionCount: 2, slots: ['2090-10-30T20:30'], direct: ['2090-11-07T20:00', '2090-11-08T19:00'] }

    expect(draftBody(draft)).toEqual({
      name: 'Abend',
      dateMode: 'direct',
      sessions: 2,
      startsAt: ['2090-11-07T20:00', '2090-11-08T19:00'],
      settings: sentDefaults,
      pool: [],
    })
  })

  it('sends the ids of the games in the Game pool', () => {
    let draft = togglePoolGame(newDraft(), game('a', 'Mario Kart'))
    draft = togglePoolGame(draft, game('b', 'Pong'))

    expect(draftBody(draft).pool).toEqual(['a', 'b'])
  })

  it('sends settings the server accepts', () => {
    expect(parseSettings(draftBody(newDraft()).settings).ok).toBe(true)
  })
})

function game(id: string, name: string): PoolGame {
  return { id, name, imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: null, playersMax: null, suitabilities: [], notes: null, price: null, storeUrl: null, archived: false }
}

// The pool steps (#146): the draft keeps the games themselves, so the step and Fertig can show them.
describe('the pools', () => {
  it('adds a game that is not in the pool, and takes it out when it is', () => {
    const kart = game('a', 'Mario Kart')

    const added = togglePoolGame(newDraft(), kart)
    expect(added.pool).toEqual([kart])

    expect(togglePoolGame(added, kart).pool).toEqual([])
  })

  it('keeps the order in which games were added', () => {
    let draft = newDraft()
    for (const [id, name] of [['c', 'Zelda'], ['a', 'Alpha'], ['b', 'Beta']] as const) draft = togglePoolGame(draft, game(id, name))

    expect(draft.pool.map(entry => entry.name)).toEqual(['Zelda', 'Alpha', 'Beta'])
  })

  it('takes one game out when it is toggled again, and keeps the others', () => {
    const kart = game('a', 'Mario Kart')
    const pong = game('b', 'Pong')
    const draft = togglePoolGame(togglePoolGame(newDraft(), kart), pong)

    expect(togglePoolGame(draft, kart).pool).toEqual([pong])
  })

  it('adds a game once, however often it is added', () => {
    const kart = game('a', 'Mario Kart')

    const draft = addPoolGame(addPoolGame(newDraft(), kart), kart)

    expect(draft.pool).toEqual([kart])
  })

  it('does not change the draft it was given', () => {
    const draft = newDraft()

    togglePoolGame(draft, game('a', 'Mario Kart'))
    addPoolGame(draft, game('a', 'Mario Kart'))

    expect(draft.pool).toEqual([])
  })
})

// The Selection mode step (#145): the Glücksrad's options live in the draft while Host pick is chosen, and
// `settingsOf` is the one place that derives the stored settings from them.
describe('the stored settings', () => {
  const wheelDraft = (patch: Partial<EventDraft> = {}, mode: EventSettings['selectionMode'] = 'lucky_wheel'): EventDraft => {
    const draft = newDraft()
    return { ...draft, settings: { ...draft.settings, selectionMode: mode }, ...patch }
  }

  it('are the default settings for a new draft, with Host pick’s Veto allowance of 0 (#1049)', () => {
    expect(settingsOf(newDraft())).toEqual(sentDefaults)
  })

  it('give the Glücksrad the Host’s hidden wheel and Veto allowance', () => {
    expect(settingsOf(wheelDraft({ hiddenWheel: true, vetoAllowance: 5 }))).toMatchObject({ selectionMode: 'lucky_wheel', hiddenWheel: true, vetoAllowance: 5 })
  })

  it('let the Veto allowance follow the Team size until the Host sets one: max(3, Team size)', () => {
    const draft = wheelDraft()
    expect(settingsOf(draft).vetoAllowance).toBe(3)

    const bigger = { ...draft, settings: { ...draft.settings, teamSize: 5 } }
    expect(settingsOf(bigger).vetoAllowance).toBe(5)
    expect(vetoAllowanceOf(bigger)).toBe(5)
  })

  it('keep a Veto allowance the Host has set when the Team size changes, even at the default value', () => {
    const draft = wheelDraft({ vetoAllowance: 2 })
    expect(settingsOf({ ...draft, settings: { ...draft.settings, teamSize: 5 } }).vetoAllowance).toBe(2)

    const atDefault = wheelDraft({ vetoAllowance: 3 })
    expect(settingsOf({ ...atDefault, settings: { ...atDefault.settings, teamSize: 5 } }).vetoAllowance).toBe(3)
  })

  it('have no Hidden wheel with Host pick, while the draft keeps the wheel’s options so the Glücksrad gets them back', () => {
    const draft = wheelDraft({ hiddenWheel: true, vetoAllowance: 5 }, 'admin_pick')

    expect(settingsOf(draft)).toMatchObject({ selectionMode: 'admin_pick', hiddenWheel: false, vetoAllowance: 0 })
    expect(settingsOf({ ...draft, settings: { ...draft.settings, selectionMode: 'lucky_wheel' } })).toMatchObject({ hiddenWheel: true, vetoAllowance: 5 })
  })

  // Vetoes under Host pick (#1049, spec #1048 stories 1 and 2): a number of its own, 0 until the Host sets one, whatever the Team size.
  describe('the Veto allowance under Host pick', () => {
    it('is 0 in a new draft, whatever the Team size', () => {
      const draft = newDraft()

      expect(vetoAllowanceOf(draft)).toBe(0)
      expect(vetoAllowanceOf({ ...draft, settings: { ...draft.settings, teamSize: 5 } })).toBe(0)
    })

    it('is sent as the Host set it, and the server accepts it', () => {
      const draft = withVetoAllowance(newDraft(), 2)

      expect(settingsOf(draft)).toMatchObject({ selectionMode: 'admin_pick', vetoAllowance: 2 })
      expect(parseSettings(settingsOf(draft))).toMatchObject({ ok: true, settings: { vetoAllowance: 2 } })
    })

    it('is its own number: setting it leaves the Glücksrad’s alone, and setting the Glücksrad’s leaves it alone', () => {
      const pick = withVetoAllowance(newDraft(), 2)
      const lucky = { ...pick, settings: { ...pick.settings, selectionMode: 'lucky_wheel' as const } }

      expect(vetoAllowanceOf(lucky)).toBe(3)
      const luckySet = withVetoAllowance(lucky, 7)
      expect(vetoAllowanceOf({ ...luckySet, settings: { ...luckySet.settings, selectionMode: 'admin_pick' } })).toBe(2)
      expect(settingsOf(luckySet).vetoAllowance).toBe(7)
    })
  })

  // The Veto time (#1123): one for every mode with Vetoes, 30 until the Host sets one.
  it('sends the Veto time 30 until the Host sets one, then the one set, in every mode with Vetoes', () => {
    expect(settingsOf(newDraft()).vetoSeconds).toBe(30)
    const draft = withVetoSeconds(newDraft(), 120)
    for (const selectionMode of ['admin_pick', 'lucky_wheel', 'losers_pick'] as const) {
      const sent = settingsOf({ ...draft, settings: { ...draft.settings, selectionMode } })
      expect(sent.vetoSeconds).toBe(120)
      expect(parseSettings(sent)).toMatchObject({ ok: true, settings: { vetoSeconds: 120 } })
    }
  })

  // Pick & Ban (#1071, spec #1066 stories 2 and 4): a turn time of its own, 60 until the Host sets one, and no Vetoes, Handicap or wheel options.
  describe('under Pick & Ban', () => {
    const pickBan = (patch: Partial<EventDraft> = {}) => wheelDraft(patch, 'pick_ban')

    it('send the turn time 60, no Veto allowance, no Handicap, no wheel options and the Pool preview on, which the server accepts', () => {
      const draft = pickBan({ hiddenWheel: true, vetoAllowance: 5, poolPreview: false })
      const sent = settingsOf({ ...draft, settings: { ...draft.settings, loserAdvantage: true, handicap: [1, 2] } })

      expect(sent).toMatchObject({ selectionMode: 'pick_ban', turnSeconds: 60, vetoAllowance: null, handicap: null, hiddenWheel: false, loserAdvantage: false, poolPreview: true })
      expect(parseSettings(sent)).toMatchObject({ ok: true, settings: { selectionMode: 'pick_ban', turnSeconds: 60 } })
    })

    it('send the turn time the Host set, and keep it while another mode is chosen, which then sends none', () => {
      const draft = withTurnSeconds(pickBan(), 90)
      expect(settingsOf(draft).turnSeconds).toBe(90)
      expect(turnSecondsOf(draft.settings)).toBe(90)

      const wheel = { ...draft, settings: { ...draft.settings, selectionMode: 'lucky_wheel' as const } }
      expect(settingsOf(wheel).turnSeconds).toBeNull()
      expect(parseSettings(settingsOf(wheel)).ok).toBe(true)
      expect(settingsOf({ ...wheel, settings: { ...wheel.settings, selectionMode: 'pick_ban' } }).turnSeconds).toBe(90)
    })

    it('send no Veto time, and give the other modes back the one the Host set (#1123)', () => {
      const draft = withVetoSeconds(pickBan(), 90)
      expect(settingsOf(draft).vetoSeconds).toBeNull()
      expect(parseSettings(settingsOf(draft)).ok).toBe(true)
      for (const selectionMode of ['admin_pick', 'lucky_wheel', 'losers_pick'] as const) expect(settingsOf({ ...draft, settings: { ...draft.settings, selectionMode } }).vetoSeconds).toBe(90)
    })

    it('give the other modes back their own Vetoes and Handicap', () => {
      const draft = withVetoAllowance(pickBan({ vetoAllowance: 5 }), 4)
      const admin = { ...draft, settings: { ...draft.settings, selectionMode: 'admin_pick' as const, handicap: [1, 2] } }

      expect(settingsOf(admin)).toMatchObject({ vetoAllowance: 0, handicap: [1, 2] })
      expect(settingsOf({ ...admin, settings: { ...admin.settings, selectionMode: 'lucky_wheel' } })).toMatchObject({ vetoAllowance: 5 })
    })
  })

  it('are what both bodies send, and the server accepts them', () => {
    const draft = wheelDraft({ hiddenWheel: true, vetoAllowance: 2 })

    expect(draftBody(draft).settings).toEqual(settingsOf(draft))
    expect(settingsBody(draft).settings).toEqual(settingsOf(draft))
    expect(parseSettings(settingsOf(draft)).ok).toBe(true)
    expect(parseSettings(settingsOf(wheelDraft({ hiddenWheel: true }, 'admin_pick'))).ok).toBe(true)
  })

  it('do not change the draft they were made from', () => {
    const draft = wheelDraft({ vetoAllowance: null })

    settingsOf(draft)

    expect(draft.vetoAllowance).toBeNull()
    expect(draft.settings).not.toHaveProperty('vetoAllowance')
  })
})

// The Format step's switch (#1055): free-for-all has one Seat per Party, and a Veto allowance the Host has not chosen follows the new Format.
describe('withFormat', () => {
  const lucky = (patch: Partial<EventDraft> = {}): EventDraft => {
    const draft = newDraft()
    return { ...draft, settings: { ...draft.settings, selectionMode: 'lucky_wheel' }, ...patch }
  }

  it('gives free-for-all one Seat per Party and keeps the number of Parties, and the server accepts it', () => {
    const draft = withFormat(newDraft(), 'ffa')

    expect(draft.settings).toMatchObject({ format: 'ffa', teamCount: 2, teamSize: 1, pointsTable: { preset: 'linear', values: [1, 0] } })
    expect(parseSettings(settingsOf(draft)).ok).toBe(true)
  })

  it('gives Teams back the Team size it is given, or the default 3', () => {
    const ffa = withFormat(newDraft(), 'ffa')

    expect(withFormat(ffa, 'teams').settings).toMatchObject({ format: 'teams', teamSize: 3 })
    expect(withFormat(ffa, 'teams', 5).settings).toMatchObject({ format: 'teams', teamSize: 5 })
  })

  it('gives Teams no more than 24 Players, so eight Players back in Teams are 8 teams of 3', () => {
    const eight = withFormat({ ...newDraft(), settings: { ...newDraft().settings, teamCount: 8, pointsTable: { preset: 'linear', values: [7, 6, 5, 4, 3, 2, 1, 0] } } }, 'ffa')

    expect(withFormat(eight, 'teams', 6).settings).toMatchObject({ teamCount: 8, teamSize: 3 })
  })

  it('changes nothing when the Format stays', () => {
    const draft = newDraft()

    expect(withFormat(draft, 'teams')).toBe(draft)
  })

  it('starts the Glücksrad at 1 in free-for-all and at max(3, Team size) back in Teams, while the Host has chosen no number', () => {
    const ffa = withFormat(lucky(), 'ffa')
    expect(vetoAllowanceOf(ffa)).toBe(1)

    expect(vetoAllowanceOf(withFormat(ffa, 'teams', 4))).toBe(4)
  })

  it('lets a number at the old Format’s default follow the new one, as the editor holds the stored default', () => {
    expect(vetoAllowanceOf(withFormat(lucky({ vetoAllowance: 3 }), 'ffa'))).toBe(1)
    expect(vetoAllowanceOf(withFormat(withFormat(lucky(), 'ffa'), 'teams'))).toBe(3)
    const storedFfa = { ...withFormat(lucky(), 'ffa'), vetoAllowance: 1 }
    expect(vetoAllowanceOf(withFormat(storedFfa, 'teams'))).toBe(3)
  })

  it('keeps a number the Host chose, under the Glücksrad and under Host pick', () => {
    expect(vetoAllowanceOf(withFormat(lucky({ vetoAllowance: 5 }), 'ffa'))).toBe(5)
    expect(vetoAllowanceOf(withFormat(withVetoAllowance(newDraft(), 2), 'ffa'))).toBe(2)
  })

  it('gives Host pick 0 in free-for-all as in Teams', () => {
    expect(vetoAllowanceOf(withFormat(newDraft(), 'ffa'))).toBe(0)
  })
})

// The games that stand for the wheel (#726): an Archived game is listed in the pool but is not on the wheel, so it is not counted.
describe('wheelPoolSize', () => {
  const pooled = (...archived: boolean[]) => ({ pool: archived.map((flag, index) => ({ ...game(`g${index}`, `Spiel ${index}`), archived: flag })) })

  it('counts the games that are not Archived', () => {
    expect(wheelPoolSize(pooled())).toBe(0)
    expect(wheelPoolSize(pooled(false, false))).toBe(2)
    expect(wheelPoolSize(pooled(true, false))).toBe(1)
    expect(wheelPoolSize(pooled(true, true))).toBe(0)
    expect(wheelPoolSize(pooled(true, false, false))).toBe(2)
  })
})

// The settings editor (#147): a draft made from an Event that exists, and the body of its PATCH.
describe('the editor draft', () => {
  const kart = game('a', 'Mario Kart')
  const pong = game('b', 'Pong')

  function view(settings: EventView['settings'], pool: EventView['pool'] = []): EventView {
    return { settings, pool } as EventView
  }

  it('starts from the Event’s settings and pool', () => {
    const settings = { ...defaultSettings(), teamSize: 4, gameCount: 7, vetoAllowance: 2 }

    const draft = draftFromEvent(view(settings, [kart, pong]))

    expect(settingsOf(draft)).toEqual(settings)
    expect(draft.pool).toEqual([kart, pong])
  })

  it('starts from the defaults for an Event that is not set up, without a chosen Veto allowance', () => {
    const draft = draftFromEvent(view(null))

    expect(settingsOf(draft)).toEqual(sentDefaults)
    expect(draft.vetoAllowance).toBeNull()
  })

  it('counts a stored Veto allowance as the Host’s choice: a Team size change leaves it alone', () => {
    const stored = { ...defaultSettings(), selectionMode: 'lucky_wheel' as const, hiddenWheel: true, vetoAllowance: 2, poolPreview: false }

    const draft = draftFromEvent(view(stored))
    expect(draft).toMatchObject({ hiddenWheel: true, vetoAllowance: 2 })

    expect(settingsOf({ ...draft, settings: { ...draft.settings, teamSize: 5 } }).vetoAllowance).toBe(2)
    expect(settingsOf(draft)).toEqual(stored)
  })

  it('does not count a Host pick Event’s missing Veto allowance as chosen: the Glücksrad then follows the Team size', () => {
    const draft = draftFromEvent(view({ ...defaultSettings(), teamSize: 2 }))
    expect(draft.vetoAllowance).toBeNull()

    const wheel = { ...draft, settings: { ...draft.settings, selectionMode: 'lucky_wheel' as const, teamSize: 5 } }

    expect(settingsOf(wheel).vetoAllowance).toBe(5)
  })

  it('gives a Host pick Event switched to the Glücksrad the wheel’s default, not the 0 of Host pick (#1049)', () => {
    const draft = draftFromEvent(view({ ...defaultSettings(), teamSize: 4, vetoAllowance: 0 }))

    const wheel = { ...draft, settings: { ...draft.settings, selectionMode: 'lucky_wheel' as const } }

    expect(settingsOf(wheel).vetoAllowance).toBe(4)
  })

  it('takes a Host pick Event’s Veto allowance as Host pick’s, and gives a Lucky Wheel Event’s Host pick 0 (#1049)', () => {
    expect(vetoAllowanceOf(draftFromEvent(view({ ...defaultSettings(), vetoAllowance: 2 })))).toBe(2)

    const lucky = draftFromEvent(view({ ...defaultSettings(), selectionMode: 'lucky_wheel', vetoAllowance: 5 }))
    expect(vetoAllowanceOf({ ...lucky, settings: { ...lucky.settings, selectionMode: 'admin_pick' } })).toBe(0)
  })

  it('takes the Event’s Veto time, and a Pick & Ban Event’s none starts the other modes at 30 (#1123)', () => {
    expect(settingsOf(draftFromEvent({ settings: { ...defaultSettings(), selectionMode: 'lucky_wheel', vetoAllowance: 2, vetoSeconds: 75 }, pool: [] })).vetoSeconds).toBe(75)
    const pickBan = draftFromEvent({ settings: { ...defaultSettings(), selectionMode: 'pick_ban', vetoAllowance: null, turnSeconds: 60, vetoSeconds: null }, pool: [] })
    expect(settingsOf({ ...pickBan, settings: { ...pickBan.settings, selectionMode: 'admin_pick' } }).vetoSeconds).toBe(30)
  })

  it('takes a Pick & Ban Event’s turn time, and starts the other modes as a new draft does (#1071)', () => {
    const event = { settings: { ...defaultSettings(), selectionMode: 'pick_ban' as const, vetoAllowance: null, turnSeconds: 120 }, pool: [] }
    const draft = draftFromEvent(event)

    expect(settingsOf(draft)).toMatchObject({ selectionMode: 'pick_ban', turnSeconds: 120, vetoAllowance: null })
    expect(vetoAllowanceOf({ ...draft, settings: { ...draft.settings, selectionMode: 'admin_pick' } })).toBe(0)
    expect(vetoAllowanceOf({ ...draft, settings: { ...draft.settings, selectionMode: 'lucky_wheel' } })).toBe(3)
  })

  describe('the Pool preview (#225)', () => {
    const lucky = (draft: EventDraft): EventDraft => ({ ...draft, settings: { ...draft.settings, selectionMode: 'lucky_wheel' } })

    it('is on in a new draft, for Host pick and for the Lucky Wheel', () => {
      expect(newDraft().poolPreview).toBe(true)
      expect(settingsOf(newDraft()).poolPreview).toBe(true)
      expect(settingsOf(lucky(newDraft())).poolPreview).toBe(true)
    })

    it('stores what the Host chose for Host pick and for a visible wheel', () => {
      const off = { ...newDraft(), poolPreview: false }

      expect(settingsOf(off).poolPreview).toBe(false)
      expect(settingsOf(lucky(off)).poolPreview).toBe(false)
    })

    it('is off under a Hidden wheel, whatever the draft keeps', () => {
      expect(settingsOf({ ...lucky(newDraft()), hiddenWheel: true, poolPreview: true }).poolPreview).toBe(false)
      expect(parseSettings(settingsOf({ ...lucky(newDraft()), hiddenWheel: true, poolPreview: true })).ok).toBe(true)
    })

    it('takes it from the Event’s settings, also when the wheel is hidden', () => {
      expect(draftFromEvent(view({ ...defaultSettings(), poolPreview: false })).poolPreview).toBe(false)
      expect(draftFromEvent(view(defaultSettings())).poolPreview).toBe(true)
      const hidden = { ...defaultSettings(), selectionMode: 'lucky_wheel' as const, hiddenWheel: true, vetoAllowance: 3, poolPreview: false }
      expect(draftFromEvent(view(hidden))).toMatchObject({ hiddenWheel: true, poolPreview: false })
    })

    it('keeps the Host’s choice while Host pick is chosen, so switching back restores it', () => {
      const draft = { ...lucky(newDraft()), poolPreview: false }

      expect(settingsOf({ ...draft, settings: { ...draft.settings, selectionMode: 'admin_pick' } }).poolPreview).toBe(false)
    })
  })

  describe('an Archived game in the pool (#726)', () => {
    const old = { ...game('c', 'Zelda'), archived: true }

    it('stays in the draft with its flag, and both bodies still send its id', () => {
      const draft = draftFromEvent(view(defaultSettings(), [kart, old]))

      expect(draft.pool).toEqual([kart, old])
      expect(draft.pool[1]!.archived).toBe(true)
      expect(settingsBody(draft).pool).toEqual(['a', 'c'])
      expect(draftBody(draft).pool).toEqual(['a', 'c'])
    })

    it('still sends its id when another game leaves the pool', () => {
      const draft = togglePoolGame(draftFromEvent(view(defaultSettings(), [kart, pong, old])), kart)

      expect(settingsBody(draft).pool).toEqual(['b', 'c'])
    })
  })

  it('has no games when the viewer learns nothing about the pools', () => {
    const draft = draftFromEvent(view(defaultSettings(), null))

    expect(draft.pool).toEqual([])
  })

  it('sends the settings and the ids of the Game pool, which the server accepts', () => {
    const draft = togglePoolGame(togglePoolGame(draftFromEvent(view(defaultSettings())), kart), pong)

    const body = settingsBody(draft)

    expect(body).toEqual({ settings: sentDefaults, pool: ['a', 'b'] })
    expect(parseSettings(body.settings).ok).toBe(true)
  })
})

describe('withPairingPlan (#693)', () => {
  const bracketOf = (patch: Partial<EventDraft['settings']> = {}) => withPairingPlan({ ...newDraft(), settings: { ...newDraft().settings, ...patch } }, 'bracket')

  it('raises two Parties to the three a bracket needs, and keeps a larger number and the Format', () => {
    expect(bracketOf().settings).toMatchObject({ format: 'teams', teamCount: 3, teamSize: 3, pairingPlan: { kind: 'bracket', thirdPlace: false } })
    expect(bracketOf({ format: 'ffa', teamCount: 7, teamSize: 1 }).settings).toMatchObject({ format: 'ffa', teamCount: 7, teamSize: 1 })
  })

  it('sends the Rounds and the wins as points, which the server accepts', () => {
    const sent = settingsOf(withThirdPlace(bracketOf({ teamCount: 5 }), true))

    expect(sent).toMatchObject({ gameCount: 5, pointsTable: { preset: 'custom', values: [1, 0, 0, 0, 0] }, pairingPlan: { kind: 'bracket', thirdPlace: true } })
    expect(parseSettings(sent)).toMatchObject({ ok: true })
  })

  it('has no match for third place with three Parties, and gives it back with the fourth', () => {
    const three = withPartyCount(withThirdPlace(bracketOf({ teamCount: 4 }), true), 3)

    expect(settingsOf(three)).toMatchObject({ gameCount: 2, pairingPlan: { thirdPlace: false } })
    expect(settingsOf(withPartyCount(three, 4))).toMatchObject({ gameCount: 4, pairingPlan: { thirdPlace: true } })
  })

  it('leaves Loser’s Pick for the Lucky Wheel and sends Loser’s Advantage off', () => {
    expect(bracketOf({ selectionMode: 'losers_pick' }).settings.selectionMode).toBe('lucky_wheel')
    expect(bracketOf({ selectionMode: 'pick_ban' }).settings.selectionMode).toBe('pick_ban')
    expect(settingsOf(bracketOf({ selectionMode: 'lucky_wheel', loserAdvantage: true })).loserAdvantage).toBe(false)
  })

  it('gives the Game count and the Points table back when the plan goes', () => {
    const back = withPairingPlan(bracketOf({ gameCount: 6 }), null)

    expect(settingsOf(back)).toMatchObject({ gameCount: 6, pointsTable: { preset: 'linear', values: [2, 1, 0] }, pairingPlan: null })
  })

  it('starts the editor of a bracket with the default Game count and Points table behind the plan', () => {
    const stored = settingsOf(bracketOf({ teamCount: 4 }))
    const draft = draftFromEvent({ settings: stored, pool: [] })

    expect(settingsOf(draft)).toEqual(stored)
    expect(settingsOf(withPairingPlan(draft, null))).toMatchObject({ gameCount: 10, pointsTable: { preset: 'linear', values: [3, 2, 1, 0] } })
  })
})

// The League (#694): its points are the Host's, and nobody is spared the Selection modes that ask who trails.
describe('a League in the draft (#694)', () => {
  const leagueOf = (patch: Partial<EventDraft['settings']> = {}) => withPairingPlan({ ...newDraft(), settings: { ...newDraft().settings, ...patch } }, 'league')

  it('starts with 3, 1 and 0 points and three Parties at least', () => {
    expect(leagueOf().settings).toMatchObject({ format: 'teams', teamCount: 3, pairingPlan: { kind: 'league', points: { win: 3, level: 1, lost: 0 } } })
    expect(leagueOf({ format: 'ffa', teamCount: 8, teamSize: 1 }).settings).toMatchObject({ format: 'ffa', teamCount: 8 })
  })

  it('sends one Round per Pairing and the Host\'s points, which the server accepts', () => {
    const sent = settingsOf(withLeaguePoints(leagueOf({ teamCount: 4 }), { win: 5, level: 2, lost: 1 }))

    expect(sent).toMatchObject({ gameCount: 6, pairingPlan: { kind: 'league', points: { win: 5, level: 2, lost: 1 } } })
    expect(parseSettings(sent)).toMatchObject({ ok: true })
  })

  it('keeps Loser\'s Pick and Loser\'s Advantage', () => {
    expect(leagueOf({ selectionMode: 'losers_pick' }).settings.selectionMode).toBe('losers_pick')
    expect(settingsOf(leagueOf({ selectionMode: 'lucky_wheel', loserAdvantage: true })).loserAdvantage).toBe(true)
  })

  it('becomes a bracket and back', () => {
    const bracket = withPairingPlan(leagueOf({ teamCount: 5, selectionMode: 'losers_pick' }), 'bracket')

    expect(bracket.settings).toMatchObject({ teamCount: 5, selectionMode: 'lucky_wheel', pairingPlan: { kind: 'bracket', thirdPlace: false } })
    expect(withLeaguePoints(bracket, { win: 9, level: 1, lost: 0 })).toBe(bracket)
    expect(settingsOf(withPairingPlan(bracket, 'league'))).toMatchObject({ gameCount: 10 })
  })
})
