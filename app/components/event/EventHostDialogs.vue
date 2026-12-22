<script setup lang="ts">
import { X } from '@lucide/vue'
import { formatScreen } from '~/utils/common/api-error'
import { joinNames } from '~/utils/common/list'
import { teamsText } from '~/utils/setup/settings-summary'
import { ARCHIVE_KEY, HOME_EVENTS_KEY } from '~/utils/event/event-data'
import { dateBlockedKey } from '~/utils/event/event-page'
import { turnWordKey } from '~/utils/rounds/pick-ban-stage'
import { leadersOf } from '~~/shared/finish'
import { isFullPoolGame } from '~~/shared/game'
import { hasStarted } from '~~/shared/session-state'
import { opensWindow } from '~~/shared/rounds'
import { eventHasWheel, eventKnowsVetoes } from '~~/shared/settings'
import type { SeenSeat } from '~~/shared/board'
import type { DatedSessionView, EventView } from '~~/shared/event'
import { WheelIcon, PadlockIcon, PlayIcon } from '~/utils/common/memphis-icons'

// The Host's dialogs and sheets of the Event page (#52, #55, #164): the Date confirm dialog, the reschedule dialog, the
// Slot editor, the add-Session sheet, the start dialog and the picker of the next game (#228). The page opens them (from the dock, the poll and the Sessions
// card) through the methods this component exposes. The delete sheet (#333) sends the Host's delete and leaves for Home.
// Each closes only when the server took the change (useEventMutation's `send`, #74).
const props = defineProps<{
  slug: string
  view: EventView
  /** The open Slots with their day and time in Berlin, as the page shows them. */
  slots: { id: string, day: string, time: string, past: boolean }[]
  votes: ReturnType<typeof useOptimisticVotes>
  /** Refetches the Event, after the Slot editor changed it. */
  refresh: () => unknown
  /** The Date poll is open (the page's datePollOpen, #238): the Slot editor is there. */
  pollOpen: boolean
  /** Sessions can be added in this Phase (the page's sessionsEditable, #238). */
  canChangeSessions: boolean
  /** The server's clock (the page's useServerClock): the Countdown sheet asks whether one runs (#236). */
  serverNow: () => number
}>()

const { t } = useI18n()
const { toast } = useToast()
const { send } = useEventMutation(() => props.slug, props.refresh)

// The Date (#52): the Host picks only the Slot; its time goes to the next Session without a Date.
const confirmOpen = ref(false)
const confirming = ref(false)
const confirmPreset = ref<string | null>(null)

/** Sets the Date of the next undated Session from the Slot the Host picked (#52). */
function confirmDate(slotId: string) {
  return send('POST', 'confirm', { body: { slotId }, busy: confirming, done: () => (confirmOpen.value = false) })
}

/** The open Slots the Host can still confirm, in time order, with their counts for the dialog (#52). */
const confirmOptions = computed(() => props.slots
  .filter(slot => !slot.past)
  .map(slot => ({ id: slot.id, day: slot.day, time: slot.time, ...props.votes.countsFor(slot.id), notes: props.votes.notesFor(slot.id, props.view.members) })))

/** The Dates still missing after the one the Host sets now (#52): the dialog says so. */
const missingAfterSet = computed(() => Math.max(props.view.missingDates - 1, 0))

/** Opens the confirm dialog: the Slot picked on its card, else the Best slot, else the earliest future Slot. */
function openConfirm(slotId?: string) {
  const first = confirmOptions.value[0]
  if (!first) {
    toast({ tone: 'info', text: t(dateBlockedKey(props.slots) ?? 'mvp.set.noFutureSlot') })
    return
  }
  confirmPreset.value = slotId ?? props.view.bestSlotId ?? first.id
  confirmOpen.value = true
}

// Reschedule (#55).
const rescheduleOpen = ref(false)
const rescheduling = ref(false)
const rescheduleSessionId = ref<string | null>(null)

function openReschedule(sessionId: string) {
  rescheduleSessionId.value = sessionId
  rescheduleOpen.value = true
}

/** The Session the reschedule dialog moves, while it still has its Date (#55). */
const rescheduleSession = computed(() => props.view.sessions
  .find((session): session is DatedSessionView => session.id === rescheduleSessionId.value && session.startsAt !== null) ?? null)

/** Moves that Session's Date to a new Berlin time (`YYYY-MM-DDTHH:mm`); the dialog shows only while it has one. */
function rescheduleDate(startsAt: string) {
  return send('POST', `sessions/${rescheduleSessionId.value}/reschedule`, { body: { startsAt }, busy: rescheduling, done: () => (rescheduleOpen.value = false) })
}

