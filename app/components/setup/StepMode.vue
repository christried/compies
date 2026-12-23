<script setup lang="ts">
import { ChevronDown, ChevronUp, Hand, Info, Swords } from '@lucide/vue'
import type { Component } from 'vue'
import { vetoAllowanceOf, withTurnSeconds, withVetoAllowance, withVetoSeconds, type EventDraft, type StepLocks } from '~/utils/setup/event-draft'
import { TURN_SECONDS_MAX, TURN_SECONDS_MIN, TURN_SECONDS_STEP, VETO_ALLOWANCE_MAX, VETO_ALLOWANCE_MIN, VETO_SECONDS_MAX, VETO_SECONDS_MIN, VETO_SECONDS_STEP, hasWheelOptions, isFfa, isPickBan, poolAlwaysShown, turnSecondsOf, vetoSecondsOf, type SelectionMode } from '~~/shared/settings'
import { CrownIcon, PadlockIcon, WheelIcon } from '~/utils/common/memphis-icons'

// The Selection mode (#145). Every mode is open since Pick & Ban (#1071); a mode the setup does not offer would show as „Bald
// verfügbar“ on its card (no note under them, #174). With the Lucky Wheel: Pseudo-Games,
// kept in the draft while Host-Wahl is chosen. Both modes have „Pool vorher zeigen“ (#225) and the Veto allowance (#1049), each
// mode its own number (`vetoAllowanceOf`): the Lucky Wheel's follows the Team size until the Host sets it, Host-Wahl's starts at 0.
// The step never blocks. In the settings editor (#147) `locks.reason` locks the mode (the Event
// is running; Pseudo-Games, Pool vorher zeigen and the Veto allowance stay open), `locks.drawing` locks Pseudo-Games and the
// Veto allowance while a game is being drawn (#231), and `locks.floors` keeps the Veto allowance from going below what a Party
// has spent. The Handicap's switch and its numbers per team sit below the Veto allowance (HandicapField, #1050).
// Loser's Pick (#1064, spec #1060 stories 22 to 24) is open too: it has the Lucky Wheel's Vetoes (`vetoAllowanceOf` asks `hasWheel`) but not its options,
// and „Pool vorher zeigen“ is on and locked with its reason (`poolAlwaysShown`); a line says why „Pseudo-Games“ is not there.
// Loser's Advantage (#1063, spec #1060 stories 4 and 5) is a switch of the Lucky Wheel right after „Pseudo-Games“; the two lock each other with the
// reason (a ban needs the games the wheel shows), and neither turns the other off. `locks.drawing` locks it too (LOCKED_WHILE_DRAWN).
// Pick & Ban (#1071, spec #1066 stories 1 to 6) is open for every number of Parties: an info box with its numbered „So wird gespielt“ behind a disclosure
// (decision 5), then its own options box as the frames G1 and G2 draw it: „Zeit pro Zug“ with its range, „Pool vorher zeigen“ on and locked, and the options
// it has not (Vetoes, Handicap, Pseudo-Games, Loser's Advantage) off and locked, each with its reason (25-pick-und-ban decision 10). The turn time can change until the Finish, so no lock
// of the settings editor touches it. The draft keeps the other modes' values meanwhile (`settingsOf` sends none of them).
// „Veto-Zeit“ (#1123, spec #1066 stories 35 to 37) belongs to every other mode, Host pick too: a card of its own (`ModeOptionRow`, frame G4) with its range,
// below the Vetoes, and the note that every mode with Vetoes has it. A change applies from the next Veto window, so no lock of the settings editor touches it.
const props = defineProps<{ locks?: StepLocks }>()
const draft = defineModel<EventDraft>({ required: true })
const blocker = defineModel<string | null>('blocker', { default: null })

const { t } = useI18n()

useStepBlocker(blocker)

