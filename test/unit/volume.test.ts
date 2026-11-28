import { describe, expect, it } from 'vitest'
import { VOLUME_DEFAULTS, VOLUME_KEYS, clipVolume, cueLevel, loadVolumes, saveLevel } from '../../app/utils/sound/volume'

// The Volume (#1024, spec #1029 § Volume): three levels per device, kept in this browser's storage beside Sound's entry.

function storageOf(entries: Record<string, string> = {}) {
  const items = new Map(Object.entries(entries))
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value)
    },
  }
}

const blocked = () => {
  throw new Error('SecurityError')
}

describe('loadVolumes', () => {
  it('is 100 / 100 / 100 with nothing stored', () => {
    expect(loadVolumes(() => storageOf())).toEqual({ general: 100, emotes: 100, clip: 100 })
    expect(VOLUME_DEFAULTS).toEqual({ general: 100, emotes: 100, clip: 100 })
  })

  it('reads back stored levels', () => {
    const storage = storageOf({ 'compies-volume-general': '40', 'compies-volume-emotes': '0', 'compies-volume-clip': '75' })
    expect(loadVolumes(() => storage)).toEqual({ general: 40, emotes: 0, clip: 75 })
  })

  it.each(['101', '-1', 'laut', '', ' ', 'NaN', 'Infinity', '1e9'])('falls back to 100 for %j', (raw) => {
    expect(loadVolumes(() => storageOf({ 'compies-volume-general': raw })).general).toBe(100)
  })

  it('rounds a stored fraction to a whole level', () => {
    expect(loadVolumes(() => storageOf({ 'compies-volume-clip': '33.6' })).clip).toBe(34)
  })

  it('keeps the defaults when the storage is blocked, without an error', () => {
    expect(loadVolumes(blocked)).toEqual({ general: 100, emotes: 100, clip: 100 })
    expect(loadVolumes(() => ({ getItem: blocked, setItem: blocked }))).toEqual({ general: 100, emotes: 100, clip: 100 })
  })

  it('keeps the levels it is handed when the storage is blocked: a change lasts until the reload', () => {
    expect(loadVolumes(blocked, { general: 20, emotes: 100, clip: 60 })).toEqual({ general: 20, emotes: 100, clip: 60 })
  })
})

describe('saveLevel', () => {
  it('stores a whole level under its own key, and loadVolumes reads it back', () => {
    const storage = storageOf()
    saveLevel(() => storage, 'emotes', 30)
    expect(storage.items.get('compies-volume-emotes')).toBe('30')
    expect(loadVolumes(() => storage).emotes).toBe(30)
  })

  it('throws nothing when the storage is blocked', () => {
    expect(() => saveLevel(blocked, 'general', 50)).not.toThrow()
    expect(() => saveLevel(() => ({ getItem: blocked, setItem: blocked }), 'general', 50)).not.toThrow()
  })

  it('has one key per level beside Sound\'s compies-sound', () => {
    expect(VOLUME_KEYS).toEqual({ general: 'compies-volume-general', emotes: 'compies-volume-emotes', clip: 'compies-volume-clip' })
  })
})

describe('cueLevel', () => {
  it('is 1 for every cue that is not an Emote\'s, whatever the Emote level', () => {
    expect(cueLevel('wheel-stop', { general: 100, emotes: 0 })).toBe(1)
    expect(cueLevel('veto-seal', { general: 30, emotes: 50 })).toBe(1)
  })

  it('is the Emote level for the four Emote cues', () => {
    for (const id of ['emo-clap', 'emo-haha', 'emo-grr', 'emo-roar'] as const) expect(cueLevel(id, { general: 100, emotes: 40 })).toBe(0.4)
  })

  it('is 1 at 100', () => {
    expect(cueLevel('emo-clap', { general: 100, emotes: 100 })).toBe(1)
  })
})

describe('clipVolume', () => {
  it('is general × Clip on YouTube\'s 0 to 100', () => {
    expect(clipVolume({ general: 100, clip: 100 })).toBe(100)
    expect(clipVolume({ general: 50, clip: 50 })).toBe(25)
    expect(clipVolume({ general: 80, clip: 100 })).toBe(80)
    expect(clipVolume({ general: 100, clip: 0 })).toBe(0)
    expect(clipVolume({ general: 0, clip: 100 })).toBe(0)
  })
})