// Adding a Session (#55): in every Phase before the Event finishes (the page's canChangeSessions).
const addOpen = ref(false)
const adding = ref(false)

/** Adds a Session with this Berlin time, or without one (null) to leave its Date to the poll (#55). */
function addSession(startsAt: string | null) {
  return send('POST', 'sessions', { body: startsAt === null ? {} : { startsAt }, busy: adding, done: () => (addOpen.value = false) })
}

// The Slot editor (#15) is there while the Date poll is open (#164, the page's pollOpen).
const editing = ref(false)
const editableSlots = computed(() => props.view.slots.map(slot => ({
  id: slot.id,
  startsAt: slot.startsAt,
  votes: props.view.votes.filter(vote => vote.slotId === slot.id).length,
})))

// Starting a Session (#164): the dock's primary asks first (the first start locks the teams and freezes their names).
const startOpen = ref(false)
const starting = ref(false)
const firstStart = computed(() => !hasStarted(props.view.sessions))
// The Parties below the page (`useParties`): the Format's texts (free-for-all: the start locks Slots, not teams) and the early Finish's Leading Party.
const parties = useParties(() => props.view.teams)
const ffa = parties.ffa
/** Free-for-all (#1056): the start locks Slots, not teams, and a refused start or set game speaks of Slots. */

const startLabel = computed(() => {
  const number = props.view.start?.number ?? null
  return number === null ? t('dock.start') : t('dock.startN', { n: number })
})

function startSession() {
  return send('POST', 'sessions/start', { busy: starting, screen: formatScreen(props.view.settings), done: () => (startOpen.value = false) })
}

// Setting the next game (#228): the picker lists the games left in the Game pool, whole, as the Host reads them.
const pickerOpen = ref(false)
/** „Spiel starten“ (#1070): the same sheet with the waiting picks alone. */
const startingGame = ref(false)
const setting = ref(false)
// Pick & Ban (#1070, 25-pick-und-ban § NextGamePicker): the waiting picks come first, the pool's games left are its open games. While the game that decides a
// Tie is still to be played no waiting pick is offered: the sheet lists every game left as the pool, as in every mode.
const waitingIds = computed(() => {
  const pickBan = props.view.pickBan
  return pickBan && !pickBan.tieGame ? new Set(pickBan.waiting.map(pick => pick.gameId)) : null
})
const poolLeft = computed(() => {
  const left = new Set(props.view.setGame?.left ?? [])
  return (props.view.pool ?? []).filter(isFullPoolGame).filter(game => left.has(game.id) && !waitingIds.value?.has(game.id))
})
const waitingGames = computed(() => {
  const ids = waitingIds.value
  if (!ids) return null
  // In the order they wait, oldest reveal first.
  const byId = new Map((props.view.pool ?? []).filter(isFullPoolGame).map(game => [game.id, game]))
  return props.view.pickBan!.waiting.flatMap(pick => byId.get(pick.gameId) ?? [])
})

// The Host can allow a Veto on the game they set while some Party has one left (#232, #1049; the rule the server opens the window by),
// by default under Host pick and not under the Lucky Wheel.
const vetoSwitch = computed(() => eventKnowsVetoes(props.view.settings) && opensWindow(props.view.vetoes?.left ?? []))
const vetoByDefault = computed(() => !eventHasWheel(props.view.settings))
// Loser's Pick (#1064, 24-aufholjagd § NextGamePicker C6, decision 9): while a Party picks, the sheet says that the Host's set ends that pick.
const { faceOf: partyFaceOf } = useParties(() => props.view.teams)
const interrupts = computed(() => {
  const picks = props.view.picks
  if (!picks || picks.closed !== null || picks.picker === null) return null
  const ffa = formatScreen(props.view.settings) === 'ffa'
  return t(ffa ? 'nextGame.interruptsPickFfa' : 'nextGame.interruptsPick', { party: partyFaceOf(picks.picker).name, n: picks.number })
})

/** Sets the game as the next Round, with a Veto window when the Host allowed one; the picker closes once the server took it. */
function setNextGame(gameId: string, vetoAllowed: boolean) {
  return send('POST', 'rounds', { body: { gameId, vetoAllowed }, busy: setting, screen: formatScreen(props.view.settings), done: () => {
    pickerOpen.value = false
    startingGame.value = false
  } })
}

// The Bonus Veto sheet (#233) is opened from the dock; its grants go through grantBonusVeto below.
const bonusVetoOpen = ref(false)

// The Countdown (#236): the sheet sends the length in seconds; it closes once the server took it.
const countdownOpen = ref(false)
const countdownSetting = ref(false)

