<script setup lang="ts">
import { isInviteLinkPath } from '~/utils/profile/auth-guard'
import { demoEndSeen } from '~/utils/tour/demo-offer'
import type { DemoEnd } from '~/composables/tour/useDemoEvent'

// `/e/…` carries two links (ADR 0006): the Invite link `/e/<slug>-<token>` goes to InviteEntry (#10), the Event
// link `/e/<slug>` to the Event page. `?demo=1` runs the Tour's demo Event on it (#624, decision 6): the page remounted on the demo's source, on this
// device only (client-only, its clock starts there); leaving drops the query and the real page shows again.
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const invite = computed(() => isInviteLinkPath(route.path))
const demo = computed(() => route.query.demo === '1')

// Finishing or leaving the demo stores it as seen, so the Event page offers it no more (#1098, decision 3); a real Session interrupting it does not.
const { markSeen } = useTourSeen()
function demoEnded(how: DemoEnd) {
  if (demoEndSeen(how)) markSeen('demo')
}

function leaveDemo() {
  const { demo: _left, ...query } = route.query
  void navigateTo({ path: route.path, query, hash: route.hash }, { replace: true })
}
</script>

<template>
  <InviteEntry
    v-if="invite"
    :invite="slug"
  />
  <ClientOnly v-else-if="demo">
    <DemoEventPage
      :slug="slug"
      @ended="demoEnded"
      @leave="leaveDemo"
    />
  </ClientOnly>
  <EventPage
    v-else
    :slug="slug"
  />
</template>
