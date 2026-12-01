<script setup lang="ts">
import { demoEndSeen } from '~/utils/tour/demo-offer'
import type { DemoEnd } from '~/composables/tour/useDemoEvent'

// The Tour's demo from Profil (#1098, spec #1095 story 5, decision 6): the Profil row „Proberunde“ offers it at any time. No real Event to run it on, so
// the demo runs on this page of its own, rendered on the device only; leaving it goes back to Profil. Finishing or leaving it stores it as seen, like
// on the Event page, so the Event page does not offer it again.
const { markSeen } = useTourSeen()
function ended(how: DemoEnd) {
  if (demoEndSeen(how)) markSeen('demo')
}
function leave() {
  void navigateTo('/profil', { replace: true })
}
</script>

<template>
  <ClientOnly>
    <DemoEventPage
      @ended="ended"
      @leave="leave"
    />
  </ClientOnly>
</template>
