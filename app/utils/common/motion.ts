import { MD_QUERY } from '../../composables/common/useMediaQuery'
import { SWAY_DEG, SWAY_PX } from '../emote/emote-flight'
import { EMOTE_PAGE_WAIT_MS } from '~~/shared/emote'

/** Whether motion is reduced, by the device or the in-app setting: the tokens put it in `--cp-motion` for JS. */
export function reducedMotion() {
  return getComputedStyle(document.documentElement).getPropertyValue('--cp-motion').trim() === 'reduced'
}

/** A duration or easing token (`--cp-dur-slow`, `--cp-ease-out`) for the Web Animations API, with a fallback when the stylesheet has none. */
export function motionToken(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

const CSS_TIME = /^\s*(-?\d*\.?\d+)\s*(ms|s)\s*$/i

/** A CSS `<time>` in milliseconds, or undefined when the value is not one. */
function parseMs(value: string): number | undefined {
  const match = CSS_TIME.exec(value)
  if (!match) return undefined
  const amount = Number(match[1])
  return match[2]?.toLowerCase() === 's' ? amount * 1000 : amount
}

/**
 * A duration token in milliseconds. The production CSS is minified, which writes `360ms` as `.36s`, and `parseFloat` read that as 0.36 ms: every
 * Web Animation ran at once (#370). Both spellings give 360; a value that is not a time takes the fallback.
 */
export function motionMs(name: string, fallback: string): number {
  return parseMs(motionToken(name, fallback)) ?? parseMs(fallback) ?? 0
}

/** The landing of an avatar that took a new place, by an own drop, the menu or somebody else's move (04-motion § Avatar: `scale .6→1.12→1`). */
export function pop(element: Element): void {
  const picture = element.firstElementChild
  if (!picture || reducedMotion() || typeof picture.animate !== 'function') return
  picture.animate(
    [{ transform: 'scale(.6)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
    { duration: 340, easing: motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)') },
  )
}

/** A Team name that arrived or changed (#439): the composed name pops in `dur-slow` on `ease-pop`, the scale of `pop` on the name's own element. Nothing under reduced motion. */
export function namePop(element: Element): void {
  if (reducedMotion() || typeof element.animate !== 'function') return
  element.animate(
    [{ transform: 'scale(.6)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
    { duration: motionMs('--cp-dur-slow', '360ms'), easing: motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)') },
  )
}

/**
 * Compibert's party hat appearing on an open page (04-motion § Compibert, #38): scale 0→1 and rotation −12°→0 from the brim (the art group's
 * origin is the hat base, 05-assets), `--cp-dur-base`, `--cp-ease-pop`. Nothing under reduced motion: the hat is simply there.
 */
export function hatPop(element: Element): void {
  if (reducedMotion() || typeof element.animate !== 'function') return
  element.animate(
    [{ transform: 'scale(0) rotate(-12deg)' }, { transform: 'scale(1) rotate(0deg)' }],
    { duration: motionMs('--cp-dur-base', '220ms'), easing: motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)') },
  )
}

/**
 * A Message that arrived in the Chat (#761, 02-components § ChatPanel: „new message `y 8→0, fade` `dur-base`“): it rises 8 px into place while it fades in. 04-motion has no Chat entry, so the curve
 * is the UI default `--cp-ease-out`, as for every UI enter. Under reduced motion the opacity alone (04-motion § UI enters: „Reduced: opacity only“), in the same time.
 * Returns the animation, or nothing where an element cannot animate.
 */
export function chatRise(element: Element): Animation | undefined {
  if (typeof element.animate !== 'function') return undefined
  const options = { duration: motionMs('--cp-dur-base', '220ms'), easing: motionToken('--cp-ease-out', 'cubic-bezier(.16,1,.3,1)'), fill: 'both' } as const
  if (reducedMotion()) return element.animate([{ opacity: 0 }, { opacity: 1 }], options)
  return element.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }], options)
}

/** How long the crossfade of a finished Event's uncovered wheel runs under reduced motion (21-spieleabend § FinishedWheel › Motion). */
const WHEEL_FLIP_FADE_MS = 200

/**
 * The uncover of a finished Event's wheel, when the block appears live (#1031, 21-spieleabend § FinishedWheel › Motion, 04-motion „Reveal transform“): a slice's
 * placeholder flips away, 300 ms on `--cp-ease-in` from scaleY 1 to 0 (the flip to 90°), and its real name flips back in after it, 300 ms on `--cp-ease-pop`
 * from 0 to 1; each slice starts `--cp-stagger` after the one before, at most `--cp-stagger-max` late. Reduced: the two crossfade in 200 ms, linear, every
 * slice at once. Returns the animations, none where an element cannot animate.
 */
export function wheelLabelFlip(outgoing: Element, incoming: Element, index: number): Animation[] {
  if (typeof outgoing.animate !== 'function' || typeof incoming.animate !== 'function') return []
  if (reducedMotion()) {
    const options = { duration: WHEEL_FLIP_FADE_MS, easing: 'linear', delay: 0, fill: 'both' } as const
    return [outgoing.animate([{ opacity: 1 }, { opacity: 0 }], options), incoming.animate([{ opacity: 0 }, { opacity: 1 }], options)]
  }
  const half = 300
  const delay = Math.min(index * motionMs('--cp-stagger', '40ms'), motionMs('--cp-stagger-max', '400ms'))
  return [
    outgoing.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(0)' }], { duration: half, easing: motionToken('--cp-ease-in', 'cubic-bezier(.7,0,.84,0)'), delay, fill: 'both' }),
    incoming.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: half, easing: motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)'), delay: delay + half, fill: 'both' }),
  ]
}

/** How long the Battle replay's still frames cross-fade (05-assets § Battle replay storyboard: „still frames with a 0.2 s crossfade“). */
const FRAME_FADE_MS = 200
/** The still copy each element is fading out, so a quick second change starts from the first's copy gone. */
const frameCopies = new WeakMap<Element, HTMLElement>()

/**
 * Cross-fades `element` from how it looks now to how it looks after the caller's change (the Battle replay's calm frames, #684): a still copy of
 * it, laid over it, fades out in 200 ms, linear, and goes. Call it just before the change; `element` is positioned (the copy is its last child).
 * The copy is inert, hidden from assistive technology and carries no `id` or `data-*` hook, so nothing finds it twice. Opacity only, so reduced
 * motion keeps it. Returns the animation, none where an element cannot animate.
 */
export function crossfadeFrame(element: HTMLElement): Animation | undefined {
  if (typeof element.animate !== 'function') return undefined
  frameCopies.get(element)?.remove()
  const copy = element.cloneNode(true) as HTMLElement
  for (const node of [copy, ...copy.querySelectorAll('*')]) {
    for (const { name } of [...node.attributes]) if (name === 'id' || name.startsWith('data-')) node.removeAttribute(name)
  }
  copy.setAttribute('aria-hidden', 'true')
  copy.inert = true
  // Over the element's own border box, above everything in it.
  Object.assign(copy.style, { position: 'absolute', inset: `${-element.clientTop}px ${-element.clientLeft}px`, zIndex: '8', pointerEvents: 'none' })
  element.appendChild(copy)
  frameCopies.set(element, copy)
  const animation = copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FRAME_FADE_MS, easing: 'linear', fill: 'forwards' })
  const done = () => {
    copy.remove()
    if (frameCopies.get(element) === copy) frameCopies.delete(element)
  }
  animation.onfinish = done
  animation.oncancel = done
  return animation
}