// Every Selection mode is playable since Pick & Ban (#664, #1071): no card is „Bald verfügbar“.
// In a bracket (#693) nobody trails, so Loser's Pick is not offered, nor Loser's Advantage below; a line says why. A League (#694) has every mode, and where
// it matters who trails, a line says that it is about the two of the next Pairing.
const bracket = computed(() => draft.value.settings.pairingPlan?.kind === 'bracket')
const planNote = computed(() => {
  if (bracket.value) return t('setup.mode.planNote')
  const { pairingPlan, selectionMode, loserAdvantage } = draft.value.settings
  // Only where somebody trails: Loser's Pick, and the Lucky Wheel with Loser's Advantage. The plain wheel asks nobody's rank.
  const trails = selectionMode === 'losers_pick' || (hasWheelOptions(selectionMode) && loserAdvantage)
  return pairingPlan && trails ? t('setup.mode.leagueNote') : null
})
const options = computed<{ value: SelectionMode, label: string, desc: string, icon: Component }[]>(() => [
  { value: 'admin_pick', label: t('setup.mode.admin.name'), desc: t('setup.mode.admin.desc'), icon: CrownIcon },
  { value: 'lucky_wheel', label: t('setup.mode.wheel.name'), desc: t('setup.mode.wheel.desc'), icon: WheelIcon },
  { value: 'pick_ban', label: t('setup.mode.pickBan.name'), desc: t('setup.mode.pickBan.desc'), icon: Swords },
  ...(bracket.value ? [] : [{ value: 'losers_pick' as const, label: t('setup.mode.loserPick.name'), desc: t('setup.mode.loserPick.desc'), icon: Hand }]),
])

function choose(value: SelectionMode) {
  draft.value = { ...draft.value, settings: { ...draft.value.settings, selectionMode: value } }
}

const vetoMin = computed(() => Math.max(VETO_ALLOWANCE_MIN, props.locks?.floors?.vetoAllowance ?? VETO_ALLOWANCE_MIN))
const vetoMinReason = computed(() => (vetoMin.value > VETO_ALLOWANCE_MIN ? t('setup.mode.vetoesFloor', { n: vetoMin.value }) : t('setup.mode.vetoesMin')))

/** The Lucky Wheel's own options (Pseudo-Games, Loser's Advantage): Loser's Pick spins a wheel too, but without them (#665, #1064). */
const wheel = computed(() => hasWheelOptions(draft.value.settings.selectionMode))
/** Loser's Pick fixes „Pool vorher zeigen“ to on (#1064, spec #1060 story 23): the picking Party has to see what it picks. Pick & Ban too, in its own box. */
const poolFixed = computed(() => poolAlwaysShown(draft.value.settings.selectionMode))
const veto = computed(() => vetoAllowanceOf(draft.value))
const pickBan = computed(() => isPickBan(draft.value.settings))
/** Pick & Ban's locked switches, in the hand-off's order: „Pool vorher zeigen“ on, then the options it has not, off; each with its reason. */
const pickBanFixed = computed(() => [
  { title: t('setup.mode.poolPreview'), reason: t('setup.mode.poolPreviewFixedPickBan'), on: true },
  { title: t('setup.mode.vetoesOff'), reason: t('setup.mode.pickBanOff.vetoes'), on: false },
  { title: t('setup.mode.handicap'), reason: t('setup.mode.pickBanOff.handicap'), on: false },
  { title: t('setup.mode.hideWheel'), reason: t('setup.mode.pickBanOff.hideWheel'), on: false },
  ...(bracket.value ? [] : [{ title: t('setup.mode.loserAdv'), reason: t('setup.mode.pickBanOff.loserAdv'), on: false }]),
])
const howOpen = ref(false)
const howId = useId()

// „Pool vorher zeigen“ (#225) is always off under „Pseudo-Games“. Turning „Pseudo-Games“ on turns it off; turning it off
// leaves it off until the Host turns it on, so nothing is revealed by surprise (also not a value kept from Host-Wahl).
const hiddenWheel = computed(() => wheel.value && draft.value.hiddenWheel)
const advantage = computed(() => wheel.value && !bracket.value && draft.value.settings.loserAdvantage)
const hideWheelHelp = computed(() => props.locks?.drawing ?? t(advantage.value ? 'setup.mode.hideWheelLocked' : 'setup.mode.hideWheelHelp'))
const advantageHelp = computed(() => props.locks?.drawing ?? t(hiddenWheel.value ? 'setup.mode.loserAdvLocked' : 'setup.mode.loserAdvHelp'))

function setAdvantage(on: boolean) {
  draft.value = { ...draft.value, settings: { ...draft.value.settings, loserAdvantage: on } }
}

