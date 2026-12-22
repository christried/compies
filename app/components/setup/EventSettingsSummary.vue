<script setup lang="ts">
import { summaryRows } from '~/utils/setup/settings-summary'
import type { EventSettings } from '~~/shared/settings'

// An Event's settings at a glance (#144): the key/value list (Format, Spiele, Punkte, Modus, later Pool and
// Termin) that the Fertig screen shows. The words come from app/utils/setup/settings-summary.ts.
const props = withDefaults(defineProps<{
  settings: EventSettings
  /** The Game pool's size (#146 passes it). */
  pool?: number
  /** The Date line, e.g. „Umfrage, 4 Vorschläge“. */
  dates?: string
}>(), { pool: undefined, dates: undefined })

const { t } = useI18n()

const rows = computed(() => summaryRows(props.settings, t, { pool: props.pool, dates: props.dates }))
</script>

<template>
  <div class="flex flex-col gap-3">
    <dl class="m-0 grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
      <div
        v-for="row in rows"
        :key="row.key"
        class="flex flex-col gap-0.5 rounded-md border-2 border-edge bg-surface px-3.5 py-3"
      >
        <dt class="text-caption font-bold text-ink-2">
          {{ row.label }}
        </dt>
        <dd class="m-0 font-extrabold">
          {{ row.value }}
        </dd>
      </div>
    </dl>
  </div>
</template>
