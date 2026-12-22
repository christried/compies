import { eventHasWheel, isLosersPick, isPickBan } from '~~/shared/settings'
import { drawRunning } from '~/utils/rounds/pick-ban-stage'
import type { PickBanKind, TurnStartRejection } from '~~/shared/pick-ban'
import { coinRejection, type CoinRejection } from '~~/shared/coin'
import { ceremonyRejection, type CeremonyRejection } from '~~/shared/ceremony'
import type { HostSpinRejection } from '~~/shared/catchup'
import type { SetRejection } from '~~/shared/rounds'
import type { LastGameRefusal } from '~~/shared/stage'
import type { StartRejection } from '~~/shared/session-state'
import type { EventView } from '~~/shared/event'
import { pageFacts, type PageFacts } from './event-page'

// The state of the Host dock (#164, 11-event-seite § HostDock): which primary action the Event offers now, from the
// Event read. It is the page's kind and session facts (pageFacts: one place decides what the Event is doing) plus the
// Host's start rule, so the dock, its tests and the page agree. Once the Rounds with a Result reach the Game count and first
// place is not shared, „Event abschließen“ is the primary in every state that plays (#277); with a Tie the primary is „Unentschieden“
// and „Letztes Spiel“ sits next to it (#278), and a finished Event has „Siegerehrung starten“ (#309), „Rad aufdecken“ while the uncover is open (#1028) and „Einladen“. In a running Session „Nächstes Spiel setzen“ is the
// primary of Host pick; in the Lucky Wheel „Rad drehen“ is (#229), disabled with its reason, and „Nächstes Spiel setzen“ waits in „Mehr“.
// Under Loser's Pick (#1064) the set never leaves the pill: it is the primary while a Party picks and sits beside the spin otherwise. Under Loser's
// Advantage (#1063) it sits beside the spin once every Trailing Party has banned or passed.
// Under Pick & Ban (#1069) „Picken starten“ is the primary and „Bannen starten“ sits beside it; a running turn takes the primary, disabled, with „Zug abbrechen“
// beside it, and while the places are drawn the dock waits. While picks wait (#1070) „Spiel starten“ is the primary and „Picken starten“ sits beside it; while
// the game that decides a Tie is still to be played the primary is „„Letztes Spiel“ drehen“, with the set beside it.
// The end is decided once, as `closing` (#285): the kinds that play take its primary over their own, and dockLayout lays it out on top of their layout.

/** `now` is the server time (epoch ms), for what the page decides by the clock alone: whether the places of a Pick turn are being drawn (#1069). */
export type DockInput = Pick<EventView, 'settings' | 'sessions' | 'missingDates' | 'start' | 'setGame' | 'end' | 'uncover'> & Partial<Pick<EventView, 'bans' | 'pickBan'>> & { event: Pick<EventView['event'], 'phase'>, now?: number }

