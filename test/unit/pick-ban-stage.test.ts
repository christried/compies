import { describe, expect, it } from 'vitest'
import { DRAW_LEAD_MS, REVEAL_HOLD_MS, drawFrame, drawRunning, drawSpins, drawStep, miniWheelTiming, pickBanFace } from '../../app/utils/rounds/pick-ban-stage'
import { wheelAngle } from '../../app/utils/rounds/wheel'
import type { PickBanLastView, PickBanView } from '../../shared/stage'

// Pick & Ban on the stage (#1069, 25-pick-und-ban § PickBanBoard, § 04-motion addition): which face the block shows at a server time, and the draw of
// the places on the mini Glücksrad, played from the server's order and the reveal's instant so every device shows the same draw at the same time.

const AT = Date.parse('2090-10-30T20:00:00.000Z')
const iso = (ms: number) => new Date(ms).toISOString()

/** A reveal of a Pick turn whose four different picks had two places: the server drew g3, then g1. */
const drawn: PickBanLastView = {
  id: 't1',
  kind: 'pick',
  outcome: 'revealed',
  at: iso(AT),
  choices: [],
  draw: { places: 2, games: ['g1', 'g2', 'g3', 'g4'], order: ['g3', 'g1'] },
}
const banned: PickBanLastView = { id: 't1', kind: 'ban', outcome: 'revealed', at: iso(AT), choices: [], draw: null }

function view(fields: Partial<PickBanView> = {}): PickBanView {
  return { open: [], banned: [], waiting: [], places: 2, started: 0, parties: [1, 2], tieGame: false, turn: null, last: null, start: null, ...fields }
}

/** The slice under the pointer at the top for a rotor turned by `angle` degrees (clockwise positive): the wheel's own degree at the top, by even slices. */
const sliceAtPointer = (angle: number, slices: number) => Math.floor((((-angle % 360) + 360) % 360) / (360 / slices))

describe('drawSpins', () => {
  it('spins once per place, each over the games still in the wheel, the first after the reveal\'s lead', () => {
    const spins = drawSpins(drawn.draw!, drawn.at)

    expect(spins.map(spin => spin.slices)).toEqual([['g1', 'g2', 'g3', 'g4'], ['g1', 'g2', 'g4']])
    expect(spins[0]!.startAt).toBe(AT + DRAW_LEAD_MS)
    expect(spins[1]!.startAt).toBeGreaterThan(spins[0]!.stopAt)
  })

  it('lands each spin on the game the server drew for that place', () => {
    for (const spin of drawSpins(drawn.draw!, drawn.at)) {
      const timing = miniWheelTiming(spin)
      for (const reduced of [false, true]) expect(spin.slices[sliceAtPointer(wheelAngle(timing, spin.stopAt, reduced), spin.slices.length)]).toBe(spin.game)
    }
    expect(drawSpins(drawn.draw!, drawn.at).map(spin => spin.game)).toEqual(['g3', 'g1'])
  })
})

describe('drawFrame', () => {
  const spins = drawSpins(drawn.draw!, drawn.at)
  /** The game under the pointer at the top of a frame: the slice whose span holds the wheel's own degree at the top. */
  const atPointer = (frame: ReturnType<typeof drawFrame>) => {
    const top = (((-frame.angle % 360) + 360) % 360)
    return frame.slices[frame.spans.findIndex(span => top >= span.start && top < span.end)]
  }

  it('stands still with every game in the wheel before the first spin', () => {
    expect(drawFrame(spins, AT, false)).toMatchObject({ index: 0, angle: 0, winner: -1, slices: ['g1', 'g2', 'g3', 'g4'] })
  })

  it('shows the drawn game under the pointer at every stop, in full motion and reduced', () => {
    for (const reduced of [false, true]) {
      expect(spins.map(spin => atPointer(drawFrame(spins, spin.stopAt, reduced)))).toEqual(['g3', 'g1'])
    }
  })

  it('marks the drawn slice at its stop, lets it leave before the next spin, and turns on from where the wheel stood', () => {
    const stopped = drawFrame(spins, spins[0]!.stopAt, false)
    expect(stopped.winner).toBe(2)

    const left = drawFrame(spins, spins[1]!.startAt - 1, false)
    expect(left.spans[2]!.end - left.spans[2]!.start).toBeCloseTo(0)
    expect(left.angle).toBe(stopped.angle)

    expect(drawFrame(spins, spins[1]!.startAt, false)).toMatchObject({ index: 1, angle: stopped.angle, winner: -1, slices: ['g1', 'g2', 'g4'] })
  })
})

describe('drawStep', () => {
  const spins = drawSpins(drawn.draw!, drawn.at)

  it('has no place before the first stop, then one per stop, and is done after the last', () => {
    expect(drawStep(spins, AT)).toEqual({ placed: 0, done: false })
    expect(drawStep(spins, spins[0]!.stopAt)).toEqual({ placed: 1, done: false })
    expect(drawStep(spins, spins[1]!.stopAt)).toEqual({ placed: 2, done: true })
  })
})

describe('pickBanFace', () => {
  it('is the turn while one runs', () => {
    const turn = { id: 't2', kind: 'ban' as const, startedAt: iso(AT), endsAt: iso(AT + 60_000), parties: [1, 2], own: null }
    expect(pickBanFace(view({ turn, last: banned }), [], AT + 1000)).toBe('turn')
  })

  it('holds the reveal for ten seconds, then folds into calm', () => {
    const pb = view({ last: banned })
    expect(pickBanFace(pb, [], AT)).toBe('reveal')
    expect(pickBanFace(pb, [], AT + REVEAL_HOLD_MS - 1)).toBe('reveal')
    expect(pickBanFace(pb, [], AT + REVEAL_HOLD_MS)).toBe('calm')
  })

  it('holds a draw\'s reveal ten seconds after its last place', () => {
    const last = drawSpins(drawn.draw!, drawn.at).at(-1)!
    const pb = view({ last: drawn })
    expect(pickBanFace(pb, [], last.stopAt + REVEAL_HOLD_MS - 1)).toBe('reveal')
    expect(pickBanFace(pb, [], last.stopAt + REVEAL_HOLD_MS)).toBe('calm')
  })

  it('ends the hold once the Host starts a game after the reveal', () => {
    expect(pickBanFace(view({ last: banned }), [{ setAt: iso(AT + 2000) }], AT + 3000)).toBe('calm')
    expect(pickBanFace(view({ last: banned }), [{ setAt: iso(AT - 2000) }], AT + 3000)).toBe('reveal')
  })

  it('is calm before any turn and after a cancelled or discarded one', () => {
    expect(pickBanFace(view(), [], AT)).toBe('calm')
    expect(pickBanFace(view({ last: { ...banned, outcome: 'cancelled' } }), [], AT)).toBe('calm')
  })
})

describe('drawRunning', () => {
  it('runs from the reveal to the last place', () => {
    const last = drawSpins(drawn.draw!, drawn.at).at(-1)!
    expect(drawRunning(view({ last: drawn }), AT)).toBe(true)
    expect(drawRunning(view({ last: drawn }), last.stopAt)).toBe(false)
    expect(drawRunning(view({ last: banned }), AT)).toBe(false)
  })
})
