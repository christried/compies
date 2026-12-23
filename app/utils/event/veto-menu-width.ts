// How wide the Veto bar's „Mehr“ menu opens (#1111), so it never lies over the Clip's player: YouTube forbids covering it (#509). Pure, so it can be tested without a
// layout engine: the caller measures. The menu hangs above the bar's left edge; it is full width where it is clear of the Clip as it is (no Clip, a tall window),
// else as wide as the room left of the Clip. Null when that is too narrow for its lines: the caller then opens the sheet.
const GAP = 12
export const VETO_MENU_WIDTH = 320
const MIN_WIDTH = 240

export function vetoMenuWidth({ menu, clip }: {
  menu: { top: number, left: number }
  /** The Clip's box while a player shows in it, else null. */
  clip: { bottom: number, left: number } | null
}): number | null {
  if (!clip || menu.top >= clip.bottom + GAP) return VETO_MENU_WIDTH
  const room = clip.left - GAP - menu.left
  return room >= MIN_WIDTH ? Math.min(VETO_MENU_WIDTH, room) : null
}
