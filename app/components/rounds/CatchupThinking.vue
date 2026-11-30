<script setup lang="ts">
import { joinNames } from '~/utils/common/list'
import type { BoardTeam, MemberView } from '~~/shared/event'

// A Trailing Party while it thinks (#1063, #1064, 24-aufholjagd § LoserBanPanel „they ban“, § LoserPickPanel „they pick“, frames A3, A4, B3, B4): its
// mark, in Teams its Players' pictures, and „Mats und Ronja überlegen“ / „Pia überlegt“ with three static dots (nothing loops). What the Party has
// marked is never shown here: a mark stays on the device (decision 5). The ban and the pick panel both draw it inside their own card.
const props = defineProps<{
  team: number
  members: readonly MemberView[]
  teams: readonly BoardTeam[]
}>()

const { t } = useI18n()
const { ffa, faceOf } = useParties(() => props.teams)

// In Teams the team's Members, in free-for-all the Party is its Player and its mark carries the picture already.
const players = computed(() => (ffa.value ? [] : props.members.filter(member => member.zone === 'team' && member.team === props.team)))
const line = computed(() => (players.value.length === 0
  ? t('catchup.thinking', { names: faceOf(props.team).name }, 1)
  : t('catchup.thinking', { names: joinNames(players.value.map(player => player.name)) }, players.value.length)))
</script>

<template>
  <PartyMark
    :face="faceOf(team)"
    :size="36"
    :picture="36"
  />
  <div
    v-if="players.length > 0"
    aria-hidden="true"
    class="flex"
  >
    <UserAvatar
      v-for="player in players"
      :key="player.id"
      class="-mr-1.5"
      :name="player.name"
      :image="player.image"
      :team="team"
      :size="36"
    />
  </div>
  <span class="flex min-w-[140px] flex-1 items-center gap-2 pl-2 text-[14px] font-extrabold">
    {{ line }}
    <span
      aria-hidden="true"
      class="inline-flex gap-1"
    >
      <span class="size-[7px] rounded-pill bg-ink" />
      <span class="size-[7px] rounded-pill bg-ink opacity-60" />
      <span class="size-[7px] rounded-pill bg-ink opacity-30" />
    </span>
  </span>
</template>
