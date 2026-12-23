import { Ban, Check, CircleCheckBig, CirclePlus, Eye, Handshake, SkipForward, Trash2, X } from '@lucide/vue'
import type { DockAction } from '~/components/event/HostDock.vue'
import { formatScreen, reasonKey, type ReasonScreen } from '~/utils/common/api-error'
import { partiesOf, partyFace } from '~/utils/board/party-face'
import { joinNames } from '~/utils/common/list'
import { ceremonyRejectionAt, coinRejectionAt, dockLayout, hostDockState, vetoWindowKeys, type DockKey } from '~/utils/event/host-dock'
import type { ApiErrorCode } from '~~/shared/errors'
import type { EventView } from '~~/shared/event'
import { settingsPath } from '~~/shared/links'
import { leadersOf } from '~~/shared/finish'
import { msOf } from '~~/shared/instant'
import type { TurnStartRejection } from '~~/shared/pick-ban'
import { drawEnd, turnSecondsLeft, turnWordKey } from '~/utils/rounds/pick-ban-stage'
import { clockText } from '~/utils/rounds/veto-bar'
import { BonusShieldIcon, CalendarCheckIcon, CalendarClockIcon, CoinIcon, FadersIcon, FinishFlagIcon, GamepadIcon, InviteIcon, MedalIcon, PlayIcon, StopwatchIcon, TrophyIcon, WheelIcon } from '~/utils/common/memphis-icons'

// The Host's dock actions (11-event-seite § HostDock, #155, #164): hostDockState says which primary the Event offers (Event
// einrichten, Termin fixieren, Session starten, Nächstes Spiel setzen, Rad drehen, Event abschließen, Siegerehrung starten, or none after the last Session) and
// dockLayout which actions sit where (named parts: primary, secondary, more; review 1.4 A4). Each action is one entry below.
// „Session starten“, „Nächstes Spiel setzen“ and „Rad drehen“ look disabled with the rule's reason when they cannot run; „Session beenden“ is
// a secondary hold. At a Tie (#278) „Unentschieden“ takes the primary's place as a hold, and „Letztes Spiel“ is a plain
// button beside it; the finish holds send the Parties on Place 1 they showed (review 0.8 S2). „Termin für Session m“ stays while another
// Session still polls, and „Termine bearbeiten“ while the Date poll is open. „Event löschen“ (#333) is in Mehr in every state; it opens the
// delete sheet, whose hold deletes, and it is disabled with its reason while a Session runs.
// `veto` is the short list for the Veto bar's „Mehr“ (#1111, vetoWindowKeys): the bar takes the dock's place while the Host's own Party has a Veto window.
// Every Phase before the Event finishes has Einstellungen and Einladen (#147). „Termin fixieren“ looks disabled with its reason
// when no open future Slot can become a Date (#52). What each action does is the stage's change or a dialog the page owns (#283): the page passes `actions` and `dialogs`.

/** What the dock opens of the Host's dialogs (EventHostDialogs exposes them; the page passes its template ref). */
export interface HostDialogs {
  openSlotEditor: () => void
  openConfirm: () => void
  openStart: () => void
  openSetGame: () => void
  openCountdown: () => void
  openBonusVeto: () => void
  /** Opens the delete sheet (#333); its hold deletes the Event. */
  openDelete: () => void
  /** Opens the early Finish sheet (#953); its hold finishes the Event with the sole leader. */
  openFinishEarly: () => void
  /** Opens the confirm „Ohne Ban drehen?“ (#1063); its button spins. */
  openSpinNoBan: () => void
  /** Opens the confirm „Bann-Zug abbrechen?“ (#1069); its button cancels the running turn. */
  openCancelTurn: () => void
  /** Opens the waiting picks of Pick & Ban to start one (#1070, „Spiel starten“). */
  openStartGame: () => void
}

