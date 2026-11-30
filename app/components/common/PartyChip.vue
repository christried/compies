<script setup lang="ts">
import { isOwn, type PartyFace } from '~/utils/board/party-face'

// A Party's label on a tile or in a list (#1057): the TeamChip of a team, and of a free-for-all Party whose Seat is free (its colour name on its
// colour); a free-for-all Party with a Player is the Player, with their picture, their Display name on one line and „Du“ for the viewer's own.
defineProps<{ face: PartyFace }>()
</script>

<template>
  <span
    v-if="face.kind === 'player'"
    class="flex min-w-0 items-center gap-2.5"
  >
    <PartyMark
      :face="face"
      :picture="32"
    />
    <CutText
      as="b"
      :text="face.name"
      data-party-name
      class="min-w-0 truncate text-[14px]"
    />
    <YouTag v-if="isOwn(face)" />
  </span>
  <TeamChip
    v-else
    :team="face.position"
    :name="face.name"
  />
</template>
