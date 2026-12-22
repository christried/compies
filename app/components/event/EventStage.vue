<script setup lang="ts">
import { Volume2 } from '@lucide/vue'
// Imported by name: it is used only in a slot of EventRounds that is there or not, which knip's template reading does not see.
import PickBanRoundsLine from '~/components/rounds/PickBanRoundsLine.vue'
import { teamsStay, waitsForCeremony, type EventPageState } from '~/utils/event/event-page'
import { catchupPills } from '~/utils/standings/catchup-pills'
import { gamesToStart, risen, scrollsToTop, STAGE_COLUMN_CLASS, stageRoomClass, type StageCounted } from '~/utils/event/event-stage'
import { catchupBarDue } from '~/utils/rounds/catchup-acting'
import { leagueUpNext } from '~/utils/pairings/pairing-view'
import { turnWordKey } from '~/utils/rounds/pick-ban-stage'
import { HISTORY_HEADING_ID, modalOpen, scrollToTop } from '~/utils/event/jump'
import type { OptimisticVotes } from '~/composables/poll/useOptimisticVotes'
import type { StandingsNews } from '~/utils/standings/standings-news'
import { REFLOW_CLASS, reducedMotion, riseFade, unwatched } from '~/utils/common/motion'
import { hasStarted } from '~~/shared/session-state'
import type { EmoteId } from '~~/shared/emote'
import type { EventView } from '~~/shared/event'
import { settingsPath } from '~~/shared/links'
import { leadersOf } from '~~/shared/finish'
import { settingsEditable } from '~~/shared/settings'
import { PadlockIcon } from '~/utils/common/memphis-icons'

// The stage of the Event page (#166, A4, #283): the group of blocks `eventPageState(...).blocks` lists, in its order, and the switch that
// turns each block into its component. The Stage module (event-stage.ts, #415) is the one that lists: a block is there only when its data is, for
// who sees it (the Tie banner for Members, the Host's notices for the Host), so nothing here checks the data, the viewer or the order again. The page keeps the
// shell, the dock, the tabs and the Host's dialogs; what a block asks the dialogs for goes up as an event. The group's enter, leave and move
// motion is the page's one (04-motion): keep it on this TransitionGroup. A block that rises to the top because something just happened (#441) glides like any
// other that moves; under reduced motion it fades in instead. The page scrolls by itself in one place only (#586): the last watch below brings it to the top when a block takes the first place; no other scroll API is called here, the browser's scroll anchoring holds the block a Member reads, and nothing that changes on the group or above it may switch that off (#541: no `padding`, `margin`, `height`, `transform` or `position` of an ancestor of a block changes with a render; the room below the blocks is a sibling).
const props = defineProps<{
  slug: string
  view: EventView
  pageState: EventPageState
  /** What the page has counted per block (#442, #586): the stage scrolls to the top when a block takes the first place. Without it the stage never scrolls. */
  counted?: StageCounted
  /** What is new on the Standings (#276): the stage block celebrates it. */
  news: StandingsNews | null
  /** The Standings' block has not arrived on top yet (#442): the stage's table keeps the Standings from before the Result until it has. The panel's tab never waits. */
  standingsHeld: boolean
  actions: ReturnType<typeof useStageActions>
  votes: OptimisticVotes
  /** The open Slots with their day and time in Berlin, for the poll. */
  slots: { id: string, day: string, time: string, past: boolean }[]
  /** The page's one socket (GameBoard listens to the moves on it). */
  room: Pick<ReturnType<typeof useEventRoom>, 'on'>
  /** The server clock's `now`: the blocks that run toward an instant (the wheel #229, the Countdown #236, the coin #235). */
  serverNow: () => number
  /** Who is online (#162), for the Game board's dots; undefined while presence is not known. */
  online: (userId: string) => boolean | undefined
  /** The Date poll is open, and Sessions can be changed in this Phase: computed once by the page for the cards and the dialogs (#238). */
  pollOpen: boolean
  canChangeSessions: boolean
  /** The Veto bar covers the bottom of the page: the stage then gets room under its last block (F4). */
  vetoBarShown: boolean
  /** „Ton aktivieren“ (#533): the browser holds sound back, with Ton on and a Session running or an Award ceremony pending or running (#755). A fact of this device, so not a block of the read. Its column is `STAGE_COLUMN_CLASS`, the block group's too (#594). */
  soundNotice?: boolean
}>()

