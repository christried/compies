import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CALM_SHAPES, MEMPHIS_SIZES, STAGE_SHAPES, shapeCentre, type MemphisPlace, type MemphisShape } from '../../app/utils/shell/memphis-shapes'

// The background shapes' plan (#1138, #1112, note 29-memphis-formen): where a shape stands beside the page's column, and the two rules of the sets: few on
// a phone, and none reaches under text. The margin is what the page leaves beside its column: 14 px on a phone, 24 px from md, more on a wide screen.

/** The length `shapeCentre` names, in px, in a margin of `margin` px. */
function centreIn(margin: number, kind: MemphisShape['kind'], place: MemphisPlace): number {
  const css = shapeCentre(kind, place).replaceAll('var(--margin)', String(margin)).replaceAll('px', '')
  const [, share, , rest, sign, inset] = css.match(/^min\(([\d.]+) \* (\d+), (\d+) ([+-]) (-?[\d.]+)\)$/) ?? []
  if (share === undefined) return Number(css)
  return Math.min(Number(share) * margin, Number(rest) + (sign === '-' ? -1 : 1) * Number(inset))
}
/** How far the shape reaches in from its side's edge. */
const reachIn = (margin: number, kind: MemphisShape['kind'], place: MemphisPlace) => centreIn(margin, kind, place) + MEMPHIS_SIZES[kind].w * place.scale / 2

describe('shapeCentre', () => {
  it('stands whole in a wide margin, at its share of it', () => {
    expect(centreIn(194, 'ring', { y: '20%', scale: 1, at: 0.5 })).toBe(97)
  })

  it('moves out over the edge of the page in a narrow margin, and ends before the column', () => {
    expect(reachIn(24, 'ring', { y: '20%', scale: 1, at: 0.5 })).toBeLessThan(22)
    expect(reachIn(24, 'ring', { y: '20%', scale: 1, at: 0.5 })).toBeGreaterThan(14)
    expect(reachIn(14, 'dots', { y: '20%', scale: 0.5, at: 0.5 })).toBeLessThan(12)
  })

  it('goes under the column by the reach it is given, and no further', () => {
    expect(reachIn(24, 'hat', { y: '50%', scale: 1, at: 0.9, reach: 30 })).toBeLessThanOrEqual(54)
  })

  it('is a fixed distance on the ground beside the Head', () => {
    expect(shapeCentre('ring', { y: '70px', scale: 1, x: 76 })).toBe('76px')
  })
})

describe('the two sets', () => {
  const on = (set: readonly MemphisShape[], width: 'wide' | 'narrow') => set.filter(shape => shape[width] !== null)

  it('are few, fewest on a phone, and calmer everywhere but on the stage', () => {
    expect(on(STAGE_SHAPES, 'narrow').length).toBeLessThanOrEqual(3)
    expect(on(CALM_SHAPES, 'narrow').length).toBeLessThanOrEqual(2)
    expect(on(CALM_SHAPES, 'wide').length).toBeLessThan(on(STAGE_SHAPES, 'wide').length)
    expect(Math.min(...CALM_SHAPES.map(shape => shape.legSeconds))).toBeGreaterThan(Math.max(...STAGE_SHAPES.map(shape => shape.legSeconds)))
  })

  it('keep the calm shapes and everything on the left, where the headings start, out of the column', () => {
    const strict = [...CALM_SHAPES, ...STAGE_SHAPES.filter(shape => shape.side === 'left')]
    for (const { kind, wide, narrow } of strict) {
      if (narrow) expect(reachIn(14, kind, narrow)).toBeLessThan(14)
      for (const margin of [24, 60, 114, 194]) if (wide) expect(reachIn(margin, kind, wide)).toBeLessThan(margin)
    }
  })
})

describe('the drift', () => {
  // The seam is the stylesheet, as in motion-utilities.test.ts: jsdom does not run CSS animations.
  const css = readFileSync(resolve(import.meta.dirname, '../../app/assets/css/compies-theme.css'), 'utf8')

  for (const side of ['left', 'right']) {
    it(`of the ${side} side moves by transform alone`, () => {
      const frames = css.match(new RegExp(`@keyframes cp-shape-drift-${side} \\{([^\\n]*)\\}`))?.[1] ?? ''
      expect(frames.match(/[a-z-]+(?=:)/g)).toEqual(['transform'])
    })
  }
})
