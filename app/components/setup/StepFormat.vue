<script setup lang="ts">
import { ListOrdered, Swords } from '@lucide/vue'
import type { Component } from 'vue'
import { colourName } from '~/utils/board/board'
import { teamVar } from '~/utils/common/team-style'
import { partyCountMin, settingsOf, vetoAllowanceOf, withFormat, withLeaguePoints, withPairingPlan, withPartyCount, withThirdPlace, type EventDraft, type StepLocks } from '~/utils/setup/event-draft'
import { THIRD_PLACE_PARTIES_MIN, bracketShape } from '~~/shared/bracket'
import { LEAGUE_POINTS_MAX, leagueDaysOff } from '~~/shared/league'
import { PAIRING_PLANS, type LeaguePoints, type PairingPlanKind } from '~~/shared/pairing-plan'
import { AVAILABLE_FORMATS, TEAM_COUNT_MAX, TEAM_PLAYERS_MAX, TEAM_SIZE_MAX, TEAM_SIZE_MIN, teamSizeFloor, teamsKept, withTeams, type Format } from '~~/shared/settings'
import { PadlockIcon, PawnIcon, PawnsIcon } from '~/utils/common/memphis-icons'

// Format and team layout (#144). With
// Teams: how many teams and how many Players per team, at most 24 Players in all; a plus button at the
// limit says which limit it is. Free-for-all (#1055): the number of Players, 2 to 8, and no Team size (ADR 0021), and below it
// a preview of the Game board's empty Seats. In the settings editor (#147) `locks.reason` locks the Format and the number of Parties
// (the Event is running). The Team size floor is the fullest of the teams the draft keeps (`locks.teamPlayers`, #163, `teamsKept`),
// so a lower team count lowers it too (#197). A lower number of Parties than the saved one shows how many Players go to the
// Stands from the removed teams or Seats (#163); a Format other than the saved one (`locks.format`) says that every Player goes there (#1055).
// A Handicap follows the team count, and an added team starts at the common number (#1050).
// „Turnierbaum“ (#693) is a Pairing plan over either Format, so a second choice says who plays, Teams or Einzelne, and the same layout card follows, from 3
// Parties on. Below it: the match for third place, from 4 Parties on, and how many games that makes. The League (#694) takes the same way; its card holds what a win, a
// level game and a lost one bring, each held to its limits by the other two, and says how many games on how many Matchdays that makes.
const props = defineProps<{ locks?: StepLocks }>()
const draft = defineModel<EventDraft>({ required: true })
const settings = useDraftSettings(draft)
const blocker = defineModel<string | null>('blocker', { default: null })

const { t } = useI18n()

// Every value this step can produce is valid, so it never blocks.
useStepBlocker(blocker)

// The cards of the Formats and of the Pairing plans (#693, #694).
const options = computed<{ value: Format | PairingPlanKind, label: string, desc: string, icon: Component, locked: boolean }[]>(() => ([
  { value: 'ffa', label: t('stepper.format.ffa.name'), desc: t('stepper.format.ffa.desc'), icon: PawnIcon },
  { value: 'teams', label: t('stepper.format.teams.name'), desc: t('stepper.format.teams.desc'), icon: PawnsIcon },
  { value: 'bracket', label: t('stepper.format.bracket.name'), desc: t('stepper.format.bracket.desc'), icon: Swords },
  { value: 'league', label: t('stepper.format.league.name'), desc: t('stepper.format.league.desc'), icon: ListOrdered },
] as const).map(option => ({ ...option, locked: ![...AVAILABLE_FORMATS, ...PAIRING_PLANS].some(value => value === option.value) })))

// The Team size Teams had before the Host chose free-for-all, so switching back within the step gives it back.
const teamsTeamSize = ref(settings.value.format === 'teams' ? settings.value.teamSize : undefined)

// The number of Parties before the plan raised it to the fewest it needs, so going back within the step gives it back.
const raisedFrom = ref<number | null>(null)

// A Format's own card also ends the Pairing plan.
function choose(value: Format | PairingPlanKind) {
  const before = settings.value
  if (value === 'bracket' || value === 'league') {
    const planned = withPairingPlan(draft.value, value)
    if (planned.settings.teamCount !== before.teamCount) raisedFrom.value = before.teamCount
    draft.value = planned
    return
  }
  const free = withPairingPlan(draft.value, null)
  const lowered = before.pairingPlan && raisedFrom.value !== null && before.teamCount === countMin.value ? withPartyCount(free, raisedFrom.value) : free
  raisedFrom.value = null
  chooseFormat(lowered, value)
}
function chooseFormat(from: EventDraft, value: Format) {
  if (settings.value.format === 'teams') teamsTeamSize.value = settings.value.teamSize
  draft.value = withFormat(from, value, teamsTeamSize.value)
}

