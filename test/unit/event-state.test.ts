import { describe, expect, it } from 'vitest'
import type { games, roundPlaces } from '../../server/db/schema'
import { GAME_COUNT_MAX } from '../../shared/settings'
import type { CoinRow } from '../../server/utils/coin'
import {
  banReason,
  banTurnOf,
  bonusCountsOf,
  bonusVetoReason,
  choiceReason,
  coinReason,
  eventStateOf,
  finishReason,
  floorsOf,
  gamesLeftOf,
  lastGameReason,
  moveReason,
  pickBanOf,
  pickReason,
  pickTurnOf,
  roundBeingDrawnOf,
  setReason,
  spinReason,
  startOf,
  teamChoiceOf,
  teamNamesOf,
  trailingOf,
  turnStartReason,
  vetoReason,
  vetoesLeftOf,
  type BanRow,
  type ChoiceRow,
  type MemberRow,
  type StatePart,
  type StateRows,
  type TurnRow,
} from '../../server/utils/event-state'
import type { EventRow } from '../../server/utils/event-access'
import type { DrawRow, RoundRow } from '../../server/utils/rounds'
import type { SessionRow } from '../../server/utils/session-rows'
import type { VetoRow } from '../../server/utils/vetoes'

// The Event state's interface (#416): each rule's reason from in-memory rows, in the rule's own order, and the folds of the joined Rounds statement.
// The parts are the rows one statement each returns; a rule is typed with the parts it needs, so these states carry what each case asks for.

const NOW = new Date('2090-11-07T20:00:00.000Z')
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)

const wheelColumns = {
  format: 'teams',
  teamCount: 2,
  teamSize: 2,
  gameCount: 3,
  pointsTable: { preset: 'linear', values: [1, 0] },
  selectionMode: 'lucky_wheel',
  hiddenWheel: false,
  loserAdvantage: null,
  poolPreview: true,
  vetoAllowance: 2,
  handicap: null,
  turnSeconds: null,
  vetoSeconds: null,
  pairingPlan: null,
} satisfies Partial<EventRow>
const noSettings = { format: null, teamCount: null, teamSize: null, gameCount: null, pointsTable: null, selectionMode: null, hiddenWheel: null, loserAdvantage: null, poolPreview: null, vetoAllowance: null, handicap: null, turnSeconds: null, vetoSeconds: null, pairingPlan: null } satisfies Partial<EventRow>

function eventRow(fields: Partial<EventRow> = {}): EventRow {
  return {
    id: 'e1',
    slug: 'abend',
    inviteToken: 'token',
    hostId: 'host',
    name: 'Abend',
    phase: 'running',
    ...wheelColumns,
    seeding: null,
    walkovers: null,
    lastGameAt: null,
    wheelUncoveredAt: null,
    finishedAt: null,
    ceremonyStartsAt: null,
    ceremonyGag: null,
    ceremonyShown: false,
    deletedAt: null,
    createdAt: at(-600),
    updatedAt: at(-600),
    ...fields,
  }
}

const running = (fields: Partial<SessionRow> = {}): SessionRow => ({ id: 's1', eventId: 'e1', startsAt: at(-60), previousStartsAt: null, slotId: null, icsSequence: 0, removedAt: null, startedAt: at(-30), endedAt: null, remindedFor: null, ...fields })
const waiting = (id: string, startsAt: Date | null): SessionRow => running({ id, startsAt, startedAt: null })
const member = (id: string, zone: MemberRow['zone'], team: number | null = null, fields: Partial<MemberRow> = {}): MemberRow => ({ id, name: id, displayName: null, image: null, profileImageKey: null, deletedAt: null, zone, team, teamWord: null, teamJoinedAt: null, ...fields })
/** Two teams of two, one Member in the Stands. */
const seated = (): MemberRow[] => [member('host', 'stands'), member('a', 'team', 1), member('b', 'team', 1), member('c', 'team', 2), member('d', 'team', 2)]

const round = (id: string, fields: Partial<RoundRow> = {}): RoundRow => ({ id, eventId: 'e1', gameId: `g-${id}`, startedAt: at(-20), setAt: at(-20), putBackAt: null, number: null, resultAt: null, correctedAt: null, pairing: null, ...fields })
const drawn = (id: string, fields: Partial<RoundRow> = {}) => round(id, { gameId: null, setAt: null, ...fields })
const draw = (id: string, roundId: string, fields: Partial<DrawRow> = {}): DrawRow => ({
  id,
  roundId,
  gameId: `g-${roundId}`,
  source: 'pool',
  kind: 'set',
  committedAt: at(-20),
  spinStartAt: null,
  stopAt: at(-20),
  vetoEndsAt: null,
  clipSkippedAt: null,
  outcome: 'set',
  settledAt: at(-20),
  sliceGameIds: null,
  sliceLabels: null,
  resultIndex: null,
  resultOffset: null,
  team: null,
  vetoSeconds: null,
  ...fields,
})
type GameRow = typeof games.$inferSelect
type PlaceRow = typeof roundPlaces.$inferSelect
const game = (id: string) => ({ id, name: id }) as unknown as GameRow
const place = (roundId: string, team: number, rank: number, score: string | null = null): PlaceRow => ({ roundId, team, place: rank, score })
type JoinedRow = StateRows<'rounds'>['rounds'][number]
const joined = (row: RoundRow, fields: Partial<Omit<JoinedRow, 'round'>> = {}): JoinedRow => ({ round: row, game: row.gameId ? game(row.gameId) : null, draw: null, place: null, ...fields })

/** A Round with its draw and, when it has a Result, its Places (the joined statement repeats the Round for each draw and Place). */
function played(id: string, number: number, places: [number, number][]): JoinedRow[] {
  const row = round(id, { number, resultAt: at(-10) })
  return places.map(([team, rank]) => joined(row, { draw: draw(`d-${id}`, id), place: place(id, team, rank) }))
}

