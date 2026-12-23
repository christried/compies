import { onScopeDispose, ref } from 'vue'
import { CORNER_MAX, cornerBottom, flightLook, LANE_JITTER_PX, laneCentre, laneCount, pickLane, type PlayerBox } from '~/utils/emote/emote-flight'
import { emoteSeen } from '~/utils/emote/emote-seen'
import type { EmoteId } from '~~/shared/emote'

/** Whose Emote it is, as the page's read has them: the Profile picture that flies with it. */
export interface EmoteSender { id: string, name: string, image: string | null }

/** One Emote the page is drawing: a flight on its lane, or under Reduced motion a calm one in the Emote corner. */
export interface FlyingEmoteEntry {
  key: number
  emote: EmoteId
  user: EmoteSender
  /** Under Reduced motion: no flight, the Emote corner. */
  calm: boolean
  /** The sizes it was drawn with: from md up, or below. */
  wide: boolean
  /** The x of the flight's centre: its lane's, with the jitter. 0 for a calm one. */
  x: number
  /** The side its sway starts on. */
  startRight: boolean
}

/** What the flights fly around, measured in the document: the YouTube player's box while a Clip shows one, and how far above the window's bottom the Emote corner sits. */
export interface EmoteGround { player: PlayerBox | null, cornerBottom: number }

interface Options {
  /** The viewer's own Tour is up. */
  tour: () => boolean
  /** The sender in the page's read, or nothing where it does not know them. */
  sender: (userId: string) => EmoteSender | undefined
  /** The window is md or wider. */
  wide: () => boolean
  /** Reduced motion, by the device or the setting. */
  calm: () => boolean
  /** `Math.random`, for a test to fix the lane. */
  random?: () => number
}

/**
 * The Emotes the Event page is drawing (#1027, spec #1029 § Flying Emotes; 21-spieleabend § EmoteSky). `fly` decides on arrival whether one is drawn (`emoteSeen`) and picks
 * its lane; what is not drawn is dropped (false), never held for later. `done` takes one away when its flight ends. Each device picks its own lanes: nothing here is sent.
 * Under Reduced motion an Emote is calm and the last three stay; a fourth takes the oldest away at once.
 * `measure` reads the document for what `EmoteSky` needs: the player's box (`[data-emote-player]`) and the bars fixed at the bottom (`[data-emote-floor]`).
 * `measureTwice` measures again after a wait, for a player that is still moving; the wait ends with the page that asked.
 */
export function useFlyingEmotes(options: Options) {
  const flights = ref<FlyingEmoteEntry[]>([])
  const ground = ref<EmoteGround>({ player: null, cornerBottom: cornerBottom([], 0) })
  const random = options.random ?? Math.random
  /** The lanes of the last flights, oldest first: `pickLane` keeps off the newest half. */
  let recent: number[] = []
  let counter = 0

  function fly(userId: string, emote: EmoteId): boolean {
    const user = options.sender(userId)
    const calm = options.calm()
    const wide = options.wide()
    const seen = emoteSeen({
      hidden: document.visibilityState === 'hidden',
      tour: options.tour(),
      known: user !== undefined,
      // The corner holds three by itself: the cap is the air's.
      flying: calm ? 0 : flights.value.filter(flight => !flight.calm).length,
      cap: flightLook(wide).cap,
    })
    if (!seen || !user) return false
    counter += 1
    if (calm) {
      const corner = [...flights.value.filter(flight => flight.calm), { key: counter, emote, user, calm, wide, x: 0, startRight: false }].slice(-CORNER_MAX)
      flights.value = [...flights.value.filter(flight => !flight.calm), ...corner]
      return true
    }
    const lanes = laneCount(window.innerWidth, wide)
    const lane = pickLane(lanes, recent, random)
    recent = [...recent, lane].slice(-lanes)
    flights.value.push({ key: counter, emote, user, calm, wide, x: laneCentre(lane, wide) + (random() * 2 - 1) * LANE_JITTER_PX, startRight: random() >= 0.5 })
    return true
  }

  function done(key: number) {
    flights.value = flights.value.filter(flight => flight.key !== key)
  }

  function measure() {
    const player = document.querySelector('[data-emote-player]')?.getBoundingClientRect()
    // A bar that is not shown (`display: none` at this width) has no box, and one that is not at the bottom (the Veto bar of a phone held sideways is a column on the right)
    // is not in the corner's way.
    const tops = [...document.querySelectorAll('[data-emote-floor]')].map(bar => bar.getBoundingClientRect())
      .filter(box => box.height > 0 && box.top > window.innerHeight / 2).map(box => box.top)
    ground.value = {
      player: player && player.width > 0 && player.height > 0 ? { left: player.left, top: player.top, right: player.right, bottom: player.bottom } : null,
      cornerBottom: cornerBottom(tops, window.innerHeight),
    }
  }

  let again: ReturnType<typeof setTimeout> | undefined
  function measureTwice(waitMs: number) {
    clearTimeout(again)
    measure()
    again = setTimeout(measure, waitMs)
  }
  // Silent outside a scope: a test calls the composable on its own.
  onScopeDispose(() => clearTimeout(again), true)

  return { flights, ground, fly, done, measure, measureTwice }
}
