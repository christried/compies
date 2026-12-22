import { describe, expect, expectTypeOf, it } from 'vitest'
import { ACTIVITY_NAMES, ACTIVITY_TYPES, INSTANT_ACTIVITY_TYPES, TEAM_NAMING_TYPES, activityGames, activityPeople, activityTeams, isoInstant, type ActivityParams, type ActivityType, type CheckedParams, type IsoInstant, type ParamsSafe } from '../../shared/activity'
import type { Place } from '../../shared/board'
import { recordActivity } from '../../server/utils/activity'
import type { Db } from '../../server/utils/db'

// Whom an Activity entry names, which games it names, and what its params may hold (#226, #228, review 1.4 A6). Most of this is
// checked by the compiler (`pnpm typecheck` reads this file): a line with `@ts-expect-error` fails the check when the error goes away.

// A table of params types as `ActivityParams` is declared; a type that breaks the rule is a compile error here.
export type NamesAGame = CheckedParams<
  // @ts-expect-error a game's name has no key to sit under: a wide string only fits a key that ends in `Id`
  { game_drawn: { gameName: string } }
>

// What each Activity type names before 0.8 (#273 makes one table of ACTIVITY_PEOPLE and ACTIVITY_GAMES): the people by their
// User id, the games by their game id. The sample params are the ones an entry of the type holds.
const NAMED: Record<ActivityType, { params: unknown, people: string[], games: string[], teams: number[] }> = {
  member_joined: { params: {}, people: [], games: [], teams: [] },
  member_moved: { params: { userId: 'u1', from: { zone: 'stands' }, to: { zone: 'team', team: 2 } }, people: ['u1'], games: [], teams: [2] },
  date_set: { params: { sessionId: 's', number: 1, startsAt: '2090-11-01T19:30:00.000Z' }, people: [], games: [], teams: [] },
  date_rescheduled: { params: { sessionId: 's', number: 1, from: '2090-11-01T19:30:00.000Z', to: '2090-11-02T19:30:00.000Z' }, people: [], games: [], teams: [] },
  date_reopened: { params: { sessionId: 's', number: 1, previousStartsAt: '2090-11-01T19:30:00.000Z' }, people: [], games: [], teams: [] },
  session_added: { params: { sessionId: 's', startsAt: null }, people: [], games: [], teams: [] },
  session_removed: { params: { sessionId: 's', number: 1, startsAt: null }, people: [], games: [], teams: [] },
  session_started: { params: { sessionId: 's', number: 1 }, people: [], games: [], teams: [] },
  session_ended: { params: { sessionId: 's', number: 1 }, people: [], games: [], teams: [] },
  team_name_reset: { params: { team: 1 }, people: [], games: [], teams: [1] },
  game_count_changed: { params: { from: 3, to: 4 }, people: [], games: [], teams: [] },
  team_size_changed: { params: { from: 2, to: 3 }, people: [], games: [], teams: [] },
  game_drawn: { params: { roundId: 'r', drawId: 'd', gameId: 'g1' }, people: [], games: ['g1'], teams: [] },
  vetoes_revealed: { params: { roundId: 'r', drawId: 'd', gameId: 'g1', vetoes: [{ team: 1 }, { team: 2 }] }, people: [], games: ['g1'], teams: [1, 2] },
  game_set: { params: { roundId: 'r', gameId: 'g1' }, people: [], games: ['g1'], teams: [] },
  game_put_back: { params: { roundId: 'r', gameId: 'g1' }, people: [], games: ['g1'], teams: [] },
  bonus_veto_granted: { params: { team: 2 }, people: [], games: [], teams: [2] },
  coin_tossed: { params: { side: 'heads' }, people: [], games: [], teams: [] },
  // 0.8 (#273): a Result names its game and no User; its winners are team positions.
  result_entered: { params: { roundId: 'r', number: 3, gameId: 'g1', first: [1, 2] }, people: [], games: ['g1'], teams: [1, 2] },
  result_corrected: { params: { roundId: 'r', number: 3, gameId: 'g1' }, people: [], games: ['g1'], teams: [] },
  event_finished: { params: { winners: [2] }, people: [], games: [], teams: [2] },
  // 0.22 (#697): the removal names the removed User and no team (an entry that names none stores no Team name, ADR 0016).
  member_removed: { params: { userId: 'u1' }, people: ['u1'], games: [], teams: [] },
  // 0.28 (#1051): changed Vetoes name their Party only when exactly one Party's number changed.
  vetoes_changed: { params: { handicap: true, parties: [{ team: 3, vetoes: 4 }] }, people: [], games: [], teams: [3] },
  // 0.30 (#666, #665): a ban, a pass and a pick name their Party and never the Player who pressed; the wheel's turn names nobody.
  ban_turn: { params: { team: 3 }, people: [], games: [], teams: [3] },
  game_banned: { params: { team: 3, gameId: 'g1' }, people: [], games: ['g1'], teams: [3] },
  ban_passed: { params: { team: 3 }, people: [], games: [], teams: [3] },
  pick_turn: { params: { team: 3, number: 4 }, people: [], games: [], teams: [3] },
  game_picked: { params: { roundId: 'r', drawId: 'd', gameId: 'g1', team: 3 }, people: [], games: ['g1'], teams: [3] },
  wheel_decides: { params: { number: 4 }, people: [], games: [], teams: [] },
  turn_game_banned: { params: { turnId: 't', gameId: 'g1', team: 3 }, people: [], games: ['g1'], teams: [3] },
  turn_game_picked: { params: { turnId: 't', gameId: 'g1', team: 3, taken: false }, people: [], games: ['g1'], teams: [3] },
  pick_taken_out: { params: { gameId: 'g1' }, people: [], games: ['g1'], teams: [] },
  // The Pairing plan's three (#693).
  pairings_drawn: { params: {}, people: [], games: [], teams: [] },
  walkover_given: { params: { pairing: 2, team: 3, teamNames: {} }, people: [], games: [], teams: [3] },
  walkover_revoked: { params: { pairing: 2 }, people: [], games: [], teams: [] },
  turn_dropped: { params: { turnId: 'turn-1', kind: 'pick', pairing: 2 }, people: [], games: [], teams: [] },
}

