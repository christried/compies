<script setup lang="ts">
import type { EmoteGround, FlyingEmoteEntry } from '~/composables/emote/useFlyingEmotes'
import { passedAbove, stopUnder } from '~/utils/emote/emote-flight'

// The layer the Emotes fly in (#1027; 21-spieleabend § EmoteSky): one per Event page, in AppShell's `layers` slot, over the header, the stage, the side panel and every fixed
// layer up to the modals (`layer-emote`), the Clip included. It takes no pointer events, so a flood of Emotes never blocks a tap, and it is decoration: `aria-hidden`, no live
// region. `flights` and `ground` are `useFlyingEmotes`'s: a flight whose lane crosses the Clip's YouTube player gets its stop under it (`stopUnder`), and the calm Emotes of
// Reduced motion show in the Emote corner instead of flying.
const props = defineProps<{
  flights: FlyingEmoteEntry[]
  ground: EmoteGround
}>()
defineEmits<{ done: [key: number] }>()

const flying = computed(() => props.flights.filter(flight => !flight.calm))
const calm = computed(() => props.flights.filter(flight => flight.calm))
</script>

<template>
  <div
    aria-hidden="true"
    class="pointer-events-none fixed inset-0 layer-emote overflow-hidden contain-strict"
  >
    <FlyingEmote
      v-for="flight in flying"
      :key="flight.key"
      :emote="flight.emote"
      :user="flight.user"
      :x="flight.x"
      :wide="flight.wide"
      :start-right="flight.startRight"
      :stop-at="stopUnder(flight.x, flight.wide, ground.player)"
      :passed-at="passedAbove(flight.wide, ground.player)"
      @done="$emit('done', flight.key)"
    />
    <EmoteCorner
      v-if="calm.length > 0"
      :emotes="calm"
      :bottom="ground.cornerBottom"
      @done="$emit('done', $event)"
    />
  </div>
</template>
