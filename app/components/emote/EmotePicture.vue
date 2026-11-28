<script setup lang="ts">
import type { EmoteSender } from '~/composables/emote/useFlyingEmotes'
import { EMOTE_PICTURE } from '~/utils/emote/emote-art'
import { PICTURE_OVERHANG, type EmotePictureSize } from '~/utils/emote/emote-flight'
import type { EmoteId } from '~~/shared/emote'

// An Emote with its sender's Profile picture (#1027, 21-spieleabend § EmoteSky › Elements): the Emote's picture, and at its bottom right the sender's, a circle with the
// 2 px line ring of `UserAvatar` and the small shadow, sticking out by 22 % of its size. The picture is `UserAvatar`'s: the Profile picture, or the initial on its tint. No name
// and no team mark. Decoration: the layer it is drawn in is `aria-hidden`.
const props = defineProps<{
  emote: EmoteId
  user: EmoteSender
  /** The Emote's size in px. */
  size: number
  /** The Profile picture's size in px. */
  picture: EmotePictureSize
}>()

const sender = computed(() => {
  const out = `${-Math.round(props.picture * PICTURE_OVERHANG)}px`
  return { width: `${props.picture}px`, height: `${props.picture}px`, right: out, bottom: out }
})
</script>

<template>
  <span
    class="relative block"
    :style="{ width: `${size}px`, height: `${size}px` }"
  >
    <img
      :src="EMOTE_PICTURE[emote]"
      alt=""
      class="block size-full"
      :width="size"
      :height="size"
    >
    <span
      data-emote-sender
      class="absolute flex rounded-pill shadow-sm"
      :style="sender"
    >
      <UserAvatar
        :name="user.name"
        :image="user.image"
        :size="picture"
      />
    </span>
  </span>
</template>
