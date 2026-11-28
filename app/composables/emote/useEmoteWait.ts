import type { InjectionKey, Ref } from 'vue'
import { EMOTE_PAGE_WAIT_MS, type EmoteId } from '~~/shared/emote'

// The wait after an Emote tap, one per Event page (#1034, spec #1029 story 49; 21-spieleabend § EmoteBar, Decision 5): the Game board's bar and the Clip's share it, so a tap in
// either starts it in both and the two cannot send twice as fast. It runs `EMOTE_PAGE_WAIT_MS` (the room's two seconds and a margin, #848) and is a timer: the rings are
// decoration. The page makes it with `provideEmoteWait`, the bars read it with `useEmoteWait`; a bar on its own (a test) gets one of its own.

export interface EmoteWait {
  /** The Emote whose tap the wait is for, or null when there is no wait. */
  tapped: Readonly<Ref<EmoteId | null>>
  /** `Date.now()` of the tap, for a ring that mounts part-way through the wait (a Clip that opens in it). */
  startedAt: () => number
  /** Starts the wait for this Emote; false, and nothing changes, while one runs. */
  start: (emote: EmoteId) => boolean
}

const emoteWaitKey: InjectionKey<EmoteWait> = Symbol('emoteWait')

function createEmoteWait(): EmoteWait {
  const tapped = ref<EmoteId | null>(null)
  let startedAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  onScopeDispose(() => clearTimeout(timer))
  return {
    tapped,
    startedAt: () => startedAt,
    start(emote) {
      if (tapped.value !== null) return false
      tapped.value = emote
      startedAt = Date.now()
      timer = setTimeout(() => void (tapped.value = null), EMOTE_PAGE_WAIT_MS)
      return true
    },
  }
}

/** The Event page's one call: makes the wait both Emote bars below it share. */
export function provideEmoteWait(): void {
  provide(emoteWaitKey, createEmoteWait())
}

/** The page's wait, or one of this bar's own where no page provided it. */
export function useEmoteWait(): EmoteWait {
  return inject(emoteWaitKey, null) ?? createEmoteWait()
}
