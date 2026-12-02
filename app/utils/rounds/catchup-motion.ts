import { motionMs, motionToken, reducedMotion } from '~/utils/common/motion'

// The motion of a catch-up turn (24-aufholjagd § 04-motion addition, linked from 04-motion § Aufholjagd): the mark of a chip or a card, a ban or
// „Kein Ban“ that lands, a pick that lands, the „Veto“ stamp of a vetoed pick, the block's title swap and the Standings' pill. Each takes its curve and
// duration from the tokens. The action bar's rise is the stylesheet's `animate-bar-in`. Nothing here loops, and nothing plays for a state the page finds
// on a load: the panels call these only for a change they saw.

const POP = 'cubic-bezier(.34,1.56,.64,1)'
const OUT = 'cubic-bezier(.16,1,.3,1)'

/** A chip of the ban marked or unmarked: its fill and border swap in `dur-fast` on `ease-snap`; reduced motion swaps at once. */
export const MARK_CHIP_CLASS = 'transition-colors dur-fast ease-snap motion-reduce:transition-none reduced:transition-none'

/**
 * A card of the pick marked or unmarked: it lifts (`translate`, the property Tailwind's `-translate-y-*` sets) with its shadow in `dur-base` on
 * `ease-out`, and its border swaps in `dur-fast` on `ease-snap`. Reduced motion swaps at once; the card then does not lift (the panel's own class).
 */
export const MARK_CARD_CLASS = '[transition:translate_var(--cp-dur-base)_var(--cp-ease-out),box-shadow_var(--cp-dur-base)_var(--cp-ease-out),border-color_var(--cp-dur-fast)_var(--cp-ease-snap)] motion-reduce:transition-none reduced:transition-none'

/** The Standings' catch-up pill comes and goes with its opacity and a scale from .9 in `dur-base` on `ease-out`; reduced motion keeps the opacity only. */
const PILL_ACTIVE = 'transition-[opacity,scale] dur-base ease-out'
const PILL_HIDDEN = 'opacity-0 scale-90 motion-reduce:scale-100 reduced:scale-100'
export const CATCHUP_PILL_TRANSITION = { enterActiveClass: PILL_ACTIVE, enterFromClass: PILL_HIDDEN, leaveActiveClass: PILL_ACTIVE, leaveToClass: PILL_HIDDEN }

/**
 * A stamp that lands: „Gebannt“ and „Kein Ban“ on a ban's result, „Veto“ on a vetoed card. The GameCard ban stamp's motion: from 2.2 times its size
 * in `dur-slow` on `ease-pop`, held at its first frame until it starts. The stamp's tilt is its own `rotate` property, so the keyframes scale only.
 * Reduced motion: the stamp fades in without a scale, `dur-base` on `ease-out`.
 */
export function catchupStamp(element: Element): void {
  if (typeof element.animate !== 'function') return
  if (reducedMotion()) {
    element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motionMs('--cp-dur-base', '220ms'), easing: motionToken('--cp-ease-out', OUT), fill: 'backwards' })
    return
  }
  element.animate([{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: motionMs('--cp-dur-slow', '360ms'), easing: motionToken('--cp-ease-pop', POP), fill: 'backwards' })
}

/** What fades in when the block's state changes: the result that takes the chips' place (the cross-fade's new side), the title that swaps. `dur-base` on `ease-out`; an opacity, so reduced motion keeps it. */
export function catchupFade(element: Element): void {
  if (typeof element.animate !== 'function') return
  element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motionMs('--cp-dur-base', '220ms'), easing: motionToken('--cp-ease-out', OUT), fill: 'backwards' })
}

type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

/**
 * A pick that lands: the result's cover is drawn where the marked card stood and moves to its place (a Flip), `dur-slow` on `ease-out`. Reduced
 * motion: nothing, the cover is at its place at once. A cover with no box yet has nothing to scale to and plays nothing.
 */
export function pickFlip(element: Element, from: Box, to: Box): void {
  if (reducedMotion() || typeof element.animate !== 'function' || to.width <= 0 || to.height <= 0) return
  const dx = from.left - to.left
  const dy = from.top - to.top
  element.animate(
    [{ transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }],
    { duration: motionMs('--cp-dur-slow', '360ms'), easing: motionToken('--cp-ease-out', OUT) },
  )
}

/**
 * A result row of a Pick & Ban reveal (#1069, 25-pick-und-ban § 04-motion addition „Reveal“): it rises 8 px and fades in over `dur-base` on `ease-out`,
 * `index` staggers (`--cp-stagger`, at most `--cp-stagger-max`) after the first. Reduced motion: the rows fade in 0.2 s together, as the tiles do.
 */
export function resultRowIn(element: Element, index: number): void {
  if (typeof element.animate !== 'function') return
  if (reducedMotion()) {
    element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 0, easing: motionToken('--cp-ease-out', OUT), fill: 'backwards' })
    return
  }
  const delay = Math.min(index * motionMs('--cp-stagger', '40ms'), motionMs('--cp-stagger-max', '400ms'))
  element.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: motionMs('--cp-dur-base', '220ms'), easing: motionToken('--cp-ease-out', OUT), delay, fill: 'backwards' })
}
