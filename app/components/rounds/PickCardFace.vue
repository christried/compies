<script setup lang="ts">
import { GamepadIcon, PawnsIcon } from '~/utils/common/memphis-icons'

// A game's face on a card of the pick panel (#1064, 24-aufholjagd § LoserPickPanel „we pick“): its cover, 74 px high from md and 64 on a phone (the
// placeholder without one), its name and its players as a game card counts them (none without a count). The card around it (LoserPickPanel) is the radio, or the stamped card of a game that left the pool.
defineProps<{ card: { name: string, cover: string | null, players: string | null } }>()
</script>

<template>
  <img
    v-if="card.cover"
    :src="card.cover"
    alt=""
    class="h-16 w-full border-b-2 border-edge object-cover md:h-[74px]"
  >
  <span
    v-else
    aria-hidden="true"
    class="grid h-16 w-full place-items-center border-b-2 border-edge bg-paper text-ink-2 md:h-[74px]"
  >
    <AppIcon
      :icon="GamepadIcon"
      :size="26"
    />
  </span>
  <span class="flex flex-col gap-0.5 px-2.5 py-2">
    <span class="block text-[14px] leading-[1.2] font-extrabold hyphens-auto [overflow-wrap:break-word]">{{ card.name }}</span>
    <span
      v-if="card.players"
      data-players
      class="inline-flex items-center gap-1 text-[12px] font-semibold text-ink-2"
    ><AppIcon
      :icon="PawnsIcon"
      :size="13"
    />{{ card.players }}</span>
  </span>
</template>