export interface HostDockState {
  /** The page's `kind`: `setup`, `poll`, `teams`, `running`, `between`, `done` or `finished`. */
  kind: PageFacts['kind']
  /** The one primary action, or null when there is none (`done` while the Event cannot be finished). A closing state's primary is its `closing`. */
  primary: 'setup' | 'setDate' | 'start' | 'setGame' | 'spin' | 'startPick' | 'startGame' | 'spinLastGame' | 'turnRunning' | 'drawing' | 'finish' | 'finishTie' | 'ceremony' | null
  /** What closes the Event from here (#285): `finish` once the Game count is reached and first place is not shared, `finishTie` in a Tie, null otherwise. A finished Event's primary („Siegerehrung starten“, #309) is not one: it closes nothing. */
  closing: 'finish' | 'finishTie' | null
  /** The shown number of the Session to start or end; null for the only Session of an Event, or without one. */
  number: number | null
  /** The shown number a Session that still polls will have (after the dated ones); null when none polls or the Event has one Session. */
  pollNumber: number | null
  /** Why the next Session cannot start now, or null when it can (or when there is none to start). */
  startRejection: StartRejection | null
  /** Why the next game cannot be set now, or null when it can (or when no Session runs). */
  setRejection: SetRejection | null
  /** Why the wheel cannot be spun now, or null when it can (or when the Event has no wheel). Under Loser's Pick also that the Trailing Party picks (#665). */
  spinRejection: HostSpinRejection | null
  /**
   * The Trailing Parties that may still ban before the spin (#1063, Loser's Advantage, decision 8): the spin waits with their names as its reason and
   * „Ohne Ban drehen“ sits beside it. Empty when nobody bans, and while the spin rule refuses anyway; the server never refuses the spin for an open ban.
   */
  banWaiting: number[]
  /**
   * „Nächstes Spiel setzen“ stays in the dock beside the spin (24-aufholjagd § HostDock): under Loser's Pick (#1064, C7) throughout, as the Host moves the
   * evening on while the wheel decides or a Veto window runs (while a Party picks, the set is the primary instead: the spin is refused then, `party_picks`);
   * under Loser's Advantage (#1063, row „Banned / passed“) once every Trailing Party of an open turn has banned or passed.
   */
  setBesideSpin: boolean
  /** Pick & Ban (#1069): why a Ban turn and why a Pick turn cannot start, as the Host's read says (null when it can); both null in another mode. */
  turnStart: { ban: TurnStartRejection | null, pick: TurnStartRejection | null }
  /** Pick & Ban: the running turn's kind and end (ISO), for the disabled primary that counts down; null while none runs. */
  turn: { kind: PickBanKind, endsAt: string } | null
  /** Pick & Ban: the places of the latest Pick turn are being drawn now; the page locks the dock meanwhile (decision 3 on #1066). */
  drawing: boolean
  /** Pick & Ban (#1070): picks wait and are on offer, so „Spiel starten“ is there; none are offered while the game that decides a Tie is still to be played. */
  waiting: boolean
  /** Pick & Ban (#1070): the game that decides a Tie is still to be played (`PickBanView.tieGame`): the Host spins for it or sets it, and starts no turn. */
  tieGame: boolean
  /** Why the last game cannot be added now (#278), or null when it can (or when no Tie stands: then nothing offers it). */
  lastGameRejection: LastGameRefusal | null
  /**
   * The early Finish is open (#953, GLOSSARY: Finish): the Host's finish rule passes while the Game count is not reached (the Event is decided and no
   * Round waits for its Result), in a kind that plays. It is no closing: the primary stays the next game, and „Vorzeitig abschließen“ waits in Mehr.
   */
  earlyFinish: boolean
  /**
   * The Hidden wheel can be uncovered now (#957, #1028): the Host's uncover rule passes (a Hidden wheel not yet uncovered, and a Running Session with
   * every Round up to the Game count with its Result, or a finished Event with a game left on the wheel). „Rad aufdecken“ shows only then.
   */
  uncover: boolean
}

/** The dock's state for the Host. */
export function hostDockState(input: DockInput): HostDockState {
  const page = pageFacts(input)
  // The Host's rule passes (null rejection). Before the Game count it passes only for a decided Event: the early Finish (#953), which closes nothing.
  const finishRulePasses = input.end?.finish?.rejection === null
  const complete = input.end?.complete === true
  // The Event can be finished: the Game count is reached and the first place is not shared (#277).
  const finishable = finishRulePasses && complete && input.end?.tie === null
  // The Host's rule passes for the outcome the Standings call for, which is „Unentschieden“ while a Tie stands (#278). Only a Session that
  // started holds Results, so `teams` never gets here.
  const tied = finishRulePasses && complete && input.end?.tie !== null
  // The one place that decides finish or tie (#285). The kinds that do not play (setup, poll, finished) carry no closing.
  const closing: HostDockState['closing'] = finishable ? 'finish' : tied ? 'finishTie' : null
  const plays = page.kind !== 'setup' && page.kind !== 'poll' && page.kind !== 'finished'
  const state = { ...unclosed(input, page), earlyFinish: finishRulePasses && !complete && plays, uncover: input.uncover?.rejection === null }
  if (closing === null || !plays) return state
  // The kinds that play offer the closing primary instead of their own. A running Session keeps its number; the others have none to start.
  return { ...state, closing, primary: closing, number: page.kind === 'running' ? page.running.number : null, startRejection: null, setRejection: null, spinRejection: null, turn: null, drawing: false, waiting: false, tieGame: false }
}