const vetoRow = (drawId: string, team: number, drawVetoEndsAt: Date | null = at(-5)): VetoRow => ({ drawId, team, userId: `u${team}`, castAt: at(-12), drawVetoEndsAt })
const toss = (landsAt: Date): CoinRow => ({ id: 't1', eventId: 'e1', sessionId: 's1', side: 'heads', tossedBy: 'host', startedAt: at(-1), landsAt })

const banRow = (team: number, forRound: number, gameId: string | null): BanRow => ({ id: `b-${team}-${forRound}`, eventId: 'e1', team, forRound, gameId, madeAt: at(-8) })

/** All ten parts, a running Event of two seated teams and a pool of three games; each case overrides what it is about. */
function state(overrides: Partial<StateRows<StatePart>> = {}, row: EventRow = eventRow()) {
  const rows: StateRows<StatePart> = { sessions: [running()], members: seated(), teams: [], rounds: [], vetoes: [], bonus: [], pool: ['g1', 'g2', 'g3'], toss: null, bans: [], turns: [], ...overrides }
  return eventStateOf(row, NOW, rows)
}
const manyRounds = (count: number): JoinedRow[] => Array.from({ length: count }, (_, index) => joined(round(`r${index}`), { draw: draw(`d${index}`, `r${index}`) }))

describe('eventStateOf', () => {
  it('folds the joined rows into each Round once, each draw once and each Place once', () => {
    const first = round('r1', { number: 1, resultAt: at(-10) })
    const second = round('r2')
    const rows = [
      // Round 1 has two draws (a respin) and two Places: the join gives four rows.
      joined(first, { draw: draw('d1', 'r1', { outcome: 'vetoed' }), place: place('r1', 1, 1, '9') }),
      joined(first, { draw: draw('d1', 'r1', { outcome: 'vetoed' }), place: place('r1', 2, 2) }),
      joined(first, { draw: draw('d2', 'r1'), place: place('r1', 1, 1, '9') }),
      joined(first, { draw: draw('d2', 'r1'), place: place('r1', 2, 2) }),
      joined(second, { draw: draw('d3', 'r2') }),
    ]

    const folded = state({ rounds: rows })

    expect(folded.rounds.map(entry => entry.round.id)).toEqual(['r1', 'r2'])
    expect(folded.draws.map(entry => entry.id)).toEqual(['d1', 'd2', 'd3'])
    expect(folded.results).toHaveLength(1)
    expect(folded.results[0]!.places).toEqual([{ team: 1, place: 1, score: '9' }, { team: 2, place: 2, score: null }])
  })

  it('has no draw and no Result for a Round without either', () => {
    const folded = state({ rounds: [joined(drawn('r1'))] })

    expect(folded.rounds).toHaveLength(1)
    expect(folded.draws).toEqual([])
    expect(folded.results).toEqual([])
  })

  it('lists the Results by Round number, whatever the start order, with their Places by place then team', () => {
    const folded = state({ rounds: [...played('r1', 2, [[2, 1], [1, 1]]), ...played('r2', 1, [[2, 2], [1, 1]])] })

    expect(folded.results.map(entry => entry.round.number)).toEqual([1, 2])
    expect(folded.results[1]!.places.map(entry => entry.team)).toEqual([1, 2])
  })

  it('composes the Standings once, from the Rounds with a Result, and has none without settings', () => {
    const folded = state({ rounds: played('r1', 1, [[1, 1], [2, 2]]) })
    const unset = state({ rounds: played('r1', 1, [[1, 1], [2, 2]]) }, eventRow(noSettings))

    expect(folded.standing!.standings.find(row => row.team === 1)).toMatchObject({ points: 1, rank: 1 })
    expect(folded.standing!.end).toMatchObject({ played: 1, gameCount: 3, complete: false })
    expect(unset.standing).toBeNull()
    expect(unset.settings).toBeNull()
  })

  it('carries only the parts it was given', () => {
    const bare = eventStateOf(eventRow(), NOW, { sessions: [running()] })

    expect(Object.keys(bare).sort()).toEqual(['eventRow', 'now', 'sessions', 'settings'])
  })
})

describe('setReason', () => {
  it('asks the Host first', () => {
    expect(setReason(state({ sessions: [] }), false)).toBe('not_host')
  })

  it('needs a Running Session, then settings', () => {
    expect(setReason(state({ sessions: [] }), true)).toBe('no_running_session')
    expect(setReason(state({ sessions: [waiting('s2', at(60))] }), true)).toBe('no_running_session')
    expect(setReason(state({}, eventRow(noSettings)), true)).toBe('not_set_up')
  })

  it('wants every team to have a Player and the teams to be equally big', () => {
    expect(setReason(state({ members: [member('host', 'stands'), member('a', 'stands')] }), true)).toBe('teams_empty')
    expect(setReason(state({ members: [member('a', 'team', 1), member('b', 'team', 1), member('c', 'team', 2)] }), true)).toBe('teams_uneven')
  })

  it('refuses at the Game count, with 0, 1 and 2 Rounds started', () => {
    const settings = eventRow({ gameCount: 2 })

    expect(setReason(state({ rounds: [] }, settings), true)).toBeNull()
    expect(setReason(state({ rounds: manyRounds(1) }, settings), true)).toBeNull()
    expect(setReason(state({ rounds: manyRounds(2) }, settings), true)).toBe('game_count_reached')
  })

  it('does not count a put-back Round', () => {
    const putBack = joined(round('r0', { putBackAt: at(-5) }), { draw: draw('d0', 'r0') })

    expect(setReason(state({ rounds: [putBack, ...manyRounds(1)] }, eventRow({ gameCount: 2 })), true)).toBeNull()
  })

  it('lets a Round that waits for a respin take the draw, past the Game count', () => {
    const waitingRound = joined(drawn('r9'), { draw: draw('d9', 'r9', { outcome: 'vetoed' }) })

    expect(setReason(state({ rounds: [...manyRounds(2), waitingRound] }, eventRow({ gameCount: 3 })), true)).toBeNull()
  })

  it('refuses while a Round is being drawn: one open draw, also after a vetoed one', () => {
    const open = joined(drawn('r9'), { draw: draw('d9', 'r9', { outcome: null, settledAt: null }) })
    const respun = [joined(drawn('r8'), { draw: draw('d8', 'r8', { outcome: 'vetoed' }) }), joined(drawn('r8'), { draw: draw('d9', 'r8', { outcome: null, settledAt: null }) })]

    expect(setReason(state({ rounds: [open] }), true)).toBe('round_being_drawn')
    expect(setReason(state({ rounds: respun }), true)).toBe('round_being_drawn')
  })
})