const plan = computed(() => settings.value.pairingPlan)
/** Who plays under a Pairing plan. */
const whoOptions = computed<{ value: Format, label: string, desc: string, icon: Component }[]>(() => [
  { value: 'ffa', label: t('stepper.format.whoFfa.name'), desc: t('stepper.format.whoFfa.desc'), icon: PawnIcon },
  { value: 'teams', label: t('stepper.format.whoTeams.name'), desc: t('stepper.format.whoTeams.desc'), icon: PawnsIcon },
])
const countMin = computed(() => partyCountMin(settings.value))
const countHelp = computed(() => t(plan.value ? 'stepper.format.planCountHelp' : 'stepper.format.teamCountHelp'))
const countMinReason = computed(() => (plan.value
  ? t(`stepper.format.countMinPlan.${plan.value.kind}.${settings.value.format}`)
  : t(ffa.value ? 'stepper.format.playerCountMin' : 'stepper.format.teamCountMin')))

const thirdPlacePossible = computed(() => settings.value.teamCount >= THIRD_PLACE_PARTIES_MIN)
const thirdPlace = computed(() => plan.value?.kind === 'bracket' && plan.value.thirdPlace && thirdPlacePossible.value)
/** The two lines under the bracket's layout: the games with the stage they start in, and the Byes with the stage those Parties start in. */
const roundsLine = computed(() => {
  const n = settingsOf(draft.value).gameCount
  const [first] = bracketShape(settings.value.teamCount, thirdPlace.value)
  return t('stepper.format.rounds', { n, stage: t(`bracket.stage.${first!.stage}`) }, n)
})
const byesLine = computed(() => {
  const shape = bracketShape(settings.value.teamCount, thirdPlace.value)
  const late = shape.filter(({ stage, sides }) => stage !== shape[0]!.stage && sides.some(side => side.seed !== null))
  const n = late.flatMap(({ sides }) => sides).filter(side => side.seed !== null).length
  return n === 0 ? null : t('stepper.format.byes', { n, stage: t(`bracket.stage.${late[0]!.stage}`) }, n)
})

