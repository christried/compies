import type { Gsap } from '../common/gsap'
import { RACE_END, raceAt, raceLanes, raceTokenTop, raceTop, raceX, type RaceBeat } from './race'

// The Battle replay's race as ONE GSAP timeline with a label per game (`g0` … `g{n-1}`, `end`), as 04-motion.md § Battle replay and
// 05-assets.md § Battle replay storyboard draw it; the numbers are reference/BattleReplay.dc.html's. Built for the prototype of #1075,
// the replay's since #684: the caller (BattleReplay.vue) owns the DOM (the parts below) and the texts, this file owns the motion.
// Where the reference measures the DOM (getBoundingClientRect) to place a chip, this places it from the lane geometry: no layout read
// while the race runs.

type Timeline = ReturnType<Gsap['timeline']>

/** The elements the race moves. `lanes`, `tokens`, `points` and `crowns` are in the order of the parties. */
export interface RaceParts {
  /** The track's inner box: the lanes' coordinate system. */
  track: HTMLElement
  /** A layer over the track (same box, pointer-events none) that takes the chips and the stamp. */
  fx: HTMLElement
  /** The pill „Spiel i / n“. */
  counter: HTMLElement
  /** The cut-in chip with its two texts: the game's number (or „Sieg“) and its name (or the Winners). */
  cut: HTMLElement
  cutNumber: HTMLElement
  cutName: HTMLElement
  /** A lane's band (Team colour and pattern), drawn in from the left in the intro. */
  lanes: HTMLElement[]
  tokens: HTMLElement[]
  points: HTMLElement[]
  /** A crown over each token (its top already above the token's), hidden until a Winner's drops at the end. */
  crowns: HTMLElement[]
  /** The final standings line under the track. */
  finale: HTMLElement
}

/** The texts the race shows; the caller takes them from the copy. */
export interface RaceTexts {
  start: string
  counter: (game: number, count: number) => string
  cutNumber: (game: number) => string
  win: string
  /** Every Winner, as the final line names them (`raceSpeech`). */
  winners: string
  lead: string
  /** The generic quips (`replay.refs`), drawn from a shuffled bag without repeats until it is empty. */
  refs: readonly string[]
  finale: string
}

/** Compibert's poses in the race (05-assets: idle → excited in the intro, excited on a new leader, else clap, dance at the end). */
export type RaceRig = 'idle' | 'excited' | 'clap' | 'dance'

export interface RaceOptions {
  /** How many Parties race: one lane each. */
  count: number
  games: readonly { name: string }[]
  beats: readonly RaceBeat[]
  texts: RaceTexts
  /**
   * Where a sound cue would play (the storyboard's `br-cutin`, `br-move`, `br-plus`, `br-lead`, `br-win`); no files yet. Once they exist, which
   * cue is due when goes to `app/utils/sound/sound-cues.ts` (CODING_STANDARDS § One home), as the ceremony's cue plan does.
   */
  onCue?: (cue: 'cutin' | 'move' | 'plus' | 'lead' | 'win') => void
  /** Compibert's pose as the race goes (the rig beside the track). */
  onRig?: (pose: RaceRig) => void
  /** Each label as the clock crosses it: the game's index, `beats.length` for `end`. */
  onBeat?: (game: number) => void
  random?: () => number
}

/** What the race is built on: GSAP, the elements, the track's width in px and the race's data. */
export interface Race {
  gsap: Gsap
  parts: RaceParts
  width: number
  options: RaceOptions
}

const CHIP = 'position:absolute;left:0;top:0;padding:1px 7px;border:2.5px solid var(--cp-line);border-radius:999px;background:var(--cp-primary);'
  + 'color:var(--cp-on-primary);font:400 13px var(--cp-font-num);line-height:1.2;white-space:nowrap;z-index:7;will-change:transform,opacity'
const QUIP = 'position:absolute;left:0;top:0;padding:2px 8px;border:2px solid var(--cp-line);border-radius:8px;background:var(--cp-surface);'
  + 'color:var(--cp-ink);font:400 15px var(--cp-font-display);white-space:nowrap;z-index:7;will-change:transform,opacity'
const STAMP = 'position:absolute;left:0;top:0;padding:2px 8px;border:2.5px solid var(--cp-line);border-radius:6px;background:var(--cp-hot);'
  + 'color:var(--cp-on-hot);font:400 13px var(--cp-font-num);white-space:nowrap;z-index:7;will-change:transform,opacity'

/** How far a crown's top sits above its token's: it rests on the token, scaled 1.25 (BattleReplay.dc.html `top - 20`). */
export const CROWN_RISE = 18

/** A crown's left edge from its token's: centred on it (the crown is 34 px wide). */
export const crownShift = (token: number) => token / 2 - 17

/** A shuffled bag: every item once before any repeats. */
function bag<T>(items: readonly T[], random: () => number) {
  let left: T[] = []
  return () => {
    if (!left.length) {
      left = [...items]
      for (let i = left.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [left[i], left[j]] = [left[j]!, left[i]!]
      }
    }
    return left.pop()
  }
}

