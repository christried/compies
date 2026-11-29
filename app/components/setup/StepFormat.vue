<script setup lang="ts">
import { ListOrdered, Lock, Swords, User, Users } from '@lucide/vue'
import type { Component } from 'vue'
import { vetoAllowanceOf, type EventDraft, type StepLocks } from '~/utils/setup/event-draft'
import { AVAILABLE_FORMATS, TEAM_COUNT_MAX, TEAM_COUNT_MIN, TEAM_PLAYERS_MAX, TEAM_SIZE_MAX, TEAM_SIZE_MIN, teamSizeFloor, withTeams, type Format } from '~~/shared/settings'

// Format and team layout (#144). Free-for-all, bracket and league show as „Bald verfügbar“. With
// Teams: how many teams and how many Players per team, at most 24 Players in all; a plus button at the
// limit says which limit it is. In the settings editor (#147) `locks.reason` locks the Format and the team count
// (the Event is running). The Team size floor is the fullest of the teams the draft keeps (`locks.teamPlayers`, #163),
// so a lower team count lowers it too (#197). A lower team count than the saved one shows how many Players go to the
// Stands from the removed teams (#163). A Handicap follows the team count, and an added team starts at the common number (#1050).
const props = defineProps<{ locks?: StepLocks }>()
const draft = defineModel<EventDraft>({ required: true })
const settings = useDraftSettings(draft)
const blocker = defineModel<string | null>('blocker', { default: null })

const { t } = useI18n()

// Every value this step can produce is valid, so it never blocks.
useStepBlocker(blocker)

// bracket and league are not a Format yet, so the cards carry more values than Format (#144).
const options = computed<{ value: Format | 'bracket' | 'league', label: string, desc: string, icon: Component, locked: boolean }[]>(() => ([
  { value: 'ffa', label: t('stepper.format.ffa.name'), desc: t('stepper.format.ffa.desc'), icon: User },
  { value: 'teams', label: t('stepper.format.teams.name'), desc: t('stepper.format.teams.desc'), icon: Users },
  { value: 'bracket', label: t('stepper.format.bracket.name'), desc: t('stepper.format.bracket.desc'), icon: Swords },
  { value: 'league', label: t('stepper.format.league.name'), desc: t('stepper.format.league.desc'), icon: ListOrdered },
// Free-for-all's card stays „Bald verfügbar“ until the setup has its screens (#1055); the rules accept the Format already (#663).
] as const).map(option => ({ ...option, locked: option.value === 'ffa' || !AVAILABLE_FORMATS.some(format => format === option.value) })))

// Only a Format can be chosen; the coming cards are locked, so they never get here.
function chooseFormat(value: Format | 'bracket' | 'league') {
  if (value === 'teams' || value === 'ffa') settings.value = { ...settings.value, format: value }
}

// Each stepper's top is the lower of its own limit and what is left of the 24 Players.
const teamCountMax = computed(() => Math.min(TEAM_COUNT_MAX, Math.floor(TEAM_PLAYERS_MAX / settings.value.teamSize)))
const teamSizeMax = computed(() => Math.min(TEAM_SIZE_MAX, Math.floor(TEAM_PLAYERS_MAX / settings.value.teamCount)))
const teamCountMaxReason = computed(() => (teamCountMax.value < TEAM_COUNT_MAX ? t('stepper.format.playersMax') : t('stepper.format.teamCountMax')))
const teamSizeMaxReason = computed(() => (teamSizeMax.value < TEAM_SIZE_MAX ? t('stepper.format.playersMax') : t('stepper.format.teamSizeMax')))

// The fullest of the teams the draft keeps: a lower team count lowers the floor at once (#197).
const teamSizeMin = computed(() => teamSizeFloor(props.locks?.teamPlayers ?? [], settings.value.teamCount))
const teamSizeMinReason = computed(() => (teamSizeMin.value > TEAM_SIZE_MIN ? t('stepper.format.teamSizeFloor', { n: teamSizeMin.value }) : t('stepper.format.teamSizeMin')))
// A raised team count can raise the floor above the draft's Team size, so the Team size follows it up (#197).
watch(teamSizeMin, (floor) => {
  if (settings.value.teamSize < floor) settings.value = { ...settings.value, teamSize: floor }
})

const players = computed(() => settings.value.teamCount * settings.value.teamSize)

// The Players the saved teams hold from the draft's team count on: a lower count sends them to the Stands when saved (#163).
// `locks.teamPlayers` has one entry per saved team, so the teams past the draft's count are its tail.
const standsCount = computed(() => (props.locks?.teamPlayers ?? []).slice(settings.value.teamCount).reduce((sum, count) => sum + count, 0))
</script>

<template>
  <div class="flex flex-col gap-[18px]">
    <NoticeBanner
      v-if="locks?.reason"
      tone="info"
      :icon="Lock"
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
      v-if="settings.format === 'teams'"
      class="flex flex-col gap-3.5 rounded-2xl border-(length:--cp-bw) border-line bg-surface p-4"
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
        {{ t('stepper.format.toStands', { n: standsCount }, standsCount) }}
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
