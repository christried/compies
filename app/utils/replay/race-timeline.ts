import type { Gsap } from '../common/gsap'
import { RACE_END, raceAt, raceLanes, raceX, type RaceBeat } from './race'

// The Battle replay's race as ONE GSAP timeline with a label per game (`g0` … `g{n-1}`, `end`), as 04-motion.md § Battle replay and
// 05-assets.md § Battle replay storyboard draw it; the numbers are reference/BattleReplay.dc.html's. Built for the prototype of #1075,
// the replay's since #684: the caller (BattleReplay.vue) owns the DOM (the parts below) and the texts, this file owns the motion.
// Where the reference measures the DOM (getBoundingClientRect) to place a chip, this places it from the lane geometry: no layout read
// while the race runs.

type Timeline = ReturnType<Gsap['timeline']>

/** The elements the race moves. `tokens`, `points` and `lanes` are in the order of the parties. */
export interface RaceParts {
  /** The track's inner box: the lanes' coordinate system. */
  track: HTMLElement
  /** A layer over the track (same box, pointer-events none) that takes the chips, the stamp and the crowns. */
  fx: HTMLElement
  /** The pill „Spiel i / n“. */
  counter: HTMLElement
  /** The cut-in chip with its two texts (the game's number and its name). */
  cut: HTMLElement
  cutA: HTMLElement
  cutB: HTMLElement
  /** A lane's band (Team colour and pattern), drawn in from the left in the intro. */
  lanes: HTMLElement[]
  tokens: HTMLElement[]
  points: HTMLElement[]
  /** The final standings line under the track. */
  finale: HTMLElement
}

/** The texts the race shows; the caller takes them from the copy. */
export interface RaceTexts {
  start: string
  counter: (game: number, count: number) => string
  cutNumber: (game: number) => string
  win: string
  lead: string
  /** The generic quips (`replay.refs`), drawn from a shuffled bag without repeats until it is empty. */
  refs: readonly string[]
  finale: string
}

/** Compibert's poses in the race (05-assets: idle → excited in the intro, excited on a new leader, else clap, dance at the end). */
export type RaceRig = 'idle' | 'excited' | 'clap' | 'dance'

export interface RaceOptions {
  /** The Parties by team position (index 0 = team 1): the names the end's cut-in says. */
  parties: readonly { name: string }[]
  games: readonly { name: string }[]
  beats: readonly RaceBeat[]
  texts: RaceTexts
  /** Where a sound cue would play (the storyboard's `br-cutin`, `br-move`, `br-plus`, `br-lead`, `br-win`); no files yet. */
  onCue?: (cue: 'cutin' | 'move' | 'plus' | 'lead' | 'win') => void
  /** Compibert's pose as the race goes (the rig beside the track). */
  onRig?: (pose: RaceRig) => void
  /** Each label as the clock crosses it: the game's index, `beats.length` for `end`. */
  onBeat?: (game: number) => void
  random?: () => number
}

const CHIP = 'position:absolute;left:0;top:0;padding:1px 7px;border:2.5px solid var(--cp-line);border-radius:999px;background:var(--cp-primary);'
  + 'color:var(--cp-on-primary);font:400 13px var(--cp-font-num);line-height:1.2;white-space:nowrap;z-index:7;will-change:transform,opacity'
const QUIP = 'position:absolute;left:0;top:0;padding:2px 8px;border:2px solid var(--cp-line);border-radius:8px;background:var(--cp-surface);'
  + 'color:var(--cp-ink);font:400 15px var(--cp-font-display);white-space:nowrap;z-index:7;will-change:transform,opacity'
const STAMP = 'position:absolute;left:0;top:0;padding:2px 8px;border:2.5px solid var(--cp-line);border-radius:6px;background:var(--cp-hot);'
  + 'color:var(--cp-on-hot);font:400 13px var(--cp-font-num);white-space:nowrap;z-index:7;will-change:transform,opacity'
const CROWN = '<svg viewBox="0 0 40 26" width="34" height="22" aria-hidden="true"><path d="M3 23L6 5L14 14L20 2L26 14L34 5L37 23Z" '
  + 'style="fill:var(--cp-primary);stroke:var(--cp-line);stroke-width:3;stroke-linejoin:round"/></svg>'

/** How far a crown's top sits above its token's: it rests on the token, scaled 1.25 (BattleReplay.dc.html `top - 20`). */
export const CROWN_RISE = 18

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
 * Builds the race on `parts` for a track `width` px wide: set to its first frame and paused. The caller plays it (`play()`,
 * `timeScale(2)`, `seek('g3', true)` then `poseRace`). The chips are made when the clock crosses them and remove themselves.
 */