describe('ACTIVITY_NAMES', () => {
  it('has an entry only for the types that name someone, a game or a team', () => {
    const named = ACTIVITY_TYPES.filter(type => NAMED[type].people.length > 0 || NAMED[type].games.length > 0 || NAMED[type].teams.length > 0)

    expect(Object.keys(ACTIVITY_NAMES).sort()).toEqual([...named].sort())
  })

  it('gives every Activity type the people, the games and the teams it names (0.8 adds result_entered, result_corrected and event_finished; 0.12 the teams, #440)', () => {
    for (const type of ACTIVITY_TYPES) {
      const expected = NAMED[type]
      expect(activityPeople(type, expected.params as ActivityParams[typeof type]), `${type} people`).toEqual(expected.people)
      expect(activityGames(type, expected.params as ActivityParams[typeof type]), `${type} games`).toEqual(expected.games)
      expect(activityTeams(type, expected.params as ActivityParams[typeof type]), `${type} teams`).toEqual(expected.teams)
    }
  })
})

describe('the teams of an entry (#440)', () => {
  it('names the team a move goes to and never the one it comes from; a move to the Stands names none', () => {
    expect(activityTeams('member_moved', { userId: 'u1', from: { zone: 'team', team: 1 }, to: { zone: 'team', team: 3 } })).toEqual([3])
    expect(activityTeams('member_moved', { userId: 'u1', from: { zone: 'team', team: 1 }, to: { zone: 'stands' } })).toEqual([])
  })

  it('names the one Party of changed Vetoes, and none when several changed or only the Handicap\'s switch did (#1051)', () => {
    expect(activityTeams('vetoes_changed', { handicap: true, parties: [{ team: 1, vetoes: 0 }, { team: 2, vetoes: 3 }] })).toEqual([])
    expect(activityTeams('vetoes_changed', { handicap: false, parties: [] })).toEqual([])
  })

  it('names no team in a correction, which holds no position, nor in the entries about a game or a date', () => {
    expect(activityTeams('result_corrected', { roundId: 'r', number: 1, gameId: 'g1' })).toEqual([])
    expect(activityTeams('game_set', { roundId: 'r', gameId: 'g1' })).toEqual([])
  })

  it('lists exactly the fifteen kinds that store a Team name, and every one of them names teams in its sample', () => {
    expect([...TEAM_NAMING_TYPES].sort()).toEqual(['ban_passed', 'ban_turn', 'bonus_veto_granted', 'event_finished', 'game_banned', 'game_picked', 'member_moved', 'pick_turn', 'result_entered', 'team_name_reset', 'turn_game_banned', 'turn_game_picked', 'vetoes_changed', 'vetoes_revealed', 'walkover_given'])
    expect(ACTIVITY_TYPES.filter(type => NAMED[type].teams.length > 0).sort()).toEqual([...TEAM_NAMING_TYPES].sort())
  })
})