describe('spinReason', () => {
  it('gives the reasons of setting first', () => {
    expect(spinReason(state({ sessions: [] }), false)).toBe('not_host')
    expect(spinReason(state({ sessions: [] }), true)).toBe('no_running_session')
    expect(spinReason(state({ rounds: [joined(drawn('r9'), { draw: draw('d9', 'r9', { outcome: null, settledAt: null }) })] }), true)).toBe('round_being_drawn')
  })

  it('refuses a Selection mode without a wheel, then an empty pool', () => {
    expect(spinReason(state({}, eventRow({ selectionMode: 'admin_pick', vetoAllowance: null })), true)).toBe('no_wheel')
    expect(spinReason(state({ pool: [] }), true)).toBe('pool_empty')
    expect(spinReason(state({ pool: ['g-r0'], rounds: manyRounds(1) }), true)).toBe('pool_empty')
    expect(spinReason(state(), true)).toBeNull()
  })
})

describe('trailingOf, banTurnOf and banReason (#666)', () => {
  const advantage = eventRow({ loserAdvantage: true })
  /** One Round played: team 1 won it, team 2 trails. */
  const afterOne = played('r1', 1, [[1, 1], [2, 2]])

  it('names nobody before the first Result, while all are level and without settings', () => {
    expect(trailingOf(state())).toEqual([])
    expect(trailingOf(state({ rounds: played('r1', 1, [[1, 1], [2, 1]]) }))).toEqual([])
    expect(trailingOf(state({ rounds: afterOne }, eventRow(noSettings)))).toEqual([])
  })

  it('names the Party on the last rank once a Result is in', () => {
    expect(trailingOf(state({ rounds: afterOne }))).toEqual([2])
  })

  it('opens the turn for the Trailing Party, for the Round drawn next', () => {
    expect(banTurnOf(state({ rounds: afterOne }, advantage))).toEqual({ forRound: 2, closed: null, parties: [{ team: 2, state: 'open', gameId: null }], banned: [] })
    expect(banReason(state({ rounds: afterOne }, advantage), 'c')).toBeNull()
    expect(banReason(state({ rounds: afterOne }, advantage), 'a')).toBe('not_trailing')
    expect(banReason(state({ rounds: afterOne }, advantage), 'host')).toBe('not_a_player')
  })

  it('reads the option from the Event row: a null column is off', () => {
    expect(banTurnOf(state({ rounds: afterOne })).closed).toBe('no_loser_advantage')
    expect(banReason(state({ rounds: afterOne }), 'c')).toBe('no_loser_advantage')
  })

  it('closes the turn with whatever stops the spin, and while a Round waits for a respin', () => {
    expect(banReason(state({ rounds: afterOne, sessions: [] }, advantage), 'c')).toBe('no_running_session')
    expect(banReason(state({ rounds: afterOne, pool: [] }, advantage), 'c')).toBe('pool_empty')
    const spinning = [...afterOne, joined(drawn('r2'), { draw: draw('d2', 'r2', { outcome: null, settledAt: null }) })]
    expect(banReason(state({ rounds: spinning }, advantage), 'c')).toBe('round_being_drawn')
    const waiting = [...afterOne, joined(drawn('r2'), { draw: draw('d2', 'r2', { outcome: 'vetoed' }) })]
    expect(banReason(state({ rounds: waiting }, advantage), 'c')).toBe('respin_waiting')
  })

  it('counts the Party\'s ban or pass for the coming Round, and none for an earlier one', () => {
    expect(banTurnOf(state({ rounds: afterOne, bans: [banRow(2, 2, 'g2')] }, advantage)).parties).toEqual([{ team: 2, state: 'banned', gameId: 'g2' }])
    expect(banReason(state({ rounds: afterOne, bans: [banRow(2, 2, null)] }, advantage), 'd')).toBe('ban_already_made')
    // The second Round's game awaits its Result: no turn is open (decision 25). With the Result the turn is the third Round's, and the old ban does not count.
    const awaited = [...afterOne, joined(round('r2'), { draw: draw('d2', 'r2') })]
    expect(banReason(state({ rounds: awaited, bans: [banRow(2, 2, 'g3')] }, advantage), 'd')).toBe('result_awaited')
    const second = [...afterOne, ...played('r2', 2, [[1, 1], [2, 2]])]
    expect(banReason(state({ rounds: second, bans: [banRow(2, 2, 'g3')] }, advantage), 'd')).toBeNull()
  })
})