/** The state of the page's kind as if nothing closed the Event: the Sessions and the Host's start rule decide it. */
function unclosed(input: DockInput, page: PageFacts): Omit<HostDockState, 'earlyFinish' | 'uncover'> {
  const base = { kind: page.kind, number: null, pollNumber: page.pollNumber, startRejection: null, setRejection: null, spinRejection: null, banWaiting: [], setBesideSpin: false, turnStart: { ban: null, pick: null }, turn: null, drawing: false, waiting: false, tieGame: false, lastGameRejection: input.end?.lastGame?.rejection ?? null, closing: null }
  switch (page.kind) {
    case 'setup': return { ...base, primary: 'setup' }
    case 'poll': return { ...base, primary: 'setDate' }
    case 'finished': return { ...base, primary: 'ceremony' }
    case 'running': {
      if (isPickBan(input.settings) && input.pickBan) {
        const { turn, start, tieGame } = input.pickBan
        const drawing = drawRunning(input.pickBan, input.now ?? 0)
        const waiting = !tieGame && input.pickBan.waiting.length > 0
        return {
          ...base,
          primary: turn ? 'turnRunning' : drawing ? 'drawing' : tieGame ? 'spinLastGame' : waiting ? 'startGame' : 'startPick',
          number: page.running.number,
          setRejection: input.setGame?.rejection ?? null,
          spinRejection: tieGame ? input.setGame?.spinRejection ?? null : null,
          turnStart: { ban: start?.ban ?? null, pick: start?.pick ?? null },
          turn: turn ? { kind: turn.kind, endsAt: turn.endsAt } : null,
          drawing,
          waiting,
          tieGame,
        }
      }
      const wheel = eventHasWheel(input.settings)
      const spinRejection = wheel ? input.setGame?.spinRejection ?? null : null
      // Loser's Pick (#1064): while the one Trailing Party picks, the Host's way on is the set, so it takes the primary from the refused spin.
      const partyPicks = spinRejection === 'party_picks'
      const banParties = input.bans?.closed === null ? input.bans.parties : []
      // Loser's Advantage (#1063): every Trailing Party of the open turn has banned or passed.
      const bansDecided = banParties.length > 0 && banParties.every(party => party.state !== 'open')
      return {
        ...base,
        primary: wheel && !partyPicks ? 'spin' : 'setGame',
        setBesideSpin: isLosersPick(input.settings) || bansDecided,
        number: page.running.number,
        setRejection: input.setGame?.rejection ?? null,
        spinRejection,
        banWaiting: wheel && spinRejection === null ? banParties.filter(party => party.state === 'open').map(party => party.team) : [],
      }
    }
    case 'done': return { ...base, primary: null }
    // `teams` and `between`: a dated Session is left to start, with the Host's start rule on it; a `between` with none left
    // has a Session that still polls, which gets its Date next.
    default:
      return page.next === null
        ? { ...base, primary: 'setDate' }
        : { ...base, primary: 'start', number: input.start?.number ?? null, startRejection: input.start?.rejection ?? null }
  }
}

/** The actions the dock can hold, by key. */
export type DockKey = 'settings' | 'invite' | 'slots' | 'setDate' | 'start' | 'end' | 'setGame' | 'spin' | 'spinNoBan' | 'startPick' | 'startBan' | 'startGame' | 'spinLastGame' | 'turnRunning' | 'cancelTurn' | 'drawing' | 'coin' | 'countdown' | 'bonusVeto' | 'finish' | 'finishTie' | 'finishEarly' | 'lastGame' | 'uncover' | 'ceremony' | 'delete' | 'skipClip'

/**
 * Which actions the dock holds per state, in named parts (review 1.4 A4, #228): the `primary` action(s), the `secondary` ones
 * that sit in the dock next to them, and `more`, which waits behind „Mehr“. The dock lists them in this order. A new action
 * is one key here and one entry in `useHostActions`.
 */
export interface DockLayout { primary: DockKey[], secondary: DockKey[], more: DockKey[] }

/**
 * The game actions of a running Session (#233, #235, #236): they sit in Mehr, before the settings, in this order. The Bonus Veto is
 * one of them only while the Host may grant it (dockLayout's `bonusVetoOpen`).
 */
export const GAME_ACTIONS: DockKey[] = ['bonusVeto', 'coin', 'countdown']

/**
 * The dock's layout for a state. `pollOpen`: the Date poll is open, so the Dates can be set and the Slots edited. `bonusVetoOpen`: the Host
 * may grant a Bonus Veto (#233: the Selection mode knows Vetoes, Host pick too since #1049, and no reason refuses it), so the action sits in Mehr in every layout but setup.
 */
export function dockLayout(state: HostDockState, open: { pollOpen: boolean, bonusVetoOpen: boolean }): DockLayout {
  const layout = withUncover(stateLayout(state, open), state)
  // „Vorzeitig abschließen“ (#953) waits in Mehr while the early Finish is open, in every layout of a running Event, right before „Event löschen“.
  const early: DockKey[] = state.earlyFinish ? ['finishEarly'] : []
  // „Event löschen“ (#333) is the last of Mehr in every state, setup and finished included, and never in the pill: one place for it.
  return { ...layout, more: [...layout.more, ...early, 'delete'] }
}