/**
 * Builds the race: set to its first frame and paused. The caller plays it (`play()`, `timeScale(2)`, `seek('g3', true)` then `poseRace`). The
 * chips are made when the clock crosses them and remove themselves.
 */
export function buildRace(race: Race): Timeline {
  const { gsap, parts, width, options } = race
  const { count, games, beats, texts, onCue = () => {}, onRig = () => {}, onBeat = () => {}, random = Math.random } = options
  const geometry = raceLanes(count)
  const { token } = geometry
  const top = raceTop(beats)
  const x = (points: number) => raceX(points, top, width, token)
  // Lanes, tokens and points are in team order; a beat names Parties by team position.
  const tokenTop = (team: number) => raceTokenTop(team - 1, geometry)
  const total = (totals: readonly number[], team: number) => totals[team - 1]!
  const quip = bag(texts.refs, random)
  const winners = beats.at(-1)?.leaders ?? []

  poseRace(race, -1)
  gsap.set(parts.lanes, { scaleX: 0, transformOrigin: '0% 50%' })
  gsap.set(parts.cut, { autoAlpha: 0, y: -14 })

  const tl = gsap.timeline({ paused: true })

  // A chip over the track that pops in and takes itself away (BattleReplay.dc.html `chip`/`stamp`).
  const pop = (css: string, text: string, left: number, chipTop: number, from: gsap.TweenVars, hold: number) => {
    const chip = document.createElement('span')
    chip.style.cssText = css
    chip.textContent = text
    parts.fx.appendChild(chip)
    gsap.timeline({ onComplete: () => chip.remove() })
      .fromTo(chip, { x: left, y: chipTop + 6, opacity: 0, scale: 0.4, ...from }, { y: chipTop, opacity: 1, scale: 1, duration: 0.22, ease: 'back.out(3)' })
      .to(chip, { y: chipTop - 6, opacity: 0, duration: 0.25, delay: hold })
  }

  // Intro: the lanes draw in from the left, Compibert gets ready.
  tl.call(() => onRig('excited'), undefined, 0.2)
  tl.to(parts.lanes, { scaleX: 1, duration: 0.5, ease: 'power2.out', stagger: 0.3 / Math.max(1, count - 1) }, 0)

  const proxies = Array.from({ length: count }, () => ({ value: 0 }))
  beats.forEach((beat, game) => {
    const at = raceAt(game)
    const before = game > 0 ? beats[game - 1]!.totals : Array.from({ length: count }, () => 0)
    tl.addLabel(`g${game}`, at)
      .call(() => {
        parts.counter.textContent = texts.counter(game + 1, games.length)
        parts.cutNumber.textContent = texts.cutNumber(game + 1)
        parts.cutName.textContent = games[game]!.name
        onCue('cutin')
        onBeat(game)
      }, undefined, at)
      .fromTo(parts.cut, { autoAlpha: 0, y: -14 }, { autoAlpha: 1, y: 0, duration: 0.2, ease: 'back.out(2.5)', immediateRender: false }, at)
      .to(parts.cut, { autoAlpha: 0, y: 10, duration: 0.18, ease: 'power2.in' }, at + 1.15)

    const hopper = beat.gameWinner
    tl.call(() => {
      const line = quip()
      if (line) pop(QUIP, line, x(total(before, hopper)) + token + 8, tokenTop(hopper) - 6, { rotation: -4 }, 0.5)
    }, undefined, at + 0.1)

    tl.call(() => onCue('move'), undefined, at + 0.35)
    parts.tokens.forEach((element, party) => {
      const to = x(beat.totals[party]!)
      tl.to(element, { x: to, duration: 0.5, ease: 'power2.inOut' }, at + 0.35 + party * 0.03)
        .to(parts.points[party]!, { x: to + token + 10, duration: 0.5, ease: 'power2.inOut' }, at + 0.35 + party * 0.03)
        .fromTo(proxies[party]!, { value: before[party]! }, {
          value: beat.totals[party]!, duration: 0.5, ease: 'none', immediateRender: false,
          onUpdate: () => { parts.points[party]!.textContent = String(Math.round(proxies[party]!.value)) },
        }, at + 0.35)
    })

    tl.to(parts.tokens[hopper - 1]!, { y: -10, duration: 0.12, yoyo: true, repeat: 3, ease: 'power1.out' }, at + 0.4)
      .call(() => onRig(beat.newLeader !== null ? 'excited' : 'clap'), undefined, at + 0.4)
      .call(() => onRig('idle'), undefined, at + 1.2)
    tl.call(() => {
      onCue('plus')
      for (const team of beat.scored) {
        const points = total(beat.totals, team) - total(before, team)
        pop(CHIP, `+${points}`, x(total(beat.totals, team)) + token / 2 - 14, tokenTop(team) - 14, {}, 0.35)
      }
    }, undefined, at + 0.75)
    const leader = beat.newLeader
    if (leader !== null) {
      tl.call(() => {
        onCue('lead')
        pop(STAMP, texts.lead, Math.max(2, x(total(beat.totals, leader)) - 92), tokenTop(leader) + token / 2 - 13, { rotation: -8, scale: 2.2 }, 0.3)
      }, undefined, at + 1.0)
    }
  })

  // The end: every Winner in front (a Tie crowns them all, decision 2 of #1073), the others dimmed, the final line.
  const end = raceAt(beats.length)
  const final = beats.at(-1)?.totals ?? []
  const others = parts.tokens.filter((_, party) => !winners.includes(party + 1))
  tl.addLabel('end', end)
    .call(() => {
      parts.cutNumber.textContent = texts.win
      parts.cutName.textContent = texts.winners
      parts.finale.textContent = texts.finale
      onCue('win')
      onBeat(beats.length)
    }, undefined, end)
    .fromTo(parts.cut, { autoAlpha: 0, y: -14 }, { autoAlpha: 1, y: 0, duration: 0.25, ease: 'back.out(2.5)', immediateRender: false }, end)
    .to(winners.map(team => parts.tokens[team - 1]!), { scale: 1.25, duration: 0.35, ease: 'back.out(3)' }, end)
    .to(winners.map(team => parts.points[team - 1]!), { x: x(top) + token + 16, duration: 0.35 }, end)
    .to(others, { opacity: 0.6, duration: 0.35 }, end)
    .fromTo(parts.finale, { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: 0.3, immediateRender: false }, end + 0.3)
    .call(() => onRig('dance'), undefined, end + 0.1)
  // A crown drops on each Winner (`y −40→0`, `back.out(2)`).
  for (const team of winners) {
    tl.fromTo(parts.crowns[team - 1]!, { x: x(total(final, team)) + crownShift(token), y: -40, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.4, ease: 'back.out(2)', immediateRender: false }, end + 0.1)
  }
  tl.to({}, { duration: RACE_END }, end)
  return tl
}

