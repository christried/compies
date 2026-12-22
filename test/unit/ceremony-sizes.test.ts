import { describe, expect, it } from 'vitest'
import { ceremonyLayout } from '../../app/utils/ceremony/ceremony'
import { ceremonySizes } from '../../app/utils/ceremony/ceremony-sizes'

// The Award ceremony's sizes (#315, #328, #364): `ceremonySizes` is the one place the numbers that change with `roomy` live. The width of the
// Winner group, which the plate takes, is pinned with today's numbers for a chain of 2 and 3 Winners and a grid, wide and phone; the single
// card's people, the ground, Compibert and the confetti with the numbers of the table in #364. The layouts come from the real `ceremonyLayout`,
// so the test follows the screen's own rule. The hand-off's phone width is 354 px: the 390 px screen less the stage's 18 px padding on each side. The
// last describe holds what is narrower (review of 0.37).

const sizesOf = (winners: number, below: number, roomy: boolean) => ceremonySizes(roomy, ceremonyLayout(winners, below, roomy), winners)

describe('the Winner group width', () => {
  it.each([
    ['a chain of 2 Winners, wide', 2, 2, true, 'chain', 536],
    ['a chain of 3 Winners, wide', 3, 1, true, 'chain', 756],
    ['a chain of 2 Winners, phone', 2, 2, false, 'chain', 354],
    ['a grid of 4 Winners, wide (4 columns)', 4, 0, true, 'grid', 986],
    ['a grid of 8 Winners, wide (still 4 columns)', 8, 0, true, 'grid', 986],
    ['a grid of 3 Winners, phone (2 columns, fewer than the Winners)', 3, 1, false, 'grid', 354],
    ['a grid of 4 Winners, phone', 4, 0, false, 'grid', 354],
  ])('%s is %i px', (_name, winners, below, roomy, stage, width) => {
    const layout = ceremonyLayout(winners, below, roomy)
    expect(layout.stage).toBe(stage)
    expect(ceremonySizes(roomy, layout, winners).groupWidth).toBe(width)
  })

  it('is null for a sole Winner: the single stage has no plate', () => {
    expect(sizesOf(1, 0, true).groupWidth).toBeNull()
    expect(sizesOf(1, 3, false).groupWidth).toBeNull()
  })
})

describe('the size tables', () => {
  it('give a chain of 2 Winners on a wide screen the artboard sizes, and a phone its own', () => {
    expect(sizesOf(2, 2, true).stage).toMatchObject({ kind: 'chain', cardWidth: 240, cardHeight: 160, avatarSize: 56, pointsPadding: '12px 14px' })
    expect(sizesOf(2, 2, false).stage).toMatchObject({ kind: 'chain', cardWidth: 160, avatarSize: 44, personNameFontSize: 12 })
  })

  it('pick a chain\'s table by the screen and the number of Winners', () => {
    expect(sizesOf(3, 0, true).stage).toMatchObject({ kind: 'chain', cardWidth: 220 })
    expect(sizesOf(2, 0, false).stage).toMatchObject({ kind: 'chain', cardWidth: 160 })
  })

  it('give a grid card its wide and phone sizes, and the plate its two heights', () => {
    expect(sizesOf(4, 0, true).stage).toMatchObject({ kind: 'grid', cardWidth: 236, avatarSize: 28, avatarOverlap: 8 })
    expect(sizesOf(4, 0, false).stage).toMatchObject({ kind: 'grid', cardWidth: 171, avatarSize: 24, avatarOverlap: 7 })
    expect(sizesOf(4, 0, true).plate).toEqual({ height: 40, labelFontSize: 15, stampFontSize: 20 })
    expect(sizesOf(4, 0, false).plate).toEqual({ height: 34, labelFontSize: 12, stampFontSize: 15 })
  })

  it.each([
    ['one Winner', 1, 'single'],
    ['2 Winners', 2, 'chain'],
    ['3 Winners', 3, 'chain'],
    ['4 Winners', 4, 'grid'],
    ['8 Winners', 8, 'grid'],
  ])('name the stage the layout draws for %s: %s', (_name, winners, kind) => {
    expect(sizesOf(winners, 0, true).stage.kind).toBe(kind)
  })
})

describe('the single card, the ground, Compibert and the confetti', () => {
  it('give a sole Winner on a wide screen the 80 px people, 150 px Compibert, a 162 px stage padding and 40 / 14 pieces', () => {
    expect(sizesOf(1, 0, true)).toMatchObject({
      stage: { kind: 'single', avatarSize: 80, cellWidth: 96, peopleMaxWidth: 308 },
      compibert: 150,
      ground: { paddingBottom: 162, shareBottom: 34 },
      confetti: { stamp: 40, card: 14 },
    })
  })

  it('give a sole Winner on a phone the 64 px people, 120 px Compibert, a 198 px padding (his track and the share row), the share row on his track and 20 / 8 pieces', () => {
    expect(sizesOf(1, 0, false)).toMatchObject({
      stage: { kind: 'single', avatarSize: 64, cellWidth: 80, peopleMaxWidth: 260 },
      compibert: 120,
      ground: { paddingBottom: 198, shareBottom: 136 },
      confetti: { stamp: 20, card: 8 },
    })
  })

  it.each([true, false])('keep the plate, Compibert, the ground and the confetti the same for a chain and a grid (roomy: %s)', (roomy) => {
    const chain = sizesOf(2, 0, roomy)
    const grid = sizesOf(8, 0, roomy)
    expect(chain.plate).toEqual(grid.plate)
    expect(chain.compibert).toBe(grid.compibert)
    expect(chain.ground).toEqual(grid.ground)
    expect(chain.confetti).toEqual(grid.confetti)
  })
})