function setCountdown(seconds: number, title: string | null) {
  return send('PUT', 'countdown', { body: { seconds, title }, busy: countdownSetting, done: () => (countdownOpen.value = false) })
}

// The Bonus Veto (#233): the sheet grants one per hold and stays open; the refetch shows the new count. The hold learns whether it was taken.
function grantBonusVeto(team: number, seen?: SeenSeat[]) {
  return send('POST', 'bonus-vetoes', { body: { team, seen } })
}

// „Event löschen“ (#333): the sheet's hold deletes. Once the server took it the page reads nothing more (its read answers 410 from now on):
// Home's list and the Archive's (a finished Event is in it, #984) are dropped so the Event is gone on arrival, the toast says so and the Host lands on Home.
const deleteOpen = ref(false)
let deleted = false
const { send: sendDelete } = useEventMutation(() => props.slug, () => (deleted ? undefined : props.refresh()))

function deleteEvent() {
  return sendDelete('DELETE', '', {
    screen: 'deleteEvent',
    done: () => {
      deleted = true
      clearNuxtData(HOME_EVENTS_KEY)
      clearNuxtData(ARCHIVE_KEY)
      toast({ tone: 'success', text: t('eventDelete.done') })
      void navigateTo('/')
    },
  })
}

// The early Finish (#953): the sheet names the sole Leading Party and the games not played, and its hold sends the regular finish with the
// Parties on Place 1 the page shows (review 0.8 S2), so a Correction meanwhile is refused. It closes once the server took it; the page then reads finished.
const finishEarlyOpen = ref(false)
const finishEarlyFacts = computed(() => {
  const [leader] = leadersOf(props.view.standings ?? [])
  const { end } = props.view
  if (leader === undefined || !end) return null
  return { winners: [leader], team: parties.nameOf(leader), from: end.played + 1, to: end.gameCount }
})

async function finishEarly() {
  const winners = finishEarlyFacts.value?.winners ?? []
  // A retry after a lost answer finds the Event finished (wrong_phase): the first press worked, as the dock's finish hold takes it (#288).
  const taken = await send('POST', 'finish', { body: { outcome: 'winner', winners }, quiet: ['wrong_phase'] })
  if (taken) finishEarlyOpen.value = false
  return taken
}

// „Ohne Ban drehen“ (#1063, decision 8, 24-aufholjagd § HostDock C2): the confirm names the Parties that have not banned yet and says that their ban lapses
// for this game, and that the next game brings a new one; then it spins as the dock's „Rad drehen“ does. The server never refuses the spin for an open ban.
const spinNoBanOpen = ref(false)
const spinningNoBan = ref(false)
const banWaiting = computed(() => joinNames((props.view.bans?.parties ?? []).filter(party => party.state === 'open').map(party => parties.nameOf(party.team))))
function spinNoBan() {
  return send('POST', 'rounds/spin', { busy: spinningNoBan, screen: formatScreen(props.view.settings), done: () => (spinNoBanOpen.value = false) })
}

// „Bann-Zug abbrechen?“ (#1069, 25-pick-und-ban § Dialogs and toasts, frame E1): the confirm for the running turn; it keeps the turn it opened for, and if
// that turn ends while it is open (all chose, the time ran out), it closes and says so. A cancel that crosses the end answers `turn_over` in the same words.
const cancelTurnId = ref<string | null>(null)
const cancelling = ref(false)
const cancelKind = computed(() => t(turnWordKey(props.view.pickBan?.turn?.kind ?? 'ban')))
watch(() => props.view.pickBan?.turn?.id ?? null, (id) => {
  if (cancelTurnId.value === null || id === cancelTurnId.value) return
  cancelTurnId.value = null
  toast({ tone: 'info', text: t('error.turnOver') })
})
function cancelTurn() {
  const id = cancelTurnId.value
  if (id === null) return
  return send('DELETE', `turns/${id}`, { busy: cancelling, done: () => (cancelTurnId.value = null), refused: () => (cancelTurnId.value = null) })
}

defineExpose({
  openSpinNoBan: () => (spinNoBanOpen.value = true),
  openCancelTurn: () => (cancelTurnId.value = props.view.pickBan?.turn?.id ?? null),
  openDelete: () => (deleteOpen.value = true),
  openFinishEarly: () => (finishEarlyOpen.value = true),
  openConfirm,
  openSetGame: () => {
    startingGame.value = false
    pickerOpen.value = true
  },
  openStartGame: () => {
    startingGame.value = true
    pickerOpen.value = true
  },
  openCountdown: () => (countdownOpen.value = true),
  openBonusVeto: () => (bonusVetoOpen.value = true),
  openReschedule,
  openAdd: () => (addOpen.value = true),
  openSlotEditor: () => (editing.value = true),
  openStart: () => (startOpen.value = true),
})
</script>

