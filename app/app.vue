<script setup lang="ts">
import { setLucideProps } from '@lucide/vue'

// Every icon, Lucide's and our own, uses stroke 2.75 (30-eigene-icons.md); caps and corners are `.lucide` in compies-theme.css.
setLucideProps({ strokeWidth: 2.75 })

// The installed app's splash (#674): decided once on the server, after the auth middleware has loaded the User; the layer is in the first byte.
const bootDue = useBootSplash()
</script>

<template>
  <NuxtPwaManifest />
  <NuxtPage />
  <LazyBootSplash
    v-if="bootDue"
    @done="bootDue = false"
  />
  <ToastStack />
  <WhatsNewDialog />
  <HostNoticeDialog />
  <FeedbackDialog />
  <StagingBadge />
</template>