const poolPreview = computed({
  get: () => poolFixed.value || (draft.value.poolPreview && !hiddenWheel.value),
  set: (value) => {
    draft.value = { ...draft.value, poolPreview: value }
  },
})

function hideWheel(hidden: boolean) {
  // Both ways leave the Pool preview off: a value the Host set under Host-Wahl in between must not come back by surprise.
  draft.value = { ...draft.value, hiddenWheel: hidden, poolPreview: false }
}
</script>

<template>
  <div class="flex flex-col gap-[18px]">
    <NoticeBanner
      v-if="locks?.reason"
      tone="info"
      :icon="PadlockIcon"
    >
      {{ locks.reason }}
    </NoticeBanner>
    <RadioCardGroup
      :model-value="draft.settings.selectionMode"
      :options="options"
      :label="t('setup.mode.title')"
      :locked-reason="locks?.reason"
      @update:model-value="choose"
    />
    <p
      v-if="planNote"
      class="m-0 text-small font-semibold text-pretty text-ink-2"
    >
      {{ planNote }}
    </p>
    <!-- Pick & Ban (#1071): what the mode is, and „So wird gespielt“ in numbered lines behind a disclosure, the same lines as on the Event page. -->
    <div
      v-if="pickBan"
      class="flex flex-col gap-3 rounded-card border-(length:--cp-bw) border-edge bg-surface-2 p-4"
    >
      <p class="m-0 flex items-start gap-2.5 text-body font-bold text-pretty">
        <AppIcon
          :icon="Info"
          :size="17"
          class="mt-0.5 flex-none"
        />
        {{ t('setup.mode.pickBanInfo') }}
      </p>
      <div class="flex flex-col gap-2 border-t-2 border-line-soft pt-2.5">
        <button
          type="button"
          :aria-expanded="howOpen ? 'true' : 'false'"
          :aria-controls="howOpen ? howId : undefined"
          class="flex min-h-11 items-center gap-2 text-left text-body-lg font-extrabold focus-visible:focus-ring"
          @click="howOpen = !howOpen"
        >
          <AppIcon
            :icon="howOpen ? ChevronUp : ChevronDown"
            :size="18"
          />
          {{ t('setup.mode.pickBanHow.title') }}
        </button>
        <PickBanHowList
          v-if="howOpen"
          :id="howId"
          :ffa="isFfa(draft.settings)"
        />
      </div>
    </div>
    <!-- Pick & Ban's options (25-pick-und-ban § ModeStep, frames G1 and G2): a group headed by the mode, its options as cards (ModeOptionRow), 2 columns from md
         up and 1 on a phone. „Zeit pro Zug“ with its range, „Pool vorher zeigen“ on and locked, then the options the mode has not, off and locked, each
         with its reason. A further number row takes the turn time's card. -->
    <div
      v-if="pickBan"
      role="group"
      :aria-label="t('setup.mode.pickBan.name')"
      class="flex flex-col gap-3 rounded-card border-(length:--cp-bw) border-edge bg-surface p-4"
    >
      <b
        aria-hidden="true"
        class="text-small font-extrabold tracking-[.08em] text-ink-2 uppercase"
      >{{ t('setup.mode.pickBan.name') }}</b>
      <div class="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        <ModeOptionRow
          :title="t('setup.mode.turnTime')"
          :help="t('setup.mode.turnTimeHelp')"
        >
          <div class="flex flex-none flex-col items-end gap-1">
            <NumberStepper
              :model-value="turnSecondsOf(draft.settings)"
              :min="TURN_SECONDS_MIN"
              :max="TURN_SECONDS_MAX"
              :step="TURN_SECONDS_STEP"
              :unit="t('setup.mode.turnTimeUnit')"
              :label="t('setup.mode.turnTime')"
              :min-reason="t('setup.mode.turnTimeMin')"
              :max-reason="t('setup.mode.turnTimeMax')"
              @update:model-value="draft = withTurnSeconds(draft, $event)"
            />
            <span class="text-caption font-bold text-ink-2">{{ t('setup.mode.turnTimeRange', { min: TURN_SECONDS_MIN, max: TURN_SECONDS_MAX }) }}</span>
          </div>
        </ModeOptionRow>
        <ModeOptionRow
          v-for="option in pickBanFixed"
          :key="option.title"
          v-slot="{ labelId, helpId }"
          :title="option.title"
          :help="option.reason"
          locked
        >
          <ToggleSwitch
            :model-value="option.on"
            :labelledby="labelId"
            :describedby="helpId"
            disabled
          />
        </ModeOptionRow>
      </div>
    </div>
    <!-- One box for the other modes: „Pseudo-Games“ and Loser's Advantage with the Lucky Wheel only, then „Pool vorher zeigen“, then the Vetoes (#1049). -->
    <div
      v-else
      class="flex flex-col gap-3.5 rounded-card border-(length:--cp-bw) border-edge bg-surface p-4"
    >
      <ToggleSwitch
        v-if="wheel"
        :model-value="draft.hiddenWheel"
        :label="t('setup.mode.hideWheel')"
        :help="hideWheelHelp"
        :disabled="locks?.drawing !== undefined || advantage"
        @update:model-value="hideWheel"
      />
      <ToggleSwitch
        v-if="wheel && !bracket"
        :model-value="draft.settings.loserAdvantage"
        :label="t('setup.mode.loserAdv')"
        :help="advantageHelp"
        :disabled="locks?.drawing !== undefined || hiddenWheel"
        @update:model-value="setAdvantage"
      />
      <ToggleSwitch
        v-model="poolPreview"
        :label="t('setup.mode.poolPreview')"
        :help="poolFixed ? t('setup.mode.poolPreviewFixed') : hiddenWheel ? t('setup.mode.poolPreviewHidden') : t('setup.mode.poolPreviewHelp')"
        :disabled="hiddenWheel || poolFixed"
      />
      <!-- Loser's Pick (#1064): no „Pseudo-Games“, and the line says why; the wheel that decides a tie spins over the open pool. -->
      <p
        v-if="poolFixed"
        class="m-0 text-small font-semibold text-pretty text-ink-2"
      >
        {{ t('setup.mode.loserPickNote') }}
      </p>
      <!-- The one field while the Handicap is off; on, HandicapField shows a number per team instead (#1050). -->
      <div
        v-if="draft.settings.handicap === null"
        class="flex flex-wrap items-center gap-3"
      >
        <div class="flex min-w-[150px] flex-1 flex-col leading-tight">
          <b>{{ t('setup.mode.vetoes') }}</b>
          <span class="text-caption text-ink-2">{{ locks?.drawing ?? t('setup.mode.vetoesHelp') }}</span>
        </div>
        <NumberStepper
          :model-value="veto"
          :min="vetoMin"
          :max="VETO_ALLOWANCE_MAX"
          :label="t('setup.mode.vetoes')"
          :locked-reason="locks?.drawing"
          :min-reason="vetoMinReason"
          :max-reason="t('setup.mode.vetoesMax')"
          @update:model-value="draft = withVetoAllowance(draft, $event)"
        />
      </div>
      <HandicapField
        v-model="draft"
        :locks="locks"
      />
      <!-- „Veto-Zeit“ (#1123, frame G4): a card as Pick & Ban's „Zeit pro Zug“, with its range under the stepper, then the note. -->
      <ModeOptionRow
        :title="t('setup.mode.vetoTime')"
        :help="t('setup.mode.vetoTimeHelp')"
      >
        <div class="flex flex-none flex-col items-end gap-1">
          <NumberStepper
            :model-value="vetoSecondsOf(draft.settings)"
            :min="VETO_SECONDS_MIN"
            :max="VETO_SECONDS_MAX"
            :step="VETO_SECONDS_STEP"
            :unit="t('setup.mode.vetoTimeUnit')"
            :label="t('setup.mode.vetoTime')"
            :min-reason="t('setup.mode.vetoTimeMin')"
            :max-reason="t('setup.mode.vetoTimeMax')"
            @update:model-value="draft = withVetoSeconds(draft, $event)"
          />
          <span class="text-caption font-bold text-ink-2">{{ t('setup.mode.vetoTimeRange', { min: VETO_SECONDS_MIN, max: VETO_SECONDS_MAX }) }}</span>
        </div>
      </ModeOptionRow>
      <p class="m-0 text-small font-semibold text-pretty text-ink-2">
        {{ t('setup.mode.vetoTimeNote') }}
      </p>
    </div>
  </div>
</template>
