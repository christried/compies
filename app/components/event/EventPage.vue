<script setup lang="ts">
import { formatScreen } from '~/utils/common/api-error'
import { formatSlotDay, formatSlotTime } from '~/utils/common/berlin-time'
import { feedSessions } from '~/utils/chat/activity'
import { ceremonyAwaitsSound } from '~/utils/ceremony/ceremony'
import { partiesOf, type Parties } from '~/utils/board/party-face'
import { createClipDuck } from '~/utils/sound/clip-duck'
import { STAGE_COLUMN_CLASS, stageInstants, stageUnsettled } from '~/utils/event/event-stage'
import { dateBlockedKey, eventPageState, headerPill, waitsForCeremony, wearsPartyhat } from '~/utils/event/event-page'
import { historyCorrections } from '~/utils/standings/history-corrections'
import { demoOffered } from '~/utils/tour/demo-offer'
import { livingMemberIds } from '~/utils/chat/members'
import { emotePop, motionMs, reducedMotion } from '~/utils/common/motion'
import { emoteCue, isOwnEmote, type Cue } from '~/utils/sound/sound-cues'
import type { EmoteId } from '~~/shared/emote'
import { DEMO_TOUR, tourMayGoOn, type TourStep } from '~~/shared/tour'
import { datePollOpen, sessionsEditable } from '~~/shared/event'
import { isFfa } from '~~/shared/settings'
import { InviteIcon } from '~/utils/common/memphis-icons'

// The Event link (`/e/<slug>`, ADR 0006) in the event shell (screen M3): useEventView loads the Event (live, #156), the stage is the
// Head and the blocks of `eventPageState(...).blocks` in its order (#166, A4), and the page holds the Host's dialogs and the error
// states. The phone's views and the side panel are useEventTabs'; the Votes roll back with a toast (useOptimisticVotes, ADR 0001).
const props = defineProps<{ slug: string }>()

const { t } = useI18n()
const slug = toRef(() => props.slug)
// The Tour's demo Event (#624): provided above the page by `DemoEventPage`, it is the page's source in place of the read, the room and the server clock,
// and it takes the page's writes without sending them (`useEventWrite`). Null on a real Event page.
const demo = useDemoEvent()
const { data, error, refresh, room, removed } = demo?.source ?? await useEventView(slug)
const connection = useConnectionBanner(room.state, room.enabled)

// Who is online (#162) goes to the Game board's dots. The server clock is kept here, on the page's one socket: the blocks that
// run toward an instant (the wheel #229, the Countdown #236, and the other timers of 0.7) get its `now` as `server-now`.
const presence = usePresence(room)
const serverClock = demo?.clock ?? useServerClock(room)
provideHeaderReaction({ room, view: () => data.value, serverNow: serverClock.now, ready: () => serverClock.ready.value, banner: connection })
// The wheel is heard (#531): the cue player schedules the read's plan on the audio clock, on the Event page only.
// The Award ceremony's plan comes from its layer, which knows the run the viewer sees and when they skip or close it (#743).
const ceremonyCues = shallowRef<readonly Cue[]>([])
// The Clip gets quieter under an Emote and the own Party's Veto seal (#670): the player says which cue sounds, the Clip overlay below sets the volume.
const duck = createClipDuck()
provideClipDuck(duck)
// One wait after an Emote tap for the Game board's bar and the Clip's (#1034, spec #1029 story 49): a tap in either starts it in both.
provideEmoteWait()
onScopeDispose(duck.dispose)
const cues = useCuePlayer({
  onSounding: duck.note,
  view: () => data.value,
  serverNow: serverClock.now,
  ready: () => serverClock.ready.value,
  moved: () => serverClock.moves.value,
  ceremony: () => ceremonyCues.value,
  // The demo's clock holds while a step waits (#624): no cue past the instant it holds at, so a held Veto window does not drum its end.
  until: demo?.clock.until,
})
// How a Party is shown (#1057): every component below that names one asks `useParties`, which reads the Format, the Members and the viewer here.
const parties = computed((): Parties => (data.value ? partiesOf(data.value) : { format: 'teams', teams: [], members: [], viewerId: null }))
provideParties(() => parties.value)
// The Event's Pairing plan (#693), which the blocks below ask who plays now (`usePairingPlan`).
providePairingPlan(() => data.value?.pairingPlan ?? null)
// What this device shows is heard through the same player (#741): the Standings' sequence asks for its sounds with the function handed down here.
provideImmediateCue(cues.playNow)
// An Emote is heard through the same player (#770): its cue is the rule `emoteCue`'s, at the volume it gives, and the player's own Ton and context gates
// apply. The handler calls it first, before anything that may keep the Emote from being drawn (#769): the reaction is heard with the tab hidden, the
// Tour up or the air full.
const playEmoteCue = (message: { userId: string, emote: EmoteId, sound: boolean, serverTime: number }) => {
  const heard = emoteCue({ emote: message.emote, sound: message.sound, own: isOwnEmote(message, data.value?.viewerId), serverTime: message.serverTime, now: serverClock.now() })
  if (heard) cues.playNow(heard.id, 0, heard.volume)
}
const onlineState = (userId: string) => (presence.known.value ? presence.isOnline(userId) : undefined)

