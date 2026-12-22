<script setup lang="ts">
// Compibert's body or bust where he stands still on a page: a picture of the 3D figure (ADR 0023, 05-assets § The 3D figure), with neither the
// hard shadow nor the Sticker rim. The bust is a framed pose: its round Sticker frame is part of it, so every use gets it. The caller's class
// sets the width; the picture's own size holds its height before it loads. `lazy` keeps a picture this width hides from loading at all.
defineProps<{ pose: 'idle' | 'bust' | 'hardhat' }>()

// `loading` stands before `src`: a browser starts to load an element made on the client the moment it gets its `src`.
const PICTURES = {
  idle: { loading: 'lazy', src: '/compibert/compibert-idle-1024.webp', width: 1051, height: 1024 },
  bust: { loading: 'lazy', src: '/compibert/compibert-bust-512.webp', width: 512, height: 512 },
  hardhat: { loading: 'lazy', src: '/compibert/compibert-hardhat-1024.webp', width: 894, height: 1024 },
} as const
</script>

<template>
  <img
    v-bind="PICTURES[pose]"
    alt=""
    class="block h-auto flex-none"
    :class="pose === 'bust' ? 'rounded-full border-(length:--cp-bw) border-edge bg-surface shadow-sticker' : ''"
  >
</template>
