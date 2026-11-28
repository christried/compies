<script setup lang="ts">
import type { FlyingEmoteEntry } from '~/composables/emote/useFlyingEmotes'
import { emoteCorner, emoteCornerMs } from '~/utils/common/motion'
import { flightLook } from '~/utils/emote/emote-flight'

// Where an Emote shows under Reduced motion (#1027; 21-spieleabend § EmoteCorner, Decision 4): the bottom left of the stage, above the bars fixed at the bottom, a column with
// the newest at the bottom. Each Emote appears with its sender's picture, holds and fades (`emoteCorner`), with no flight. How many there are is its owner's (three at most). It
// says `done` with an Emote's key when that one has faded, or 50 ms after its length where the animation never reports its end.
const props = defineProps<{
  /** The calm Emotes, oldest first. */
  emotes: FlyingEmoteEntry[]
  /** How far above the window's bottom the corner sits, in px (`cornerBottom`). */
  bottom: number
}>()
const emit = defineEmits<{ done: [key: number] }>()

/** From md up or below, as the newest Emote was drawn. */
const wide = computed(() => props.emotes.at(-1)?.wide ?? true)
const place = computed(() => ({ left: `${flightLook(wide.value).side}px`, bottom: `${props.bottom}px` }))

/** The Emotes whose fade has started, with the timer that ends each: an Emote fades once, however often the list renders. */
const timers = new Map<number, ReturnType<typeof setTimeout>>()

function enter(key: number, element: unknown) {
  if (!(element instanceof Element) || timers.has(key)) return
  const end = () => {
    clearTimeout(timers.get(key))
    emit('done', key)
  }
  timers.set(key, setTimeout(end, emoteCornerMs() + 50))
  void emoteCorner(element)?.finished?.then(end, end)
}

onBeforeUnmount(() => timers.forEach(timer => clearTimeout(timer)))
</script>

<template>
  <span
    data-emote-corner
    class="absolute flex flex-col gap-2.5"
    :style="place"
  >
    <span
      v-for="entry in emotes"
      :key="entry.key"
      :ref="element => enter(entry.key, element)"
      :data-emote="entry.emote"
      :data-emote-for="entry.user.id"
      class="block opacity-0"
    >
      <EmotePicture
        :emote="entry.emote"
        :user="entry.user"
        :size="flightLook(entry.wide).corner"
        :picture="flightLook(entry.wide).picture"
      />
    </span>
  </span>
</template>