/**
 * „Rad aufdecken“ (#957) while the uncover is open: a plain button in the pill right after the „Event abschließen“ hold when the Game count is
 * complete without a Tie (the pill shows three, so Einladen moves to Mehr), and first in Mehr otherwise: in the Tie layout the pill keeps its holds.
 * In a finished Event (#1028, 21-spieleabend § HostDock and Stage [E1]) it sits in the pill between „Siegerehrung starten“ and „Einladen“.
 */
function withUncover(layout: DockLayout, state: HostDockState): DockLayout {
  if (!state.uncover) return layout
  return state.closing === 'finish' || state.kind === 'finished' ? { ...layout, secondary: ['uncover', ...layout.secondary] } : { ...layout, more: ['uncover', ...layout.more] }
}

/**
 * What the Host can still do while a Veto window runs (#1111), as the server takes it: the Veto bar's „Mehr“ lists these, in this order. „Clip überspringen“ ends
 * the window sooner and is there while a Clip runs, the Bonus Veto counts at once, the coin and the Countdown ask nothing of a Round, and the Invite link, the Dates
 * and the settings are the Event's. Left out are what the server refuses meanwhile (the spin and the set `round_being_drawn`, the early Finish `round_waiting`, the
 * delete `session_running`) and „Session beenden“, which it takes, but which would drop the drawn game and its Vetoes.
 */
export const VETO_WINDOW_KEYS: DockKey[] = ['skipClip', 'bonusVeto', 'coin', 'countdown', 'invite', 'setDate', 'slots', 'settings']

/** The Veto bar's „Mehr“ for a dock's layout: those of VETO_WINDOW_KEYS the dock offers now, and the skip while a Clip runs, which the dock never has. */
export function vetoWindowKeys(layout: DockLayout, { clip }: { clip: boolean }): DockKey[] {
  const offered = new Set<DockKey>([...layout.primary, ...layout.secondary, ...layout.more, ...(clip ? ['skipClip' as const] : [])])
  return VETO_WINDOW_KEYS.filter(key => offered.has(key))
}