<template>
  <DateConfirmDialog
    :open="confirmOpen"
    :options="confirmOptions"
    :preselected="confirmPreset"
    :missing-after="missingAfterSet"
    :loading="confirming"
    @confirm="confirmDate"
    @cancel="confirmOpen = false"
  />
  <SlotEditSheet
    v-if="pollOpen"
    :open="editing"
    :slug="slug"
    :slots="editableSlots"
    @close="editing = false"
    @changed="refresh"
  />

  <ConfirmModal
    v-if="view.settings"
    :open="startOpen"
    :title="t('dock.startDialog.title')"
    :icon="PlayIcon"
    :confirm-label="startLabel"
    :loading="starting"
    @confirm="startSession"
    @cancel="startOpen = false"
  >
    <p class="m-0">
      {{ t(`dock.startDialog.${firstStart ? 'textFirst' : 'textLater'}${ffa ? 'Ffa' : ''}`) }}
    </p>
    <p
      v-if="firstStart"
      class="mt-3 mb-0 flex items-center gap-2 text-ui text-ink"
    >
      <AppIcon
        :icon="PadlockIcon"
        :size="16"
      />
      {{ ffa || view.pairingPlan ? teamsText(view.settings, t) : t('dock.startDialog.lock', { teams: view.settings.teamCount, size: view.settings.teamSize }) }}
    </p>
    <!-- A Pairing plan is drawn by this very start (#693, ADR 0022). -->
    <p
      v-if="firstStart && view.pairingPlan"
      class="mt-2 mb-0 text-ui text-ink"
    >
      {{ t('dock.startDialog.draw') }}
    </p>
  </ConfirmModal>

  <ConfirmModal
    :open="spinNoBanOpen"
    :title="t('dock.noBan.title')"
    :icon="WheelIcon"
    :confirm-label="t('dock.noBan.ok')"
    :loading="spinningNoBan"
    @confirm="spinNoBan"
    @cancel="spinNoBanOpen = false"
  >
    <p class="m-0">
      {{ t('dock.noBan.text', { parties: banWaiting }) }}
    </p>
  </ConfirmModal>

  <ConfirmModal
    :open="cancelTurnId !== null"
    :title="t('pickBan.cancelDialog.title', { turn: cancelKind })"
    :icon="X"
    tone="hot"
    :confirm-label="t('pickBan.cancelDialog.ok')"
    :cancel-label="t('pickBan.cancelDialog.keep')"
    :loading="cancelling"
    @confirm="cancelTurn"
    @cancel="cancelTurnId = null"
  >
    <p class="m-0">
      {{ t('pickBan.cancelDialog.text') }}
    </p>
  </ConfirmModal>

  <DateRescheduleDialog
    v-if="rescheduleSession"
    :open="rescheduleOpen"
    :starts-at="rescheduleSession.startsAt"
    :loading="rescheduling"
    @confirm="rescheduleDate"
    @cancel="rescheduleOpen = false"
  />

  <NextGamePicker
    v-if="view.setGame"
    :open="pickerOpen"
    :pool="poolLeft"
    :busy="setting"
    :veto-switch="vetoSwitch"
    :veto-by-default="vetoByDefault"
    :banned="view.setGame.banned"
    :interrupts="interrupts"
    :waiting="waitingGames"
    :waiting-only="startingGame"
    @close="pickerOpen = false"
    @pick="setNextGame"
  />

  <BonusVetoSheet
    v-if="view.bonusVetoes"
    :open="bonusVetoOpen"
    :teams="view.teams"
    :granted="view.bonusVetoes.granted"
    :grant="grantBonusVeto"
    @close="bonusVetoOpen = false"
  />

  <CountdownSheet
    :open="countdownOpen"
    :busy="countdownSetting"
    :countdown="view.countdown"
    :server-now="serverNow"
    @close="countdownOpen = false"
    @set="setCountdown"
  />

  <SessionAddSheet
    v-if="canChangeSessions"
    :open="addOpen"
    :busy="adding"
    @close="addOpen = false"
    @submit="addSession"
  />

  <EventFinishEarlySheet
    v-if="finishEarlyFacts"
    :open="finishEarlyOpen"
    :team="finishEarlyFacts.team"
    :from="finishEarlyFacts.from"
    :to="finishEarlyFacts.to"
    :finish="finishEarly"
    @close="finishEarlyOpen = false"
  />

  <EventDeleteSheet
    :open="deleteOpen"
    :remove="deleteEvent"
    @close="deleteOpen = false"
  />
</template>