export function buildRace(gsap: Gsap, parts: RaceParts, width: number, options: RaceOptions): Timeline {
  const { parties, games, beats, texts, onCue = () => {}, onRig = () => {}, onBeat = () => {}, random = Math.random } = options
  const { lane, token } = raceLanes(parties.length)
  const max = Math.max(1, ...(beats.at(-1)?.totals ?? [0]))
  const x = (points: number) => raceX(points, max, width, token)
  // Lanes, tokens and points are in team order; a beat names Parties by team position.
  const tokenTop = (team: number) => (team - 1) * lane + lane / 2 - token / 2
  const total = (beat: readonly number[], team: number) => beat[team - 1]!
  const quip = bag(texts.refs, random)
  const winners = beats.at(-1)?.leaders ?? []

  poseRace(gsap, parts, width, options, -1)
  gsap.set(parts.lanes, { scaleX: 0, transformOrigin: '0% 50%' })
  gsap.set(parts.cut, { autoAlpha: 0, y: -14 })

  const tl = gsap.timeline({ paused: true })

  // A chip over the track that pops in and takes itself away (BattleReplay.dc.html `chip`/`stamp`).
  const pop = (css: string, text: string, left: number, top: number, from: gsap.TweenVars, hold: number) => {
    const chip = document.createElement('span')
    chip.style.cssText = css
    chip.textContent = text
    parts.fx.appendChild(chip)
    gsap.timeline({ onComplete: () => chip.remove() })
      .fromTo(chip, { x: left, y: top + 6, opacity: 0, scale: 0.4, ...from }, { y: top, opacity: 1, scale: 1, duration: 0.22, ease: 'back.out(3)' })
      .to(chip, { y: top - 6, opacity: 0, duration: 0.25, delay: hold })
  }

  // Intro: the lanes draw in from the left, Compibert gets ready.
  tl.call(() => onRig('excited'), undefined, 0.2)
  tl.to(parts.lanes, { scaleX: 1, duration: 0.5, ease: 'power2.out', stagger: 0.3 / Math.max(1, parties.length - 1) }, 0)

  const proxies = parties.map(() => ({ v: 0 }))
  beats.forEach((beat, game) => {
    const t = raceAt(game)
    const before = game > 0 ? beats[game - 1]!.totals : parties.map(() => 0)
    tl.addLabel(`g${game}`, t)
      .call(() => {
        parts.counter.textContent = texts.counter(game + 1, games.length)
        parts.cutA.textContent = texts.cutNumber(game + 1)
        parts.cutB.textContent = games[game]!.name
        onCue('cutin')
        onBeat(game)
      }, undefined, t)
      .fromTo(parts.cut, { autoAlpha: 0, y: -14 }, { autoAlpha: 1, y: 0, duration: 0.2, ease: 'back.out(2.5)', immediateRender: false }, t)
      .to(parts.cut, { autoAlpha: 0, y: 10, duration: 0.18, ease: 'power2.in' }, t + 1.15)

    const w = beat.gameWinner
    tl.call(() => {
      const ref = quip()
      if (ref) pop(QUIP, ref, x(total(before, w)) + token + 8, tokenTop(w) - 6, { rotation: -4 }, 0.5)
    }, undefined, t + 0.1)

    tl.call(() => onCue('move'), undefined, t + 0.35)
    parts.tokens.forEach((tok, party) => {
      const to = x(beat.totals[party]!)
      tl.to(tok, { x: to, duration: 0.5, ease: 'power2.inOut' }, t + 0.35 + party * 0.03)
        .to(parts.points[party]!, { x: to + token + 10, duration: 0.5, ease: 'power2.inOut' }, t + 0.35 + party * 0.03)
        .fromTo(proxies[party]!, { v: before[party]! }, {
          v: beat.totals[party]!, duration: 0.5, ease: 'none', immediateRender: false,
          onUpdate: () => { parts.points[party]!.textContent = String(Math.round(proxies[party]!.v)) },
        }, t + 0.35)
    })

    tl.to(parts.tokens[w - 1]!, { y: -10, duration: 0.12, yoyo: true, repeat: 3, ease: 'power1.out' }, t + 0.4)
      .call(() => onRig(beat.leaderChanged ? 'excited' : 'clap'), undefined, t + 0.4)
      .call(() => onRig('idle'), undefined, t + 1.2)
    tl.call(() => {
      onCue('plus')
      for (const team of beat.scored) {
        const points = total(beat.totals, team) - total(before, team)
        pop(CHIP, `+${points}`, x(total(beat.totals, team)) + token / 2 - 14, tokenTop(team) - 14, {}, 0.35)
      }
    }, undefined, t + 0.75)
    if (beat.leaderChanged) {
      tl.call(() => {
        onCue('lead')
        const leader = beat.leaders[0]!
        pop(STAMP, texts.lead, Math.max(2, x(total(beat.totals, leader)) - 92), tokenTop(leader) + token / 2 - 13, { rotation: -8, scale: 2.2 }, 0.3)
      }, undefined, t + 1.0)
    }
  })

  // The end: every Winner in front (a Tie crowns them all, decision 2 of #1073), the others dimmed, the final line.
  const t = raceAt(beats.length)
  const final = beats.at(-1)?.totals ?? []
  const others = parts.tokens.filter((_, party) => !winners.includes(party + 1))
  tl.addLabel('end', t)
    .call(() => {
      parts.cutA.textContent = texts.win
      parts.cutB.textContent = winners.map(team => parties[team - 1]!.name).join(' & ')
      parts.finale.textContent = texts.finale
      onCue('win')
      onBeat(beats.length)
    }, undefined, t)
    .fromTo(parts.cut, { autoAlpha: 0, y: -14 }, { autoAlpha: 1, y: 0, duration: 0.25, ease: 'back.out(2.5)', immediateRender: false }, t)
    .to(winners.map(team => parts.tokens[team - 1]!), { scale: 1.25, duration: 0.35, ease: 'back.out(3)' }, t)
    .to(winners.map(team => parts.points[team - 1]!), { x: x(Math.max(0, ...final)) + token + 16, duration: 0.35 }, t)
    .to(others, { opacity: 0.6, duration: 0.35 }, t)
    .fromTo(parts.finale, { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: 0.3, immediateRender: false }, t + 0.3)
    .call(() => {
      onRig('dance')
      for (const team of winners) {
        const left = x(total(final, team)) + token / 2 - 17
        gsap.fromTo(crownOn(parts, left, tokenTop(team) - CROWN_RISE), { x: left, y: tokenTop(team) - 40 - CROWN_RISE, opacity: 0 }, { y: tokenTop(team) - CROWN_RISE, opacity: 1, duration: 0.4, ease: 'back.out(2)' })
      }
    }, undefined, t + 0.1)
    .to({}, { duration: RACE_END }, t)
  return tl
}

