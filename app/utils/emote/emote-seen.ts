export interface EmoteSight {
  /** The tab is hidden (`document.visibilityState`). */
  hidden: boolean
  /** The viewer's own Tour is up. */
  tour: boolean
  /** The page's read knows the sender: without them there is no picture to fly with. */
  known: boolean
  /** How many flights are in the air on this device. */
  flying: number
  /** How many may be: `flightLook(wide).cap`. */
  cap: number
}

/**
 * Whether an Emote that arrives is drawn (#1027, spec #1029 § Flying Emotes): on every view of the Event page, an open Clip included, unless the tab is hidden, the viewer's
 * own Tour is up, the page's read does not know the sender yet, or the air is full (the operator's decision on #1029: 12 flights from md up, 8 below). It is decided on arrival
 * and never queued: an Emote that is not drawn is dropped, and is not drawn late when the tab comes back, the Tour ends or a flight lands.
 */
export function emoteSeen({ hidden, tour, known, flying, cap }: EmoteSight): boolean {
  return !hidden && !tour && known && flying < cap
}
