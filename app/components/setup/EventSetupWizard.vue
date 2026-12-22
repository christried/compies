<script setup lang="ts">
import type { Component } from 'vue'
import EventStepper from '~/components/setup/EventStepper.vue'
import StepFormat from '~/components/setup/StepFormat.vue'
import StepGameCount from '~/components/setup/StepGameCount.vue'
import StepMode from '~/components/setup/StepMode.vue'
import StepName from '~/components/setup/StepName.vue'
import StepPool from '~/components/setup/StepPool.vue'
import StepPoints from '~/components/setup/StepPoints.vue'
import StepSessions from '~/components/setup/StepSessions.vue'
import { apiErrorKey, type ReasonScreen } from '~/utils/common/api-error'
import type { EventDraft, StepKey, StepLocks } from '~/utils/setup/event-draft'
import { SLOTS_MAX } from '~~/shared/event'
import type { InfoTopic } from '~/utils/setup/info-sections'
import { isFfa, vetoSecondsOf, type SelectionMode } from '~~/shared/settings'

// The Event setup wizard (#170): the one step chain that /neu (create, #144) and the settings editor (#147) run.
// An entry page says which steps (`steps`, copy in `stepper.steps.<key>`), keeps the draft (`v-model`), what is locked
// (`locks`) and what the last step does (`submit`); the wizard owns the rest: current and reached step, Weiter, the
// blocker the steps report, the failure line and the info column, and lays it out with EventStepper. A step edits the
// whole draft through `v-model`, reports its blocker through `v-model:blocker` and takes `locks`, which it may ignore.
// `submit` receives the draft; when it throws, the wizard shows the error's copy (`errorScreen` has the page's own words) and
// stays on the last step. What follows a success is the page's. A new step goes into STEPS below. The steps are
// imported, not auto-imported: Nuxt would name those in `stepper/` with a folder prefix.
const props = defineProps<{
  steps: readonly StepKey[]
  locks?: StepLocks
  /** The step list's heading; `stepper.heading` by default. */
  navTitle?: string
  /** Replaces „Schritt n von m“ above the step's title; `null` leaves the kicker out (#807). */
  kicker?: string | null
  /** The step title's heading level (EventStepper `titleLevel`): 2 under a page h1 of its own. */
  titleLevel?: 1 | 2
  /** Weiter on the last step („Event erstellen“, „Speichern“) and while `submit` is running. */
  lastLabel: string
  savingLabel: string
  /** Every step is a link from the start (the editor), instead of those the Host has been to. */
  reachAll?: boolean
  /** The screen a refusal shows on, for the page's own words (ReasonScreen). */
  errorScreen?: ReasonScreen
  submit: (draft: EventDraft) => Promise<void>
}>()
const draft = defineModel<EventDraft>({ required: true })

const { t } = useI18n()
// „Weiter was pressed while blocked“ (#797): the steps' fields show their messages and the dock its reason, until the step changes.
const { attempted, attempt, reset } = provideFormAttempt()

const STEPS: Record<StepKey, { component: Component, props?: Record<string, unknown> }> = {
  name: { component: StepName },
  format: { component: StepFormat },
  games: { component: StepGameCount },
  points: { component: StepPoints },
  mode: { component: StepMode },
  pool: { component: StepPool },
  sessions: { component: StepSessions },
}

const current = ref(0)
/** The furthest step the Host has been on, by its place in the page's own list (`props.steps`); the steps up to it are links. */
const reached = ref(0)
/** Why the current step cannot go on; each step reports it through `v-model:blocker`. */
const blocker = ref<string | null>(null)
/** What the last submit answered; a step change clears it. */
const failure = ref<string | null>(null)
const saving = ref(false)

/** The info topic of each Selection mode; Loser's Pick has its own since #1064, Pick & Ban since #1071. */
const MODE_TOPIC: Record<SelectionMode, InfoTopic> = { lucky_wheel: 'wheel', admin_pick: 'admin', losers_pick: 'loserPick', pick_ban: 'pickBan' }

/** What a Pairing plan answers by itself (#693): how many games there are, and what they bring: wins in a bracket, the League's own three numbers on the Format step (#694). Both come after the Format, so `current` keeps its step. */
const PLANNED_STEPS: readonly StepKey[] = ['games', 'points']
const shownSteps = computed(() => (draft.value.settings.pairingPlan ? props.steps.filter(key => !PLANNED_STEPS.includes(key)) : props.steps))
const stepList = computed(() => shownSteps.value.map(key => ({ key, label: t(`stepper.steps.${key}.label`) })))
const reachedShown = computed(() => (props.reachAll ? shownSteps.value.length - 1 : shownSteps.value.findLastIndex(key => props.steps.indexOf(key) <= reached.value)))
const stepKey = computed(() => shownSteps.value[current.value]!)
const isLast = computed(() => current.value === shownSteps.value.length - 1)
// The info column explains the Format (or the Pairing plan, #693, #694) or, on the Selection mode step, the chosen mode (#145), and on the Game count step how an
// Event ends (#279). The pool steps have none (#173).
const infoTopic = computed(() => {
  if (stepKey.value === 'format') return draft.value.settings.pairingPlan?.kind ?? draft.value.settings.format
  if (stepKey.value === 'mode') return MODE_TOPIC[draft.value.settings.selectionMode]
  if (stepKey.value === 'games') return 'end'
  return null
})
const infoTitle = computed(() => (infoTopic.value ? t(`setup.info.${infoTopic.value}.title`) : undefined))
const nextLabel = computed(() => {
  if (saving.value) return props.savingLabel
  return isLast.value ? props.lastLabel : t('stepper.next')
})

function go(index: number) {
  reset()
  current.value = index
  failure.value = null
}

async function next() {
  if (blocker.value || saving.value) return
  if (!isLast.value) {
    go(current.value + 1)
    reached.value = Math.max(reached.value, props.steps.indexOf(stepKey.value))
    return
  }
  saving.value = true
  failure.value = null
  try {
    await props.submit(draft.value)
  }
  catch (error) {
    failure.value = t(apiErrorKey(error, 'error.saveFailed', props.errorScreen), { max: SLOTS_MAX })
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <EventStepper
    :steps="stepList"
    :current="current"
    :reached="reachedShown"
    :nav-title="navTitle"
    :kicker="kicker"
    :title="t(`stepper.steps.${stepKey}.title`)"
    :title-level="titleLevel"
    :info-title="infoTitle"
    :next-label="nextLabel"
    :next-blocked="blocker"
    :reason-shown="attempted"
    :busy="saving"
    @go="go"
    @next="next"
    @blocked-press="attempt"
    @back="go(current - 1)"
  >
    <component
      :is="STEPS[stepKey].component"
      v-bind="STEPS[stepKey].props"
      :key="stepKey"
      v-model="draft"
      v-model:blocker="blocker"
      :locks="locks"
    />
    <NoticeBanner
      v-if="failure"
      tone="critical"
    >
      {{ failure }}
    </NoticeBanner>

    <template
      v-if="infoTopic"
      #info
    >
      <InfoSheet
        :topic="infoTopic"
        :ffa="isFfa(draft.settings)"
        :veto-seconds="vetoSecondsOf(draft.settings)"
      />
    </template>
  </EventStepper>
</template>
