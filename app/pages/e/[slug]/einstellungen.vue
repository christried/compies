<script setup lang="ts">
import { parseEventPath } from '~~/shared/links'

// `/e/<slug>/einstellungen` (#147): the settings editor, or „Link ungültig“ for an address that is no Event's (#1168), which asks the server nothing.
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const valid = computed(() => parseEventPath(slug.value) !== null)
</script>

<template>
  <EventLinkInvalid v-if="!valid" />
  <EventSettingsEditor
    v-else
    :slug="slug"
  />
</template>
