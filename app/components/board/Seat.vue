<script setup lang="ts">
import { ArrowDown, Lock, Plus } from '@lucide/vue'
import { teamVar } from '~/utils/common/team-style'

// One Seat of a free-for-all Party on the Game board (#1056, GLOSSARY: Seat, hand-off 23 § A): the pattern band of its position's Team colour,
// the Player who sits on it (the board's BoardPerson in the default slot) or a free place, and the colour's mark and name, so the colour is
// never the only cue. A free Seat reads „Frei“, „Zu“ while the viewer cannot sit down (with the reason), and „Hier rein“ while a person is held
// over it. It is a drop target of the board's drag by `data-drop-zone`, as a TeamZone is; a taken Seat takes no drop (`team_full`).
const props = defineProps<{
  /** The Seat's position, which is its Team colour index. */
  position: number
  /** The shown name of its Player; null while the Seat is free. */
  player: string | null
  /** The viewer cannot sit down on it, and why. */
  lockReason: string | null
  /** What a locked free Seat says to assistive technology: „Zu“ in the poll, „Gesperrt“ once the first Session started. */
  lockLabel: 'closed' | 'locked'
  dropTarget: boolean
  /** The viewer's own Seat. */
  mine: boolean
}>()

const { t } = useI18n()
const colour = computed(() => t(`team.colors.${props.position}`))
const label = computed(() => (props.player === null ? t('board.seatFree', { color: colour.value }) : t('board.seatTaken', { color: colour.value, name: props.player })))
const state = computed(() => (props.player !== null ? (props.mine ? 'mine' : 'taken') : props.dropTarget ? 'target' : props.lockReason ? 'closed' : 'free'))
const LOOK = {
  free: 'border-(length:--cp-bw) border-dashed border-line bg-surface-2',
  taken: 'border-(length:--cp-bw) border-line bg-surface shadow-sm',
  mine: 'border-[3px] border-focus bg-surface shadow-sm',
  closed: 'border-(length:--cp-bw) border-dashed border-ink-3 bg-paper-2',
  target: 'border-[3px] border-line bg-primary text-on-primary shadow-sm',
} as const
</script>

<template>
  <div
    class="relative flex min-w-0 flex-col rounded-[14px] text-ink transition-[box-shadow,border-color,background-color] dur-fast"
    :class="LOOK[state]"
    role="group"
    :aria-label="label"
    :data-seat="position"
    :data-drop-zone="`team-${position}`"
  >
    <span
      aria-hidden="true"
      class="h-3.5 flex-none rounded-t-[11px] border-b-2 border-line"
      :style="{ backgroundColor: teamVar(position), backgroundImage: teamVar(position, 'pattern'), backgroundSize: '16px 16px' }"
    />
    <div class="flex flex-col items-center gap-1.5 px-2 py-3">
      <slot v-if="player !== null" />
      <div
        v-else-if="state === 'closed'"
        role="img"
        :aria-label="t(lockLabel === 'locked' ? 'board.lockedAria' : 'board.closedAria', { reason: lockReason })"
        class="flex w-full flex-col items-center gap-1.5 text-ink-2"
      >
        <AppTooltip>{{ lockReason }}</AppTooltip>
        <span class="grid size-12 place-items-center rounded-pill border-2 border-dashed border-ink-3 md:size-14">
          <AppIcon
            :icon="Lock"
            :size="20"
          />
        </span>
        <span class="flex h-9 items-center text-[14px] leading-[18px] font-extrabold">{{ t('board.closed') }}</span>
      </div>
      <div
        v-else
        class="flex w-full flex-col items-center gap-1.5"
        :class="state === 'target' ? 'text-on-primary' : 'text-ink-2'"
      >
        <span
          class="grid size-12 place-items-center rounded-pill md:size-14"
          :class="state === 'target' ? 'border-[2.5px] border-on-primary' : 'border-2 border-dashed border-ink-2'"
        >
          <AppIcon
            :icon="state === 'target' ? ArrowDown : Plus"
            :size="20"
          />
        </span>
        <span class="flex h-9 items-center text-[14px] leading-[18px] font-extrabold">{{ t(state === 'target' ? 'board.dropHere' : 'board.free') }}</span>
      </div>
      <span
        class="inline-flex items-center gap-1.5 text-[12px] font-bold"
        :class="state === 'target' ? 'text-on-primary' : 'text-ink-2'"
      >
        <TeamMark
          :team="position"
          :size="16"
        />
        {{ colour }}
      </span>
    </div>
  </div>
</template>