// Emotes (21-spieleabend § 04-motion addition › Emote flight, #1027). Web Animations, not GSAP (ADR 0015): a picture that flies once and is gone.

/** The tracks of a flight run on three nested elements, so they do not fight over one `transform`: the path and the opacity, the sway, the pop. */
export interface FlightParts { outer: Element, sway: Element, pop: Element }

const px = (value: number) => `${Math.round(value * 100) / 100}px`

/**
 * An Emote flying up the page with its sender's picture. `outer` runs the path (`flightPath`: the `translateY` of its top edge), linear, and the opacity: in over the first
 * 6 %, out over the last 30 %. `pop` scales .6 → 1 in 240 ms on `--cp-ease-pop`. `sway` swings −10 → 10 px and −6° → 6° on `--cp-ease-io`, three times there and back, each
 * a third of the full flight (`swayMs`, also for a shortened flight, so every flight sways at the same pace), starting on the right when `startRight`.
 * Returns the path's animation (its `finished` ends the flight), or nothing where an element cannot animate. Reduced motion has no flight: `emoteCorner`.
 */
export function emoteFlight(parts: FlightParts, path: { from: number, to: number, duration: number }, { swayMs, startRight }: { swayMs: number, startRight: boolean }): Animation | undefined {
  if (typeof parts.outer.animate !== 'function') return undefined
  const at = (share: number) => `translateY(${px(path.from + (path.to - path.from) * share)})`
  parts.pop.animate([{ transform: 'scale(.6)' }, { transform: 'scale(1)' }], { duration: 240, easing: motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)'), fill: 'both' })
  parts.sway.animate(
    [{ transform: `translateX(${-SWAY_PX}px) rotate(${-SWAY_DEG}deg)` }, { transform: `translateX(${SWAY_PX}px) rotate(${SWAY_DEG}deg)` }],
    { duration: swayMs / 3, iterations: 3, direction: startRight ? 'alternate-reverse' : 'alternate', easing: motionToken('--cp-ease-io', 'cubic-bezier(.65,0,.35,1)'), fill: 'both' },
  )
  return parts.outer.animate([
    { transform: at(0), opacity: 0, offset: 0 },
    { transform: at(0.06), opacity: 1, offset: 0.06 },
    { transform: at(0.7), opacity: 1, offset: 0.7 },
    { transform: at(1), opacity: 0, offset: 1 },
  ], { duration: path.duration, easing: motionToken('--cp-ease-linear', 'linear'), fill: 'both' })
}

/**
 * A flight in the air when the Clip's player opens in its way: its path stops where it is and it fades in `--cp-dur-fast` (140 ms), linear. Returns the fade, whose end is
 * the flight's.
 */
export function emoteCut(outer: Element, path: Animation | undefined): Animation | undefined {
  path?.pause()
  if (typeof outer.animate !== 'function') return undefined
  return outer.animate([{ opacity: 0 }], { duration: motionMs('--cp-dur-fast', '140ms'), easing: 'linear', fill: 'forwards' })
}

/** An Emote in the corner under Reduced motion (21-spieleabend § 04-motion › Emote flight, Reduced): a hold of 1.6 s and out for 200 ms, after its fade-in of `--cp-dur-fast`. */
const EMOTE_CORNER_HOLD_MS = 1600
const EMOTE_CORNER_OUT_MS = 200

/** The corner's fade-in, from the token. */
const emoteCornerInMs = () => motionMs('--cp-dur-fast', '140ms')

/** The length of an Emote in the corner: the fade-in of the token, the hold and the fade-out (1940 ms with the tokens of today). */
export const emoteCornerMs = () => emoteCornerInMs() + EMOTE_CORNER_HOLD_MS + EMOTE_CORNER_OUT_MS

/**
 * The calm variant of the flight: the Emote and its sender's picture appear in the Emote corner, hold and fade, with opacity alone and linear: no path, no sway, no scale.
 * Returns the animation, or nothing where an element cannot animate.
 */
export function emoteCorner(element: Element): Animation | undefined {
  if (typeof element.animate !== 'function') return undefined
  const fadeIn = emoteCornerInMs()
  const total = emoteCornerMs()
  return element.animate([
    { opacity: 0, offset: 0 },
    { opacity: 1, offset: fadeIn / total },
    { opacity: 1, offset: (fadeIn + EMOTE_CORNER_HOLD_MS) / total },
    { opacity: 0, offset: 1 },
  ], { duration: total, easing: 'linear', fill: 'both' })
}

/**
 * The sender's avatar on the Game board when their Emote takes off (21-spieleabend § EmoteSky › Accessibility): `scale 1 → 1.06 → 1` in `--cp-dur-base` on `--cp-ease-pop`, so the
 * board still shows who sent it. On the picture, as `pop` is. Nothing under reduced motion.
 */
export function emotePop(element: Element): void {
  const picture = element.firstElementChild
  if (!picture || reducedMotion() || typeof picture.animate !== 'function') return
  picture.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }],
    { duration: motionMs('--cp-dur-base', '220ms'), easing: motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)') },
  )
}

