<script setup lang="ts">
// The page of an address that is neither an Event link nor an Invite link (#1168): the Event page's „Link ungültig“, without asking the server.
</script>

<template>
  <AppShell kind="event">
    <EventLoadState :error="{ statusCode: 404 }" />
  </AppShell>
</template>
