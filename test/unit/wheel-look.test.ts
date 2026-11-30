import { describe, expect, it } from 'vitest'
import { sliceSpans } from '../../app/utils/rounds/wheel'
import { BULB_COUNT, WHEEL_FILLS, bulbPoints, miniSliceFill, pinAngles, wheelPoint } from '../../app/utils/rounds/wheel-look'

// The Show-Rad's look as pure functions (#519, spec #503): where the pins and bulbs stand (which bulbs are lit: wheel-bulbs.test.ts). The pin
// positions are worked out here once: the flapper's kicks (#522) and the pin ticks of 0.13.3 read them from the same function.

describe('pinAngles', () => {
  it('has no pin on an empty wheel and one at the top for a single slice', () => {
    expect(pinAngles(sliceSpans(0, -1, 0))).toEqual([])
    expect(pinAngles(sliceSpans(1, -1, 0))).toEqual([0])
  })

  it('puts a pin at every slice edge of a resting wheel', () => {
    expect(pinAngles(sliceSpans(2, -1, 0))).toEqual([0, 180])
    for (const n of [9, 30]) {
      const pins = pinAngles(sliceSpans(n, -1, 0))
      expect(pins).toHaveLength(n)
      pins.forEach((pin, index) => expect(pin).toBeCloseTo((index * 360) / n, 9))
    }
  })

  it('drops the drawn slice\'s pin once its slice has closed, and leaves the others at their new starts', () => {
    expect(pinAngles(sliceSpans(4, 1, 0.5))).toHaveLength(4)

    const closed = pinAngles(sliceSpans(4, 1, 0.96))
    expect(closed).toHaveLength(3)
    // The slice after the drawn one starts where the drawn one starts, and the others are spread over 360 / 3 each.
    const spans = sliceSpans(4, 1, 0.96)
    expect(closed).toEqual([spans[0]!.start, spans[2]!.start, spans[3]!.start])
  })
})

describe('the bulbs', () => {
  it('has 24 bulbs', () => {
    expect(BULB_COUNT).toBe(24)
  })

  it('stands them on a ring of 190 around the centre, the first at the top and clockwise', () => {
    const points = bulbPoints()
    expect(points).toHaveLength(24)
    expect(points[0]!.x).toBeCloseTo(200, 9)
    expect(points[0]!.y).toBeCloseTo(10, 9)
    expect(points[6]!.x).toBeCloseTo(390, 9)
    expect(points[6]!.y).toBeCloseTo(200, 9)
  })
})

describe('wheelPoint', () => {
  it('is a point `degrees` clockwise from the top', () => {
    const point = wheelPoint(90, 100)
    expect(point.x).toBeCloseTo(300, 9)
    expect(point.y).toBeCloseTo(200, 9)
    expect(wheelPoint(0, 100)).toEqual({ x: 200, y: 100 })
  })
})

// The mini Glücksrad of Pick & Ban (#1069, 25-pick-und-ban § GameWheel `size: mini`): the same four fills in turn, and the last slice of 5, 9 … takes the
// third fill, so it never meets the first one's colour.
describe('miniSliceFill', () => {
  it('cycles the four fills and gives the last of five the third fill', () => {
    expect([0, 1, 2, 3].map(index => miniSliceFill(index, 4))).toEqual([...WHEEL_FILLS])
    expect([0, 1, 2, 3, 4].map(index => miniSliceFill(index, 5))).toEqual([...WHEEL_FILLS, WHEEL_FILLS[2]])
    expect(miniSliceFill(0, 1)).toBe(WHEEL_FILLS[0])
  })
})