useHead({ title: () => data.value?.event.name })

const votes = useOptimisticVotes(slug, data, refresh)

// No timer runs on the server (ADR 0013, amended 2026-10-31): the first read after an instant settles it, so the page reads the Event
// and the Activity feed again when an instant it knows passes (#229: the wheel's stop; #230: the end of the clip, which the
// overlay closes at by itself and the read then drops; the next tickets add their own).
const feedTick = ref(0)
// The instants the page knows (stageInstants, #256, #415). A read taken a hair before one can still miss what it decides: the page then reads again (F13, stageUnsettled).
useInstantRefresh(() => (data.value ? stageInstants(data.value) : []), serverClock.now, () => {
  void refresh()
  feedTick.value += 1
}, () => (data.value ? stageUnsettled(data.value, serverClock.now()) : false))

/** The open Slots with their day and time in Berlin, for the poll and the confirm dialog. */
const slots = computed(() => (data.value?.slots ?? []).map((slot) => {
  const instant = new Date(slot.startsAt)
  return { id: slot.id, day: formatSlotDay(instant), time: formatSlotTime(instant), past: slot.past }
}))

// The stage's changes go through the one send (#74), held by useStageActions. The dialogs are EventHostDialogs'; the page opens them through `dialogs`.
const actions = useStageActions(slug, refresh, () => formatScreen(data.value?.settings))
// The Host's Event notes reach the tiles, the dialogs and the picker through one context (#821, review 0.16 S6); a Member's page provides none, so nothing of them shows there.
// It is provided here, not by the stage: the picker is the dialogs', and the stage and the dialogs are siblings.
provideEventNotes(() => (data.value?.event.isHost
  ? { notes: data.value.eventNotes, eventName: data.value.event.name, finished: data.value.event.phase === 'finished', save: actions.saveEventNotes }
  : null))
const dialogs = useTemplateRef('dialogs')
/** The Award ceremony's layer: „Siegerehrung ansehen“ of the finished stage asks it to play again (#314). */
const ceremonyLayer = useTemplateRef('ceremonyLayer')

const inviteOpen = ref(false)
const calendarOpen = ref(false)
const shareOpen = ref(false)
/** The Battle replay's layer (#1076): opened by „Replay ansehen“, for this Member alone. */
const replayOpen = ref(false)

/** The Host's „Korrigieren“ in the history (#275, historyCorrections): the Standings tab and the phone's view have it, the stage's history does not (#277). */
const corrections = computed(() => (data.value ? historyCorrections(data.value, actions.enterResult) : null))