/** A crown over a Winner's token, in the fx layer at (`left`, `top`). */
function crownOn(parts: RaceParts, left: number, top: number): HTMLElement {
  const crown = document.createElement('span')
  crown.dataset.crown = ''
  crown.style.cssText = `position:absolute;left:0;top:0;z-index:7;transform:translate(${left}px,${top}px)`
  crown.innerHTML = CROWN
  parts.fx.appendChild(crown)
  return crown
}

/**
 * The still frame after game `game` (-1: the start, `beats.length`: the end): the tokens, the points and the texts set from the data, the
 * chips gone, the Winners crowned at the end. For a seek with callbacks suppressed („Nächstes Spiel“), a rebuild on resize, and the calm
 * variant's frames.
 */
export function poseRace(gsap: Gsap, parts: RaceParts, width: number, options: RaceOptions, game: number) {
  const { parties, games, beats, texts } = options
  const { lane, token } = raceLanes(parties.length)
  const max = Math.max(1, ...(beats.at(-1)?.totals ?? [0]))
  const last = Math.min(game, beats.length - 1)
  const totals = last < 0 ? parties.map(() => 0) : beats[last]!.totals
  const end = game >= beats.length
  const winners = end ? beats.at(-1)!.leaders : []
  const won = (party: number) => winners.includes(party + 1)
  parts.fx.replaceChildren()
  parts.tokens.forEach((tok, party) => {
    const at = raceX(totals[party]!, max, width, token)
    gsap.set(tok, { x: at, y: 0, scale: won(party) ? 1.25 : 1, opacity: end && !won(party) ? 0.6 : 1 })
    gsap.set(parts.points[party]!, { x: won(party) ? raceX(max, max, width, token) + token + 16 : at + token + 10 })
    parts.points[party]!.textContent = String(totals[party])
    if (won(party)) crownOn(parts, at + token / 2 - 17, party * lane + lane / 2 - token / 2 - CROWN_RISE)
  })
  parts.counter.textContent = game < 0 ? texts.start : texts.counter(Math.min(game + 1, games.length), games.length)
  if (game >= 0) {
    parts.cutA.textContent = end ? texts.win : texts.cutNumber(game + 1)
    parts.cutB.textContent = end ? winners.map(team => parties[team - 1]!.name).join(' & ') : games[game]!.name
  }
  gsap.set(parts.cut, { autoAlpha: game >= 0 ? 1 : 0, y: 0 })
  gsap.set(parts.finale, { autoAlpha: end ? 1 : 0, y: 0 })
  if (end) parts.finale.textContent = texts.finale
}

/** The time of the label the race would go to next from `time` („Nächstes Spiel“), and its game index (`beats.length` for `end`). */
export function nextRaceLabel(time: number, gameCount: number): number {
  for (let game = 0; game <= gameCount; game++) if (raceAt(game) > time + 1e-3) return game
  return gameCount
}
