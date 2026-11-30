<script setup lang="ts">
import { thinkingOf } from '~/utils/rounds/catchup-copy'
import type { BoardTeam, MemberView } from '~~/shared/event'

// A Trailing Party while it thinks (#1063, #1064, 24-aufholjagd § LoserBanPanel „they ban“, § LoserPickPanel „they pick“, frames A3, A4, B3, B4): its
// mark, in Teams its Players' pictures, and „Mats und Ronja überlegen“ / „Pia überlegt“ with three static dots (nothing loops). What the Party has
// marked is never shown here: a mark stays on the device (decision 5). The ban and the pick panel both draw it inside their own card. A Player is
// shown as `shownPerson` shows them (thinkingOf): a Deleted User keeps the Seat and reads „Gelöschtes Konto“.
const props = defineProps<{
  team: number
  members: readonly MemberView[]
  teams: readonly BoardTeam[]
}>()

const { t } = useI18n()
const { ffa, faceOf } = useParties(() => props.teams)

const thinking = computed(() => thinkingOf(props.team, props.members, { ffa: ffa.value, partyName: faceOf(props.team).name }, t))
const players = computed(() => thinking.value.players)
const line = computed(() => thinking.value.line)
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
