<script setup lang="ts">
import { partyFace, type Parties } from '~/utils/board/party-face'
import { withHandicap, withTeamVetoes, type EventDraft, type StepLocks } from '~/utils/setup/event-draft'
import { isFfa, VETO_ALLOWANCE_MAX, VETO_ALLOWANCE_MIN } from '~~/shared/settings'

// The Handicap (#1050, spec #1048 stories 16 to 21, GLOSSARY: Handicap): the switch beside „Vetos pro Partei“ in the Selection mode step,
// for every Selection mode that knows Vetoes. On, it shows one number per team, each beside its Team chip: the colour's name in the setup,
// the Team name in the settings (`locks.teams`). A team's number never goes below the Vetoes that team has cast (`locks.floors.handicap`),
// and the minus button says why. Turning it on starts every team at the common number; turning it off brings back the one field, which
// StepMode shows while this is off. `locks.drawing` locks the switch and the numbers while a game is being drawn (LOCKED_WHILE_DRAWN).
// In free-for-all (#1055) a row is a Player's: named by the Player seated in the saved Event, or by the colour's name while the Seat is free, in the
// setup and in a draft that switches the Format (every Seat empties on the save).
const props = defineProps<{ locks?: StepLocks }>()
const draft = defineModel<EventDraft>({ required: true })

const { t } = useI18n()

const on = computed(() => draft.value.settings.handicap !== null)
const ffa = computed(() => isFfa(draft.value.settings))
// The Party face of the draft's Format (`partyFace`; the settings page has no `provideParties`): the saved Event's teams and Members, whose
// Players keep their Seats through the save only when it stays free-for-all. Nobody's own Party is marked here.
const parties = computed((): Parties => ({
  format: draft.value.settings.format,
  teams: props.locks?.teams ?? [],
  members: isFfa(props.locks) ? props.locks.members ?? [] : [],
  viewerId: null,
}))

function toggle(value: boolean) {
  draft.value = withHandicap(draft.value, value, props.locks?.floors?.vetoAllowance ?? 0)
}

const rows = computed(() => (draft.value.settings.handicap ?? []).map((allowance, index) => {
  const position = index + 1
  const name = partyFace(position, parties.value, t).name
  // floorsAt gives each saved team's floor ready (the Vetoes it has cast, never below 0); a team the Format step just added has none.
  const floor = props.locks?.floors?.handicap[index] ?? VETO_ALLOWANCE_MIN
  return {
    index,
    position,
    name,
    allowance,
    floor,
    label: t('setup.mode.teamVetoes', { team: name }),
    minReason: floor > VETO_ALLOWANCE_MIN ? t('setup.mode.teamVetoesFloor', { team: name, n: floor }, floor) : t('setup.mode.vetoesMin'),
  }
}))
</script>

<template>
  <ToggleSwitch
    :model-value="on"
    :label="t('setup.mode.handicap')"
    :help="locks?.drawing ?? t('setup.mode.handicapHelp')"
    :disabled="locks?.drawing !== undefined"
    @update:model-value="toggle"
  />
  <ul
    v-if="on"
    :aria-label="t(ffa ? 'setup.mode.handicapPlayers' : 'setup.mode.handicapTeams')"
    class="m-0 flex list-none flex-col gap-2.5 p-0"
  >
    <li
      v-for="row in rows"
      :key="row.position"
      data-team-vetoes
      class="flex flex-wrap items-center justify-between gap-3"
    >
      <TeamChip
        :team="row.position"
        :name="row.name"
        class="min-w-[150px] flex-1"
      />
      <NumberStepper
        :model-value="row.allowance"
        :min="row.floor"
        :max="VETO_ALLOWANCE_MAX"
        :label="row.label"
        :locked-reason="locks?.drawing"
        :min-reason="row.minReason"
        :max-reason="t('setup.mode.vetoesMax')"
        @update:model-value="draft = withTeamVetoes(draft, row.index, $event)"
      />
    </li>
  </ul>
</template>