/**
 * The ring of a tapped Emote button draining over the page's wait, `EMOTE_PAGE_WAIT_MS` (02-components § EmoteBar: „ring stroke-dashoffset linear 2 s“; the margin of #848 makes it 2.15 s, so the ring and the buttons agree): the circle's `pathLength` is 1, so the
 * dash offset runs 0 → 1. It plays under reduced motion too: the ring is information (the hold-to-confirm precedent, 04-motion: „identical fill“). The wait itself is
 * the bar's timer, not this animation. `elapsedMs`: how much of the wait has passed, for a ring that mounts part-way through it (a Clip that opens in the wait, #1034); it starts there.
 */
export function emoteRing(element: Element, elapsedMs = 0): void {
  if (typeof element.animate !== 'function') return
  element.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: 1 }], { duration: EMOTE_PAGE_WAIT_MS, easing: 'linear', ...(elapsedMs > 0 ? { delay: -elapsedMs } : {}) })
}

/** How an element travels: `glide` to a new place, `bounce` back after a refusal. */
export type GlideKind = 'glide' | 'bounce'

/** Where an element sits and where it sat. A move from `from` to `to` is a Flip: the element is at `to`, drawn from `from` first, a glide with 0.36 s `EASE.pop` (04-motion § Avatar, #208). */
export function glide(element: Element, from: Pick<DOMRect, 'left' | 'top'>, to: Pick<DOMRect, 'left' | 'top'>, kind: GlideKind = 'glide'): void {
  if (reducedMotion() || typeof element.animate !== 'function') return
  const dx = from.left - to.left
  const dy = from.top - to.top
  if (dx === 0 && dy === 0) return
  const duration = kind === 'bounce' ? motionMs('--cp-dur-slower', '600ms') : motionMs('--cp-dur-slow', '360ms')
  const easing = kind === 'bounce' ? motionToken('--cp-ease-spring', 'cubic-bezier(.5,1.8,.4,.8)') : motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)')
  element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration, easing })
}

