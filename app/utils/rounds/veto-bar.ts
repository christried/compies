import type { OwnVetoView } from '~~/shared/stage'

// What the Veto bar and its button show for a Player's Party (#231, review 0.7 F4, reference App Spielrunde „Clip + Veto-Fenster“,
// „Eigenes Veto versiegelt“).

/**
 * The Party's state in the Veto window: it may veto (`ready`), it cast (`cast`: the caster and a teammate see the same, #355), no Veto is left (`none`), or
 * the game is its own pick (`ownPick`, Loser's Pick #1064: the picking Party has no Veto on it, story 31).
 */
export type VetoBarState = 'ready' | 'cast' | 'none' | 'ownPick'

/**
 * Whether the Veto action shows for this Party: it cast already, may cast, has none left, or picked the game itself (the bar then says why it has no
 * Veto). A Party that cannot cast for another reason (the window is closed, no Session runs) has no action, and with it no bar.
 */
export function vetoActionShown(own: OwnVetoView | null): own is OwnVetoView {
  return own !== null && (own.cast || own.rejection === null || own.rejection === 'no_vetoes_left' || own.rejection === 'own_pick')
}

/** The state of the viewer's Party, from the read's own part. */
export function vetoBarState(own: OwnVetoView): VetoBarState {
  if (own.cast) return 'cast'
  if (own.rejection === 'own_pick') return 'ownPick'
  return own.rejection === 'no_vetoes_left' ? 'none' : 'ready'
}

/** The time left as `m:ss`, for the bar's clock. */
export function clockText(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
