<script setup lang="ts">
import { ListOrdered, Swords } from '@lucide/vue'
import type { Component } from 'vue'
import { colourName } from '~/utils/board/board'
import { teamVar } from '~/utils/common/team-style'
import { vetoAllowanceOf, withFormat, type EventDraft, type StepLocks } from '~/utils/setup/event-draft'
import { AVAILABLE_FORMATS, TEAM_COUNT_MAX, TEAM_COUNT_MIN, TEAM_PLAYERS_MAX, TEAM_SIZE_MAX, TEAM_SIZE_MIN, teamSizeFloor, teamsKept, withTeams, type Format } from '~~/shared/settings'
import { PadlockIcon, PawnIcon, PawnsIcon } from '~/utils/common/memphis-icons'

// Format and team layout (#144). Bracket and league show as „Bald verfügbar“. With
// Teams: how many teams and how many Players per team, at most 24 Players in all; a plus button at the
// limit says which limit it is. Free-for-all (#1055): the number of Players, 2 to 8, and no Team size (ADR 0021), and below it
// a preview of the Game board's empty Seats. In the settings editor (#147) `locks.reason` locks the Format and the number of Parties
// (the Event is running). The Team size floor is the fullest of the teams the draft keeps (`locks.teamPlayers`, #163, `teamsKept`),
// so a lower team count lowers it too (#197). A lower number of Parties than the saved one shows how many Players go to the
// Stands from the removed teams or Seats (#163); a Format other than the saved one (`locks.format`) says that every Player goes there (#1055).
// A Handicap follows the team count, and an added team starts at the common number (#1050).
const props = defineProps<{ locks?: StepLocks }>()
const draft = defineModel<EventDraft>({ required: true })
const settings = useDraftSettings(draft)
const blocker = defineModel<string | null>('blocker', { default: null })

const { t } = useI18n()

// Every value this step can produce is valid, so it never blocks.
useStepBlocker(blocker)

// bracket and league are not a Format yet, so the cards carry more values than Format (#144).
const options = computed<{ value: Format | 'bracket' | 'league', label: string, desc: string, icon: Component, locked: boolean }[]>(() => ([
  { value: 'ffa', label: t('stepper.format.ffa.name'), desc: t('stepper.format.ffa.desc'), icon: PawnIcon },
  { value: 'teams', label: t('stepper.format.teams.name'), desc: t('stepper.format.teams.desc'), icon: PawnsIcon },
  { value: 'bracket', label: t('stepper.format.bracket.name'), desc: t('stepper.format.bracket.desc'), icon: Swords },
  { value: 'league', label: t('stepper.format.league.name'), desc: t('stepper.format.league.desc'), icon: ListOrdered },
] as const).map(option => ({ ...option, locked: !AVAILABLE_FORMATS.some(format => format === option.value) })))

// The Team size Teams had before the Host chose free-for-all, so switching back within the step gives it back.
const teamsTeamSize = ref(settings.value.format === 'teams' ? settings.value.teamSize : undefined)

// Only a Format can be chosen; the coming cards are locked, so they never get here.
function chooseFormat(value: Format | 'bracket' | 'league') {
  if (value !== 'teams' && value !== 'ffa') return
  if (settings.value.format === 'teams') teamsTeamSize.value = settings.value.teamSize
  draft.value = withFormat(draft.value, value, teamsTeamSize.value)
}

const ffa = computed(() => settings.value.format === 'ffa')
// The teams or Seats whose Players stay through the save: none when the Format differs from the saved one (`teamsKept`).
const kept = computed(() => teamsKept(props.locks?.format ? { format: props.locks.format } : null, settings.value))
const formatSwitched = computed(() => props.locks?.format !== undefined && props.locks.format !== settings.value.format)

// Each stepper's top is the lower of its own limit and what is left of the 24 Players.
const teamCountMax = computed(() => Math.min(TEAM_COUNT_MAX, Math.floor(TEAM_PLAYERS_MAX / settings.value.teamSize)))
const teamSizeMax = computed(() => Math.min(TEAM_SIZE_MAX, Math.floor(TEAM_PLAYERS_MAX / settings.value.teamCount)))
const teamCountMaxReason = computed(() => (teamCountMax.value < TEAM_COUNT_MAX ? t('stepper.format.playersMax') : t('stepper.format.teamCountMax')))
const teamSizeMaxReason = computed(() => (teamSizeMax.value < TEAM_SIZE_MAX ? t('stepper.format.playersMax') : t('stepper.format.teamSizeMax')))

// The fullest of the teams the draft keeps: a lower team count lowers the floor at once (#197); a switched Format keeps none.
const teamSizeMin = computed(() => teamSizeFloor(props.locks?.teamPlayers ?? [], kept.value))
const teamSizeMinReason = computed(() => (teamSizeMin.value > TEAM_SIZE_MIN ? t('stepper.format.teamSizeFloor', { n: teamSizeMin.value }) : t('stepper.format.teamSizeMin')))
// A raised team count can raise the floor above the draft's Team size, so the Team size follows it up (#197).
watch(teamSizeMin, (floor) => {
  if (!ffa.value && settings.value.teamSize < floor) settings.value = { ...settings.value, teamSize: floor }
})

const players = computed(() => settings.value.teamCount * settings.value.teamSize)