describe('the Winner cards in free-for-all (#1058, 23-alle-gegen-alle § E)', () => {
  const ffaSizesOf = (winners: number, below: number, roomy: boolean) => ceremonySizes(roomy, ceremonyLayout(winners, below, roomy), winners, true)

  it('has no Player card in Teams', () => {
    expect(sizesOf(1, 3, true).player).toBeNull()
    expect(sizesOf(2, 0, false).player).toBeNull()
  })

  it.each([
    ['one Winner, wide', 1, 7, true, { cardWidth: 320, bandHeight: 22, pictureSize: 120, nameFontSize: 34, pointsFontSize: 32 }],
    ['one Winner, phone', 1, 7, false, { cardWidth: 334, bandHeight: 18, pictureSize: 120, nameFontSize: 30, pointsFontSize: 28 }],
    ['a Tie of 2, wide', 2, 3, true, { cardWidth: 250, bandHeight: 18, pictureSize: 96, nameFontSize: 28, pointsFontSize: 26 }],
    ['a Tie of 2, phone', 2, 3, false, { cardWidth: 150, bandHeight: 14, pictureSize: 72, nameFontSize: 20, pointsFontSize: 20 }],
    ['a Tie of 3, wide', 3, 5, true, { cardWidth: 220, bandHeight: 16, pictureSize: 80, nameFontSize: 24, pointsFontSize: 22 }],
    ['a Tie of 3, phone', 3, 5, false, { cardWidth: 160, bandHeight: 12, pictureSize: 56, nameFontSize: 18, pointsFontSize: 18 }],
  ])('gives %s the hand-off\'s card', (_name, winners, below, roomy, card) => {
    expect(ffaSizesOf(winners, below, roomy).player).toMatchObject(card)
  })

  it('fits every group of cards in a phone\'s 354 px and takes the Player cards\' width for the plate', () => {
    expect(ffaSizesOf(2, 3, false).groupWidth).toBe(334)
    expect(ffaSizesOf(3, 5, false).groupWidth).toBe(332)
    expect(ffaSizesOf(8, 0, false).groupWidth).toBe(332)
    expect(ffaSizesOf(2, 3, true).groupWidth).toBe(2 * 250 + 56)
  })
})

// The room is what the stage has beside its padding: 284 px on a 320 px phone, 324 on 360, 354 on 390; on a wide screen the window less the side panel (624 px at 1000).
describe('a stage with less room than the cards take', () => {
  const fitted = (winners: number, below: number, roomy: boolean, room: number, ffa = false) => ceremonySizes(roomy, ceremonyLayout(winners, below, roomy), winners, ffa, room)
  const cases = [2, 3, 4, 5, 8].flatMap(winners => [false, true].map(ffa => [winners, ffa] as const))

  it.each(cases)('keeps %i Winners (free-for-all: %s) inside every room, on a phone and a wide screen', (winners, ffa) => {
    for (const room of [284, 324, 339, 354, 394, 700]) expect(fitted(winners, 8 - winners, false, room, ffa).groupWidth).toBeLessThanOrEqual(room)
    for (const room of [604, 624, 732, 904, 1064]) expect(fitted(winners, 8 - winners, true, room, ffa).groupWidth).toBeLessThanOrEqual(room)
  })

  it('gives a chain of 2 on a 320 px phone two cards of 125 px around the „=“', () => {
    expect(fitted(2, 2, false, 284)).toMatchObject({ groupWidth: 284, stage: { kind: 'chain', cardWidth: 125 } })
    expect(fitted(2, 2, false, 284, true)).toMatchObject({ groupWidth: 284, player: { cardWidth: 125 } })
  })

  it('keeps the two columns of a phone\'s grid, and makes a narrow card higher, since the stamp goes under the points', () => {
    const narrow = fitted(4, 0, false, 284)
    expect(narrow).toMatchObject({ groupWidth: 284, stage: { kind: 'grid', cardWidth: 136 } })
    expect((narrow.stage as { cardHeight: number }).cardHeight).toBeGreaterThan((fitted(4, 0, false, 354).stage as { cardHeight: number }).cardHeight)
  })

  it('makes the stamp on a narrow plate smaller, so it does not cover „Platz 1“', () => {
    expect(fitted(2, 2, false, 284).plate.stampFontSize).toBe(12)
    expect(fitted(2, 2, false, 324).plate.stampFontSize).toBe(15)
  })

  it('takes fewer columns on a wide screen and keeps the cards\' size', () => {
    expect(fitted(8, 0, true, 904)).toMatchObject({ groupWidth: 3 * 236 + 2 * 14, stage: { cardWidth: 236 } })
    expect(fitted(4, 0, true, 624)).toMatchObject({ groupWidth: 2 * 236 + 14, stage: { cardWidth: 236 } })
  })

  it('puts the places below the cards where they do not fit beside them', () => {
    expect(fitted(2, 2, true, 1064).rows).toBe('side')
    expect(fitted(2, 2, true, 904).rows).toBe('below')
    expect(fitted(3, 1, true, 904).rows).toBe('chips')
  })

  it('changes nothing where there is room', () => {
    expect(fitted(2, 2, false, 354)).toEqual(ceremonySizes(false, ceremonyLayout(2, 2, false), 2))
    expect(fitted(4, 0, true, 1064)).toEqual(ceremonySizes(true, ceremonyLayout(4, 0, true), 4))
  })
})
