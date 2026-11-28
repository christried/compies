import { countdownState, remainingMsAt, type CountdownFacts } from '~~/shared/countdown'
import { characterCount } from '~~/shared/text'

// What the Countdown card shows at a time (#340, 13-countdown § CountdownCard). One pure function of the stored facts and the ticker's
// value: nothing here remembers when the viewer arrived, so a viewer who mounts at 7.4 s left gets the 7 row at once.

/** The tile's fill: calm (paper), running (primary), the warning of the first five of the last ten, the error of the last five and at zero. */
export type Tone = 'calm' | 'run' | 'warn' | 'err'

export interface CountdownFrame {
  view: 'ready' | 'running' | 'paused' | 'done'
  /** `ceil(max(0, left) / 1000)`; 0 when done. */
  s: number
  /** Running or paused, and 1 <= s <= 10. Never while ready, never at zero. */
  final: boolean
  /** `m:ss` with unpadded minutes, the bare seconds in the last ten, `0:00` when done. */
  text: string
  tone: Tone
  digitFg: 'on' | 'ink' | 'warning-fg' | 'error-fg'
  /** `1 + (10 - s) * 0.035` in the last ten, else 1. */
  scale: number
  /** Lit pips 0..10 while final or done (done: 0); null while the bar shows. */
  pips: number | null
  /** The bar's width, 0..1: the share left while running or paused, 1 while ready. */
  fill: number
  /**
   * In the last ten (final) and s >= WARNING_UNTIL_S: the warning colour holds. False otherwise, at zero too. Independent of the view: a paused
   * frame in the last ten has tone 'calm' (the tile stays paper) and warning true/false for its pips and digits.
   */
  warning: boolean
}

/** The last ten seconds: seconds only, the tone, the scale and the pips switch on (04-motion § Countdown). */
const FINAL_FROM_S = 10
/** How many pips the last ten draws: the template's row. */
export const PIP_COUNT = FINAL_FROM_S
/** The warning tone holds down to this second, then the error tone. */
const WARNING_UNTIL_S = 6
const SCALE_STEP = 0.035

/** Seconds as `m:ss`, unpadded minutes: the card's time and the `{time}` of its lines. */
export const countdownClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export function countdownFrame(c: CountdownFacts, atMs: number): CountdownFrame {
  const state = countdownState(c, atMs)
  const left = state === 'ended' ? 0 : remainingMsAt(c, atMs)
  const s = Math.ceil(Math.max(0, left) / 1000)

  if (state === 'ended') return { view: 'done', s: 0, final: false, text: '0:00', tone: 'err', digitFg: 'on', scale: 1, pips: 0, fill: 0, warning: false }

  const view = state
  const final = view !== 'ready' && s >= 1 && s <= FINAL_FROM_S
  const fill = view === 'ready' ? 1 : left / c.durationMs

  if (!final) {
    return { view, s, final, text: countdownClock(s), tone: view === 'running' ? 'run' : 'calm', digitFg: view === 'running' ? 'on' : 'ink', scale: 1, pips: null, fill, warning: false }
  }
  const warning = s >= WARNING_UNTIL_S
  return {
    view,
    s,
    final,
    text: String(s),
    // Paused in the last ten has no fill and no pulse: the tile stays paper and the digits carry the colour.
    tone: view === 'paused' ? 'calm' : warning ? 'warn' : 'err',
    digitFg: view === 'paused' ? (warning ? 'warning-fg' : 'error-fg') : 'on',
    scale: 1 + (FINAL_FROM_S - s) * SCALE_STEP,
    pips: s,
    fill,
    warning,
  }
}

// What the status region says (13-countdown § Accessibility): one message per change of the Host, never per second. The rule is pure so it can
// be read and tested without a component; the composable only turns a message into text.

/** What the status region last spoke about. */
export interface Heard { view: CountdownFrame['view'], final: boolean, durationMs: number }
export type Announcement = 'set' | 'running' | 'paused' | 'done' | 'reset' | 'final'

export function heardAt(c: CountdownFacts, atMs: number): Heard {
  const { view, final } = countdownFrame(c, atMs)
  return { view, final, durationMs: c.durationMs }
}

/**
 * The one message the status region writes for a change (13-countdown § Accessibility), or null. `before` is null at the first sample the
 * component takes (the page load, or the card appearing): a card that appears while the page is open is the Host setting it (the stage says so
 * with `announceSet`); one that is there when the page opens, by load or by a client navigation, says nothing (the timer text has it).
 * A change that also enters the last ten says its own message only. It is asked on every frame, so the same input twice gives null.
 */
export function announce(before: Heard | null, now: Heard, announceSet: boolean): Announcement | null {
  if (before === null) return now.view === 'ready' && announceSet ? 'set' : null
  if (now.view !== before.view) {
    if (now.view === 'running' || now.view === 'paused' || now.view === 'done') return now.view
    return 'reset'
  }
  if (now.view === 'ready' && now.durationMs !== before.durationMs) return 'set'
  if (now.view === 'running' && now.final && !before.final) return 'final'
  return null
}

/** A sample with 0 < left <= 1000 while it runs: the viewer saw the last second (the burst's witness). */
export function lastSecondAt(c: CountdownFacts, atMs: number): boolean {
  if (countdownState(c, atMs) !== 'running') return false
  const left = remainingMsAt(c, atMs)
  return left > 0 && left <= 1000
}

/**
 * A length in words for the screen reader: „3 Minuten 45 Sekunden“, „1 Minute“, „7 Sekunden“; a zero part is left out, a zero length reads
 * „0 Sekunden“. `t` reads the two plural keys (`countdown.nMinutes`, `countdown.nSeconds`).
 */
export function durationWords(totalSeconds: number, t: (key: 'countdown.nMinutes' | 'countdown.nSeconds', n: number) => string): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  const parts: string[] = []
  if (minutes > 0) parts.push(t('countdown.nMinutes', minutes))
  if (seconds > 0 || minutes === 0) parts.push(t('countdown.nSeconds', seconds))
  return parts.join(' ')
}

// The Countdown title in the heading's place on a phone (#1026, 21-spieleabend § EventCountdown): the first size that fits on one line wins,
// Lilita 24, then 18, else two lines at 16 / 16 px; each fits the head row's 32 px, so the card's height stays fixed. The card measures the
// heading once it is mounted; before that (the server render) it guesses by the title's length.

/** `large`: 24 px. `medium`: 18 px. `small`: two lines at 16 / 16 px. */
export type TitleFit = 'large' | 'medium' | 'small'

/** The size a title most likely fits at, by its length in characters as the User sees them: up to 22 large, up to 31 medium. */
export function titleFitGuess(title: string): TitleFit {
  const length = characterCount(title)
  return length <= 22 ? 'large' : length <= 31 ? 'medium' : 'small'
}

/** The next smaller size to try when the title overflows its line at `fit`, or null at the smallest. */
export function smallerTitleFit(fit: TitleFit): TitleFit | null {
  return fit === 'large' ? 'medium' : fit === 'medium' ? 'small' : null
}
