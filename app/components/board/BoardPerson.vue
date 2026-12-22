<script setup lang="ts">
import { CrownIcon } from '~/utils/common/memphis-icons'

// One Member on the Game board: avatar and name, a button that opens the MoveToMenu (Enter or click) and that
// the GameBoard makes draggable through its pointer handlers (#160, 02-components § GameBoard). Everyone's person is
// a button, because the menu explains to a Player why they cannot move somebody else. `lifted` is the person in the hand.
// The avatar is 44 px on a desktop and 36 px on a phone (11-event-seite § GameBoard); in a team it carries the team's ring and mark.
// The Team word shows only in the Team name, not under the avatar (#209). Its button cancels the browser's own drag (#207);
// UserAvatar's picture takes no pointer events.
const props = defineProps<{
  userId: string
  name: string
  image: string | null
  /** A Deleted User (#915): the name is already „Gelöschtes Konto“, the avatar the neutral picture. */
  deleted: boolean
  isHost: boolean
  /** The viewer's own person: shown as „Du“. */
  you: boolean
  /** The team they stand in, for the ring; null on the Stands. */
  team: number | null
  /** Where they stand, for the accessible name („Kitty, Team Rot“). */
  where: string
  lifted: boolean
  /** Online in the Event's room (#162); undefined while presence is not known. */
  online?: boolean
  /** The MoveToMenu of this person is open. */
  menuOpen: boolean
  /** Can be picked up by the viewer. */
  draggable: boolean
  /** Sits on a free-for-all Seat (#1056, hand-off 23 § A): the Seat's width, a 48 px picture on a phone and 56 px from md, and the name on up to two lines. */
  seat?: boolean
  /** Somebody is held over the Seat they sit on (#1120): the name takes the text colour of the Seat's `primary` fill. */
  onTarget?: boolean
}>()

const { t } = useI18n()
const shown = computed(() => (props.you ? t('common.you') : props.name))
// The accessible name: „Kitty, Team Rot“, and „Kitty, Team Rot, online“ once presence is known (DS People).
const label = computed(() => t(props.online === undefined ? 'board.personAria' : props.online ? 'board.personAriaOnline' : 'board.personAriaOffline', { name: props.name, where: props.where }))
</script>

<template>
  <button
    type="button"
    class="relative flex touch-manipulation flex-col items-center rounded-md select-none [-webkit-touch-callout:none]"
    :class="[onTarget ? 'text-on-primary' : 'text-ink', seat ? 'w-full gap-1.5' : 'w-12 gap-1 pt-1 md:w-[60px]', draggable ? 'cursor-grab' : 'cursor-pointer', lifted ? 'layer-sticky cursor-grabbing' : '']"
    :data-user-id="userId"
    :data-tour-anchor="you ? 'me' : undefined"
    :aria-label="label"
    aria-haspopup="menu"
    :aria-expanded="menuOpen"
    @dragstart.prevent
  >
    <AppTooltip>{{ t('board.dragHint') }}</AppTooltip>
    <UserAvatar
      :class="seat ? 'max-md:!size-12' : 'max-md:!size-9 md:!size-11'"
      :name="name"
      :image="image"
      :deleted="deleted"
      :size="seat ? 56 : 48"
      :team="team"
      :lifted="lifted"
      :online="online"
    />
    <span
      class="relative flex max-w-full items-center gap-0.5"
      :class="seat ? 'h-9 text-ui leading-4.5 font-extrabold' : ['text-caption leading-tight', you ? 'font-extrabold' : 'font-semibold']"
    >
      <!-- The plate behind a lifted name (#609): the avatar's lift shadow falls on the name row below it, and a positioned row paints over that shadow. Absolute, so the row keeps its size. -->
      <span
        v-if="lifted"
        data-testid="name-plate"
        aria-hidden="true"
        class="absolute inset-x-[-4px] inset-y-0 rounded-xs bg-surface"
      />
      <AppIcon
        v-if="isHost"
        class="relative"
        :icon="CrownIcon"
        :size="11"
      />
      <span
        class="relative"
        :class="seat ? 'line-clamp-2 text-center [overflow-wrap:anywhere]' : 'truncate'"
      >{{ shown }}</span>
    </span>
  </button>
</template>