describe('pickTurnOf, pickReason and the spin under Loser\'s Pick (#665)', () => {
  const picking = eventRow({ selectionMode: 'losers_pick' })
  /** One Round played: team 1 won it, team 2 trails alone. */
  const afterOne = played('r1', 1, [[1, 1], [2, 2]])

  it('gives the turn to the one Trailing Party, and refuses the Host\'s spin while it is open', () => {
    const open = state({ rounds: afterOne }, picking)

    expect(pickTurnOf(open)).toEqual({ forRound: 2, closed: null, trailing: [2], picker: 2 })
    expect(pickReason(open, 'c')).toBeNull()
    expect(pickReason(open, 'a')).toBe('not_picking')
    expect(pickReason(open, 'host')).toBe('not_a_player')
    expect(spinReason(open, true)).toBe('party_picks')
    expect(spinReason(open, false)).toBe('not_host')
    // The Host's direct set is open at any time.
    expect(setReason(open, true)).toBeNull()
  })

  it('leaves the game to the wheel before the first Result and while the Parties are level', () => {
    expect(pickTurnOf(state({}, picking))).toEqual({ forRound: 1, closed: null, trailing: [], picker: null })
    expect(pickReason(state({}, picking), 'c')).toBe('wheel_decides')
    expect(spinReason(state({}, picking), true)).toBeNull()
    const level = state({ rounds: played('r1', 1, [[1, 1], [2, 1]]) }, picking)
    expect(pickReason(level, 'c')).toBe('wheel_decides')
    expect(spinReason(level, true)).toBeNull()
  })

  it('has no pick turn in another Selection mode, whoever trails', () => {
    expect(pickTurnOf(state({ rounds: afterOne })).closed).toBe('no_losers_pick')
    expect(pickReason(state({ rounds: afterOne }), 'c')).toBe('no_losers_pick')
    expect(spinReason(state({ rounds: afterOne }), true)).toBeNull()
  })

  it('closes the turn while a drawn game awaits its Result, and lets the Host spin then', () => {
    const awaited = state({ rounds: [...afterOne, joined(round('r2'), { draw: draw('d2', 'r2') })] }, picking)

    expect(pickReason(awaited, 'c')).toBe('result_awaited')
    expect(spinReason(awaited, true)).toBeNull()
  })
})

describe('pickBanOf, turnStartReason, choiceReason and the set under Pick & Ban (#1068)', () => {
  const pickBan = eventRow({ selectionMode: 'pick_ban', turnSeconds: 60, vetoAllowance: null })
  const turnRow = (id: string, fields: Partial<TurnRow> = {}): TurnRow => ({ id, eventId: 'e1', sessionId: 's1', kind: 'pick', startedAt: at(-9), endsAt: at(-8), parties: [1, 2], outcome: 'revealed', settledAt: at(-8), places: null, drawn: null, pairing: null, ...fields })
  const choiceRow = (turnId: string, team: number, gameId: string, result: ChoiceRow['result'], userId: string | null = null): ChoiceRow => ({ turnId, team, gameId, userId, chosenAt: at(-9), result, leftPoolAt: null })
  const runningTurn = turnRow('t9', { startedAt: at(-1), endsAt: at(1), outcome: null, settledAt: null })
  /** The joined rows of a turn: one per choice, one for a turn without any. */
  const rows = (turn: TurnRow, ...choices: ChoiceRow[]) => (choices.length === 0 ? [{ turn, choice: null }] : choices.map(choice => ({ turn, choice })))

  it('counts the open games, the waiting picks and the places from the revealed turns alone', () => {
    const turns = [...rows(turnRow('t1'), choiceRow('t1', 1, 'g1', 'picked'), choiceRow('t1', 2, 'g1', 'picked')), ...rows(runningTurn, choiceRow('t9', 1, 'g2', null, 'a'))]

    expect(pickBanOf(state({ turns }, pickBan))).toMatchObject({ running: { id: 't9' }, chosen: [1], waiting: [{ gameId: 'g1', by: [1, 2] }], open: ['g2', 'g3'], places: 2, started: 0, seated: [1, 2], tieGame: false })
  })

  it('lets the Host start a turn, and refuses it by the rule\'s reasons', () => {
    expect(turnStartReason(state({ turns: [] }, pickBan), true, 'pick')).toBeNull()
    expect(turnStartReason(state({ turns: [] }, pickBan), true, 'ban')).toBeNull()
    expect(turnStartReason(state({ turns: [] }, pickBan), false, 'pick')).toBe('not_host')
    expect(turnStartReason(state({ turns: [] }), true, 'pick')).toBe('no_pick_ban')
    expect(turnStartReason(state({ turns: rows(runningTurn) }, pickBan), true, 'pick')).toBe('turn_running')
    expect(turnStartReason(state({ turns: [], pool: ['g1', 'g2'] }, pickBan), true, 'ban')).toBe('too_few_open_games')
    expect(turnStartReason(state({ turns: [], pool: [] }, pickBan), true, 'pick')).toBe('no_open_game')
    expect(turnStartReason(state({ turns: [], rounds: manyRounds(3) }, pickBan), true, 'pick')).toBe('places_full')
  })

  it('refuses a turn while the game that decides a Tie is still to be played', () => {
    const tie = eventRow({ selectionMode: 'pick_ban', turnSeconds: 60, vetoAllowance: null, gameCount: 4, lastGameAt: at(-5) })

    expect(turnStartReason(state({ turns: [], rounds: played('r1', 1, [[1, 1], [2, 2]]) }, tie), true, 'pick')).toBe('tie_game_pending')
    expect(pickBanOf(state({ turns: [], rounds: [joined(round('r2', { number: 1, startedAt: at(-4), setAt: at(-4), resultAt: at(-2) }), { draw: draw('d2', 'r2') })] }, tie)).tieGame).toBe(false)
  })

  it('takes a Player\'s choice for their Party once, in the turn that runs', () => {
    const turns = rows(runningTurn, choiceRow('t9', 2, 'g2', null, 'c'))

    expect(choiceReason(state({ turns }, pickBan), 'a', 't9', 'g1')).toBeNull()
    expect(choiceReason(state({ turns }, pickBan), 'host', 't9', 'g1')).toBe('not_a_player')
    expect(choiceReason(state({ turns }, pickBan), 'a', 't1', 'g1')).toBe('turn_over')
    expect(choiceReason(state({ turns }, pickBan), 'd', 't9', 'g1')).toBe('choice_already_made')
    expect(choiceReason(state({ turns }, pickBan), 'a', 't9', 'gone')).toBe('game_not_open')
  })

  it('refuses the Host\'s set while a turn runs, and wants the turns of a Pick & Ban Event', () => {
    expect(setReason(state({ turns: rows(runningTurn) }, pickBan), true)).toBe('turn_running')
    expect(setReason(state({ turns: rows(turnRow('t1')) }, pickBan), true)).toBeNull()
    const { turns: _turns, choices: _choices, ...without } = state({ turns: [] }, pickBan)
    expect(() => setReason(without, true)).toThrow(/lacks the turns/)
  })
})

