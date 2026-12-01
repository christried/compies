<script setup lang="ts">
// The Tour's demo from Profil (#1098, spec #1095 story 5, decision 6): the Profil row „Proberunde“ offers it at any time. No real Event to run it on, so
// the demo runs on this page of its own, rendered on the device only; leaving it goes back to Profil. Finishing or leaving it stores it as seen, like
// on the Event page (`DemoEventPage`), so the Event page does not offer it again.
function leave() {
  void navigateTo('/profil', { replace: true })
}
</script>

<template>
  <ClientOnly>
    <DemoEventPage @leave="leave" />
  </ClientOnly>
</template>
