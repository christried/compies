import { describe, expect, it } from 'vitest'
import { copyOfGame } from '../../server/domain/game-share'
import type { games } from '../../server/db/schema'

// What a copy from a Game share carries (#1044, spec #1042 stories 30 to 32): what a Member may see of the game, its Clip and its Price with the day it was
// checked, and nothing of the owner's own filing.

const CHECKED = new Date('2026-10-03T08:00:00.000Z')

const original: typeof games.$inferSelect = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Mario Kart',
  imageKey: 'abc-key.webp',
  youtubeId: 'dQw4w9WgXcQ',
  clipStart: 42,
  clipLength: 25,
  playersMin: 2,
  playersMax: 8,
  suitabilities: ['teams', 'ffa'],
  notes: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Geheim' }] }] },
  notesLegacy: 'Alt',
  priceCents: 5999,
  priceSource: 'steam',
  priceCheckedAt: CHECKED,
  storeUrl: 'https://store.example.com/mario',
  archivedAt: null,
  createdBy: '22222222-2222-4222-8222-222222222222',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-02-01T00:00:00.000Z'),
}
const RECEIVER = '33333333-3333-4333-8333-333333333333'

describe('copyOfGame (#1044)', () => {
  it('carries the name, the picture, the Clip, the players, the Suitabilities, the Price with its day and the Store link, field by field', () => {
    const copy = copyOfGame(original, RECEIVER)

    expect(copy.name).toBe('Mario Kart')
    expect(copy.imageKey).toBe('abc-key.webp')
    expect(copy.youtubeId).toBe('dQw4w9WgXcQ')
    expect(copy.clipStart).toBe(42)
    expect(copy.clipLength).toBe(25)
    expect(copy.playersMin).toBe(2)
    expect(copy.playersMax).toBe(8)
    expect(copy.suitabilities).toEqual(['teams', 'ffa'])
    expect(copy.priceCents).toBe(5999)
    expect(copy.priceSource).toBe('steam')
    expect(copy.priceCheckedAt).toEqual(CHECKED)
    expect(copy.storeUrl).toBe('https://store.example.com/mario')
  })

  it('belongs to the receiver and leaves out the id, the Game notes, the archive mark and the times', () => {
    const copy = copyOfGame({ ...original, archivedAt: new Date('2026-11-01T00:00:00.000Z') }, RECEIVER)

    expect(copy.createdBy).toBe(RECEIVER)
    expect(Object.keys(copy).sort()).toEqual([
      'clipLength', 'clipStart', 'createdBy', 'imageKey', 'name', 'playersMax', 'playersMin', 'priceCents', 'priceCheckedAt', 'priceSource', 'storeUrl',
      'suitabilities', 'youtubeId',
    ])
  })

  it('copies a game without picture, Clip, Price or Store link as such', () => {
    const copy = copyOfGame({ ...original, imageKey: null, youtubeId: null, priceCents: null, priceSource: null, priceCheckedAt: null, storeUrl: null, suitabilities: [] }, RECEIVER)

    expect(copy).toMatchObject({ imageKey: null, youtubeId: null, priceCents: null, priceSource: null, priceCheckedAt: null, storeUrl: null, suitabilities: [] })
  })

  it('gives the copy its own Suitabilities list, not the original\'s', () => {
    const copy = copyOfGame(original, RECEIVER)

    expect(copy.suitabilities).not.toBe(original.suitabilities)
  })
})