describe('gamesLeftOf', () => {
  it('is the pool minus every game taken, in the pool order', () => {
    expect(gamesLeftOf(state({ pool: ['g-r0', 'g2', 'g3'], rounds: manyRounds(1) }))).toEqual(['g2', 'g3'])
  })

  it('gives a game back when its Round is put back', () => {
    const putBack = joined(round('r0', { putBackAt: at(-5) }), { draw: draw('d0', 'r0') })

    expect(gamesLeftOf(state({ pool: ['g-r0', 'g2'], rounds: [putBack] }))).toEqual(['g-r0', 'g2'])
  })
})

describe('vetoesLeftOf and vetoReason', () => {
  const windowDraw = draw('dw', 'rw', { stopAt: at(-1), vetoEndsAt: at(10), outcome: null, settledAt: null })
  const withWindow = (extra: Partial<StateRows<StatePart>> = {}) => state({ rounds: [joined(drawn('rw'), { draw: windowDraw })], ...extra })

  it('counts the allowance and the Bonus Vetoes against every cast, a sealed one too', () => {
    const left = vetoesLeftOf(state({ bonus: [1, 1], vetoes: [vetoRow('dw', 1, at(10)), vetoRow('dx', 2, at(-5)), vetoRow('dy', 2, at(-5))] }))

    expect(left).toEqual([3, 0])
  })

  it('counts each Party from its own number under a Handicap (#817)', () => {
    const handicap = eventRow({ handicap: [0, 4] })

    expect(vetoesLeftOf(state({ bonus: [1], vetoes: [vetoRow('dx', 2, at(-5))] }, handicap))).toEqual([1, 3])
    const window = state({ rounds: [joined(drawn('rw'), { draw: windowDraw })] }, handicap)
    expect(vetoReason(window, 'a', windowDraw)).toBe('no_vetoes_left')
    expect(vetoReason(window, 'c', windowDraw)).toBeNull()
  })

  it('has no Parties for an Event that is not set up', () => {
    expect(vetoesLeftOf(state({}, eventRow(noSettings)))).toEqual([])
  })

  it('counts none under Pick & Ban, not even a Bonus Veto granted before the mode changed to it (#664)', () => {
    const pickBan = eventRow({ selectionMode: 'pick_ban', vetoAllowance: null })

    expect(vetoesLeftOf(state({ bonus: [1, 2, 2] }, pickBan))).toEqual([0, 0])
    expect(vetoReason(state({ bonus: [1, 2], rounds: [joined(drawn('rw'), { draw: windowDraw })] }, pickBan), 'a', windowDraw)).toBe('no_vetoes_left')
  })

  it('refuses a Host outside the teams and a Member on the Stands: not_a_player', () => {
    expect(vetoReason(withWindow(), 'host', windowDraw)).toBe('not_a_player')
    expect(vetoReason(withWindow({ members: [member('x', 'stands')] }), 'x', windowDraw)).toBe('not_a_player')
    expect(vetoReason(withWindow(), 'stranger', windowDraw)).toBe('not_a_player')
  })

  it('refuses the picking Party on its own pick: the draw\'s team is that Party (#665)', () => {
    const picked = { ...windowDraw, kind: 'pick' as const, team: 2 }

    expect(vetoReason(withWindow(), 'c', picked)).toBe('own_pick')
    expect(vetoReason(withWindow(), 'd', picked)).toBe('own_pick')
    expect(vetoReason(withWindow(), 'a', picked)).toBeNull()
  })

  it('asks for a Running Session, then a draw with a window', () => {
    expect(vetoReason(withWindow({ sessions: [] }), 'a', windowDraw)).toBe('no_running_session')
    expect(vetoReason(withWindow(), 'a', null)).toBe('no_veto_window')
    expect(vetoReason(withWindow(), 'a', draw('dn', 'rw'))).toBe('no_veto_window')
  })

  it('refuses a window that has closed or a draw that settled', () => {
    const ended = draw('dw', 'rw', { stopAt: at(-10), vetoEndsAt: at(-5), outcome: null, settledAt: null })
    const settled = draw('dw', 'rw', { stopAt: at(-1), vetoEndsAt: at(10), outcome: 'set' })

    expect(vetoReason(withWindow(), 'a', ended)).toBe('veto_window_closed')
    expect(vetoReason(withWindow(), 'a', settled)).toBe('veto_window_closed')
  })

  it('refuses a second cast of the Party on the draw, and a Party with no Veto left', () => {
    expect(vetoReason(withWindow({ vetoes: [vetoRow('dw', 1, windowDraw.vetoEndsAt)] }), 'b', windowDraw)).toBe('veto_already_cast')
    expect(vetoReason(withWindow({ vetoes: [vetoRow('dx', 1), vetoRow('dy', 1)] }), 'a', windowDraw)).toBe('no_vetoes_left')
  })

  it('lets a Party with a Bonus Veto cast after its allowance is spent', () => {
    expect(vetoReason(withWindow({ bonus: [1], vetoes: [vetoRow('dx', 1), vetoRow('dy', 1)] }), 'a', windowDraw)).toBeNull()
    expect(vetoReason(withWindow(), 'c', windowDraw)).toBeNull()
  })
})