export function useHostActions(
  view: MaybeRefOrGetter<EventView | null | undefined>,
  slug: MaybeRefOrGetter<string>,
  { pollOpen, setBlocked, serverNow }: { pollOpen: MaybeRefOrGetter<boolean>, setBlocked: MaybeRefOrGetter<string | null>, serverNow: () => number },
  { actions, dialogs, invite }: { actions: ReturnType<typeof useStageActions>, dialogs: MaybeRefOrGetter<HostDialogs | null | undefined>, invite: () => void },
) {
  const { t } = useI18n()
  const { toast } = useToast()

  const handlers = {
    invite,
    editSlots: () => toValue(dialogs)?.openSlotEditor(),
    setDate: () => toValue(dialogs)?.openConfirm(),
    start: () => toValue(dialogs)?.openStart(),
    /** Ends the Running Session; the dock's hold calls it after the hold and learns whether the server took it. */
    end: actions.endSession,
    // The label the Host held is the outcome, and the Parties on Place 1 the Host saw are the winners, that the server compares with the Standings (#277, #278,
    // review 0.8 S2): a Correction during the hold is refused, not finished as something else. The hold learns whether the server took it.
    finish: (winners: number[]) => actions.finish({ outcome: 'winner', winners }),
    finishTie: (winners: number[]) => actions.finish({ outcome: 'tie', winners }),
    /** Adds the last game while the Standings are a Tie (#278); the button learns whether the server took it. */
    lastGame: actions.lastGame,
    setGame: () => toValue(dialogs)?.openSetGame(),
    spin: () => void actions.spin(),
    /** Asks first (#1063, decision 8): the spin lets the open bans lapse for this game. */
    spinNoBan: () => toValue(dialogs)?.openSpinNoBan(),
    countdown: () => toValue(dialogs)?.openCountdown(),
    /** Tosses the Coin flip (#235): no dialog; the send refetches the Event read. */
    coin: () => void actions.toss(),
    bonusVeto: () => toValue(dialogs)?.openBonusVeto(),
    /** Skips the Clip for everyone (#1111): a tap, as in the Clip's bar. */
    skipClip: () => void actions.skipClip(),
    /** Starts the Award ceremony of the finished Event (#309): a tap, no dialog; the send refetches the Event read. */
    ceremony: () => void actions.startCeremony(),
    /** Opens the delete sheet (#333): no send here, the sheet's hold sends it. */
    delete: () => toValue(dialogs)?.openDelete(),
    /** Opens the early Finish sheet (#953): no send here, the sheet's hold sends the finish. */
    finishEarly: () => toValue(dialogs)?.openFinishEarly(),
    /** Uncovers the Hidden wheel (#957): a tap, no confirm; the send refetches the Event read, and the room's event.changed tells every device. */
    uncover: () => void actions.uncover(),
    /** Starts a turn of Pick & Ban (#1069): no confirm, the start is cheap to cancel. */
    startPick: () => void actions.startTurn('pick'),
    startBan: () => void actions.startTurn('ban'),
    /** Asks first (#1069, 25-pick-und-ban § Dialogs): a cancel throws away what was chosen. */
    cancelTurn: () => toValue(dialogs)?.openCancelTurn(),
    /** Opens the waiting picks (#1070): the Host chooses which one starts. */
    startGame: () => toValue(dialogs)?.openStartGame(),
  }

  // Pick & Ban's clock in the dock (#1069): the running turn's „läuft · 0:42“ counts down, and the lock while the places are drawn ends at the last place.
  const until = () => {
    const pickBan = toValue(view)?.pickBan
    if (!pickBan) return null
    return pickBan.turn ? msOf(pickBan.turn.endsAt) : drawEnd(pickBan)
  }
  const clock = useServerTicker(serverNow, { until, every: 250 })
  /** The dock's short words for a start the read refuses (25-pick-und-ban § HostDock „A start blocked“); any other reason in the shared words. */
  const SHORT: Partial<Record<TurnStartRejection, string>> = { places_full: 'pickBan.blockedFullShort', pick_waits: 'pickBan.blockedWaitsShort', too_few_open_games: 'pickBan.blockedFewShort', no_open_game: 'pickBan.blockedNoneShort' }

  const lists = computed((): { dock: DockAction[], veto: DockAction[] } => {
    const current = toValue(view)
    if (!current) return { dock: [], veto: [] }
    const now = clock.value ?? serverNow()
    const state = hostDockState({ ...current, now })
    // The Bonus Veto is in the dock while the Event's read allows one (#233): a Selection mode that knows Vetoes (#1049: Host pick too), and no Event-level reason refuses it.
    const layout = dockLayout(state, { pollOpen: toValue(pollOpen), bonusVetoOpen: current.bonusVetoes?.rejection === null })
    /** Runs `run`, or answers the click with the reason as a toast while the rule refuses. */
    const guarded = (reason: string | undefined, run: () => void) => () => (reason ? toast({ tone: 'info', text: reason }) : run())

    /** The words of a rule's reason as a disabled action says them, or undefined while nothing refuses (reasonKey: app/utils/common/api-error.ts). */
    const reasonText = (rejection: ApiErrorCode | null, screen?: ReasonScreen) => (rejection === null ? undefined : t(reasonKey(rejection, screen)))
    // An empty Seat blocks these three in free-for-all (#1056): the reason speaks of Slots there.
    const format = formatScreen(current.settings)
    const startReason = reasonText(state.startRejection, format)
    // While the places are drawn the page locks the set (decision 3 on #1066): the server takes it, the page waits for the draw.
    const setReason = reasonText(state.setRejection, format) ?? (state.drawing ? t('dock.setBlocked.turn_running') : undefined)
    const turnStartReason = (rejection: TurnStartRejection | null) => (rejection === null ? undefined : SHORT[rejection] ? t(SHORT[rejection]) : reasonText(rejection, format))
    const startPickReason = turnStartReason(state.turnStart.pick)
    const startBanReason = turnStartReason(state.turnStart.ban)
    const turnLabel = state.turn ? t('dock.turnRunning', { turn: t(turnWordKey(state.turn.kind)), time: clockText(turnSecondsLeft(state.turn, now)) }) : ''
    // While a Trailing Party may still ban (#1063, decision 8), the spin waits with the Parties' names; „Ohne Ban drehen“ beside it spins after a confirm.
    const banNames = joinNames(state.banWaiting.map(team => partyFace(team, partiesOf(current), t).name))
    const banReason = state.banWaiting.length === 0 ? undefined : t(format === 'ffa' && state.banWaiting.length === 1 ? 'dock.waitBanFfa' : 'dock.waitBan', { parties: banNames })
    const spinReason = reasonText(state.spinRejection, format) ?? banReason
    const lastGameReason = reasonText(state.lastGameRejection, 'lastGame')
    // Pick & Ban (#1070): „Letztes Spiel“ spins the Glücksrad over the open and the waiting games; without one left it adds the game alone.
    const tieWheel = current.pickBan ? current.pickBan.open.length + current.pickBan.waiting.length : null
    const lastGameLabel = tieWheel === null ? t('dock.lastGame') : tieWheel > 0 ? t('pickBan.lastGame.spin') : t('pickBan.lastGame.add')
    // The coin's reason is the rule's, with the server clock (#235): it stays while the toss flies, and the Event read's landing refetch clears it.
    const coinReason = reasonText(coinRejectionAt(current, serverNow()))
    // The ceremony's reason is the rule's, with the server clock (#309): it stays while a run plays, and the read at the run's end (stageInstants) clears it.
    const ceremonyReason = reasonText(ceremonyRejectionAt(current, serverNow()))
    // „Event löschen“ (#333) is refused while a Session runs: the same rule the route applies (runningOf), so the reason shows at once.
    const deleteReason = current.runningSessionId === null ? undefined : reasonText('session_running', 'deleteEvent')
    // The Parties on Place 1 of the Standings this dock shows: what the finish tells the server the Host saw (review 0.8 S2).
    const winners = leadersOf(current.standings ?? [])

    const entries: Record<DockKey, DockAction> = {
      invite: { key: 'invite', label: t('common.invite'), icon: InviteIcon, group: t('dock.group.people'), run: handlers.invite },
      settings: {
        key: 'settings',
        label: t(state.kind === 'setup' ? 'dock.setup' : 'dock.settings'),
        icon: FadersIcon,
        group: t('dock.group.event'),
        run: () => navigateTo(settingsPath(toValue(slug))),
      },
      slots: { key: 'slots', label: t('mvp.slots.title'), icon: CalendarClockIcon, group: t('dock.group.dates'), run: handlers.editSlots },
      setDate: {
        key: 'setDate',
        // Named by its Session once another Session is dated or started; before that it is simply „Termin fixieren“.
        label: t(state.pollNumber !== null && ['teams', 'running', 'between'].includes(state.kind) ? 'dock.setDateN' : 'dock.setDate', { n: state.pollNumber }),
        icon: CalendarCheckIcon,
        group: t('dock.group.dates'),
        disabledReason: toValue(setBlocked) ?? undefined,
        run: handlers.setDate,
      },
      start: {
        key: 'start',
        label: t(state.number === null ? 'dock.start' : 'dock.startN', { n: state.number }),
        icon: PlayIcon,
        group: t('dock.group.event'),
        disabledReason: startReason,
        run: guarded(startReason, handlers.start),
      },
      end: {
        key: 'end',
        label: t(state.number === null ? 'dock.endSession' : 'dock.endN', { n: state.number }),
        icon: FinishFlagIcon,
        group: t('dock.group.event'),
        hold: true,
        run: handlers.end,
      },
      // The medal of the feed's `event_finished` (#277); a hold like „Session beenden“, since it cannot be undone.
      finish: {
        key: 'finish',
        label: t('dock.finish'),
        icon: MedalIcon,
        group: t('dock.group.event'),
        hold: true,
        run: () => handlers.finish(winners),
      },
      // With a Tie the Host decides (#278): the same hold, for „Unentschieden“. The server compares the outcome with the Standings, so a stale hold is refused.
      finishTie: {
        key: 'finishTie',
        label: t('dock.finishTie'),
        icon: Handshake,
        group: t('dock.group.event'),
        hold: true,
        run: () => handlers.finishTie(winners),
      },
      // The early Finish (#953): a plain Mehr item (a hold there would run at once), which opens the sheet whose hold finishes. Only while the rule passes.
      finishEarly: { key: 'finishEarly', label: t('dock.finishEarly'), icon: CircleCheckBig, group: t('dock.group.event'), run: handlers.finishEarly },
      // „Rad aufdecken“ (#957, #1028): a plain button without a confirm or a hold, since it ends nothing; it shows only while the uncover is open (dockLayout).
      // `dockOnly`, as „Letztes Spiel“: in the pill it is not repeated in „Mehr“; in the Tie layout it sits in Mehr alone, and the phone sheet lists it always.
      uncover: { key: 'uncover', label: t('dock.uncover'), icon: Eye, group: t('dock.group.game'), dockOnly: true, run: handlers.uncover },
      // A plain button: only the primary is held, and the server makes a double press harmless. At the maximum it stays, dashed, with its reason.
      // `dockOnly` (#278): in the pill it is not repeated in „Mehr“ (the Tie's pill holds it beside the two holds).
      lastGame: {
        key: 'lastGame',
        label: lastGameLabel,
        icon: tieWheel ? WheelIcon : CirclePlus,
        group: t('dock.group.event'),
        disabledReason: lastGameReason,
        dockOnly: true,
        run: guarded(lastGameReason, () => void handlers.lastGame()),
      },
      // The finished Event's primary (#309): a tap, not a hold, since it loses nothing. It stays after the first start, disabled while a run plays.
      ceremony: {
        key: 'ceremony',
        label: t('dock.ceremony'),
        icon: TrophyIcon,
        group: t('dock.group.event'),
        disabledReason: ceremonyReason,
        run: guarded(ceremonyReason, handlers.ceremony),
      },
      setGame: {
        key: 'setGame',
        label: t('dock.setGame'),
        icon: GamepadIcon,
        group: t('dock.group.game'),
        disabledReason: setReason,
        run: guarded(setReason, handlers.setGame),
      },
      spin: {
        key: 'spin',
        // A Round whose draws were all vetoed waits for a respin (#231): the same action, named for it.
        label: t(current.setGame?.respin ? 'dock.respin' : 'dock.spin'),
        icon: WheelIcon,
        group: t('dock.group.game'),
        disabledReason: spinReason,
        run: guarded(spinReason, handlers.spin),
      },
      // „Ohne Ban drehen“ (#1063, 24-aufholjagd § HostDock C2): a plain button beside the waiting spin; the confirm says what lapses.
      spinNoBan: { key: 'spinNoBan', label: t('dock.spinNoBan'), icon: WheelIcon, group: t('dock.group.game'), run: handlers.spinNoBan },
      // Pick & Ban (#1069, 25-pick-und-ban § HostDock): the two starts, each disabled with the read's short reason; the running turn as a disabled primary that
      // counts down, with „Zug abbrechen“ beside it; „Glücksrad zieht …“ while the places are drawn.
      startPick: { key: 'startPick', label: t('pickBan.startPick'), icon: Check, group: t('dock.group.game'), disabledReason: startPickReason, run: guarded(startPickReason, handlers.startPick) },
      startBan: { key: 'startBan', label: t('pickBan.startBan'), icon: Ban, group: t('dock.group.game'), disabledReason: startBanReason, run: guarded(startBanReason, handlers.startBan) },
      turnRunning: { key: 'turnRunning', label: turnLabel, icon: StopwatchIcon, group: t('dock.group.game'), disabledReason: t('dock.turnRunningReason'), run: guarded(t('dock.turnRunningReason'), () => {}) },
      cancelTurn: { key: 'cancelTurn', label: t('dock.cancelTurn'), icon: X, group: t('dock.group.game'), run: handlers.cancelTurn },
      // „Spiel starten“ (#1070, 25-pick-und-ban § HostDock): the waiting picks to start one, locked like the set (a running turn, the places being drawn).
      startGame: { key: 'startGame', label: t('pickBan.startGame'), icon: PlayIcon, group: t('dock.group.game'), disabledReason: setReason, run: guarded(setReason, handlers.startGame) },
      // The game that decides a Tie (#1070): the spin again after a put-back, refused with the spin's reason while the game is drawn or played.
      spinLastGame: { key: 'spinLastGame', label: t('pickBan.lastGame.spin'), icon: WheelIcon, group: t('dock.group.game'), disabledReason: spinReason, run: guarded(spinReason, handlers.spin) },
      drawing: { key: 'drawing', label: t('dock.drawing'), icon: WheelIcon, group: t('dock.group.game'), disabledReason: t('dock.drawingReason'), run: guarded(t('dock.drawingReason'), () => {}) },
      // One toss at a time: the action is disabled with the reason while the coin flies (#235), and otherwise tosses at once.
      coin: {
        key: 'coin',
        label: t('coin.title'),
        icon: CoinIcon,
        group: t('dock.group.game'),
        disabledReason: coinReason,
        run: guarded(coinReason, handlers.coin),
      },
      // The sheet itself says when a Countdown runs (CountdownSheet); the action always opens it (#236).
      countdown: {
        key: 'countdown',
        label: t('countdown.title'),
        icon: StopwatchIcon,
        group: t('dock.group.game'),
        run: handlers.countdown,
      },
      // The Clip's own bar has it too; here it is in reach for a Host who closed the Clip on this device (#1111). It ends the Veto window sooner (#506).
      skipClip: { key: 'skipClip', label: t('dock.skipClip'), icon: SkipForward, group: t('dock.group.game'), run: handlers.skipClip },
      // The sheet lists the Parties and holds each grant to confirm (#233); the action only opens it.
      bonusVeto: {
        key: 'bonusVeto',
        label: t('dock.bonusVeto'),
        icon: BonusShieldIcon,
        group: t('dock.group.game'),
        run: handlers.bonusVeto,
      },
      // „Event löschen“ (#333): in Mehr in every state; it opens the delete sheet, whose hold deletes. While a Session runs it is disabled with the reason.
      delete: { key: 'delete', label: t('dock.delete'), icon: Trash2, group: t('dock.group.event'), disabledReason: deleteReason, run: guarded(deleteReason, handlers.delete) },
    }

    // The dock lists the parts in this order; `more` waits behind „Mehr“, the others sit in the pill.
    const part = (keys: DockKey[], fields: Pick<DockAction, 'primary' | 'place'>): DockAction[] => keys.map(key => ({ ...entries[key], ...fields }))
    return {
      dock: [
        ...part(layout.primary, { primary: true, place: 'dock' }),
        ...part(layout.secondary, { place: 'dock' }),
        ...part(layout.more, { place: 'more' }),
      ],
      veto: part(vetoWindowKeys(layout, { clip: current.clip !== null }), { place: 'more' }),
    }
  })
  return { dock: computed(() => lists.value.dock), veto: computed(() => lists.value.veto) }
}
