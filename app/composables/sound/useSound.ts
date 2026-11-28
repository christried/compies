import { clampVolumeLevel, loadVolumes, saveVolumeLevel, VOLUME_DEFAULTS, type VolumeKey, type Volumes } from '~/utils/sound/volume'

// Ton: one switch per device, stored in this browser (05-assets § Sound cues), that the Clip's sound and the cue player (`useCuePlayer`, #531) read. Off means silence; nothing else changes.
// Beside it the Volume (#1024, spec #1029 § Volume): three levels per device, general, Emotes and Clip, each 0 to 100 and 100 by default, in the
// storage entries of `VOLUME_KEYS` (volume.ts). The cue player and the Clip's duck follow them; Ton stays the switch, and turning it off keeps them.
const STORAGE_KEY = 'compies-sound'

/** `localStorage` behind a getter: reaching it can throw where the browser blocks storage. */
const storage = () => localStorage

export function useSound() {
  const enabled = useState('sound-enabled', () => true)
  const volumes = useState<Volumes>('sound-volumes', () => ({ ...VOLUME_DEFAULTS }))
  // The levels are read from the storage once per page, by the first reader that mounts: from then on the state is the truth, so where the storage
  // reads but refuses writes a level changed since is not read back over by a reader that mounts later.
  const volumesLoaded = useState('sound-volumes-loaded', () => false)

  onMounted(() => {
    try {
      enabled.value = localStorage.getItem(STORAGE_KEY) !== 'off'
    }
    catch {
      // Storage blocked: keep the default.
    }
    if (volumesLoaded.value) return
    volumesLoaded.value = true
    // Storage blocked: what the state holds stays.
    const stored = loadVolumes(storage, volumes.value)
    // Only a level that differs is a change, so the cue player and the Clip are not told the same levels again.
    if ((Object.keys(stored) as VolumeKey[]).some(key => stored[key] !== volumes.value[key])) volumes.value = stored
  })

  function toggle() {
    enabled.value = !enabled.value
    try {
      localStorage.setItem(STORAGE_KEY, enabled.value ? 'on' : 'off')
    }
    catch {
      // Storage blocked: the choice lasts until reload.
    }
  }

  /** One level, 0 to 100 (rounded and clamped): every reader sees it at once, and this browser keeps it where it can. */
  function setVolume(key: VolumeKey, value: number) {
    const level = clampVolumeLevel(value)
    volumes.value = { ...volumes.value, [key]: level }
    saveVolumeLevel(storage, key, level)
  }

  return { enabled: readonly(enabled), toggle, volumes: readonly(volumes), setVolume }
}