describe('bonusVetoReason and bonusCountsOf', () => {
  it('asks the Host, a set-up Event, and a Phase before the finish: Host pick too (#816)', () => {
    expect(bonusVetoReason(state({ bonus: [] }), false, null)).toBe('not_host')
    expect(bonusVetoReason(state({ bonus: [] }, eventRow(noSettings)), true, null)).toBe('not_set_up')
    expect(bonusVetoReason(state({ bonus: [] }, eventRow({ selectionMode: 'admin_pick', vetoAllowance: null })), true, null)).toBeNull()
    expect(bonusVetoReason(state({ bonus: [] }, eventRow({ phase: 'finished' })), true, null)).toBe('wrong_phase')
    expect(bonusVetoReason(state({ bonus: [] }), true, null)).toBeNull()
  })

  it('checks the team and the limit of 9 per Party', () => {
    const full = state({ bonus: Array.from({ length: 9 }, () => 2) })

    expect(bonusVetoReason(full, true, 3)).toBe('invalid_value')
    expect(bonusVetoReason(full, true, 0)).toBe('invalid_value')
    expect(bonusVetoReason(full, true, 2)).toBe('bonus_veto_limit')
    expect(bonusVetoReason(full, true, 1)).toBeNull()
    expect(bonusCountsOf(full)).toEqual([0, 9])
  })
})

describe('finishReason and lastGameReason', () => {
  const finished = (count: number) => [...Array.from({ length: count }, (_, index) => played(`r${index}`, index + 1, [[1, 1], [2, 2]])).flat()]
  const tied = [...played('r1', 1, [[1, 1], [2, 2]]), ...played('r2', 2, [[1, 2], [2, 1]]), ...played('r3', 3, [[1, 1], [2, 1]])]

  it('asks the Host, then the Phase running', () => {
    expect(finishReason(state({ rounds: finished(3) }), false, { outcome: 'winner', winners: [1] })).toBe('not_host')
    expect(finishReason(state({ rounds: finished(3) }, eventRow({ phase: 'finished' })), true, { outcome: 'winner', winners: [1] })).toBe('wrong_phase')
    expect(lastGameReason(state({ rounds: finished(3) }), false)).toBe('not_host')
    expect(lastGameReason(state({ rounds: finished(3) }, eventRow({ phase: 'finished' })), true)).toBe('wrong_phase')
  })

  it('answers wrong_phase for an Event that is not set up, after the Host', () => {
    const unset = state({ rounds: [] }, eventRow(noSettings))

    expect(finishReason(unset, true, { outcome: 'winner', winners: [] })).toBe('wrong_phase')
    expect(finishReason(unset, false, { outcome: 'winner', winners: [] })).toBe('not_host')
    expect(lastGameReason(unset, true)).toBe('wrong_phase')
  })

  it('wants every Round up to the Game count to have its Result, with 0, 1 and 2 of 3 in', () => {
    for (const count of [0, 1, 2]) {
      expect(lastGameReason(state({ rounds: finished(count) }), true)).toBe('results_missing')
    }
    // Two of three won by Party 1 (Points table 1, 0) are a gap of 2 with one Round left: decided, so the early Finish passes (#953).
    for (const count of [0, 1]) expect(finishReason(state({ rounds: finished(count) }), true, { outcome: 'winner', winners: [1] })).toBe('results_missing')
    expect(finishReason(state({ rounds: finished(2) }), true, { outcome: 'winner', winners: [1] })).toBeNull()
  })

  // The early Finish (#953) waits for every Round that stands without a Result; a put-back Round does not count.
  it('refuses the early Finish while a Round stands without a Result, and not for a put-back one', () => {
    const waiting = joined(round('r9', { number: 3 }), { draw: draw('d9', 'r9') })
    const putBack = joined(round('r8', { putBackAt: at(-3) }), { draw: draw('d8', 'r8') })

    const beingDrawn = joined(drawn('r7'), { draw: draw('d7', 'r7') })

    expect(finishReason(state({ rounds: [...finished(2), waiting] }), true, { outcome: 'winner', winners: [1] })).toBe('round_waiting')
    expect(finishReason(state({ rounds: [...finished(2), beingDrawn] }), true, { outcome: 'winner', winners: [1] })).toBe('round_waiting')
    expect(finishReason(state({ rounds: [...finished(2), putBack] }), true, { outcome: 'winner', winners: [1] })).toBeNull()
  })

  it('finishes a sole winner on the outcome and the winners the Host saw', () => {
    const complete = state({ rounds: finished(3) })

    expect(finishReason(complete, true, { outcome: 'winner', winners: [1] })).toBeNull()
    expect(finishReason(complete, true, { outcome: 'tie', winners: [1, 2] })).toBe('standings_changed')
    expect(finishReason(complete, true, { outcome: 'winner', winners: [2] })).toBe('standings_changed')
  })

  it('finishes a Tie only with all its Parties', () => {
    const complete = state({ rounds: tied })

    expect(finishReason(complete, true, { outcome: 'tie', winners: [1, 2] })).toBeNull()
    expect(finishReason(complete, true, { outcome: 'tie', winners: [1] })).toBe('standings_changed')
    expect(finishReason(complete, true, { outcome: 'winner', winners: [1] })).toBe('standings_changed')
  })

  it('adds the last game only to a Tie, below the maximum', () => {
    expect(lastGameReason(state({ rounds: finished(3) }), true)).toBe('no_tie')
    expect(lastGameReason(state({ rounds: tied }), true)).toBeNull()
    expect(lastGameReason(state({ rounds: tied }, eventRow({ gameCount: 20 })), true)).toBe('results_missing')
  })

  it('refuses the last game at the Game count maximum with game_count_range, and still lets the Host finish the Tie', () => {
    const alternating = Array.from({ length: GAME_COUNT_MAX }, (_, index) => played(`r${index}`, index + 1, index % 2 === 0 ? [[1, 1], [2, 2]] : [[1, 2], [2, 1]])).flat()
    const maximum = state({ rounds: alternating }, eventRow({ gameCount: GAME_COUNT_MAX }))

    expect(lastGameReason(maximum, true)).toBe('game_count_range')
    expect(finishReason(maximum, true, { outcome: 'tie', winners: [1, 2] })).toBeNull()
  })
})

describe('coinReason', () => {
  it('asks the Host, a Running Session, then that no toss is in the air', () => {
    expect(coinReason(state(), false)).toBe('not_host')
    expect(coinReason(state({ sessions: [] }), true)).toBe('no_running_session')
    expect(coinReason(state({ toss: toss(at(1)) }), true)).toBe('coin_in_air')
    expect(coinReason(state({ toss: toss(at(-1)) }), true)).toBeNull()
    expect(coinReason(state({ toss: null }), true)).toBeNull()
  })
})

