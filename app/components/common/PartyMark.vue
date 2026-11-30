<script setup lang="ts">
import type { PartyFace } from '~/utils/board/party-face'

// A Party's picture beside its name (#1057, 23-alle-gegen-alle § The Party in this Format): the TeamMark for a team and for a free-for-all Party
// whose Seat is free, and for a free-for-all Party with a Player their Profile picture with the ring in the Team colour and the symbol on its rim,
// so the colour is never alone. Decorative, as both of its parts are: the name beside it carries the meaning.
withDefaults(defineProps<{
  face: PartyFace
  /** The TeamMark's size. */
  size?: number
  /** The Profile picture's size: a row's or a tile's (24 to 40), a free-for-all Winner card's (56 to 120, `PlayerCardSizes`). */
  picture?: 24 | 28 | 32 | 36 | 40 | 56 | 64 | 72 | 80 | 96 | 120
}>(), { size: 24, picture: 32 })
</script>

<template>
  <UserAvatar
    v-if="face.kind === 'player'"
    :name="face.name"
    :image="face.image"
    :deleted="face.deleted"
    :team="face.position"
    :size="picture"
    data-party-picture
  />
  <TeamMark
    v-else
    :team="face.position"
    :size="size"
  />
</template>
