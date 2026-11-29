import { describe, expect, it } from 'vitest'
import { GAME_SHARE_GAMES_MAX, gameShareBatches, parseGameShareInput } from '../../server/domain/game-share'

// The request of a Game share (#715) and of an add from one (#1044): `{ gameIds }`. A Host may share the whole library (spec #1042), so the bound is far
// above any library, and passing it is its own refusal, not the words of a malformed list.

const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)

describe('parseGameShareInput (#715, #1044)', () => {
  it('takes GAME_SHARE_GAMES_MAX games, far more than any library holds', () => {
    expect(GAME_SHARE_GAMES_MAX).toBeGreaterThanOrEqual(10_000)
    expect(parseGameShareInput({ gameIds: ids(GAME_SHARE_GAMES_MAX) })).toMatchObject({ ok: true })
  })

  it('refuses one more as too many, not as a malformed list', () => {
    expect(parseGameShareInput({ gameIds: ids(GAME_SHARE_GAMES_MAX + 1) })).toEqual({ ok: false, error: 'share_games_too_many' })
  })

  it.each([
    ['no list', {}],
    ['an empty list', { gameIds: [] }],
    ['a text that is no uuid', { gameIds: ['abc'] }],
    ['an id twice, in any case', { gameIds: ['00000000-0000-4000-8000-0000000000AA', '00000000-0000-4000-8000-0000000000aa'] }],
  ])('refuses %s as a malformed list', (_what, body) => {
    expect(parseGameShareInput(body)).toEqual({ ok: false, error: 'invalid_share_games' })
  })
})

describe('gameShareBatches (#715, #1044)', () => {
  it('cuts the rows into batches in their order, none empty', () => {
    expect(gameShareBatches([])).toEqual([])
    expect(gameShareBatches([1])).toEqual([[1]])
    const rows = Array.from({ length: 2500 }, (_, i) => i)
    const batches = gameShareBatches(rows)
    expect(batches.map(batch => batch.length)).toEqual([1000, 1000, 500])
    expect(batches.flat()).toEqual(rows)
  })
})