describe('moveReason and the seats', () => {
  it('names a Member the Event does not have', () => {
    expect(moveReason(state(), { actorId: 'host', userId: 'stranger', to: { zone: 'stands' } })).toBe('member_not_found')
  })

  it('lets a Player move only themselves, the Host anyone', () => {
    expect(moveReason(state(), { actorId: 'a', userId: 'b', to: { zone: 'stands' } })).toBe('host_only')
    expect(moveReason(state(), { actorId: 'host', userId: 'b', to: { zone: 'stands' } })).toBeNull()
  })

  it('refuses a move to the seat the Member is in, to a team that does not exist and into a full team', () => {
    expect(moveReason(state(), { actorId: 'host', userId: 'a', to: { zone: 'team', team: 1 } })).toBe('already_there')
    expect(moveReason(state(), { actorId: 'host', userId: 'a', to: { zone: 'team', team: 3 } })).toBe('no_such_team')
    expect(moveReason(state(), { actorId: 'host', userId: 'host', to: { zone: 'team', team: 1 } })).toBe('team_full')
  })

  it('locks the teams for a Player once the first Session has started, and before Team choice opens', () => {
    expect(moveReason(state(), { actorId: 'a', userId: 'a', to: { zone: 'stands' } })).toBe('teams_locked')
    const before = state({ sessions: [waiting('s2', at(60))] })
    expect(moveReason(before, { actorId: 'a', userId: 'a', to: { zone: 'stands' } })).toBeNull()
    expect(moveReason(state({ sessions: [waiting('s2', null)] }), { actorId: 'a', userId: 'a', to: { zone: 'stands' } })).toBe('team_choice_closed')
  })

  it('says whether Team choice is open and whether the first Session has started', () => {
    expect(teamChoiceOf(state({ sessions: [waiting('s2', at(60))] }))).toMatchObject({ started: false, open: true })
    expect(teamChoiceOf(state({ sessions: [running({ endedAt: at(-1) })] }))).toMatchObject({ started: true, open: false })
  })
})

describe('startOf', () => {
  it('names the next Session with its number and why it cannot start now', () => {
    const next = state({ sessions: [running({ id: 's1', endedAt: at(-1) }), waiting('s2', at(60))] })

    expect(startOf(next)).toMatchObject({ next: { id: 's2', number: 2 }, rejection: null })
    expect(startOf(state({ sessions: [running(), waiting('s2', at(60))] })).rejection).toBe('session_running')
  })

  it('refuses without settings, without a dated Session and with uneven teams', () => {
    expect(startOf(state({ sessions: [waiting('s2', at(60))] }, eventRow(noSettings))).rejection).toBe('not_set_up')
    expect(startOf(state({ sessions: [waiting('s2', null)] }))).toMatchObject({ next: null, rejection: 'no_dated_session' })
    expect(startOf(state({ sessions: [waiting('s2', at(60))], members: [member('a', 'team', 1), member('b', 'team', 1), member('c', 'team', 2)] })).rejection).toBe('teams_uneven')
  })

  describe('under a Pairing plan', () => {
    const league = { teamCount: 3, pairingPlan: { kind: 'league', points: { win: 3, level: 1, lost: 0 } }, seeding: [1, 2, 3] } satisfies Partial<EventRow>
    const bracket = { teamCount: 4, pairingPlan: { kind: 'bracket', thirdPlace: false }, seeding: [1, 2, 3, 4] } satisfies Partial<EventRow>
    /** Two Players in each of the teams, but only `short` in the ones named. */
    const teamsOf = (count: number, short: Record<number, number> = {}): MemberRow[] =>
      Array.from({ length: count }, (_, index) => index + 1).flatMap(team => Array.from({ length: short[team] ?? 2 }, (_, seat) => member(`p${team}-${seat}`, 'team', team)))
    const first = [waiting('s1', at(60))]
    const later = [running({ id: 's1', endedAt: at(-1) }), waiting('s2', at(60))]

    it('asks every Party at the first start, which draws the plan', () => {
      expect(startOf(state({ sessions: first, members: teamsOf(3, { 1: 1 }) }, eventRow({ ...league, seeding: null }))).rejection).toBe('teams_uneven')
      expect(startOf(state({ sessions: first, members: teamsOf(4, { 4: 0 }) }, eventRow({ ...bracket, seeding: null }))).rejection).toBe('teams_empty')
    })

    it('asks only the next Pairing\'s two at a later start of a League', () => {
      // 2–3 comes next: team 1 has the day off, and that it is short or empty holds nothing up.
      expect(startOf(state({ sessions: later, members: teamsOf(3, { 1: 1 }) }, eventRow(league))).rejection).toBeNull()
      expect(startOf(state({ sessions: later, members: teamsOf(3, { 1: 0 }) }, eventRow(league))).rejection).toBeNull()
      expect(startOf(state({ sessions: later, members: teamsOf(3, { 2: 1 }) }, eventRow(league))).rejection).toBe('teams_uneven')
      expect(startOf(state({ sessions: later, members: teamsOf(3, { 3: 0 }) }, eventRow(league))).rejection).toBe('teams_empty')
    })

    it('goes on to the Pairing after it once the first is decided', () => {
      // 2–3 is played, 1–3 comes next.
      const rounds = played('r1', 1, [[2, 1], [3, 2]]).map(row => ({ ...row, round: { ...row.round, pairing: 1 } }))
      expect(startOf(state({ sessions: later, rounds, members: teamsOf(3, { 2: 0 }) }, eventRow(league))).rejection).toBeNull()
      expect(startOf(state({ sessions: later, rounds, members: teamsOf(3, { 1: 1 }) }, eventRow(league))).rejection).toBe('teams_uneven')
    })

    it('asks only the next Pairing\'s two at a later start of a bracket', () => {
      // 1–4 comes next, 2–3 after it.
      expect(startOf(state({ sessions: later, members: teamsOf(4, { 2: 0 }) }, eventRow(bracket))).rejection).toBeNull()
      expect(startOf(state({ sessions: later, members: teamsOf(4, { 4: 1 }) }, eventRow(bracket))).rejection).toBe('teams_uneven')
    })

    it('asks nobody while the Pairings left wait for a Result', () => {
      // A League of three with a Walkover for 1–3 and 1–2, and the Round of 2–3 open: nothing can be set, and the Session starts for its Result.
      const open = [joined(round('r1', { pairing: 1 }), { draw: draw('d1', 'r1') })]
      const row = eventRow({ ...league, walkovers: [{ pairing: 2, winner: 3 }, { pairing: 3, winner: 2 }] })
      expect(startOf(state({ sessions: later, rounds: open, members: teamsOf(3, { 1: 0, 2: 1 }) }, row)).rejection).toBeNull()
    })
  })
})

