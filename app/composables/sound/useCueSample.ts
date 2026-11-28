import { createCuePlayer, type CuePlayer } from '~/utils/sound/cue-player'
import { cueFileUrl } from '~/utils/sound/sound-cues'
import { VOLUME_SAMPLE, type VolumeKey } from '~/utils/sound/volume'
import { immediateCueKey } from './useImmediateCue'

// A Volume slider's sample on release (#1032, spec #1029 § Volume): the one cue of `VOLUME_SAMPLE` at the level just set, only with Ton on. The
// cue player (cue-player.ts) stays the one home of playing a cue. On the Event page the header and its Sound panel sit under the page, so the sample
// goes through the page's `playNow` (`useImmediateCue`'s key) and the page keeps its one audio context; its player is held back until the first
// gesture, which `useSoundUnlock` takes. Anywhere else (the Profil card, the header on another page) nothing is provided, and the sample has a player of
// its own: a context made while Ton is on, holding the two sample files only and nothing of a plan, started by the release itself (a gesture) and
// closed with the component. The sample waits for Vue's next flush, so a key step's `input` has reached the levels before it sounds.

const SAMPLE_IDS = [...new Set(Object.values(VOLUME_SAMPLE))]

export function useCueSample(): (key: VolumeKey) => void {
  const { enabled, volumes } = useSound()
  const pagePlay = inject(immediateCueKey, null)

  if (pagePlay) {
    return (key) => {
      const id = VOLUME_SAMPLE[key]
      if (id && enabled.value) void nextTick(() => pagePlay(id))
    }
  }

  let context: AudioContext | null = null
  let player: CuePlayer | null = null
  const mounted = ref(false)

  /** The sample's own context and player: on the client, mounted and with Ton on only. */
  function ensure(): CuePlayer | null {
    if (player) return player
    if (!import.meta.client || !mounted.value || !enabled.value) return null
    const Context = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Context) return null
    try {
      context = new Context()
      player = createCuePlayer({
        context,
        serverNow: () => Date.now(),
        loadFile: id => $fetch<ArrayBuffer>(cueFileUrl(id), { responseType: 'arrayBuffer' }),
        volumes: volumes.value,
      })
    }
    catch {
      // A browser that refuses a context: no sample, no error.
      context = null
      return null
    }
    player.preload(SAMPLE_IDS)
    return player
  }

  onMounted(() => {
    mounted.value = true
    ensure()
  })
  watch(enabled, on => (on ? ensure() : player?.setEnabled(false)))
  watch(volumes, next => player?.setVolumes(next))

  onScopeDispose(() => {
    player?.dispose()
    player = null
    try {
      void context?.close().catch(() => {})
    }
    catch {
      // Closed already, or no `close`.
    }
    context = null
  })

  return (key) => {
    const id = VOLUME_SAMPLE[key]
    if (!id || !enabled.value) return
    const made = ensure()
    if (!made) return
    made.setEnabled(true)
    // Called inside the release: a browser lets the context run from a gesture only.
    const resumed = made.resume()
    void nextTick(() => resumed).then(() => made.playNow(id))
  }
}
