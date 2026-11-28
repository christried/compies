import type { InjectionKey } from 'vue'
import { CLIP_VOLUME, type ClipDuck } from '~/utils/sound/clip-duck'
import { clipVolume } from '~/utils/sound/volume'

// The Event page's one Clip duck, handed down (#670, spec #927): the page makes it, the cue player tells it which cue sounds, and the Clip
// overlay attaches the YouTube player's volume to it. The pair is `provide` and `inject`, as `provideImmediateCue` and its reader are
// (useImmediateCue.ts).

export const clipDuckKey: InjectionKey<ClipDuck> = Symbol('clipDuck')

/**
 * The Event page's one call: makes its duck available to the Clip overlay below it, and keeps it on the Clip's level of the Volume (general × Clip,
 * #1024), so a change reaches a playing Clip at once.
 */
export function provideClipDuck(duck: ClipDuck): void {
  provide(clipDuckKey, duck)
  const { volumes } = useSound()
  watch(() => clipVolume(volumes.value), volume => duck.setClipVolume(volume), { immediate: true })
}

/** The no-op duck of a component on its own (a test): it moves nothing and calls no sink. */
const noDuck: ClipDuck = {
  note: () => {},
  attach: () => () => {},
  setClipVolume: () => {},
  level: CLIP_VOLUME,
  dispose: () => {},
}

/** The duck the overlay attaches to. Where nothing was provided it does nothing and throws nothing. */
export function useClipDuck(): ClipDuck {
  return inject(clipDuckKey, null) ?? noDuck
}
