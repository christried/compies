import { describe, expect, it } from 'vitest'
import { tagColors } from '../../shared/tag-colors'

// Each Tag chip takes one of the eight Team colours (#427): by its key, and different from the Tags before it on the same game.

describe('tagColors', () => {
  it('gives each Tag a colour from 1 to 8, the same for the same key on every call', () => {
    const colors = tagColors(['retro', 'co-op', 'party'])

    expect(colors).toHaveLength(3)
    for (const color of colors) expect([1, 2, 3, 4, 5, 6, 7, 8]).toContain(color)
    expect(tagColors(['retro', 'co-op', 'party'])).toEqual(colors)
  })

  // A change to the hash would recolour every Tag in every library at the next deploy.
  it.each([['retro', 7], ['co-op', 1], ['koop', 2], ['horror', 5], ['indie', 7], ['rätsel', 8]])('keeps the colour of „%s“ at %i across releases', (key, color) => {
    expect(ownColor(key)).toBe(color)
  })

  it('gives a later Tag the next colour not yet used on the game when its own is taken, and the first Tag keeps its own', () => {
    const own = ownColor('retro')
    const twin = keyWhere(key => ownColor(key) === own)
    const next = own % 8 + 1

    expect(tagColors(['retro', twin])).toEqual([own, next])
    expect(tagColors([twin, 'retro'])).toEqual([own, next])
  })

  it('cycles past 8 back to 1 when looking for a free colour', () => {
    const eights = keysWhere(key => ownColor(key) === 8, 2)

    expect(tagColors(eights)).toEqual([8, 1])
  })

  it('keeps a Tag its own colour on another game where nothing clashes', () => {
    const own = ownColor('retro')
    const other = keyWhere(key => ownColor(key) !== own)

    expect(tagColors([other, 'retro'])[1]).toBe(own)
  })

  it('never repeats a colour on a game with up to 8 Tags, even when all their own colours are the same', () => {
    const same = keysWhere(key => ownColor(key) === 3, 8)

    expect(new Set(tagColors(same)).size).toBe(8)
    expect(tagColors(same)).toEqual([3, 4, 5, 6, 7, 8, 1, 2])
  })

  it('repeats colours only once all 8 are in use', () => {
    const keys = keysWhere(() => true, 12)
    const colors = tagColors(keys)

    expect(new Set(colors.slice(0, 8)).size).toBe(8)
    expect(new Set(colors.slice(8)).size).toBe(4)
  })
})

/** A key's colour alone: its colour on a game with no other Tag. */
function ownColor(key: string): number {
  return tagColors([key])[0]!
}

/** The first `count` keys `tag-0`, `tag-1`, … that `wanted` accepts. */
function keysWhere(wanted: (key: string) => boolean, count: number): string[] {
  const keys: string[] = []
  for (let index = 0; keys.length < count; index++) {
    if (index > 10_000) throw new Error('no such keys')
    const key = `tag-${index}`
    if (wanted(key)) keys.push(key)
  }
  return keys
}

function keyWhere(wanted: (key: string) => boolean): string {
  return keysWhere(key => key !== 'retro' && wanted(key), 1)[0]!
}
