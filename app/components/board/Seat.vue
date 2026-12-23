<script setup lang="ts">
import { ArrowDown, ArrowLeftRight, Plus } from '@lucide/vue'
import { colourName, seatStateLabel } from '~/utils/board/board'
import { teamVar } from '~/utils/common/team-style'
import { PadlockIcon } from '~/utils/common/memphis-icons'

// One Seat of a free-for-all Party on the Game board (#1056, GLOSSARY: Seat, hand-off 23 § A): the pattern band of its position's Team colour,
// the Player who sits on it (the board's BoardPerson in the default slot) or a free place, and the colour's mark and name, so the colour is
// never the only cue. A free Seat reads „Frei“, „Zu“ while the viewer cannot sit down (with the reason), and „Hier rein“ while a person is held
// over it. It is a drop target of the board's drag by `data-drop-zone`, as a TeamZone is. A taken Seat takes the Host's drop alone (#1120): its Player
// stays in sight on the target's fill, and the colour's line says what the drop does, „Tauschen“ or „Auswechseln“,
// and once the Event has started what becomes of the points; on a free Seat it then says that they are taken over.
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
  /** The person held over it comes from the Stands, so its Player goes there; else the two change Seats. */
  replaces?: boolean
  /** The first Session has started, so the drop also says what becomes of the points. */
  started?: boolean
  /** A Tournament bracket (#693) counts games won, so it says that instead. */
  countsWins?: boolean
  /** The viewer's own Seat. */
  mine: boolean
  /** Its Player is being dragged off it (hand-off 23 § A, „Herkunft“): dashed `ink-3` on `paper-2` until the drop. */
  origin?: boolean
}>()

const { t } = useI18n()
const colour = computed(() => colourName(props.position, t))
const label = computed(() => seatStateLabel(props.position, props.player, t))
const state = computed(() => (props.dropTarget ? 'target' : props.player !== null ? (props.origin ? 'origin' : props.mine ? 'mine' : 'taken') : props.lockReason ? 'closed' : 'free'))
const LOOK = {
  free: 'border-(length:--cp-bw) border-dashed border-line bg-surface-2',
  taken: 'border-(length:--cp-bw) border-line bg-surface shadow-sm',
  mine: 'border-[3px] border-focus bg-surface shadow-sm',
  closed: 'border-(length:--cp-bw) border-dashed border-ink-3 bg-paper-2',
  origin: 'border-(length:--cp-bw) border-dashed border-ink-3 bg-paper-2',
  target: 'border-[3px] border-line bg-primary text-on-primary shadow-sm',
} as const
</script>

<template>
  <div
    class="relative flex min-w-0 scroll-mt-20 scroll-mb-24 flex-col rounded-lg md:scroll-mt-[88px] text-ink transition-[box-shadow,border-color,background-color] dur-fast"
    :class="LOOK[state]"
    role="group"
    :aria-label="label"
    :data-seat="position"
    :data-drop-zone="`team-${position}`"
  >
    <span
      aria-hidden="true"
      class="h-3.5 flex-none on-fill rounded-t-lg-in border-b-2 border-line"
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
            :icon="PadlockIcon"
            :size="20"
          />
        </span>
        <span class="flex h-9 items-center text-ui leading-4.5 font-extrabold">{{ t('board.closed') }}</span>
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
        <span class="flex h-9 items-center text-ui leading-4.5 font-extrabold">{{ t(state === 'target' ? 'board.dropHere' : 'board.free') }}</span>
      </div>
      <span
        v-if="state === 'target' && player !== null"
        class="flex flex-col items-center text-center text-caption font-extrabold text-on-primary"
      >
        <span class="inline-flex items-center gap-1">
          <AppIcon
            :icon="replaces ? ArrowDown : ArrowLeftRight"
            :size="16"
          />
          {{ t(replaces ? 'board.dropReplace' : 'board.dropSwap') }}
        </span>
        <!-- A phone's Seat has no room for the longer line of a swap; the MoveToMenu and the announcement say it there too. -->
        <span
          v-if="started"
          :class="replaces ? '-mx-2 -mb-2 font-bold tracking-tight' : 'max-md:hidden'"
        >{{ t(countsWins ? (replaces ? 'board.dropReplaceBracket' : 'board.dropSwapBracket') : replaces ? 'board.dropReplacePoints' : 'board.dropSwapPoints') }}</span>
      </span>
      <!-- A free Seat whose Party has already played: whoever sits down takes over what it has (ADR 0021). -->
      <span
        v-else-if="state === 'target' && started"
        class="-mx-2 -mb-2 text-center text-caption font-bold tracking-tight text-on-primary"
      >{{ t(countsWins ? 'board.dropReplaceBracket' : 'board.dropReplacePoints') }}</span>
      <span
        v-else
        class="inline-flex items-center gap-1.5 text-caption font-bold"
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