const emit = defineEmits<{
  /** A Slot card's „Termin fixieren“ (the confirm dialog), the Sessions card's actions and the Session-needed notice's button. */
  pick: [slotId: string]
  reschedule: [sessionId: string]
  add: []
  calendar: []
  /** „Bild teilen“ of the finished stage's row (#313). */
  share: []
  /** „Siegerehrung ansehen“ of the same row (#314): the page's layer plays the ceremony again. */
  replay: []
  /** „Replay ansehen“ of the same row (#1076): the page opens the Battle replay's layer. */
  battleReplay: []
  /** The notice's „Ton aktivieren“ (#533): the page's gesture handler takes it like any tap. */
  unlock: []
  /** A tap on an Emote button of the Game board (#668): the page sends it to the room. */
  emote: [emote: EmoteId]
}>()

const { t } = useI18n()
/** The blocks the Tour's demo chapter points at by their own name (#1097): the set Round, and the Standings after its Result. */
const TOUR_BLOCKS: ReadonlySet<string> = new Set(['rounds', 'standings'])

// Whether this stage has shown the Event without a Countdown (#332): a Countdown that arrives after that was set while the page is open,
// and its card announces it. A stage that opens on an Event that already has one (load, or a client navigation) stays quiet.
const sawNoCountdown = ref(props.view.countdown === null)
watch(() => props.view.countdown === null, (none) => {
  if (none) sawNoCountdown.value = true
})

const hostName = computed(() => props.view.members.find(member => member.isHost)?.name ?? '')
/** The kind of the turn a Session's end discarded (#1069), for the ended stage's notice. */
const endedTurn = computed(() => t(turnWordKey(props.view.pickBan?.last?.kind ?? 'ban')))

// Whether this stage has shown the finished Event with its Hidden wheel still covered (#1031): a finished wheel that arrives after that was uncovered while the
// page is open, and it plays the uncover and announces it. A stage that opens on an uncovered wheel (load, a client navigation) shows the names at once.
const sawFinishedCovered = ref(false)
watch(() => props.view.event.phase === 'finished' && !props.view.wheelUncovered, (covered) => {
  if (covered) sawFinishedCovered.value = true
}, { immediate: true })

// The settings editor (#147): the Host opens it from the dock, and from a notice while the Event is not set up.
const canEditSettings = computed(() => props.view.event.isHost && settingsEditable(props.view.event.phase))
const needsSetup = computed(() => canEditSettings.value && props.view.settings === null)
/** The first Session has started: the settings rows of „So spielen wir“ lock (HowWePlayCard). Team names stay open to Players (#438). */
const started = computed(() => hasStarted(props.view.sessions))

// Below the page the Format is the Parties' (`useParties`), which the page provides off the same read.
const { ffa } = useParties(() => props.view.teams)
const stay = computed(() => teamsStay(props.pageState.next, props.view.event.isHost, t, ffa.value))

/** The card in focus: the only one with the accent shadow (#1139). */
const focus = computed(() => stageFocus(props.pageState.blocks, props.view))

// Reduced motion (04-motion § UI enters, #441): the glide has nothing then (`REFLOW_CLASS`), so a block that moved up past another fades in at its new place. A hidden tab plays no
// animation at all. After the render: the wrappers stand in their new order.
const group = useTemplateRef<{ $el: HTMLElement }>('group')
watch(() => props.pageState.blocks, (after, before) => {
  if (!reducedMotion() || unwatched()) return
  for (const block of risen(before, after)) {
    const wrapper = group.value?.$el.querySelector(`:scope > [data-block="${block}"]`)
    if (wrapper) riseFade(wrapper)
  }
}, { flush: 'post' })

// The block that takes the first place brings the page to the top (#586), so the viewer sees it: the wheel's spin runs for nobody while it is out of view (#521). Not in a hidden tab, and not
// while a dialog or sheet is open: the next rise scrolls. A reload and a late join have no earlier render here. After the render: the wrappers stand in their new order.
watch(() => ({ kind: props.pageState.kind, blocks: props.pageState.blocks, counted: props.counted ?? {} }), (after, before) => {
  if (unwatched() || modalOpen() || !scrollsToTop(before, after)) return
  scrollToTop()
}, { flush: 'post' })
</script>

