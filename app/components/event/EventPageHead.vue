<script setup lang="ts">
import { ArrowDown } from '@lucide/vue'
import { formatSessionWhen, formatSlotTime } from '~/utils/common/berlin-time'
import type { EventPageState } from '~/utils/event/event-page'
import { jumpTo, pollHeadingId } from '~/utils/event/jump'
import type { BoardTeam } from '~~/shared/event'
import { CalendarIcon } from '~/utils/common/memphis-icons'

// The Head of the Event page (#166, 11-event-seite § EventPageHead): the one `<h1>` says what is on now, and the kicker
// above it only says what the heading does not (which Session of how many, a start time), so a single-Session poll, teams and finished Event have none (#798). While another Session still polls, a link jumps to that poll. The copy follows the
// page state (eventPageState), a union by `kind`: each kind reads what it guarantees, with no assertion (review 1.4 N10). The
// Event's name is in the header, not here. A finished Event (#277) names its winner: `winners` are the team positions on rank 1 and `teams` the
// Event's Teams for their Team names; the other states need neither. `data-tour="head"` (#460) is the Tour's first pointing step: `w-fit` shrinks
// its hole to the heading (and the kicker, where there is one). Its width leaves the free ground on the right to the shapes behind the stage (#1138,
// the first ones of `STAGE_SHAPES`): no heading runs over one.
const props = withDefaults(defineProps<{
  state: EventPageState
  isHost: boolean
  winners?: number[]
  teams?: BoardTeam[]
  /** A free-for-all Event (#1056): Team choice is the Slotwahl. */
  ffa?: boolean
}>(), { winners: () => [], teams: () => [], ffa: false })

const { t } = useI18n()
// The Winner's name is the Party face's (#1058): a Team name in Teams, the Player's Display name in free-for-all.
const { nameOf } = useParties(() => props.teams)

const copy = computed<{ kicker: string | null, title: string }>(() => {
  const state = props.state
  const { total, next, lastEnded, pollNumber } = state
  const single = total === 1
  switch (state.kind) {
    case 'poll':
      return {
        kicker: single ? null : t('event.head.poll.kicker', { n: pollNumber, total }),
        title: t('event.head.poll.title'),
      }
    case 'teams': {
      const date = formatSessionWhen(new Date(state.next.startsAt))
      return {
        kicker: single ? null : t(props.ffa ? 'event.head.teams.kickerFfa' : 'event.head.teams.kicker', { n: state.next.number, date }),
        title: t(props.ffa ? 'event.head.teams.titleFfa' : 'event.head.teams.title'),
      }
    }
    case 'running': {
      const { running } = state
      const time = formatSlotTime(new Date(running.startedAt))
      return {
        kicker: single ? t('event.head.running.kickerSingle', { time }) : t('event.head.running.kicker', { n: running.number, total, time }),
        title: single ? t('event.head.running.titleSingle') : t('event.head.running.title', { n: running.number }),
      }
    }
    case 'between': {
      const ended = lastEnded?.number ?? null
      return {
        kicker: next
          ? t('event.head.between.kicker', { n: ended, m: next.number, date: formatSessionWhen(new Date(next.startsAt)) })
          : t('event.head.between.kickerPoll', { n: ended, m: pollNumber }),
        title: t('event.head.between.title'),
      }
    }
    case 'done':
      return {
        kicker: single ? t('event.head.done.kickerSingle') : t('event.head.done.kicker', { n: lastEnded?.number ?? total, total }),
        title: t('event.head.done.title'),
      }
    case 'finished': {
      // One winner is named, several are a Tie (#278) and the heading does not list them (the feed does); none (a fixture) only says the Event is over.
      const [winner, ...others] = props.winners
      const title = winner === undefined
        ? t('event.head.finished.titleDone')
        : others.length > 0
          ? t('event.head.finished.titleTie')
          : t('event.head.finished.title', { team: nameOf(winner) })
      return { kicker: null, title }
    }
    default:
      return {
        kicker: t('event.head.setup.kicker'),
        title: props.isHost ? t('event.head.setup.titleHost') : t('event.head.setup.title'),
      }
  }
})

/** The link to the poll of a Session that still waits for a Date, while the page is about something else (the poll state has the poll on top itself). */
const jump = computed(() => {
  const { kind, pollNumber } = props.state
  if (pollNumber === null || kind === 'poll' || kind === 'setup' || kind === 'finished') return null
  return { label: t('event.head.jumpPoll', { n: pollNumber }), id: pollHeadingId(pollNumber) }
})
</script>

<template>
  <div
    data-tour="head"
    class="flex w-fit max-w-[calc(100%-46px)] flex-col gap-0.5 md:max-w-[calc(100%-116px)] lg:max-w-[calc(100%-252px)]"
  >
    <span
      v-if="copy.kicker"
      class="text-[13px] font-bold text-pretty text-ink-2"
    >{{ copy.kicker }}</span>
    <!-- `tabindex="-1"`: where focus goes when the sheet that a save emptied has nothing else to return to (EventRounds, #274). -->
    <h1
      tabindex="-1"
      class="m-0 font-display text-[34px] leading-none font-normal md:text-[44px]"
      :class="state.kind === 'finished' && 'break-words text-balance'"
    >
      {{ copy.title }}
    </h1>
    <a
      v-if="jump"
      :href="`#${jump.id}`"
      class="inline-flex min-h-11 items-center gap-1.5 self-start text-[14px] font-extrabold text-ink underline decoration-2 decoration-line-soft underline-offset-4 hover:decoration-line"
      @click.prevent="jumpTo(jump.id)"
    >
      <AppIcon
        :icon="CalendarIcon"
        :size="16"
      />
      {{ jump.label }}
      <AppIcon
        :icon="ArrowDown"
        :size="16"
      />
    </a>
  </div>
</template>
