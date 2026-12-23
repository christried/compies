<script setup lang="ts">
import { parseEventPath } from '~~/shared/links'

// `/e/…` carries two links (ADR 0006): the Invite link `/e/<slug>-<token>` goes to InviteEntry (#10), the Event
// link `/e/<slug>` to the Event page. `?demo=1` runs the Tour's demo Event on it (#624, decision 6): the page remounted on the demo's source, on this
// device only (client-only, its clock starts there); leaving drops the query and the real page shows again. Any other address is „Link ungültig“, and
// nothing is asked of the server for it (#1168).
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const link = computed(() => parseEventPath(slug.value))
const demo = computed(() => route.query.demo === '1')

function leaveDemo() {
  const { demo: _left, ...query } = route.query
  void navigateTo({ path: route.path, query, hash: route.hash }, { replace: true })
}
</script>

<template>
  <EventLinkInvalid v-if="!link" />
  <InviteEntry
    v-else-if="link.kind === 'invite'"
    :invite="slug"
  />
  <ClientOnly v-else-if="demo">
    <DemoEventPage
      :slug="slug"
      @leave="leaveDemo"
    />
  </ClientOnly>
  <EventPage
    v-else
    :slug="slug"
  />
</template>