describe('the people and games of an entry', () => {
  it('names the moved Member of a move, and nobody in the entries without a User in their params', () => {
    const stands: Place = { zone: 'stands' }

    expect(activityPeople('member_moved', { userId: 'u1', from: stands, to: { zone: 'team', team: 2 } })).toEqual(['u1'])
    expect(activityPeople('session_started', { sessionId: 's1', number: 1 })).toEqual([])
    expect(activityPeople('coin_tossed', { side: 'heads' })).toEqual([])
  })

  it('names no Member in a Veto reveal: a Veto belongs to its Party (#355)', () => {
    expect(activityPeople('vetoes_revealed', { roundId: 'r', drawId: 'd', gameId: 'g', vetoes: [{ team: 1 }, { team: 2 }] })).toEqual([])
  })

  it('names the game of a draw, a Veto reveal, a set and a put back, and no game in the other entries (#228)', () => {
    expect(activityGames('game_set', { roundId: 'r', gameId: 'g1' })).toEqual(['g1'])
    expect(activityGames('game_put_back', { roundId: 'r', gameId: 'g1' })).toEqual(['g1'])
    expect(activityGames('game_drawn', { roundId: 'r', drawId: 'd', gameId: 'g1' })).toEqual(['g1'])
    expect(activityGames('vetoes_revealed', { roundId: 'r', drawId: 'd', gameId: 'g1', vetoes: [] })).toEqual(['g1'])
    expect(activityGames('session_started', { sessionId: 's', number: 1 })).toEqual([])
    expect(activityGames('coin_tossed', { side: 'tails' })).toEqual([])
  })

  it('names the game of a Result and of its correction, and no one; the event_finished entry names neither (#273)', () => {
    expect(activityGames('result_entered', { roundId: 'r', number: 1, gameId: 'g1', first: [1] })).toEqual(['g1'])
    expect(activityGames('result_corrected', { roundId: 'r', number: 1, gameId: 'g1' })).toEqual(['g1'])
    expect(activityPeople('result_entered', { roundId: 'r', number: 1, gameId: 'g1', first: [1] })).toEqual([])
    expect(activityPeople('result_corrected', { roundId: 'r', number: 1, gameId: 'g1' })).toEqual([])
    expect(activityGames('event_finished', { winners: [1] })).toEqual([])
    expect(activityPeople('event_finished', { winners: [1] })).toEqual([])
  })
})

describe('the params rule', () => {
  it('lets a wide string sit under a key that ends in Id only', () => {
    expectTypeOf<ParamsSafe<{ gameId: string }>>().toEqualTypeOf<true>()
    expectTypeOf<ParamsSafe<{ userId: string, sessionId: string, roundId: string }>>().toEqualTypeOf<true>()
    expectTypeOf<ParamsSafe<{ gameName: string }>>().toEqualTypeOf<false>()
    expectTypeOf<ParamsSafe<{ name: string | null }>>().toEqualTypeOf<false>()
    expectTypeOf<ParamsSafe<{ games: string[] }>>().toEqualTypeOf<false>()
  })

  it('widens by one key: Team names (#440), keyed by position, and still refuses a game\'s name next to them', () => {
    expectTypeOf<ParamsSafe<{ teamNames: Record<string, string | null> }>>().toEqualTypeOf<true>()
    expectTypeOf<ParamsSafe<{ teamNames?: Record<string, string | null> }>>().toEqualTypeOf<true>()
    expectTypeOf<ParamsSafe<{ team: number, teamNames: Record<string, string | null> }>>().toEqualTypeOf<true>()
    expectTypeOf<ParamsSafe<{ gameNames: Record<string, string | null> }>>().toEqualTypeOf<false>()
    expectTypeOf<ParamsSafe<{ teamNames: string }>>().toEqualTypeOf<false>()
    expectTypeOf<ParamsSafe<{ teamNames: string[] }>>().toEqualTypeOf<false>()
    expectTypeOf<ParamsSafe<{ gameName: string, teamNames: Record<string, string | null> }>>().toEqualTypeOf<false>()
  })

  it('lets numbers, booleans, null, string literals, places and instants through, also inside arrays and objects', () => {
    expectTypeOf<ParamsSafe<{ number: number | null, on: boolean }>>().toEqualTypeOf<true>()
    expectTypeOf<ParamsSafe<{ side: 'heads' | 'tails' }>>().toEqualTypeOf<true>()
    expectTypeOf<ParamsSafe<{ to: Place }>>().toEqualTypeOf<true>()
    expectTypeOf<ParamsSafe<{ startsAt: IsoInstant | null }>>().toEqualTypeOf<true>()
    expectTypeOf<ParamsSafe<{ vetoes: { team: number, userId: string }[] }>>().toEqualTypeOf<true>()
  })

  it('refuses an instant that is a wide string, a Date and a function', () => {
    expectTypeOf<ParamsSafe<{ startsAt: string }>>().toEqualTypeOf<false>()
    expectTypeOf<ParamsSafe<{ at: Date }>>().toEqualTypeOf<false>()
    expectTypeOf<ParamsSafe<{ read: () => string }>>().toEqualTypeOf<false>()
  })

  it('holds for every Activity type', () => {
    expectTypeOf<ParamsSafe<ActivityParams[ActivityType]>>().toEqualTypeOf<true>()
  })

  it('writes an instant as the ISO string of a Date', () => {
    expect(isoInstant(new Date('2090-11-01T19:30:00Z'))).toBe('2090-11-01T19:30:00.000Z')
  })
})