<template>
  <div>
    <div
      v-if="soundNotice"
      :class="STAGE_COLUMN_CLASS"
    >
      <NoticeBanner
        tone="info"
        :icon="Volume2"
      >
        {{ t('sound.notice') }}
        <template #action>
          <AppButton
            size="md"
            @click="emit('unlock')"
          >
            {{ t('sound.enable') }}
          </AppButton>
        </template>
      </NoticeBanner>
    </div>
    <TransitionGroup
      ref="group"
      tag="div"
      :move-class="unwatched() ? undefined : REFLOW_CLASS"
      class="flex flex-col gap-[18px] md:gap-[22px]"
      :class="STAGE_COLUMN_CLASS"
    >
      <div
        v-for="block in pageState.blocks"
        :key="block"
        :data-block="block"
        :data-tour="TOUR_BLOCKS.has(block) ? block : undefined"
        class="min-w-0 empty:hidden"
        :class="block === focus && '[--cp-shadow-stage:var(--cp-shadow-now)]'"
      >
        <EventPageHead
          v-if="block === 'head'"
          :state="pageState"
          :is-host="view.event.isHost"
          :winners="waitsForCeremony(pageState) ? [] : leadersOf(view.standings ?? [])"
          :teams="view.teams"
          :ffa="ffa"
        />

        <!-- The demo's offer (#1098): listed for a Member who is offered it (event-stage.ts). -->
        <DemoOfferCard v-else-if="block === 'offer'" />

        <ReopenNotices
          v-else-if="block === 'reopen'"
          :view="view"
        />

        <EventFinishedActions
          v-else-if="block === 'actions'"
          :ceremony-started="view.ceremony !== null"
          :battle="view.pairingPlan == null"
          @share="emit('share')"
          @replay="emit('replay')"
          @battle-replay="emit('battleReplay')"
        />

        <!-- The finished stage while the Award ceremony is still to come (#445): the card has no button, the Host's action is the dock's. -->
        <CeremonyPendingCard
          v-else-if="block === 'pending'"
          :is-host="view.event.isHost"
        />

        <!-- A block is listed only when its data is there (event-stage.ts, #256, #274): the data props of the five below are not optional. -->
        <PoolWarning
          v-else-if="block === 'pool'"
          :warning="view.setGame!.poolWarning!"
        />

        <EventSetupNotice
          v-else-if="block === 'setup'"
          :slug="slug"
          :is-host="view.event.isHost"
          :needs-setup="needsSetup"
          :host-name="hostName"
        />

        <EventPoll
          v-else-if="block === 'poll'"
          :view="view"
          :slots="slots"
          :votes="votes"
          :number="pageState.pollNumber"
          :compact="pageState.pollCompact"
          :can-change-sessions="canChangeSessions"
          @pick="emit('pick', $event)"
          @remove-session="actions.removeSession"
        />

        <StageWheel
          v-else-if="block === 'wheel'"
          :view="view"
          :server-now="serverNow"
          :ban="actions.ban"
          :pass="actions.passBan"
          :pick="actions.pick"
        />

        <EventRounds
          v-else-if="block === 'rounds'"
          :rounds="view.rounds"
          :is-host="view.event.isHost"
          :put-back="actions.putBackRound"
          :teams="view.teams"
          :points-table="view.settings?.pointsTable ?? null"
          :enter-result="actions.enterResult"
          :end="view.end"
          :host-games="view.hostGames"
        >
          <!-- Pick & Ban's status line (#1069, decision 5 on #1066): while a turn runs, or while no Round is open. -->
          <template
            v-if="view.pickBan && pageState.kind === 'running' && (view.pickBan.turn || view.rounds.length === 0)"
            #status
          >
            <PickBanRoundsLine
              :view="view"
              :server-now="serverNow"
            />
          </template>
        </EventRounds>

        <!-- Pick & Ban (#1069): the turns while a Session runs; between Sessions the notice that the turn the Session's end interrupted does not count. -->
        <PickBanBlock
          v-else-if="block === 'pickBan' && pageState.kind === 'running'"
          :view="view"
          :server-now="serverNow"
          :start-turn="actions.startTurn"
          :choose="actions.chooseInTurn"
          :last-game="actions.lastGame"
          :spin="actions.spin"
        />
        <NoticeBanner
          v-else-if="block === 'pickBan'"
          data-pick-ban-ended
          tone="info"
        >
          <span class="flex flex-col gap-0.5">
            <b class="font-extrabold">{{ t('pickBan.endedTitle', { turn: endedTurn }) }}</b>
            <span>{{ view.event.isHost ? t('pickBan.endedTextHost', { turn: endedTurn }) : t('pickBan.endedText', { host: hostName, turn: endedTurn }) }}</span>
          </span>
        </NoticeBanner>

        <!-- The bracket (#693): listed only for an Event with a Pairing plan. The League (#694) brings its own component for its kind. -->
        <PairingMatchup
          v-else-if="block === 'upNext'"
          class="rounded-card border-(length:--cp-bw) border-edge bg-surface p-4 shadow-stage"
          :pairing="leagueUpNext(view)!"
          :teams="view.teams"
          :lead="t('pairing.next')"
        />
        <LeagueMatchdays
          v-else-if="block === 'pairings' && view.pairingPlan?.kind === 'league'"
          :plan="view.pairingPlan"
          :teams="view.teams"
          :results="view.results"
          :set-walkover="actions.setWalkover"
        />
        <BracketTree
          v-else-if="block === 'pairings'"
          :plan="view.pairingPlan!"
          :teams="view.teams"
          :results="view.results"
          :set-walkover="actions.setWalkover"
        />

        <!-- The waiting picks of Pick & Ban (#1070): the Host plays one or takes it out. -->
        <PickBanWaiting
          v-else-if="block === 'waiting'"
          :view="view"
          :server-now="serverNow"
          :play="actions.playPick"
          :take-out="actions.takeOutPick"
        />

        <Leaderboard
          v-else-if="block === 'standings'"
          framed
          celebrate
          :standings="view.standings!"
          :end="view.end!"
          :teams="view.teams"
          :news="news"
          :hold="standingsHeld"
          :catchup="catchupPills(view)"
        />

        <!-- The history of the finished stage is read-only for everyone: no `corrections` (#275), not even for the Host (#277). -->
        <div
          v-else-if="block === 'history'"
          class="rounded-card border-(length:--cp-bw) border-edge bg-surface p-4 shadow-stage"
        >
          <GameHistory
            :results="view.results"
            :open="[]"
            :teams="view.teams"
            :jump-id="HISTORY_HEADING_ID"
          />
        </div>

        <!-- The finished Event's uncovered wheel (#1031): read-only, after the Spielverlauf. -->
        <FinishedWheel
          v-else-if="block === 'finishedWheel'"
          :wheel="view.finishedWheel!"
          :host-name="hostName"
          :reveal="sawFinishedCovered"
          :server-now="serverNow"
        />

        <EventCountdown
          v-else-if="block === 'countdown'"
          :countdown="view.countdown!"
          :server-now="serverNow"
          :is-host="view.event.isHost"
          :host-name="view.members.find(m => m.isHost)?.name"
          :command="actions.countdown"
          :announce-set="sawNoCountdown"
        />

        <CoinFlip
          v-else-if="block === 'coin'"
          :toss="view.coin!"
          :server-now="serverNow"
        />

        <GameBoard
          v-else-if="block === 'board'"
          :slug="slug"
          :members="view.members"
          :teams="view.teams"
          :settings="view.settings"
          :team-choice-open="view.teamChoiceOpen"
          :page-kind="pageState.kind"
          :viewer-id="view.viewerId"
          :is-host="view.event.isHost"
          :room="room"
          :online="online"
          @emote="emit('emote', $event)"
        />

        <!-- A Tie (#278): listed for everybody but the Host, who decides (event-stage.ts, #283). -->
        <NoticeBanner
          v-else-if="block === 'tie'"
          tone="info"
        >
          {{ t(view.pairingPlan?.kind === 'league' ? 'event.notice.tieLeague' : 'event.notice.tie') }}
        </NoticeBanner>

        <!-- The last game needs a Session (#278): the Host's piece, so only the Host's list has it (#415). The sheet is the Sessions card's (`openAdd`). `end` is there whenever the block is. -->
        <EventSessionNotice
          v-else-if="block === 'sessionNeeded'"
          :left="gamesToStart(view.end!, view.rounds.length)"
          @add="emit('add')"
        />

        <NoticeBanner
          v-else-if="block === 'stay'"
          tone="info"
          :icon="PadlockIcon"
        >
          {{ stay }}
        </NoticeBanner>

        <div
          v-else-if="block === 'cards'"
          class="grid grid-cols-1 items-start gap-4 md:grid-cols-2"
        >
          <EventSessions
            :view="view"
            :reopen="actions.reopenSession"
            :remove="actions.removeSession"
            :poll-number="pageState.pollNumber"
            :poll-open="pollOpen"
            :can-change-sessions="canChangeSessions"
            :shadow="pageState.cardsStandOut"
            @reschedule="emit('reschedule', $event)"
            @add="emit('add')"
            @calendar="emit('calendar')"
          />
          <HowWePlayCard
            :settings="view.settings"
            :veto-hidden="view.vetoAllowanceHidden"
            :pool="view.pool"
            :is-host="view.event.isHost"
            :edit-to="canEditSettings && view.settings !== null ? settingsPath(slug) : null"
            :locked="started"
            :host-name="hostName"
            :host-games="view.hostGames"
          />
        </div>
      </div>
    </TransitionGroup>
    <!-- The room under the last block (the Host's dock, the Veto bar F4, a phone's catch-up action bar) is an element of its own, not the group's padding: a change of padding on an ancestor of the anchor
         makes Chrome drop its scroll anchoring for that render, and the Veto bar comes in the render that changes the Wheel above the Game board (#541). -->
    <div
      data-stage-room
      aria-hidden="true"
      :class="stageRoomClass({ vetoBar: vetoBarShown, actionBar: catchupBarDue(view), host: view.event.isHost })"
    />
  </div>
</template>
