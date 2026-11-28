<script setup lang="ts">
import type { EmoteSender } from '~/composables/emote/useFlyingEmotes'
import { emoteCut, emoteFlight, motionMs } from '~/utils/common/motion'
import { cutDelay, flightLook, flightPath } from '~/utils/emote/emote-flight'
import type { EmoteId } from '~~/shared/emote'

// One Emote flying up the Event page with its sender's Profile picture (#1027; 21-spieleabend § FlyingEmote, § 04-motion addition › Emote flight). It is placed on its lane's
// `x` and flies from under the window to above it, or to `stopAt` under the Clip's YouTube player, which a flight never enters (#509). The path is fixed when it takes off:
// the window's height and the stop of that moment. A stop that comes later (a Clip opens in its way) cuts the flight where it would enter the player: it stops there and fades.
// It says `done` when the flight ends, or 50 ms after its length where the animation never reports its end (a test's stubbed `animate`): `EmoteSky`'s owner then removes it.
const props = defineProps<{
  emote: EmoteId
  user: EmoteSender
  /** The x of the flight's centre in the window. */
  x: number
  /** The sizes: from md up, or below. */
  wide: boolean
  /** The side the sway starts on. */
  startRight: boolean
  /** The y under the YouTube player where the flight ends early, or null where it flies the whole way. */
  stopAt: number | null
  /** The y above which the flight has passed the YouTube player's box (`passedAbove`), or null with no player. */
  passedAt: number | null
}>()
const emit = defineEmits<{ done: [] }>()

const look = flightLook(props.wide)
const outer = useTemplateRef<HTMLElement>('outer')
const sway = useTemplateRef<HTMLElement>('sway')
const pop = useTemplateRef<HTMLElement>('pop')

let path: ReturnType<typeof flightPath> | undefined
let animation: Animation | undefined
let startedAt = 0
let endTimer: ReturnType<typeof setTimeout> | undefined
let cutTimer: ReturnType<typeof setTimeout> | undefined
let over = false

function end() {
  clearTimeout(endTimer)
  clearTimeout(cutTimer)
  if (over) return
  over = true
  emit('done')
}

function cut() {
  if (over || !outer.value) return
  clearTimeout(endTimer)
  const fade = emoteCut(outer.value, animation)
  endTimer = setTimeout(end, motionMs('--cp-dur-fast', '140ms') + 50)
  void fade?.finished?.then(end, end)
}

onMounted(() => {
  path = flightPath({ viewHeight: window.innerHeight, wide: props.wide, stopAt: props.stopAt })
  if (path.duration === 0 || !outer.value || !sway.value || !pop.value) return end()
  startedAt = performance.now()
  endTimer = setTimeout(end, path.duration + 50)
  animation = emoteFlight({ outer: outer.value, sway: sway.value, pop: pop.value }, path, { swayMs: look.ms, startRight: props.startRight })
  void animation?.finished?.then(end, end)
})

// A Clip that opens mid-flight: a flight that would still enter the player's box keeps its path and ends where it would enter it; one already in it fades at once. One already
// above the box, or not in its lanes (no stop), keeps its path (`cutDelay`).
watch(() => props.stopAt, (stopAt) => {
  if (stopAt === null || over || !path) return
  const wait = cutDelay(path, performance.now() - startedAt, stopAt, props.passedAt)
  if (wait === null) return
  clearTimeout(cutTimer)
  if (wait === 0) cut()
  else cutTimer = setTimeout(cut, wait)
})

onBeforeUnmount(() => {
  clearTimeout(endTimer)
  clearTimeout(cutTimer)
})
</script>

<template>
  <span
    ref="outer"
    :data-emote="emote"
    :data-emote-for="user.id"
    class="absolute top-0 block opacity-0 will-change-[transform,opacity]"
    :style="{ left: `${x - look.size / 2}px` }"
  >
    <span
      ref="sway"
      class="block"
    >
      <span
        ref="pop"
        class="block"
      >
        <EmotePicture
          :emote="emote"
          :user="user"
          :size="look.size"
          :picture="look.picture"
        />
      </span>
    </span>
  </span>
</template>
