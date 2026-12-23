<script setup lang="ts">
import EventSetupWizard from '~/components/setup/EventSetupWizard.vue'
import { partiesOf } from '~/utils/board/party-face'
import { apiFailure } from '~/utils/common/api-error'
import { draftFromEvent, settingsBody, type EventDraft, type StepKey } from '~/utils/setup/event-draft'
import { countSeats, placeOf } from '~~/shared/board'
import { canSeeLibrary } from '~~/shared/game'
import { eventPath, eventRequestPath } from '~~/shared/links'
import { isFfa, playersPerTeam, settingsEditable, settingsLocked } from '~~/shared/settings'

// The settings editor (`/e/<slug>/einstellungen`, #147): the setup wizard's steps 2 to 6 (#170, the Tiebreaker step is gone, #279) on an Event that exists,
// prefilled from it. Only the Host gets it; everyone else (and a link that leads nowhere) sees the generic
// Construction page, like any other address below an Event. Every step is a link from the start, because this
// is an editor, and the last step saves. Once the Event is running, Format, team count, points table and
// Selection mode show locked with their reason; the server refuses a change to them too (setting_locked).

const props = defineProps<{ slug: string }>()

const { t } = useI18n()
const { toast } = useToast()
const slug = toRef(() => props.slug)
const { data } = await useEventView(slug)

const STEP_KEYS: StepKey[] = ['format', 'games', 'points', 'mode', 'pool']

const view = computed(() => (data.value?.event.isHost ? data.value : null))
const editable = computed(() => (view.value ? settingsEditable(view.value.event.phase) : false))
const notSetUp = computed(() => view.value?.settings === null)
// Nothing is locked on an Event that was never set up: it has no rules yet that played games could rely on.
const lockedReason = computed(() => (view.value && !notSetUp.value && settingsLocked(view.value.event.phase) ? t('eventSettings.locked') : undefined))
// A Host whose Host permission was revoked keeps the games in the pools but may not browse the library (#173).
const user = useAuthUser()
// The Players per saved team (#163): one entry per team the Event has now, so the Format step can count the Players a
// lower team count would send to the Stands.
const teamPlayers = computed(() => playersPerTeam(countSeats((view.value?.members ?? []).map(member => placeOf(member))), view.value?.teams.length ?? 0))
// „Pseudo-Games“ and the Veto allowance are locked while a game is being drawn (#231, LOCKED_WHILE_DRAWN); the server refuses the change too (locked_while_drawn).
const drawingReason = computed(() => (view.value?.roundBeingDrawn ? t('eventSettings.lockedDrawing') : undefined))
// The live pool warning of a running Event (#234) replaces the setup hint under the Game pool; before the first Session the hint stays (undefined).
const poolWarning = computed(() => (view.value?.event.phase === 'running' ? (view.value.setGame?.poolWarning ?? null) : undefined))
// The saved teams name the Handicap's rows by their Team names (#1050), the seated Members a free-for-all Party's (#1055); the saved Format tells the Format step whether every Player goes to the Stands (#1055).
const locks = computed(() => ({ reason: lockedReason.value, format: view.value?.settings?.format, drawing: drawingReason.value, floors: view.value?.settingsFloors ?? undefined, library: canSeeLibrary(user.value), teamPlayers: teamPlayers.value, poolWarning: poolWarning.value, teams: view.value?.teams, members: view.value?.members }))

const draft = ref(draftFromEvent(data.value ?? { settings: null, pool: [] }))

// The settings page has no room, so no server clock: the User's own clock stands in. The refresh only lifts the lock text sooner;
// the server decides the lock itself (settleBeforeRead, locked_while_drawn), so a clock that is off only delays the text (#261).
useInstantRefresh(() => (view.value ? stageInstants(view.value) : []), Date.now, () => void refreshEvent(slug.value))

const heading = computed(() => t(notSetUp.value ? 'eventSettings.setupHeading' : 'eventSettings.heading'))
useHead({ title: () => `${heading.value} · ${data.value?.event.name ?? ''}` })

// The breadcrumb (#815): „{Event} › Einstellungen“; the h1 is „Einstellungen“ too (22-breadcrumbs § Page heads), the step's title the heading below it.
const crumbs = computed(() => [
  ...(view.value ? [{ label: view.value.event.name, to: eventPath(slug.value), cuttable: true }] : []),
  { label: t('breadcrumb.settings') },
])

// A Handicap's numbers name positions (#1050), and in free-for-all a swap from another tab takes a number along with its Player (#1120): the save says who
// sat beside the numbers. Only the taken Seats: whoever sits down on a free one takes over its number. After a refusal the numbers of now are in the draft.
const { seen, look } = useSeenSeats(() => (view.value ? partiesOf(view.value) : { format: 'teams', teams: [], members: [], viewerId: null }))
const seenBeside = (sent: EventDraft) => (isFfa(sent.settings) && sent.settings.handicap ? seen()?.filter(seat => seat.userId !== null) : undefined)

async function save(sent: EventDraft) {
  try {
    await $fetch(eventRequestPath(slug.value, 'settings'), { method: 'PATCH', body: { ...settingsBody(sent), seen: seenBeside(sent) } })
  }
  catch (failure) {
    if (apiFailure(failure).code === 'seat_changed') {
      await refreshEvent(slug.value)
      look()
      const handicap = view.value?.settings?.handicap
      if (handicap) draft.value = { ...draft.value, settings: { ...draft.value.settings, handicap: [...handicap] } }
    }
    throw failure
  }
  // The Event page reads the same key: refresh it now, so it shows the saved settings at once, not after the next poll (#174).
  await refreshEvent(slug.value)
  toast({ tone: 'success', text: t('eventSettings.saved') })
  await navigateTo(eventPath(slug.value))
}
</script>

<template>
  <AppShell
    v-if="!view"
    kind="event"
  >
    <ConstructionPage area="generic" />
  </AppShell>

  <AppShell
    v-else
    kind="event"
    :event="{ name: view.event.name, phase: view.event.phase, label: undefined }"
  >
    <template #title>
      <span class="min-w-0 truncate text-h3 leading-none font-bold">{{ view.event.name }}</span>
    </template>

    <div class="mx-auto flex w-full flex-col gap-[18px] px-1">
      <PageBreadcrumb :crumbs="crumbs" />
      <h1 class="m-0 font-display text-title leading-none">
        {{ t('breadcrumb.settings') }}
      </h1>

      <NoticeBanner
        v-if="!editable"
        tone="warning"
      >
        {{ t('eventSettings.wrongPhase') }}
      </NoticeBanner>

      <EventSetupWizard
        v-else
        v-model="draft"
        :steps="STEP_KEYS"
        :locks="locks"
        reach-all
        :nav-title="heading"
        :kicker="null"
        :title-level="2"
        :last-label="t('eventSettings.save')"
        :saving-label="t('common.saving')"
        error-screen="eventSettings"
        :submit="save"
      />
    </div>
  </AppShell>
</template>