/** What a Member whose place changed gets under reduced motion instead of the glide and the pop: a short fade at the new place (04-motion § Avatar: „Reduced: position changes with a 0.14 fade“, #237). */
export function fade(element: Element): void {
  if (!reducedMotion() || typeof element.animate !== 'function') return
  element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motionMs('--cp-dur-fast', '140ms'), easing: motionToken('--cp-ease-out', 'ease-out') })
}

/**
 * What a stage block that rose gets under reduced motion instead of the glide (04-motion § UI enters: „Reduced: opacity only“, #441): a 0.14 s fade at its new place, held at 0
 * until it starts. The caller decides whether it plays (reduced motion, a tab somebody watches): a hidden tab moves with no animation at all.
 */
export function riseFade(element: Element): void {
  if (typeof element.animate !== 'function') return
  element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motionMs('--cp-dur-fast', '140ms'), easing: motionToken('--cp-ease-out', 'ease-out'), fill: 'backwards' })
}

// The Veto window (04-motion § Veto window, #231). Under reduced motion each of these is a 0.2 s fade at the same moment: no stagger, no delay (F10).
// The Standings' pills and stamp (#276) follow the same rule.

/** The fade every Veto-window animation becomes under reduced motion: 0.2 s, with no delay. */
const REDUCED_FADE_MS = 200

/** Runs an animation of a stamp or a pill, or under reduced motion the 0.2 s fade at once (the tiles and stamps show at the same moment). */
function animateOrFade(element: Element, keyframes: Keyframe[], options: { duration: number, delay?: number, easing: string }): void {
  if (typeof element.animate !== 'function') return
  if (reducedMotion()) element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: REDUCED_FADE_MS, easing: motionToken('--cp-ease-out', 'ease-out'), fill: 'backwards' })
  else element.animate(keyframes, { ...options, fill: 'backwards' })
}

