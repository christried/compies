import type { CueId } from './cue-ids'
import { EMOTE_CUE } from './sound-cues'

// The Volume (#1024, spec #1029 § Volume): how loud this device plays the app's sound while Sound is on. Three levels from 0 to 100, each 100
// by default, which is the loudness from before: the general one scales everything (the cue player's bus, so every cue, the Emotes and the
// Clip), the Emote one the four Emote cues under it, the Clip one the YouTube player under it. Sound stays the on/off switch, and these never
// stand in for it. Plain TypeScript: `useSound` holds the levels, the cue player and the Clip's duck read what these functions make of them.

export interface Volumes {
  general: number
  emotes: number
  clip: number
}

export type VolumeKey = keyof Volumes

/** 100 / 100 / 100: today's loudness, so nothing changes until a slider moves. */
export const VOLUME_DEFAULTS: Readonly<Volumes> = Object.freeze({ general: 100, emotes: 100, clip: 100 })

/** One entry per level in this browser's storage, beside Sound's `compies-sound`. */
export const VOLUME_KEYS: Readonly<Record<VolumeKey, string>> = Object.freeze({
  general: 'compies-volume-general',
  emotes: 'compies-volume-emotes',
  clip: 'compies-volume-clip',
})

const ALL_VOLUME_KEYS = Object.keys(VOLUME_KEYS) as VolumeKey[]

/** The members of `Storage` the levels use; reaching `localStorage` itself can throw, so a caller hands a getter. */
type VolumeStorage = Pick<Storage, 'getItem' | 'setItem'>

/** A level as the app keeps it: a whole number from 0 to 100. Anything else that is a finite number is clamped. */
export function clampVolumeLevel(value: number): number {
  if (!Number.isFinite(value)) return 100
  return Math.min(100, Math.max(0, Math.round(value)))
}

/** A stored text as a level: a number from 0 to 100, rounded; nothing, not a number or outside 0 to 100 is 100. */
function storedVolumeLevel(raw: string | null): number {
  if (raw === null || raw.trim() === '') return 100
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0 || value > 100) return 100
  return Math.round(value)
}

/** The three levels this browser keeps. Storage that is blocked gives `fallback` (the defaults unless said otherwise) and no error. */
export function loadVolumes(storage: () => VolumeStorage, fallback: Readonly<Volumes> = VOLUME_DEFAULTS): Volumes {
  const volumes = { ...VOLUME_DEFAULTS }
  try {
    const store = storage()
    for (const key of ALL_VOLUME_KEYS) volumes[key] = storedVolumeLevel(store.getItem(VOLUME_KEYS[key]))
  }
  catch {
    // Storage blocked: the levels as they were.
    return { ...fallback }
  }
  return volumes
}

/** Keeps one level. Storage that is blocked keeps nothing and throws nothing: the change lasts until the reload. */
export function saveVolumeLevel(storage: () => VolumeStorage, key: VolumeKey, value: number): void {
  try {
    storage().setItem(VOLUME_KEYS[key], String(clampVolumeLevel(value)))
  }
  catch {
    // Storage blocked: the level lasts until reload.
  }
}

const EMOTE_CUES: ReadonlySet<CueId> = new Set(Object.values(EMOTE_CUE))

/**
 * A cue's own share under the bus, 0 to 1: the Emote level for the four Emote cues, 1 for every other cue. The general level is not in it: it is
 * the bus's (`busGain`), so it scales every cue once.
 */
export function cueLevel(id: CueId, volumes: Pick<Volumes, 'emotes'>): number {
  return EMOTE_CUES.has(id) ? volumes.emotes / 100 : 1
}

/** What the cue player reads of the Volume (`volumes`, `setVolumes`): the general level (the bus) and the Emote level (the four Emote cues). The Clip's is the duck's. */
export type CueVolumes = Pick<Volumes, 'general' | 'emotes'>

/** The gain of the cue player's bus, 0 to 1: the general level. */
export function busGain(volumes: Pick<Volumes, 'general'>): number {
  return volumes.general / 100
}

/** The Clip's normal volume on the YouTube player's scale of 0 to 100: general × Clip. The duck lowers relative to it. */
export function clipVolume(volumes: Pick<Volumes, 'general' | 'clip'>): number {
  return volumes.general * volumes.clip / 100
}

/** A slider's steps (21-spieleabend § SoundPanel › Accessibility): a drag moves in whole numbers, the arrow keys ±5, PageUp and PageDown ±10. */
export const VOLUME_STEP = 1
export const VOLUME_KEY_STEP = 5
export const VOLUME_PAGE_STEP = 10

/**
 * The cue a slider plays on release so the level just set is heard (#1032, 21-spieleabend § SoundPanel): „Allgemein“ one UI tick (the board's
 * click-in), „Emotes“ one clap. „Clip“ has none: a playing Clip is its own sample. Existing cues only, no file of their own.
 */
export const VOLUME_SAMPLE: Readonly<Partial<Record<VolumeKey, CueId>>> = Object.freeze({ general: 'drag-snap', emotes: EMOTE_CUE.clap })