// recordActivity ties `at` to INSTANT_ACTIVITY_TYPES (review 0.7, F16). Nothing runs: `pnpm typecheck` reads these calls, and
// a `@ts-expect-error` fails it when the error goes away.
describe('recordActivity and INSTANT_ACTIVITY_TYPES', () => {
  const noop = (): void => {}
  const at = new Date('2090-11-01T19:30:00Z')

  it('takes `at` for an instant type and the request clock for any other, and refuses each the other way round', () => {
    const calls = (tx: Db): void => {
      void recordActivity(tx, noop, 'e', { type: 'coin_tossed', actorId: null, params: { side: 'heads' }, at })
      void recordActivity(tx, noop, 'e', { type: 'team_name_reset', actorId: null, params: { team: 1, teamNames: {} }, now: at })
      // @ts-expect-error an instant type needs the `at` it may be read from
      void recordActivity(tx, noop, 'e', { type: 'coin_tossed', actorId: null, params: { side: 'heads' }, now: at })
      // @ts-expect-error a type outside INSTANT_ACTIVITY_TYPES is published at once and takes no `at`
      void recordActivity(tx, noop, 'e', { type: 'team_name_reset', actorId: null, params: { team: 1, teamNames: {} }, at })
      // @ts-expect-error a type outside INSTANT_ACTIVITY_TYPES needs the request's clock
      void recordActivity(tx, noop, 'e', { type: 'team_name_reset', actorId: null, params: { team: 1, teamNames: {} } })
    }
    expect(calls).toBeTypeOf('function')
  })

  it('requires the Team names of the six kinds that name a team, so a writer cannot forget them (#440)', () => {
    const calls = (tx: Db): void => {
      void recordActivity(tx, noop, 'e', { type: 'team_name_reset', actorId: null, params: { team: 1, teamNames: { 1: null } }, now: at })
      void recordActivity(tx, noop, 'e', { type: 'member_moved', actorId: null, params: { userId: 'u', from: { zone: 'stands' }, to: { zone: 'stands' }, teamNames: {} }, now: at })
      // @ts-expect-error a kind that names a team stores the Team name it had
      void recordActivity(tx, noop, 'e', { type: 'team_name_reset', actorId: null, params: { team: 1 }, now: at })
      // @ts-expect-error a move stores its names too, an empty map when it names no team
      void recordActivity(tx, noop, 'e', { type: 'member_moved', actorId: null, params: { userId: 'u', from: { zone: 'stands' }, to: { zone: 'stands' } }, now: at })
      // @ts-expect-error a kind that names no team stores no names
      void recordActivity(tx, noop, 'e', { type: 'game_set', actorId: null, params: { roundId: 'r', gameId: 'g', teamNames: {} }, now: at })
    }
    expect(calls).toBeTypeOf('function')
  })

  it('lists exactly the types whose entries wait for their instant', () => {
    expect([...INSTANT_ACTIVITY_TYPES].sort()).toEqual(['coin_tossed', 'game_drawn', 'vetoes_revealed'])
  })
})

// Free-for-all (#1057, spec #1053 story 27): an entry that names a Party keeps the Player who was on its Seat then.
describe('the Players of the Parties an entry names (partyPlayers)', () => {
  it('names the Player of every Party the entry names, once, beside the people of its params; a free Seat names nobody', () => {
    expect(activityPeople('result_entered', { roundId: 'r', number: 1, gameId: 'g1', first: [1, 2], teamNames: { 1: null, 2: null }, partyPlayers: { 1: 'u1', 2: null } })).toEqual(['u1'])
    expect(activityPeople('vetoes_revealed', { roundId: 'r', drawId: 'd', gameId: 'g', vetoes: [{ team: 1 }, { team: 3 }], partyPlayers: { 1: 'u1', 3: 'u3' } })).toEqual(['u1', 'u3'])
    expect(activityPeople('member_moved', { userId: 'u1', from: { zone: 'stands' }, to: { zone: 'team', team: 2 }, partyPlayers: { 2: 'u1' } })).toEqual(['u1'])
  })

  it('admits a User id per position under the one key partyPlayers, and no wide string under another key', () => {
    expectTypeOf<ParamsSafe<{ team: number, partyPlayers?: Record<string, string | null> }>>().toEqualTypeOf<true>()
    expectTypeOf<ParamsSafe<{ partyNames: Record<string, string | null> }>>().toEqualTypeOf<false>()
    expectTypeOf<ParamsSafe<{ partyPlayers: Record<string, { name: string }> }>>().toEqualTypeOf<false>()
  })
})