/** The Date poll is open while a Session waits for a Date, in the poll Phase and in a running Event (#164, datePollOpen). */
const pollOpen = computed(() => (data.value ? datePollOpen(data.value.event.phase, data.value.missingDates) : false))
/** Sessions can be added, moved and removed in this Phase (sessionsEditable): computed once here for the cards and the dialogs (#238). */
const canChangeSessions = computed(() => (data.value ? sessionsEditable(data.value.event.phase) : false))

/** What the Activity feed's group headers need of the Sessions (#164). */
const feed = computed(() => feedSessions(data.value?.sessions ?? []))

// The cast reaches the casting Party's Users only (a named send, no `event.changed`): their pages read again to show the seal.
room.on('veto.cast', () => void refresh())
// A teammate chose in a turn of Pick & Ban (#1068): only the Party's Users hear it, and their read says that the Party has chosen.
room.on('turn.chosen', () => void refresh())
// An Emote that arrives (#668) flies across the page with its sender's Profile picture (#1027), wherever the room says it came from (the sender's own too: the room passes it
// back). It is drawn at once: no `serverTime`, no instant ahead (spec #719 § C). An Emote never reaches Nuxt: it writes no Activity entry and no read changes. The header's
// Compibert reacts to the own Emote (`useHeaderReaction`, #673). The sender is the page's read's: a Member it does not know yet, and a Deleted User, has no picture to fly with.
const emotes = useFlyingEmotes({
  tour: () => tour.shown.value,
  sender: (userId) => {
    const member = data.value?.members.find(entry => entry.id === userId)
    return member && !member.deleted ? { id: member.id, name: member.name, image: member.image } : undefined
  },
  wide: () => wide.value === true,
  calm: reducedMotion,
})
room.on('emote.sent', (message) => {
  playEmoteCue(message)
  // The player's box and the bars at the bottom as they are now, then `fly` decides by `emoteSeen` (a hidden tab, the own Tour, the cap): an Emote that is not drawn is dropped, not held.
  emotes.measure()
  if (!emotes.fly(message.userId, message.emote)) return
  // The board still shows who sent it: the sender's avatar pops, where the board is mounted. Matched by the attribute's value, not spliced into a selector: the id comes off the wire.
  const person = [...document.querySelectorAll<HTMLElement>('[data-user-id]')].find(element => element.dataset.userId === message.userId)
  if (person) emotePop(person)
})
const sendEmote = (emote: EmoteId) => room.send({ type: 'emote.send', emote })

/** Whether the Veto bar covers the bottom of the page: the stage then gets room under its last block (F4), and the Clip shares the width with it held sideways (#584). */
const vetoBarShown = ref(false)

/** The Clip shows on this device (#587): the overlay says so, and it is open in its first render whenever the read carries a Clip, so the page starts from the read (the server's HTML has the backdrop, #699) and the overlay corrects it (closed on this device, ended). The backdrop is `clipShown`, which also needs the read to still carry the Clip: a skip drops it, and an overlay that left says nothing. */
const clipOpen = ref(!!data.value?.clip)
const clipShown = computed(() => clipOpen.value && !!data.value?.clip)
/**
 * „Für mich schließen“ is this device's alone (#956): the page keeps the draw whose Clip this device closed, so a later draw's Clip shows again
 * and „Zum Video“ (the Veto bar, the wheel's result card) can open this one again. The overlay says when that may be (`reopenable`: it runs and is
 * closed); the read must still carry the Clip, which the Host's skip ends.
 */
const closedClipDraw = ref<string | null>(null)
const clipClosed = computed(() => !!data.value?.clip && closedClipDraw.value === data.value.clip.drawId)
const clipReopenable = ref(false)
const reopenClip = computed(() => (clipClosed.value && clipReopenable.value ? () => void (closedClipDraw.value = null) : null))
provideClipReopen(() => reopenClip.value)
// The flights in the air stop under a player that opens in their way (#1027): the page measures again when the Clip shows or goes, once more when its enter (`animate-clip-in`,
// which scales it) is over, and when the window changes.
watch(clipShown, () => emotes.measureTwice(motionMs('--cp-dur-slow', '360ms') + 40), { flush: 'post' })
onMounted(() => window.addEventListener('resize', emotes.measure))
onBeforeUnmount(() => window.removeEventListener('resize', emotes.measure))