/**
 * The still frame after game `game` (-1: the start, `beats.length`: the end): the tokens, the points and the texts set from the data, the
 * chips gone, the Winners crowned at the end. For a seek with callbacks suppressed („Nächstes Spiel“), a rebuild on resize, and the first
 * frame.
 */
export function poseRace(race: Race, game: number) {
  const { gsap, parts, width, options: { count, beats, texts } } = race
  const { token } = raceLanes(count)
  const top = raceTop(beats)
  const last = Math.min(game, beats.length - 1)
  const totals = last < 0 ? Array.from({ length: count }, () => 0) : beats[last]!.totals
  const end = game >= beats.length
  const winners = end ? beats.at(-1)!.leaders : []
  const won = (party: number) => winners.includes(party + 1)
  parts.fx.replaceChildren()
  parts.tokens.forEach((element, party) => {
    const at = raceX(totals[party]!, top, width, token)
    gsap.set(element, { x: at, y: 0, scale: won(party) ? 1.25 : 1, opacity: end && !won(party) ? 0.6 : 1 })
    gsap.set(parts.points[party]!, { x: won(party) ? raceX(top, top, width, token) + token + 16 : at + token + 10 })
    parts.points[party]!.textContent = String(totals[party])
    gsap.set(parts.crowns[party]!, { x: at + crownShift(token), y: 0, autoAlpha: won(party) ? 1 : 0 })
  })
  if (game >= 0) labelRace(race, game)
  else {
    parts.counter.textContent = texts.start
    gsap.set(parts.cut, { autoAlpha: 0, y: 0 })
  }
  gsap.set(parts.finale, { autoAlpha: end ? 1 : 0, y: 0 })
  if (end) parts.finale.textContent = texts.finale
}

/**
 * The counter and the cut-in of label `game` (`beats.length`: `end`) as its callback writes them, the cut-in shown: for a seek to the label that
 * suppressed the callback („Nächstes Spiel“), after `poseRace` has posed the frame before it.
 */
export function labelRace(race: Race, game: number) {
  const { gsap, parts, options: { games, beats, texts } } = race
  const end = game >= beats.length
  parts.counter.textContent = texts.counter(Math.min(game + 1, games.length), games.length)
  parts.cutNumber.textContent = end ? texts.win : texts.cutNumber(game + 1)
  parts.cutName.textContent = end ? texts.winners : games[game]!.name
  gsap.set(parts.cut, { autoAlpha: 1, y: 0 })
}

/** The time of the label the race would go to next from `time` („Nächstes Spiel“), and its game index (`beats.length` for `end`). */
export function nextRaceLabel(time: number, gameCount: number): number {
  for (let game = 0; game <= gameCount; game++) if (raceAt(game) > time + 1e-3) return game
  return gameCount
}

/** The still frame for a moment of the race (`poseRace`'s `game`): the game it is in (its frame after it), the end from the label `end` on. */
export function raceFrameAt(time: number, gameCount: number): number {
  return time >= raceAt(gameCount) - 1e-3 ? gameCount : nextRaceLabel(time, gameCount) - 1
}
