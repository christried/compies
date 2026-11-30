<script setup lang="ts">
import { MD_QUERY, useMediaQuery } from '~/composables/common/useMediaQuery'

// The actions of a catch-up turn (24-aufholjagd § LoserBanPanel and § LoserPickPanel „Desktop / phone“, frames A1, B1): the hold of the Party that bans
// or picks, and „Kein Ban“. From md they are a row at the end of the AufholjagdBlock; on a phone they move out of the block into a bar fixed above the
// tab bar, as the Veto bar is (VetoBar): out of the page's TransitionGroup (a teleport to the body, so a block's move or transform never takes the bar
// along), above the Host's crown while a dock is on the page, and on `layer-sticky`. It rises in with `animate-bar-in` (instant under reduced motion)
// and leaves with the turn. The teleport keeps the panel's state: a game marked in the block is the one the bar's hold bans or picks. The stage keeps
// room for it under its last block (`stageRoomClass`, `catchupBarDue`). Until the width is known (the server render) the row stays in the block.
defineProps<{
  /** The bar's name on a phone, where it stands outside the block's region: „{kicker}: {title}“. */
  label: string
}>()

defineSlots<{ default?: (props: { narrow: boolean }) => unknown }>()

const wide = useMediaQuery(MD_QUERY)
const narrow = computed(() => wide.value === false)
const { docked } = useHostDock()
</script>

<template>
  <Teleport
    to="body"
    :disabled="!narrow"
  >
    <div
      v-if="narrow"
      role="group"
      :aria-label="label"
      data-catchup-bar
      data-emote-floor
      class="fixed right-2.5 left-2.5 layer-sticky flex animate-bar-in items-start gap-2.5 rounded-[20px] border-(length:--cp-bw) border-line bg-surface p-2.5 shadow-card"
      :class="docked ? 'bottom-[162px]' : 'bottom-[90px]'"
    >
      <slot :narrow="true" />
    </div>
    <div
      v-else
      class="flex flex-wrap items-start gap-3 pt-0.5"
    >
      <slot :narrow="false" />
    </div>
  </Teleport>
</template>