const previewId = useId()

// The Players the saved teams hold past the ones kept: a lower count sends them to the Stands when saved (#163), a switched Format all (#1055).
// `locks.teamPlayers` has one entry per saved team, so the teams past the kept ones are its tail.
const standsCount = computed(() => (props.locks?.teamPlayers ?? []).slice(kept.value).reduce((sum, count) => sum + count, 0))
const standsLine = computed(() => {
  const n = standsCount.value
  if (formatSwitched.value) return t('stepper.format.toStandsSwitch', { n }, n)
  return t(ffa.value ? 'stepper.format.toStandsFfa' : 'stepper.format.toStands', { n }, n)
})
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
      :model-value="settings.format"
      :options="options"
      :label="t('stepper.format.label')"
      :locked-reason="locks?.reason"
      @update:model-value="chooseFormat"
    />

    <div
      v-if="ffa"
      class="flex flex-col gap-3.5 rounded-2xl border-(length:--cp-bw) border-edge bg-surface p-4"
    >
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex min-w-[150px] flex-1 flex-col leading-[1.3]">
          <b>{{ t('stepper.format.playerCount') }}</b>
          <span class="text-[12px] text-ink-2">{{ t('stepper.format.teamCountHelp') }}</span>
        </div>
        <NumberStepper
          :model-value="settings.teamCount"
          :min="TEAM_COUNT_MIN"
          :max="TEAM_COUNT_MAX"
          :label="t('stepper.format.playerCount')"
          :min-reason="t('stepper.format.playerCountMin')"
          :locked-reason="locks?.reason"
          :max-reason="t('stepper.format.playerCountMax')"
          @update:model-value="settings = withTeams(settings, $event, settings.teamSize, vetoAllowanceOf(draft))"
        />
      </div>
      <NoticeBanner
        v-if="standsCount > 0"
        tone="warning"
      >
        {{ standsLine }}
      </NoticeBanner>
      <div class="flex flex-col gap-2 border-t-2 border-line-soft pt-3">
        <span
          :id="previewId"
          class="text-[13px] font-extrabold text-ink-2"
        >{{ t('stepper.format.previewFfa') }}</span>
        <ul
          :aria-labelledby="previewId"
          class="m-0 grid list-none grid-cols-4 gap-2 p-0 md:grid-cols-[repeat(auto-fill,minmax(96px,1fr))]"
        >
          <li
            v-for="position in settings.teamCount"
            :key="position"
            class="flex min-w-0 flex-col overflow-hidden rounded-[10px] border-2 border-dashed border-line bg-surface-2"
          >
            <span
              data-testid="seat-band"
              aria-hidden="true"
              class="h-2.5 border-b-2 border-edge"
              :style="{ backgroundColor: teamVar(position), backgroundImage: teamVar(position, 'pattern') }"
            />
            <!-- Wraps on a narrow phone: the colour name goes under the mark instead of being cut. -->
            <span class="flex min-h-[34px] flex-wrap content-center items-center justify-center gap-x-[5px] py-0.5 text-[12px] font-bold text-ink-2">
              <TeamMark
                :team="position"
                :size="18"
              />
              {{ colourName(position, t) }}
            </span>
          </li>
        </ul>
      </div>
    </div>
    <div
      v-else-if="settings.format === 'teams'"
      class="flex flex-col gap-3.5 rounded-2xl border-(length:--cp-bw) border-edge bg-surface p-4"
    >
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex min-w-[150px] flex-1 flex-col leading-[1.3]">
          <b>{{ t('stepper.format.teamCount') }}</b>
          <span class="text-[12px] text-ink-2">{{ t('stepper.format.teamCountHelp') }}</span>
        </div>
        <NumberStepper
          :model-value="settings.teamCount"
          :min="TEAM_COUNT_MIN"
          :max="teamCountMax"
          :label="t('stepper.format.teamCount')"
          :min-reason="t('stepper.format.teamCountMin')"
          :locked-reason="locks?.reason"
          :max-reason="teamCountMaxReason"
          @update:model-value="settings = withTeams(settings, $event, settings.teamSize, vetoAllowanceOf(draft))"
        />
      </div>
      <NoticeBanner
        v-if="standsCount > 0"
        tone="warning"
      >
        {{ standsLine }}
      </NoticeBanner>
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex min-w-[150px] flex-1 flex-col leading-[1.3]">
          <b>{{ t('stepper.format.teamSize') }}</b>
          <span class="text-[12px] text-ink-2">{{ t('stepper.format.teamSizeHelp') }}</span>
        </div>
        <NumberStepper
          :model-value="settings.teamSize"
          :min="teamSizeMin"
          :max="teamSizeMax"
          :label="t('stepper.format.teamSize')"
          :min-reason="teamSizeMinReason"
          :max-reason="teamSizeMaxReason"
          @update:model-value="settings = withTeams(settings, settings.teamCount, $event, vetoAllowanceOf(draft))"
        />
      </div>
      <p
        aria-live="polite"
        class="m-0 border-t-2 border-line-soft pt-3 text-[14px] font-bold"
      >
        {{ t('stepper.format.total', { teams: settings.teamCount, size: settings.teamSize, players }) }}
      </p>
    </div>
  </div>
</template>
