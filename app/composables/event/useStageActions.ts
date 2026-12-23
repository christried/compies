import { useEventMutation } from '~/composables/event/useEventMutation'
import type { ReasonScreen } from '~/utils/common/api-error'
import type { SeenSeat } from '~~/shared/board'
import type { CountdownCommand } from '~~/shared/countdown'
import type { EventNotesChange, EventNotesSaved, LastGameAdded, WheelUncovered } from '~~/shared/event'
import type { FinishRequest } from '~~/shared/finish'
import type { PickBanKind } from '~~/shared/pick-ban'
import type { ResultPlace } from '~~/shared/results'
import type { PickTakenOut, RoundSet, TurnCancelled, TurnChoice, TurnStarted, WalkoverSet } from '~~/shared/stage'

// The stage's changes (#257, Q6 of review 0.7): the Host's Session, round and Countdown actions and the Players' Veto and clip
// actions, each one `send` to its path. The page holds no request string; a refused change shows the shared error copy, and the
// Event is refetched taken or not (useEventMutation, ADR 0001). The Host's dialogs and the Activity sheets still send their own.

/** `refresh` refetches the Event, or asks the page to (useEventMutation); `screen` is the Format's words for a refused spin and a refused Veto (formatScreen, #1056, #1057). */
export function useStageActions(slug: MaybeRefOrGetter<string>, refresh: () => unknown, screen: () => ReasonScreen | undefined = () => undefined) {
  const { send } = useEventMutation(slug, refresh)

  /** A Player casts their Party's Veto on a draw (#231); the hold on the button learns whether the server took it. */
  const castVeto = (drawId: string) => send('POST', `draws/${drawId}/veto`, { screen: screen() })

  /** The Host skips the clip for everyone (#230); the overlay learns whether the server took it. */
  const skipClip = () => send('POST', 'clip/skip')

  /** Puts an open Round back (#228); the hold on its card learns whether the server took it. */
  const putBackRound = (roundId: string) => send('DELETE', `rounds/${roundId}`)

  /** Enters an open Round's Result or corrects one, the Host's only (#273, #275), in free-for-all with whom the Host saw on each position (#1120); the sheet learns whether the server took it and closes. */
  const enterResult = (roundId: string, places: ResultPlace[], seen?: SeenSeat[]) => send('PUT', `rounds/${roundId}/result`, { body: { places, seen } })

  /** Decides a Pairing without a game (#693, the Host's Walkover): for a Party, in free-for-all with whom the Host saw there (#1120), or with null takes it back; the dialog learns whether the server took it and closes. */
  const setWalkover = (number: number, team: number | null, seen?: SeenSeat[]) => (team === null
    ? send<WalkoverSet>('DELETE', `pairings/${number}/walkover`, { screen: screen() })
    : send<WalkoverSet>('PUT', `pairings/${number}/walkover`, { body: { team, seen }, screen: screen() }))

  /**
   * Saves the Host's notes of one game (#464, route of #731): the Event notes (`notes`) and the Game notes (`gameNotes`, #835), each only when the change carries it; `null`
   * clears. The game dialog learns whether the server took it: `send` resolves only after the Event is refetched, so the dialog that leaves edit mode finds the saved
   * documents in `eventNotes` and `hostGames`, and the Round card, the pool and the popovers read the new Game notes too. A refusal is toasted by `send` and the dialog stays in edit mode.
   */
  const saveEventNotes = (gameId: string, change: EventNotesChange) => send<EventNotesSaved>('PUT', `games/${gameId}/notes`, { body: change })

  /** Spins the Lucky Wheel for the next game (#229). */
  const spin = () => send('POST', 'rounds/spin', { screen: screen() })

  /**
   * Bans a game from the wheel for the viewer's Party under Loser's Advantage (#1063, route of #666), or passes with „Kein Ban“; the panel learns whether the
   * server took it. A teammate who was faster makes the server answer `ban_already_made`, which is toasted in the Format's words and names nobody (story 37).
   */
  const ban = (gameId: string) => send('POST', 'bans', { body: { gameId }, screen: screen() })
  const passBan = () => send('POST', 'bans/pass', { screen: screen() })
  /**
   * Picks the next game for the viewer's Party under Loser's Pick (#1064, route of #665); the panel learns whether the server took it. A teammate who was
   * faster makes the server answer `round_being_drawn` or `result_awaited`, which is toasted and names nobody (decision 6); `not_picking` has its ffa words.
   */
  const pick = (gameId: string) => send('POST', 'picks', { body: { gameId }, screen: screen() })

  /** The Host starts a Ban turn or a Pick turn of Pick & Ban (#1069, route of #1068); the start button learns whether the server took it. */
  const startTurn = (kind: PickBanKind) => send<TurnStarted>('POST', 'turns', { body: { kind } })
  /**
   * A Player bans or picks a game for their Party in the running turn (#1069); the hold learns whether the server took it. A teammate who was faster
   * makes the server answer `choice_already_made`, toasted in the Format's words without a name; a turn that ended meanwhile `turn_over`.
   */
  const chooseInTurn = (turnId: string, gameId: string) => send<TurnChoice>('POST', `turns/${turnId}/choice`, { body: { gameId }, screen: screen() })
  /** The Host cancels the running turn after the confirm (#1069); a turn that ended meanwhile answers `turn_over`, „Der Zug ist schon vorbei.“ */
  const cancelTurn = (turnId: string) => send<TurnCancelled>('DELETE', `turns/${turnId}`)

  /** The Host plays a waiting pick of Pick & Ban (#1070): the set, with no Veto to allow in this mode; the card's button learns whether the server took it. */
  const playPick = (gameId: string) => send<RoundSet>('POST', 'rounds', { body: { gameId, vetoAllowed: false }, screen: screen() })
  /** „Herausnehmen“ (#1070): the Host takes a waiting pick out of the Event after the confirm; the dialog learns whether the server took it. */
  const takeOutPick = (gameId: string) => send<PickTakenOut>('DELETE', `waiting-picks/${gameId}`)

  /** Tosses the coin for the Session (#235). */
  const toss = () => send('POST', 'coin')
  /** Starts the Award ceremony of the finished Event (#309). Not quiet: a refused double start shows „Die Siegerehrung läuft noch.“ */
  const startCeremony = () => send('POST', 'ceremony')

  /** Starts, pauses or resets the Countdown (#236). */
  const countdown = (action: CountdownCommand) => send('POST', `countdown/${action}`)

  /** Ends the Running Session; the dock's hold calls this after the hold and learns whether the server took it. */
  const endSession = () => send('POST', 'sessions/end')

  /**
   * Finishes the Event with the outcome the Host held and the Parties he saw on Place 1 (#277, #278, review 0.8 S2); the dock's hold calls this
   * after the hold and learns whether the server took it. The server refuses with `standings_changed` when either differs from the Standings now.
   * A retry after a lost answer finds the Phase `finished` and answers `wrong_phase`: the first press worked, so it is quiet and counts as taken
   * (#288, as the last-game path does). The Event is refetched and the page reads finished.
   */
  const finish = (request: FinishRequest) => send('POST', 'finish', { body: { outcome: request.outcome, winners: request.winners }, quiet: ['wrong_phase'] })

  /**
   * Raises the Game count by one while the Standings are a Tie (#278); the dock button learns whether the server took it. A second press finds the count
   * incomplete (`results_missing`), which means the first one worked, so it is quiet and counts as taken. At the maximum the dock's own copy answers.
   */
  const lastGame = () => send<LastGameAdded>('POST', 'last-game', { quiet: ['results_missing'], screen: 'lastGame' })

  /** Uncovers the Hidden wheel (#957). A second press finds it uncovered (`wheel_uncovered`): quiet, since the wheel already shows its games. */
  const uncover = () => send<WheelUncovered>('POST', 'uncover', { quiet: ['wheel_uncovered'] })

  /** Withdraws one Session's Date and frees its Slot (#55). */
  const reopenSession = (sessionId: string) => send('POST', `sessions/${sessionId}/reopen`)

  /** Removes a Session, whose Slot goes back to the poll (#55). */
  const removeSession = (sessionId: string) => send('DELETE', `sessions/${sessionId}`)

  return { castVeto, skipClip, putBackRound, enterResult, setWalkover, saveEventNotes, spin, ban, passBan, pick, startTurn, chooseInTurn, cancelTurn, playPick, takeOutPick, toss, startCeremony, countdown, endSession, finish, lastGame, uncover, reopenSession, removeSession }
}