/** The seal stamp when the own Party's Veto is cast: `scale 2→1, rotation −8°`, 0.3 s `EASE.pop` (the handoff's back.out). */
export function sealStamp(element: Element): void {
  animateOrFade(element, [{ transform: 'rotate(-8deg) scale(2)', opacity: 0 }, { transform: 'rotate(-8deg) scale(1)', opacity: 1 }], { duration: 300, easing: motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)') })
}

/** A Party's tile at the reveal: `rotateY 90°→0` (perspective 600), 0.42 s `EASE.out`, each tile 0.08 s after the one before it. */
export function revealTile(element: Element, index: number): void {
  animateOrFade(element, [{ transform: 'perspective(600px) rotateY(90deg)' }, { transform: 'perspective(600px) rotateY(0deg)' }], { duration: 420, delay: index * 80, easing: motionToken('--cp-ease-out', 'cubic-bezier(.16,1,.3,1)') })
}

/** The „VETO“ stamp on a tile: `scale 2.2→.9→1, rotation −8°`, 0.52 s, 0.3 s after the tiles start to turn. */
export function vetoStamp(element: Element): void {
  animateOrFade(element, [{ transform: 'rotate(-8deg) scale(2.2)', opacity: 0, offset: 0 }, { transform: 'rotate(-8deg) scale(.9)', opacity: 1, offset: 0.6 }, { transform: 'rotate(-8deg) scale(1)', opacity: 1, offset: 1 }], { duration: 520, delay: 300, easing: motionToken('--cp-ease-out', 'cubic-bezier(.16,1,.3,1)') })
}

/** The timer's tick in the last ten seconds: `scale 1.12→1`, 0.26 s `EASE.snap`. A reduced-motion page does not pulse. */
export function clockTick(element: Element): void {
  if (reducedMotion() || typeof element.animate !== 'function') return
  element.animate([{ transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 260, easing: motionToken('--cp-ease-snap', 'cubic-bezier(.2,0,0,1)') })
}

// The Countdown card (04-motion § Countdown, #340). Both pieces are Web Animations started at a time inside their span, because the instants come
// from the server clock (ADR 0013): a viewer who is a little late joins the animation where it stands, and one who is too late gets the steady view.

/** One second of the last ten ticks: `scale 1→1.14→1` in `dur-base`, `EASE.pop` per segment, started `intoMs` into its span (the time already spent in this second). A boundary seen `dur-base` or more late, or not yet reached, plays nothing: the steady frame is right. */
export function countdownTick(element: Element, intoMs: number): void {
  if (reducedMotion() || typeof element.animate !== 'function') return
  const duration = motionMs('--cp-dur-base', '220ms')
  if (intoMs < 0 || intoMs >= duration) return
  const easing = motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)')
  const animation = element.animate([{ transform: 'scale(1)', easing }, { transform: 'scale(1.14)', offset: 0.5, easing }, { transform: 'scale(1)' }], { duration })
  animation.currentTime = intoMs
}

/** The elements the zero burst moves: the last second's ghost, the tile, the two shock outlines, the digits' wrapper, the stamp and the card. */
interface CountdownBurstParts { ghost: Element, tile: Element, ringA: Element, ringB: Element, digits: Element, stamp: Element, card: Element }

/** The burst's end: the stamp's resting transform (it is centred by the transform, so its keyframes carry the translate) and the card's error shadow. */
const BURST_STAMP_REST = 'translate(-50%, -50%) rotate(-6deg) scale(1)'
const BURST_CARD_SHADOW = '6px 6px 0 var(--cp-error)'

/** One of the burst's seven animations: what it moves, its keyframes, and when and how it runs. */
interface BurstTrack { el: Element, frames: Keyframe[], delay: number, duration: number, easing: string }

/**
 * The zero burst, 0.76 s at the default tokens (04-motion § Countdown): seven tracks that start together `elapsedMs` after the Countdown's end (each is
 * sought to it, so a client up to 0.76 s late joins in the middle). `fill: 'backwards'` holds each track's first frame through its delay. Its end is the
 * steady „Zeit ist um“ view, so nothing snaps. It plays nothing when motion is reduced, before zero, or at the end of its longest track (read from the
 * tokens it uses, not a constant), and says whether it played. The caller decides only whether the viewer saw the last second.
 */
export function countdownBurst(parts: CountdownBurstParts, elapsedMs: number): boolean {
  if (reducedMotion()) return false
  const fast = motionMs('--cp-dur-fast', '140ms')
  const base = motionMs('--cp-dur-base', '220ms')
  const slow = motionMs('--cp-dur-slow', '360ms')
  const slower = motionMs('--cp-dur-slower', '600ms')
  const easeIn = motionToken('--cp-ease-in', 'cubic-bezier(.7,0,.84,0)')
  const easeOut = motionToken('--cp-ease-out', 'cubic-bezier(.16,1,.3,1)')
  const easePop = motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)')
  const easeSnap = motionToken('--cp-ease-snap', 'cubic-bezier(.2,0,0,1)')
  const ring: Keyframe[] = [{ transform: 'scale(1, 1)', opacity: 1 }, { transform: 'scale(1.12, 1.4)', opacity: 0 }]
  const tracks: BurstTrack[] = [
    { el: parts.ghost, frames: [{ transform: 'scale(1.315)', opacity: 1 }, { transform: 'scale(1.644)', opacity: 0 }], delay: 0, duration: fast, easing: easeIn },
    { el: parts.tile, frames: [{ transform: 'scale(1)', offset: 0 }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)', offset: 1 }], delay: 0, duration: slow, easing: easeOut },
    { el: parts.ringA, frames: ring, delay: 0, duration: slower, easing: easeOut },
    { el: parts.ringB, frames: ring, delay: 160, duration: slower, easing: easeOut },
    { el: parts.digits, frames: [{ transform: 'scale(1.4)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], delay: 80, duration: base, easing: easeOut },
    { el: parts.stamp, frames: [{ transform: 'translate(-50%, -50%) rotate(-14deg) scale(2.4)', opacity: 0 }, { transform: BURST_STAMP_REST, opacity: 1 }], delay: 200, duration: slow, easing: easePop },
    { el: parts.card, frames: [{ boxShadow: 'var(--cp-shadow-stage, var(--cp-shadow-card))' }, { boxShadow: BURST_CARD_SHADOW }], delay: 200, duration: base, easing: easeSnap },
  ]
  const end = Math.max(...tracks.map(track => track.delay + track.duration))
  if (elapsedMs < 0 || elapsedMs >= end) return false
  let played = false
  for (const { el, frames, delay, duration, easing } of tracks) {
    if (typeof el.animate !== 'function') continue
    const animation = el.animate(frames, { duration, delay, easing, fill: 'backwards' })
    animation.currentTime = elapsedMs
    played = true
  }
  return played
}

// The Standings in motion (04-motion § Leaderboard, #276). The rows' glide is Vue's move transition on the Leaderboard's `tbody` group (`lb-swap`),
// the count is CpNum's (`lb-count`); these are the pieces drawn by the Web Animations API.

/** A Party's delta pill (`scale .3→1.15→1`, 0.42 s `EASE.pop`, 0.3 s after the news; under reduced motion a 0.2 s fade). */
export function deltaPop(element: Element): void {
  animateOrFade(element, [{ transform: 'scale(.3)', opacity: 0, offset: 0 }, { transform: 'scale(1.15)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1, offset: 1 }], { duration: 420, delay: 300, easing: motionToken('--cp-ease-pop', 'cubic-bezier(.34,1.56,.64,1)') })
}

/** The stamp's delay in ms after the sequence starts: `lb-winner` plays with it (#741). Under reduced motion the stamp is a fade with no delay. */
export const STAMP_DELAY_MS = 520

/** How long a number's count-up lasts (`CpNum`); `lb-count` ticks along it (#741). */
export const countDurationMs = () => motionMs('--cp-dur-slower', '600ms')

/** The winner's stamp (`scale 2→.9→1`, rotation 8°, 0.48 s, 0.52 s after the news, on the curve `DS Scoring` draws it with; under reduced motion a 0.2 s fade, still rotated). */
export function winnerStamp(element: Element): void {
  animateOrFade(element, [{ transform: 'rotate(8deg) scale(2)', opacity: 0, offset: 0 }, { transform: 'rotate(8deg) scale(.9)', opacity: 1, offset: 0.7 }, { transform: 'rotate(8deg) scale(1)', opacity: 1, offset: 1 }], { duration: 480, delay: STAMP_DELAY_MS, easing: motionToken('--cp-ease-snap', 'cubic-bezier(.2,0,0,1)') })
}

/** What a row whose rank changed gets under reduced motion instead of the glide: its cells tint with the primary colour and fade back in 0.2 s (04-motion: „rows reorder instantly with a 0.2 highlight“). */
export function highlightRow(row: Element): void {
  if (!reducedMotion()) return
  for (const cell of row.children) {
    if (typeof cell.animate !== 'function') return
    cell.animate([{ backgroundColor: 'color-mix(in srgb, var(--cp-primary) 35%, var(--cp-surface))' }, { backgroundColor: 'var(--cp-surface)' }], { duration: REDUCED_FADE_MS, easing: 'linear' })
  }
}

// The page's reflow (#276, F4 of the s5 check): what moves because something above it left or arrived. 04-motion has no entry for a list or block reflow;
// it follows the entry the page's blocks already glide by, „UI enters“ (the banner: `EASE.out`), over the slow duration. A UI move never overshoots
// (04-motion: „UI … never overshoot“): `lb-swap`'s spring is for the Leaderboard's rows. The element ends on its laid-out place, so nothing snaps at the end.

/** The page's blocks glide to their new place (the Round cards: `CARD_REFLOW_CLASS`): a transform over `dur-slow` on `ease-out`, and at once under reduced motion (04-motion § UI enters: „Reduced: opacity only“). */
export const REFLOW_CLASS = 'transition-transform dur-slow ease-out motion-reduce:transition-none reduced:transition-none'

/** One frame on top of the move, so what waits for a block's arrival starts after the last frame of its glide (or fade) and not on it (#442). */
export const SETTLE_MS = 50

/** How long a block that rose takes to be in place (#442): the glide (`REFLOW_CLASS`: `dur-slow`), under reduced motion the fade (`riseFade`: `dur-fast`), plus SETTLE_MS. */
export function riseSettleMs(): number {
  return (reducedMotion() ? motionMs('--cp-dur-fast', '140ms') : motionMs('--cp-dur-slow', '360ms')) + SETTLE_MS
}

/**
 * The cards of a list that can cross it (the Round cards in a two-column grid: the second Result sends Round 3 540 px to the other side) glide on the in-out curve
 * over the slower duration, the UI's own tokens with no overshoot. On `REFLOW_CLASS`'s steep ease-out that move is 150 px in its first 60 fps frame, which reads
 * as a jump; on this one it is 43 px at most (0.8 review, F5). Reduced motion: at once.
 */
export const CARD_REFLOW_CLASS = 'transition-transform dur-slower ease-io motion-reduce:transition-none reduced:transition-none'

/**
 * A tab nobody is looking at stays calm (#276): a change read while the page is hidden moves the rows and blocks at once, so the glide does not start
 * when the Member returns (the browser holds a hidden page's transitions at their start). Evaluated with each render, which is when Vue plans the move:
 * `:move-class="unwatched() ? undefined : …"`.
 */
export const unwatched = () => import.meta.client && document.visibilityState === 'hidden'

/** Where an element sits in its list, against the list's padding box. */
interface Place { top: number, left: number, width: number, height: number }

/** Exact, not rounded: `offsetTop` rounds, and a leaver 0.2 px off its place gets a 0 s transition from Vue's move step, which cuts its fade (0.8 review, F5). */
function measure(element: HTMLElement, list: Element | null): Place {
  const rect = element.getBoundingClientRect()
  const origin = list?.getBoundingClientRect()
  return { top: rect.top - (origin?.top ?? 0) - (list?.clientTop ?? 0), left: rect.left - (origin?.left ?? 0) - (list?.clientLeft ?? 0), width: rect.width, height: rect.height }
}

/** Where the children of a list stood when the render's first leaver was pinned; dropped as soon as the render is done (the patch is synchronous). */
let places: WeakMap<Element, Place> | null = null

/**
 * Where `element` stands in the layout the render began with. Vue calls `before-leave` for each leaver in turn, and every pin takes a card out of the flow, so the
 * cards after it move up: measured then, a second leaver would be pinned one cell off, and Vue's move transition (which takes it for a card that moved) would
 * drag it across the grid while it fades. So the first call measures the whole list, before it changes anything.
 */
function placeOf(element: HTMLElement): Place {
  if (places === null) {
    const measured = new WeakMap<Element, Place>()
    for (const sibling of element.parentElement?.children ?? []) {
      if (sibling instanceof HTMLElement) measured.set(sibling, measure(sibling, element.parentElement))
    }
    places = measured
    queueMicrotask(() => {
      places = null
    })
  }
  return places.get(element) ?? measure(element, element.parentElement)
}

/**
 * `@before-leave` of a `TransitionGroup` whose leaver must not push its siblings around while it fades (Vue's documented pattern): it is pinned where it
 * is and leaves the layout in the very flush that starts its fade. Vue keeps a leaver in the layout until its fade ends and removes it outside any flush,
 * so the blocks below would jump once, unmeasured, and no move transition could play. The leaver's parent must be `relative` (its place is against it).
 * It is `inert` while it fades: no pointer, no focus. Under reduced motion it is gone at once (there is no fade to cover the jump), and so in a hidden tab,
 * where the browser runs no frame: Vue starts the fade on one, and the leaver would sit over its neighbours until the Member returns.
 */
export function leaveInPlace(element: Element): void {
  if (!(element instanceof HTMLElement)) return
  const { top, left, width, height } = placeOf(element)
  element.style.position = 'absolute'
  element.style.top = `${top}px`
  element.style.left = `${left}px`
  element.style.width = `${width}px`
  element.style.height = `${height}px`
  element.inert = true
  if (reducedMotion() || unwatched()) element.style.display = 'none'
}

// The Sheet (04-motion § UI enters, 02-components § Sheet, #348). Web Animations, not GSAP (ADR 0015): `AppSheet` is on nearly every page, and the
// exact `--cp-ease-*` curves are CSS tokens. The panel slides (`dur-slow` in, `dur-base` out), the overlay fades (`dur-fast`); under reduced motion both
// only fade over `dur-fast`, with no transform. UI never overshoots.

/** The two parts of a Sheet that move: the dimmed overlay and the panel (the `role="dialog"` section). */
export interface SheetParts { overlay: Element, panel: Element }

/** Where a Sheet comes from: the side from md up (`AppSheet`'s own breakpoint, `MD_QUERY`), else the bottom. */
export function sheetSide(): 'right' | 'bottom' {
  return typeof window.matchMedia === 'function' && window.matchMedia(MD_QUERY).matches ? 'right' : 'bottom'
}

/** The axis the panel slides along: from the side it moves in x, from the bottom in y. */
const sheetAxis = () => (sheetSide() === 'right' ? 'translateX' : 'translateY')

/** The Sheet's enter: the panel slides in from its side, the overlay fades in. Nothing waits for it. */
export function sheetEnter(parts: SheetParts): void {
  if (typeof parts.panel.animate !== 'function') return
  const easing = motionToken('--cp-ease-out', 'cubic-bezier(.16,1,.3,1)')
  const fade = motionMs('--cp-dur-fast', '140ms')
  if (reducedMotion()) {
    for (const part of [parts.overlay, parts.panel]) part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fade, easing, fill: 'backwards' })
    return
  }
  const axis = sheetAxis()
  parts.panel.animate([{ transform: `${axis}(100%)` }, { transform: `${axis}(0)` }], { duration: motionMs('--cp-dur-slow', '360ms'), easing, fill: 'backwards' })
  parts.overlay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fade, easing, fill: 'backwards' })
}

/**
 * The Sheet's exit. Resolves when both parts are out: when their animations finish, at the latest after the longer duration + 50 ms (a backgrounded tab
 * may never finish one), and at once where nothing can animate (no `animate`, a hidden tab). `forwards` holds the last frame until the caller removes the
 * element, so nothing flashes back.
 */
export function sheetLeave(parts: SheetParts): Promise<void> {
  if (typeof parts.panel.animate !== 'function' || unwatched()) return Promise.resolve()
  const easing = motionToken('--cp-ease-in', 'cubic-bezier(.7,0,.84,0)')
  const fade = motionMs('--cp-dur-fast', '140ms')
  const fadeOut: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }]
  let panelDuration = fade
  let panelFrames = fadeOut
  if (!reducedMotion()) {
    const axis = sheetAxis()
    panelDuration = motionMs('--cp-dur-base', '220ms')
    panelFrames = [{ transform: `${axis}(0)` }, { transform: `${axis}(100%)` }]
  }
  const animations = [
    parts.panel.animate(panelFrames, { duration: panelDuration, easing, fill: 'forwards' }),
    parts.overlay.animate(fadeOut, { duration: fade, easing, fill: 'forwards' }),
  ]
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(panelDuration, fade) + 50)
    void Promise.all(animations.map(animation => animation.finished?.catch(() => {}))).then(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}

/**
 * A disclosure panel's height run (04-motion § Notizen, #729): 0 → what it measures in `--cp-dur-base` on `--cp-ease-out`, and back in `--cp-dur-fast`
 * on `--cp-ease-in`. The panel clips (`overflow-hidden`) so its content does not spill while it grows. Under reduced motion, in a hidden tab and
 * where nothing can animate it cuts: `done` is called at once. `done` ends a Transition's hook; a backgrounded tab that never finishes is let go
 * 50 ms after the duration.
 */
function heightRun(element: Element, opening: boolean, done: () => void): void {
  if (reducedMotion() || typeof element.animate !== 'function' || unwatched()) return done()
  const full = `${element.scrollHeight}px`
  const duration = motionMs(opening ? '--cp-dur-base' : '--cp-dur-fast', opening ? '220ms' : '140ms')
  const easing = opening ? motionToken('--cp-ease-out', 'cubic-bezier(.16,1,.3,1)') : motionToken('--cp-ease-in', 'cubic-bezier(.7,0,.84,0)')
  const animation = element.animate(opening ? [{ height: '0px' }, { height: full }] : [{ height: full }, { height: '0px' }], { duration, easing, fill: opening ? 'none' : 'forwards' })
  const timer = setTimeout(done, duration + 50)
  void animation.finished?.catch(() => {}).then(() => {
    clearTimeout(timer)
    done()
  })
}

export const disclosureEnter = (element: Element, done: () => void) => heightRun(element, true, done)
export const disclosureLeave = (element: Element, done: () => void) => heightRun(element, false, done)