/** Why "Termin fixieren" cannot set a Date right now, or null (#52): the dock's action says so. */
const setBlocked = computed(() => {
  const key = dateBlockedKey(slots.value)
  return key === null ? null : t(key)
})

const { dock: hostActions, veto: vetoHostActions } = useHostActions(
  () => data.value,
  slug,
  { pollOpen, setBlocked, serverNow: serverClock.now },
  { actions, dialogs, invite: () => (inviteOpen.value = true) },
)

// The state of the page for everybody (#166): its kind, and the blocks of the stage in the order that state wants (A4) at the order clock's `now` (#441: a block that
// something just happened in rises half a second after its moment). The clock lives here, not in the stage, so it survives a switch of the phone's tab; the stage
// and the phone's Event tab read the same state.
// A finished page waits for the Award ceremony (#445): until the Host has started it, and for a viewer who saw it waiting, until their run of the first start is over (useCeremonyHold).
const { held, release } = useCeremonyHold(data)
const { orderAt, counted, arrivals } = useStageOrder(() => data.value, serverClock.now, () => serverClock.ready.value)
// The demo's offer (#1098, decision 7): the viewer's own flag, like the ceremony's hold. Never on the demo itself, and never in the visit that showed
// the first chapter (the Tour below sets `firstChapterShown`); the Stage module decides where the card sits and for whom.
const { stored: tourSeen } = useTourSeen()
const firstChapterShown = ref(false)
const offered = computed(() => !demo && demoOffered({ seen: tourSeen.value, firstChapterThisVisit: firstChapterShown.value }))
const pageState = computed(() => (data.value ? eventPageState({ ...data.value, ceremonyHeld: held.value, demoOffered: offered.value }, orderAt.value, counted.value) : null))
/** What waits for the ceremony asks the page state, which the Stage module decides (waitsForCeremony): the Winners, the party hat, the Tabelle tab and the feed. */
// „Ton aktivieren“ (#533): the page-wide gesture listener lives here, not in the stage, which a phone's Standings or Activity view does not mount.
const { noticeShown: soundNotice, unlock: unlockSound } = useSoundUnlock({
  suspended: cues.suspended,
  resume: cues.resume,
  ready: () => serverClock.ready.value,
  moment: () => pageState.value?.kind === 'running' || (!!data.value && ceremonyAwaitsSound(data.value, serverClock.now())),
})
const waits = computed(() => (pageState.value ? waitsForCeremony(pageState.value) : false))
/** The Standings' sequence waits while their block has not arrived on top (#442): false for a null clock (server render, reload, hidden tab) and for a view without a Result moment, which have no arrival. */
const standingsHeld = computed(() => {
  const arrival = arrivals.value.standings
  return orderAt.value !== null && arrival !== undefined && arrival > orderAt.value
})

// Compibert's header wears the party hat for a Player seated in a Leading Party (#38); no data (loading, error) is the plain head.
const accessory = computed(() => (data.value && wearsPartyhat(data.value, waits.value) ? 'partyhat' as const : undefined))

// The header pill follows the page state, not the Event's Phase, which is running from the first start on (headerPill, #166).
const pill = computed(() => headerPill(pageState.value, data.value?.event.phase, t))

