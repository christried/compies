import { describe, expect, it } from 'vitest'
import { cornerBottom, flightLook, flightPath, laneCentre, laneCount, pickLane, stopUnder } from '../../app/utils/emote/emote-flight'

// The geometry of an Emote's flight (#1027; 21-spieleabend § EmoteSky and § 04-motion addition › Emote flight). The numbers are the hand-off's worked examples.

describe('the look of a flight', () => {
  it('is 64 with a 28 picture, 12 in the air and 3.6 s from md up, 56 in the corner', () => {
    expect(flightLook(true)).toMatchObject({ size: 64, picture: 28, cap: 12, ms: 3600, corner: 56 })
  })

  it('is 48 with a 22 picture, 8 in the air and 2.8 s below md, 48 in the corner', () => {
    expect(flightLook(false)).toMatchObject({ size: 48, picture: 22, cap: 8, ms: 2800, corner: 48 })
  })
})

describe('the lanes', () => {
  it('are 14 at 1440 and 5 at 390', () => {
    expect(laneCount(1440, true)).toBe(14)
    expect(laneCount(390, false)).toBe(5)
  })

  it('are never fewer than one', () => {
    expect(laneCount(0, false)).toBe(1)
  })

  it('have their centre at side + lane width × (i + .5)', () => {
    expect(laneCentre(0, true)).toBe(24 + 48)
    expect(laneCentre(13, true)).toBe(24 + 96 * 13.5)
    expect(laneCentre(0, false)).toBe(12 + 36)
    expect(laneCentre(4, false)).toBe(12 + 72 * 4.5)
  })

  it('pick among the lanes the last half of the flights did not use', () => {
    // 14 lanes: the last 7 flights block their lanes, the 7 others are free.
    const recent = [0, 1, 2, 3, 4, 5, 6]
    expect(pickLane(14, recent, () => 0)).toBe(7)
    expect(pickLane(14, recent, () => 0.999)).toBe(13)
    // Only the last 7 count: lane 0 is free again after seven later flights.
    expect(pickLane(14, [0, 7, 8, 9, 10, 11, 12, 13], () => 0)).toBe(0)
    // 5 lanes: the last 2 block.
    expect(pickLane(5, [0, 1, 2], () => 0)).toBe(0)
    expect(pickLane(5, [0, 1, 2], () => 0.999)).toBe(4)
    expect(pickLane(5, [0, 1, 2], () => 0.5)).toBe(3)
  })

  it('pick the one lane where there is only one', () => {
    expect(pickLane(1, [0, 0], () => 0.7)).toBe(0)
  })
})

describe('the stop under the YouTube player', () => {
  const box = { left: 360, right: 1080, top: 100, bottom: 505 }

  it('is none with no player on the page', () => {
    expect(stopUnder(700, true, null)).toBeNull()
  })

  it('is 8 px under the player for a flight that would cross it', () => {
    expect(stopUnder(700, true, box)).toBe(513)
    expect(stopUnder(360, true, box)).toBe(513)
  })

  it('counts the half Emote, the picture that sticks out and the sway: a flight that only brushes the player stops too', () => {
    // 64 / 2 + 28 × .22 + 10 = 48.16 px to each side.
    expect(stopUnder(360 - 48, true, box)).toBe(513)
    expect(stopUnder(1080 + 48, true, box)).toBe(513)
    expect(stopUnder(360 - 49, true, box)).toBeNull()
    expect(stopUnder(1080 + 49, true, box)).toBeNull()
  })

  it('stops every flight under a player that spans a phone', () => {
    const phone = { left: 14, right: 376, top: 80, bottom: 284 }
    for (let lane = 0; lane < 5; lane += 1) expect(stopUnder(laneCentre(lane, false), false, phone)).toBe(292)
  })
})

describe('the path of a flight', () => {
  it('runs from 8 px under the window to the Emote\'s size and 40 px above it, in 3.6 s from md up', () => {
    expect(flightPath({ viewHeight: 900, wide: true, stopAt: null })).toEqual({ from: 908, to: -104, duration: 3600 })
  })

  it('takes 2.8 s below md', () => {
    expect(flightPath({ viewHeight: 844, wide: false, stopAt: null })).toEqual({ from: 852, to: -88, duration: 2800 })
  })

  it('ends at the stop at the same speed: the duration is the path\'s share of the full one', () => {
    // Full path 908 + 104 = 1012 px; to the stop 908 − 402 = 506 px, half of it.
    expect(flightPath({ viewHeight: 900, wide: true, stopAt: 402 })).toEqual({ from: 908, to: 402, duration: 1800 })
  })

  it('has nothing to fly where the stop is under the window', () => {
    expect(flightPath({ viewHeight: 900, wide: true, stopAt: 950 }).duration).toBe(0)
    expect(flightPath({ viewHeight: 900, wide: true, stopAt: 908 }).duration).toBe(0)
  })
})

describe('the Emote corner\'s place under Reduced motion', () => {
  it('is 24 px above the window\'s bottom with nothing fixed there', () => {
    expect(cornerBottom([], 800)).toBe(24)
  })

  it('is 12 px above the highest fixed bar', () => {
    expect(cornerBottom([740], 800)).toBe(72)
    expect(cornerBottom([740, 650, 700], 800)).toBe(162)
  })
})
