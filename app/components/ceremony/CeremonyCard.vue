<script setup lang="ts">
import type { CeremonyWinner } from '~/utils/ceremony/ceremony'
import type { CeremonySizes } from '~/utils/ceremony/ceremony-sizes'

// A Winner's card on any of the three stages (#1058): in free-for-all the Player's card (`CeremonyPlayerCard`, `sizes.player`), in Teams the Party's
// card (`CeremonyWinnerCard`), whose default slot (the grid's stack of people) is passed through. The one place that picks between them, so
// AwardCeremony.vue draws each stage's card once.
defineProps<{
  winner: CeremonyWinner
  /** The stage's sizes (`ceremonySizes`): `stage.kind` is the stage, `player` the free-for-all card's numbers, null in Teams. */
  sizes: CeremonySizes
}>()
</script>

<template>
  <CeremonyPlayerCard
    v-if="sizes.player"
    :winner="winner"
    :stage="sizes.stage.kind"
    :card="sizes.player"
  />
  <CeremonyWinnerCard
    v-else
    :winner="winner"
    :stage="sizes.stage"
  >
    <slot />
  </CeremonyWinnerCard>
</template>