// The phone's views and the side panel's tabs are useEventTabs' (#257): the Event page, the Standings (#274), the Chat or the Activity feed (#765).
// The demo (#624, decision 10) keeps the Event page and the Standings: the Chat and the feed would read the real server.
const { wide, panelTab, activeView, tabs, panelTabs, selectView } = useEventTabs(room, () => data.value?.viewerId, { demo: !!demo })
/** The phone shows the Chat view: the Host's crown would cover its send button, so the dock is not shown there (#765). */
const chatOnPhone = computed(() => wide.value === false && activeView.value === 'chat')
/** The Host dock is on the page: not on the phone's Chat, and not while the Host's own Veto bar covers its place and carries what still applies (#1111). */
const dockShown = computed(() => data.value?.event.isHost === true && !chatOnPhone.value && !(vetoBarShown.value && data.value.vetoes))
/** Where the stage is, for the stage and the shapes behind it (#1138): not on a phone's other views, nor in the load and error states. Null elsewhere. */
const stageShown = computed(() => (data.value && pageState.value && (wide.value !== false || activeView.value === 'event') ? { view: data.value, state: pageState.value } : null))

// A finished Event opened from the Archive (#1106): „Archiv › {Event}“ above the stage. Opened any other way it has no trail, and neither has a phone's other view.
const archive = useArchiveOrigin()
const crumbs = computed(() => (archive.value && !demo && data.value?.event.phase === 'finished' ? [{ label: t('nav.archive'), to: archive.value }, { label: data.value.event.name, cuttable: true }] : null))

// What is new on the Standings (#276): a Result the page has not seen. One owner for the stage block and the panel's tab, which are mounted
// together, and for the live region below.
const { news } = useStandingsNews(data, slug)

// The Tour (#647, spec #622): a Member who has not seen it gets it once the page is calm, and a Host gets the Host tour on an Event they host once it is
// set up (#462); only this page has one. It makes the page behind inert like the Clip's backdrop does, without
// drawing one: `covered` is the one flag for both, since the Tour's layer, like the Clip, stays usable in the `layers` slot.
// The first chapter never starts on the demo (#624): the demo's chapter is its own.
const tour = useTour({ view: () => (demo ? null : data.value), clipShown: () => clipShown.value, wide: () => wide.value === true })
// The demo's chapter (#1097, spec #1095 § The chapter): on the demo the Tour's layer shows its third list from the start, each step moving the demo to
// the state it names; „Fertig“ on its last step, „Demo beenden“ in the header and Esc end the demo, back on the Event page. The header is the demo's
// mark on every step, with the step it is on.
// The chapter opens once the Tour's sounds are loaded, so its greeting is heard (review 0.36).
const demoSoundsLoaded = ref(false)
onMounted(() => {
  if (demo) void cues.tourLoaded().then(() => (demoSoundsLoaded.value = true))
})
const tourOpen = computed(() => (demo ? demoSoundsLoaded.value : tour.shown.value))
const tourSteps = computed(() => (demo ? DEMO_TOUR : tour.run.value))
const demoStep = ref(1)
const demoMark = computed(() => (demo ? { step: demoStep.value, total: DEMO_TOUR.length, leave: () => demo.leave('left') } : undefined))
function tourOver(how: 'finished' | 'skipped') {
  if (demo) demo.leave(how === 'finished' ? 'finished' : 'left')
  else tour.over()
}
// The demo's steps in which the User acts (#691): while one waits for its action, the page is not inert, so the board and the Veto bar take the User's
// own gestures; the Tour's shield keeps everything outside its hole out of reach. „Überspringen“ there has the demo do the action.
const demoShown = shallowRef<TourStep | null>(null)
const actLive = computed(() => !!demo && demoShown.value !== null && !tourMayGoOn(demoShown.value, demo.facts.value))
const tourCovers = computed(() => tourOpen.value && !actLive.value)
// The Battle replay's layer (#1076) makes the page behind it inert too.
const covered = computed(() => clipShown.value || tourCovers.value || replayOpen.value)
// The notice „Du darfst jetzt hosten“ waits while the page is held (#461): under the Tour (an acting step too), the Clip or the replay, and while a
// Session runs. The Award ceremony's layer is a tracked dialog, which the notice waits for anyway.
usePageHold().hold(() => covered.value || tourOpen.value || pageState.value?.kind === 'running')