/** The layout of the state's own actions, before „Event löschen“ (#333) joins Mehr in dockLayout. */
function stateLayout(state: HostDockState, open: { pollOpen: boolean, bonusVetoOpen: boolean }): DockLayout {
  const { pollOpen, bonusVetoOpen } = open
  const dates: DockKey[] = pollOpen ? ['setDate'] : []
  const slots: DockKey[] = pollOpen ? ['slots'] : []
  const bonus: DockKey[] = bonusVetoOpen ? ['bonusVeto'] : []
  const waitingKeys: DockKey[] = state.waiting ? ['startGame'] : []
  if (state.kind === 'setup') return { primary: ['settings'], secondary: ['invite'], more: [...dates, ...slots] }
  // A finished Event is read-only for good: the Host can still rotate the link (#277), start the ceremony (#309) and uncover the Hidden wheel (#1028,
  // withUncover), and nothing else remains but „Event löschen“ in Mehr (#333). HostDock lists „Einladen“ in „Mehr“ too.
  if (state.kind === 'finished') return { primary: ['ceremony'], secondary: ['invite'], more: [] }
  // The running layouts compose the game actions once (GAME_ACTIONS), in Mehr before the settings.
  const game = GAME_ACTIONS.filter(key => key !== 'bonusVeto' || bonusVetoOpen)
  // Each Session layout is spelled once, here (#285).
  const layoutOf = (primary: HostDockState['primary']): DockLayout => {
    switch (primary) {
      case 'start': return { primary: ['start'], secondary: [...dates, 'invite'], more: [...slots, ...bonus, 'settings'] }
      case 'setGame': return { primary: ['setGame'], secondary: ['end', 'invite'], more: [...dates, ...slots, ...game, 'settings'] }
      // While a Party may still ban (#1063, 24-aufholjagd § HostDock C1): „Ohne Ban drehen“ beside the spin that waits, Einladen in Mehr after the set.
      case 'spin':
        if (state.banWaiting.length > 0) return { primary: ['spin'], secondary: ['spinNoBan', 'end'], more: ['setGame', 'invite', ...dates, ...slots, ...game, 'settings'] }
        // Loser's Pick (#1064, C7), and every ban made or passed (#1063, „Banned / passed“): the set beside the spin, Einladen in Mehr, so the pill keeps three.
        if (state.setBesideSpin) return { primary: ['spin'], secondary: ['setGame', 'end'], more: ['invite', ...dates, ...slots, ...game, 'settings'] }
        return { primary: ['spin'], secondary: ['end', 'invite'], more: ['setGame', ...dates, ...slots, ...game, 'settings'] }
      // Pick & Ban (#1069, 25-pick-und-ban § HostDock): the Session's end stays in the pill (a hold never sits in Mehr), the set waits in Mehr first. While picks
      // wait (#1070) „Spiel starten“ leads: the pill keeps „Picken starten“ beside it and „Bannen starten“ waits first in Mehr; while a turn runs or the places
      // are drawn it waits in Mehr, locked with its reason. The game that decides a Tie (#1070): its spin with the set beside it, and no start of a turn.
      case 'startPick': return { primary: ['startPick'], secondary: ['startBan', 'end'], more: ['setGame', 'invite', ...dates, ...slots, ...game, 'settings'] }
      case 'startGame': return { primary: ['startGame'], secondary: ['startPick', 'end'], more: ['startBan', 'setGame', 'invite', ...dates, ...slots, ...game, 'settings'] }
      case 'spinLastGame': return { primary: ['spinLastGame'], secondary: ['setGame', 'end'], more: ['invite', ...dates, ...slots, ...game, 'settings'] }
      case 'turnRunning': return { primary: ['turnRunning'], secondary: ['cancelTurn', 'end'], more: [...waitingKeys, 'setGame', 'invite', ...dates, ...slots, ...game, 'settings'] }
      case 'drawing': return { primary: ['drawing'], secondary: ['end'], more: [...waitingKeys, 'setGame', 'invite', ...dates, ...slots, ...game, 'settings'] }
      case 'setDate': return { primary: dates, secondary: ['invite'], more: [...slots, ...bonus, 'settings'] }
      default: return { primary: [], secondary: ['invite'], more: [...bonus, 'settings'] }
    }
  }
  if (state.closing === null) return layoutOf(state.primary)
  // A closing Event lays out its kind's own layout without the closing primary (#285): a running Session with its game set, not the spin (a
  // closing Event has no game to spin for, so Mehr keeps no „Nächstes Spiel setzen“); teams and between with the start, even when no Session is left
  // to start; done with nothing, as after the last Session no Session polls any more.
  const kindLayout = layoutOf(state.kind === 'running' ? 'setGame' : state.kind === 'done' ? null : 'start')
  // The Game count is reached: no game to set or spin, no Session to start (a Host who plays on raises the Game count first, and the start returns).
  if (state.closing === 'finish') return { ...kindLayout, primary: ['finish'] }
  // A Tie (#278): the hold, the last game next to it, and the Session's hold while one runs, so both holds are in the pill's first three. A hold never sits in Mehr
  // (HostDock lists Mehr without it). A League has no last game (#694), so none is offered there. Between Sessions the Dates move to Mehr to keep the pill at three; after the last Session nothing polls.
  return {
    primary: ['finishTie'],
    secondary: [...(state.lastGameRejection === 'no_last_game' ? [] : ['lastGame' as const]), ...kindLayout.secondary.filter(key => key !== 'setDate')],
    more: [...kindLayout.secondary.filter(key => key === 'setDate'), ...kindLayout.more],
  }
}

/**
 * The rule's reason the coin cannot be tossed now, or null (#235): the dock's disabled reason while a toss flies, from the
 * Event read's toss and the server clock. The reason is the rule's (coinRejection, the Host asks here); its words are reasonKey's.
 */
export function coinRejectionAt({ sessions, coin }: Pick<EventView, 'sessions' | 'coin'>, nowMs: number): CoinRejection | null {
  return coinRejection({ isHost: true, sessions, latest: coin, now: nowMs })
}

/**
 * The rule's reason the ceremony cannot start now, or null (#309): the dock's disabled reason while a run plays, from the Event read's
 * ceremony and the server clock. The reason is the rule's (ceremonyRejection, the Host asks here); its words are reasonKey's.
 */
export function ceremonyRejectionAt({ event, ceremony }: Pick<EventView, 'ceremony'> & { event: Pick<EventView['event'], 'phase'> }, nowMs: number): CeremonyRejection | null {
  return ceremonyRejection({ isHost: true, phase: event.phase, latest: ceremony, now: nowMs })
}
