<script setup lang="ts">
import { Gamepad2 } from '@lucide/vue'

// A game's face on a card of the pick panel (#1064, 24-aufholjagd § LoserPickPanel „we pick“): its cover, 74 px high from md and 64 on a phone (the
// placeholder without one), and its name. The card around it (LoserPickPanel) is the radio, or the stamped card of a game that left the pool.
defineProps<{ card: { name: string, cover: string | null } }>()
</script>

<template>
  <img
    v-if="card.cover"
    :src="card.cover"
    alt=""
    class="h-16 w-full border-b-2 border-line object-cover md:h-[74px]"
  >
  <span
    v-else
    aria-hidden="true"
    class="grid h-16 w-full place-items-center border-b-2 border-line bg-paper text-ink-2 md:h-[74px]"
  >
    <AppIcon
      :icon="Gamepad2"
      :size="26"
    />
  </span>
  <span class="block px-2.5 py-2 text-[14px] leading-[1.2] font-extrabold hyphens-auto [overflow-wrap:break-word]">{{ card.name }}</span>
</template>