/** More games than this are „viel für einen Abend“: a League of 6 Parties and more. */
const EVENING_GAMES = 10
const leaguePoints = computed(() => (plan.value?.kind === 'league' ? plan.value.points : null))
/** The League's three numbers, each with the room the other two leave it, so no step makes points the server refuses (`leaguePointsValid`). */
const pointRows = computed<{ key: keyof LeaguePoints, value: number, min: number, max: number }[]>(() => {
  if (!leaguePoints.value) return []
  const { win, level, lost } = leaguePoints.value
  return [
    { key: 'win', value: win, min: level + 1, max: LEAGUE_POINTS_MAX },
    { key: 'level', value: level, min: lost, max: win - 1 },
    { key: 'lost', value: lost, min: 0, max: level },
  ]
})
function setPoints(key: keyof LeaguePoints, value: number) {
  if (leaguePoints.value) draft.value = withLeaguePoints(draft.value, { ...leaguePoints.value, [key]: value })
}
const leagueLines = computed(() => {
  const n = settingsOf(draft.value).gameCount
  const days = leagueDaysOff(settings.value.teamCount)
  const games = t('stepper.summary.games', { n }, n)
  return {
    rounds: t('league.rounds', { games, days: days.length }),
    off: days.includes(null) ? null : t('league.oneOff'),
    // Once the Event runs there is nothing left to choose.
    many: n > EVENING_GAMES && !props.locks?.reason ? t('stepper.format.leagueMany', { games }) : null,
  }
})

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
      :model-value="plan?.kind ?? settings.format"
      :options="options"
      :label="t('stepper.format.label')"
      :locked-reason="locks?.reason"
      @update:model-value="choose"
    />
    <div
      v-if="plan"
      class="flex flex-col gap-2.5"
    >
      <b aria-hidden="true">{{ t('stepper.format.who') }}</b>
      <RadioCardGroup
        :model-value="settings.format"
        :options="whoOptions"
        :label="t('stepper.format.who')"
        :locked-reason="locks?.reason"
        @update:model-value="chooseFormat(draft, $event)"
      />
    </div>

    <div
      v-if="ffa"
      class="flex flex-col gap-3.5 rounded-card border-(length:--cp-bw) border-edge bg-surface p-4"
    >
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex min-w-[150px] flex-1 flex-col leading-tight">
          <b>{{ t('stepper.format.playerCount') }}</b>
          <span class="text-caption text-ink-2">{{ countHelp }}</span>
        </div>
        <NumberStepper
          :model-value="settings.teamCount"
          :min="countMin"
          :max="TEAM_COUNT_MAX"
          :label="t('stepper.format.playerCount')"
          :min-reason="countMinReason"
          :locked-reason="locks?.reason"
          :max-reason="t('stepper.format.playerCountMax')"
          @update:model-value="draft = withPartyCount(draft, $event)"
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
          class="text-small font-extrabold text-ink-2"
        >{{ t('stepper.format.previewFfa') }}</span>
        <ul
          :aria-labelledby="previewId"
          class="m-0 grid list-none grid-cols-4 gap-2 p-0 md:grid-cols-[repeat(auto-fill,minmax(96px,1fr))]"
        >
          <li
            v-for="position in settings.teamCount"
            :key="position"
            class="flex min-w-0 flex-col overflow-hidden rounded-sm border-2 border-dashed border-line bg-surface-2"
          >
            <span
              data-testid="seat-band"
              aria-hidden="true"
              class="h-2.5 border-b-2 border-edge"
              :style="{ backgroundColor: teamVar(position), backgroundImage: teamVar(position, 'pattern') }"
            />
            <!-- Wraps on a narrow phone: the colour name goes under the mark instead of being cut. -->
            <span class="flex min-h-[34px] flex-wrap content-center items-center justify-center gap-x-[5px] py-0.5 text-caption font-bold text-ink-2">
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
      class="flex flex-col gap-3.5 rounded-card border-(length:--cp-bw) border-edge bg-surface p-4"
    >
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex min-w-[150px] flex-1 flex-col leading-tight">
          <b>{{ t('stepper.format.teamCount') }}</b>
          <span class="text-caption text-ink-2">{{ countHelp }}</span>
        </div>
        <NumberStepper
          :model-value="settings.teamCount"
          :min="countMin"
          :max="teamCountMax"
          :label="t('stepper.format.teamCount')"
          :min-reason="countMinReason"
          :locked-reason="locks?.reason"
          :max-reason="teamCountMaxReason"
          @update:model-value="draft = withPartyCount(draft, $event)"
        />
      </div>
      <NoticeBanner
        v-if="standsCount > 0"
        tone="warning"
      >
        {{ standsLine }}
      </NoticeBanner>
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex min-w-[150px] flex-1 flex-col leading-tight">
          <b>{{ t('stepper.format.teamSize') }}</b>
          <span class="text-caption text-ink-2">{{ t('stepper.format.teamSizeHelp') }}</span>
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
        class="m-0 border-t-2 border-line-soft pt-3 text-ui font-bold"
      >
        {{ t('stepper.format.total', { teams: settings.teamCount, size: settings.teamSize, players }) }}
      </p>
    </div>

    <div
      v-if="plan?.kind === 'bracket'"
      class="flex flex-col gap-3.5 rounded-card border-(length:--cp-bw) border-edge bg-surface p-4"
    >
      <ToggleSwitch
        :model-value="thirdPlace"
        :label="t('stepper.format.thirdPlace')"
        :help="locks?.reason ?? t(thirdPlacePossible ? 'stepper.format.thirdPlaceHelp' : 'stepper.format.thirdPlaceFew')"
        :disabled="locks?.reason !== undefined || !thirdPlacePossible"
        @update:model-value="draft = withThirdPlace(draft, $event)"
      />
      <p
        aria-live="polite"
        class="m-0 flex flex-col gap-1 border-t-2 border-line-soft pt-3 text-ui font-bold"
      >
        <span>{{ roundsLine }}</span>
        <span
          v-if="byesLine"
          class="text-small font-semibold text-pretty text-ink-2"
        >{{ byesLine }}</span>
      </p>
    </div>
    <div
      v-else-if="plan"
      class="flex flex-col gap-3.5 rounded-card border-(length:--cp-bw) border-edge bg-surface p-4"
    >
      <div class="flex flex-col leading-tight">
        <b>{{ t('stepper.format.leaguePoints.title') }}</b>
        <span class="text-caption text-ink-2">{{ locks?.reason ?? t('stepper.format.leaguePoints.help') }}</span>
      </div>
      <div
        v-for="row in pointRows"
        :key="row.key"
        class="flex flex-wrap items-center justify-between gap-x-0.5 gap-y-1.5"
      >
        <span class="text-ui font-bold">{{ t(`stepper.format.leaguePoints.${row.key}`) }}</span>
        <NumberStepper
          :model-value="row.value"
          :min="row.min"
          :max="row.max"
          :label="t('stepper.format.leaguePoints.for', { outcome: t(`stepper.format.leaguePoints.${row.key}`) })"
          :min-reason="t(`stepper.format.leaguePoints.${row.key}Min`)"
          :max-reason="t(`stepper.format.leaguePoints.${row.key}Max`)"
          :locked-reason="locks?.reason"
          @update:model-value="setPoints(row.key, $event)"
        />
      </div>
      <p
        aria-live="polite"
        class="m-0 flex flex-col gap-1 border-t-2 border-line-soft pt-3 text-ui font-bold"
      >
        <span>{{ leagueLines.rounds }}</span>
        <span
          v-if="leagueLines.off"
          class="text-small font-semibold text-pretty text-ink-2"
        >{{ leagueLines.off }}</span>
      </p>
      <NoticeBanner
        v-if="leagueLines.many"
        tone="warning"
      >
        {{ leagueLines.many }}
      </NoticeBanner>
    </div>
  </div>
</template>