describe('floorsOf', () => {
  it('counts the Game count floor as the Rounds started, a put-back Round not', () => {
    const putBack = joined(round('r9', { putBackAt: at(-5) }), { draw: draw('d9', 'r9') })

    expect(floorsOf(state({ rounds: [...manyRounds(2), putBack] })).roundsStarted).toBe(2)
    expect(floorsOf(state({ rounds: [putBack] })).roundsStarted).toBe(0)
    expect(floorsOf(state({ rounds: [] })).roundsStarted).toBe(0)
  })

  it('takes the Team size floor from the fullest team that remains', () => {
    const members = [member('a', 'team', 1), member('b', 'team', 1), member('c', 'team', 1), member('d', 'team', 2), member('e', 'stands')]

    expect(floorsOf(state({ members })).playersPerTeam).toEqual([3, 1])
  })

  it('counts a Veto only when its draw window has ended: a cast in a window that runs does not move the floor', () => {
    const floors = floorsOf(state({ vetoes: [vetoRow('d1', 1, at(5)), vetoRow('d2', 2, at(-5)), vetoRow('d3', 2, at(-4))] }))

    expect(floors.vetoesCast).toEqual([0, 2])
    expect(floorsOf(state({ vetoes: [vetoRow('d1', 1, at(5))] })).vetoesCast).toEqual([])
    expect(floorsOf(state({ vetoes: [vetoRow('d1', 1, null)] })).vetoesCast).toEqual([])
  })
})

describe('roundBeingDrawnOf', () => {
  it('is true while a draw is open, also when its Round was started earlier, and false otherwise', () => {
    const open = joined(drawn('r9'), { draw: draw('d9', 'r9', { outcome: null, settledAt: null }) })

    expect(roundBeingDrawnOf(state({ rounds: [open] }))).toBe(true)
    expect(roundBeingDrawnOf(state({ rounds: manyRounds(2) }))).toBe(false)
    expect(roundBeingDrawnOf(state({ rounds: [] }))).toBe(false)
  })
})

describe('teamNamesOf', () => {
  const words = [member('a', 'team', 1, { teamWord: 'Gurken', teamJoinedAt: at(-3) }), member('b', 'team', 1, { teamWord: 'Bande', teamJoinedAt: at(-2) }), member('c', 'team', 2)]
  const finished = (fields: Partial<EventRow> = {}) => eventRow({ phase: 'finished', ...fields })

  it('composes the name from the words of the team in the order they joined, null without words', () => {
    expect(teamNamesOf(state({ members: words, teams: [] }))).toEqual([
      { position: 1, name: 'Gurken Bande' },
      { position: 2, name: null },
    ])
  })

  it('composes in an Event that is not finished even when stored names exist: the previous deployment may still write them (#438)', () => {
    const rows = [{ position: 1, frozenName: 'Alt' }, { position: 2, frozenName: null }]

    for (const phase of ['running', 'date_set'] as const) {
      expect(teamNamesOf(state({ members: words, teams: rows }, eventRow({ phase })))).toEqual([
        { position: 1, name: 'Gurken Bande' },
        { position: 2, name: null },
      ])
    }
  })

  it('shows the stored name of a finished Event, null for the colour whatever the words say', () => {
    expect(teamNamesOf(state({ members: words, teams: [{ position: 1, frozenName: 'Alt' }, { position: 2, frozenName: null }] }, eventRow({ phase: 'finished' })))).toEqual([
      { position: 1, name: 'Alt' },
      { position: 2, name: null },
    ])
    expect(teamNamesOf(state({ members: words, teams: [{ position: 1, frozenName: null }] }, finished()))[0]).toEqual({ position: 1, name: null })
  })

  it('composes a finished Event without a row, and mixes a stored name with a composed one', () => {
    expect(teamNamesOf(state({ members: words, teams: [] }, finished())).map(entry => entry.name)).toEqual(['Gurken Bande', null])
    expect(teamNamesOf(state({ members: words, teams: [{ position: 2, frozenName: 'Die allerlängsten' }] }, finished())).map(entry => entry.name)).toEqual(['Gurken Bande', 'Die allerlängsten'])
  })

  it('lists as many teams as the settings say, none for an Event that is not set up', () => {
    expect(teamNamesOf(state({ members: words }, eventRow({ teamCount: 3 })))).toHaveLength(3)
    expect(teamNamesOf(state({ members: words }, eventRow(noSettings)))).toEqual([])
  })

  it('names a team by one word, two words or the longest word four times', () => {
    const longest = 'Gurkenfreund'
    const four = ['a', 'b', 'c', 'd'].map((id, index) => member(id, 'team', 1, { teamWord: longest, teamJoinedAt: at(-10 + index) }))

    expect(teamNamesOf(state({ members: [member('a', 'team', 1, { teamWord: 'Eins', teamJoinedAt: at(-3) })] }))[0]?.name).toBe('Eins')
    expect(teamNamesOf(state({ members: four }))[0]?.name).toBe(Array(4).fill(longest).join(' '))
  })
})
