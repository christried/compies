<script setup lang="ts">
import { DEMO_SLUG, demoInterrupted } from '~/utils/tour/demo-round'

// The Event page on the Tour's demo Event (#624, spec #1095 § The demo Event, decision 6): the real page, remounted on the demo's source, so no real
// binding (the read, the room, the clock, the writes) reaches it. `slug` is the real Event it was opened on (`/e/<slug>?demo=1`): its read is still
// followed, and a Session of it that starts ends the demo (story 16). Without one (opened from Profil) nothing real is read. `leave` asks the
// route to go back where the demo was opened.
const props = defineProps<{ slug?: string }>()
const emit = defineEmits<{ leave: [] }>()

const user = useAuthUser()
const demo = provideDemoEvent({ viewer: () => user.value, leave: () => emit('leave') })

if (props.slug) {
  const live = useEventView(props.slug)
  watch(() => demoInterrupted({ view: live.data.value, failed: !!live.error.value }), (interrupted) => {
    if (interrupted) demo.leave()
  }, { immediate: true })
}

defineExpose({ demo })
</script>

<template>
  <EventPage :slug="DEMO_SLUG" />
</template>