// The Tour's Aktivität step shows the Aktivität tab (#766): the Member's own tab is put back when the Tour leaves the step or ends. The page behind is inert
// while the Tour shows, so the Member cannot change the tab meanwhile.
let tabBeforeTour: string | null = null
function tourShows(step: TourStep) {
  if (demo) {
    demoStep.value = DEMO_TOUR.indexOf(step as (typeof DEMO_TOUR)[number]) + 1
    demoShown.value = step
  }
  if (step.panelTab === undefined) return restoreTab()
  tabBeforeTour ??= panelTab.value
  panelTab.value = step.panelTab
}
function restoreTab() {
  if (tabBeforeTour === null) return
  panelTab.value = tabBeforeTour
  tabBeforeTour = null
}
// Every end of the Tour, the ones by itself too (a Session starts, the Event goes), which send no `over`.
watch(() => tour.shown.value, (isShown) => {
  if (isShown) firstChapterShown.value = true
  else restoreTab()
})
</script>

<template>
  <AppShell
    kind="event"
    :accessory="accessory"
    :event="data ? { name: data.event.name, ...pill } : undefined"
    :covered="covered"
    :demo="demoMark"
  >
    <template
      v-if="data"
      #title
    >
      <p class="m-0 min-w-0 truncate text-h3 leading-none">
        {{ data.event.name }}
      </p>
      <PhasePill
        :phase="pill.phase"
        :label="pill.label"
      />
    </template>

    <template
      v-if="data?.inviteUrl"
      #actions
    >
      <!-- Einladen is the button from 1024 px and an icon from md (980) to 1023, where the header holds the nav (#426); a phone has it elsewhere. -->
      <AppButton
        variant="secondary"
        class="max-[63.99rem]:hidden"
        aria-haspopup="dialog"
        @click="inviteOpen = true"
      >
        <AppIcon
          :icon="InviteIcon"
          :size="16"
        />
        {{ t('common.invite') }}
      </AppButton>
      <IconButton
        :icon="InviteIcon"
        :label="t('common.invite')"
        aria-haspopup="dialog"
        class="max-md:hidden min-[64rem]:hidden"
        @click="inviteOpen = true"
      />
    </template>

    <template
      v-if="data"
      #banner
    >
      <!-- Under the Clip's backdrop and the Tour too (#587, #647): AppShell cannot wrap a slot, so the wrapper takes the `inert` itself. -->
      <div
        class="relative layer-content px-3.5 pt-3 empty:hidden md:px-6"
        :inert="covered || undefined"
      >
        <ConnectionBanner
          :state="connection"
          @retry="room.retry"
        />
      </div>
    </template>

    <template
      v-if="data"
      #panel
    >
      <SidePanel
        v-model="panelTab"
        :label="t('app.sidePanel')"
        :tabs="panelTabs"
      >
        <!-- The Chat listens for `chat.added` itself (#761); the panel hides its tabs with `v-show`, so both logs stay mounted. -->
        <template #chat>
          <ChatPanel
            v-if="wide"
            :slug="slug"
            :room="room"
            :members="data.members"
            :teams="data.teams"
            :ffa="isFfa(data.settings)"
            :viewer-id="data.viewerId"
            :active="panelTab === 'chat'"
            :finished="pageState?.kind === 'finished'"
          />
        </template>
        <template #activity>
          <ActivityFeed
            v-if="wide"
            :active="panelTab === 'activity'"
            :slug="slug"
            :room="room"
            :sessions="feed.started"
            :next-number="feed.nextNumber"
            :refresh-tick="feedTick"
            :teams="data.teams"
            :winners-hidden="waits"
            :member-ids="livingMemberIds(data.members)"
          />
        </template>
        <!-- The tab scrolls inside the panel (#274): the panel is as tall as the window, a long history is not. -->
        <template #standings>
          <div
            v-if="wide"
            class="min-h-0 flex-1 overflow-y-auto p-3.5"
          >
            <StandingsTab
              :view="data"
              :corrections="corrections"
              :news="news"
              :waiting="waits"
            />
          </div>
        </template>
      </SidePanel>
    </template>

    <template
      v-if="data"
      #tabs
    >
      <TabBar
        :label="t('event.tabs.label')"
        :items="tabs"
        @select="selectView"
      />
    </template>

    <!-- The Standings' one polite announcement (#276): outside the branches of the stage and the phone views, so it exists before its text changes and
         survives a switch of tab; the Leaderboards have none, because the stage block and the panel's tab are mounted together and would read it twice. -->
    <p
      v-if="data"
      role="status"
      aria-live="polite"
      class="sr-only"
    >
      {{ news?.announcement }}
    </p>

    <!-- The lively shapes behind the stage (#1138): where the stage is; a phone's other views and the load and error states have the shell's calm ones. -->
    <template
      v-if="stageShown"
      #decor
    >
      <StageShapes
        :view="stageShown.view"
        :server-now="serverClock.now"
        :clip-shown="clipShown"
      />
    </template>

    <div
      v-if="stageShown && crumbs"
      class="md:-mb-1.5"
      :class="STAGE_COLUMN_CLASS"
    >
      <PageBreadcrumb :crumbs="crumbs" />
    </div>

    <EventStage
      v-if="stageShown"
      :slug="slug"
      :view="stageShown.view"
      :page-state="stageShown.state"
      :counted="counted"
      :news="news"
      :standings-held="standingsHeld"
      :actions="actions"
      :votes="votes"
      :slots="slots"
      :room="room"
      :server-now="serverClock.now"
      :online="onlineState"
      :poll-open="pollOpen"
      :can-change-sessions="canChangeSessions"
      :veto-bar-shown="vetoBarShown"
      :sound-notice="soundNotice"
      @unlock="unlockSound"
      @pick="dialogs?.openConfirm($event)"
      @reschedule="dialogs?.openReschedule($event)"
      @add="dialogs?.openAdd()"
      @calendar="calendarOpen = true"
      @share="shareOpen = true"
      @replay="ceremonyLayer?.replay()"
      @battle-replay="replayOpen = true"
      @emote="sendEmote"
    />

    <!-- A phone's other views (11-event-seite § TabBar): the Standings, the Chat or the feed alone, with the Head's place taken by their title. -->
    <div
      v-else-if="data && wide === false"
      class="mx-auto flex w-full max-w-[1100px] flex-col gap-3 px-3.5 pt-4 pb-7"
    >
      <EventStandingsView
        v-if="activeView === 'standings'"
        :view="data"
        :corrections="corrections"
        :news="news"
        :waiting="waits"
      />
      <EventChatView v-else-if="activeView === 'chat'">
        <ChatPanel
          :slug="slug"
          :room="room"
          :members="data.members"
          :teams="data.teams"
          :ffa="isFfa(data.settings)"
          :viewer-id="data.viewerId"
          :finished="pageState?.kind === 'finished'"
        />
      </EventChatView>
      <EventActivityView
        v-else
        :slug="slug"
        :room="room"
        :sessions="feed.started"
        :next-number="feed.nextNumber"
        :refresh-tick="feedTick"
        :teams="data.teams"
        :winners-hidden="waits"
        :member-ids="livingMemberIds(data.members)"
      />
    </div>

    <EventLoadState
      v-else-if="error"
      :error="error"
      :removed="removed"
    />

    <!-- The Award ceremony (#309): mounted always, it opens itself at the start instant of the read's ceremony, for every Member. -->
    <CeremonyLayer
      v-if="data"
      ref="ceremonyLayer"
      :view="data"
      :server-now="serverClock.now"
      @share="shareOpen = true"
      @over="release"
      @cues="ceremonyCues = $event"
    />

    <EventHostDialogs
      v-if="data?.event.isHost"
      ref="dialogs"
      :slug="slug"
      :view="data"
      :slots="slots"
      :votes="votes"
      :refresh="refresh"
      :poll-open="pollOpen"
      :can-change-sessions="canChangeSessions"
      :server-now="serverClock.now"
    />

    <InviteSheet
      v-if="data?.inviteUrl"
      :open="inviteOpen"
      :slug="slug"
      :url="data.inviteUrl"
      @close="inviteOpen = false"
      @changed="refresh"
    />

    <CalendarSheet
      v-if="data"
      :open="calendarOpen"
      :view="data"
      @close="calendarOpen = false"
    />

    <!-- The Battle replay (#684, #1076): mounted always (`useDialog` watches `open`); nothing is sent, it plays on this device alone. -->
    <BattleReplayLayer
      v-if="data && data.pairingPlan == null"
      :open="replayOpen"
      :view="data"
      @close="replayOpen = false"
    />

    <!-- „Bild teilen“ (#313): from the finished stage's row and from the ceremony's end frame; mounted once, the sheet asks nothing while closed. -->
    <ShareDialog
      v-if="data"
      :open="shareOpen"
      :view="data"
      @close="shareOpen = false"
    />

    <!-- Fixed layers (#587): outside <main>, so they stay usable while the backdrop makes the rest of the page inert. The backdrop comes first,
         it lies under the Clip and the Veto bar by its layer. -->
    <template #layers>
      <ClipBackdrop :shown="clipShown" />

      <!-- The synced clip (#230) over the stage; keyed by the draw, as the page's closed state is (#956), so a clip closed on this device shows again with the next draw. The Transition
           is the fade of a skip (#261): the Host's skip removes the whole overlay, and its own leave would not run then. The overlay's inner
           Transition keeps the fade of a clip that ends or is closed on this device. -->
      <Transition
        leave-active-class="transition-opacity dur-base ease-in"
        leave-to-class="opacity-0"
      >
        <ClipOverlay
          v-if="data?.clip"
          :key="data.clip.drawId"
          :clip="data.clip"
          :server-now="serverClock.now"
          :is-host="data.event.isHost"
          :veto-bar-shown="vetoBarShown"
          :skip="actions.skipClip"
          :closed="clipClosed"
          :emotes="data.event.phase !== 'finished'"
          @emote="sendEmote"
          @shown="clipOpen = $event"
          @close="closedClipDraw = data?.clip?.drawId ?? null"
          @reopenable="clipReopenable = $event"
        />
      </Transition>

      <!-- The Veto bar (F4): the window's hold button in a fixed layer above the clip, for a Player of a Party while the window is open. -->
      <VetoBar
        v-if="data?.vetoes"
        :vetoes="data.vetoes"
        :teams="data.teams"
        :solo="data.settings?.teamSize === 1"
        :server-now="serverClock.now"
        :cast="actions.castVeto"
        :reopen-clip="reopenClip"
        :host-actions="data.event.isHost ? vetoHostActions : undefined"
        :clip-shown="clipShown"
        @shown="vetoBarShown = $event"
      />

      <!-- The Tour (#647, #460): its own layer (the scrim, the spotlight, the bubble) on the modal step; the page behind is inert through `covered`. Mounted always (it watches `open`). -->
      <TourLayer
        v-if="data"
        :open="tourOpen"
        :steps="tourSteps"
        :ffa="isFfa(data.settings)"
        :demo="demo ?? undefined"
        @over="tourOver"
        @show="tourShows"
      />

      <!-- The Host has the dock in every Phase, less their own Veto window (`dockShown`); in a finished Event it holds Siegerehrung starten and Einladen (#277, #309). The Host tour points at it and
           never asks the Host to act (#462): while a Tour shows the dock is inert, its shortcut H included. -->
      <HostDock
        v-if="dockShown"
        :actions="hostActions"
        :inert="tour.shown.value || undefined"
        panel
      />

      <!-- The Emotes in the air (#1027): the last of the fixed layers and above them all by `layer-emote`, the Clip, the Veto bar, the dock and the sheets included; taps go through. -->
      <EmoteSky
        :flights="emotes.flights.value"
        :ground="emotes.ground.value"
        @done="emotes.done"
      />
    </template>
  </AppShell>
</template>
