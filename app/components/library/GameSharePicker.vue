<script setup lang="ts">
import { Check, CheckCheck, Plus } from '@lucide/vue'
import { NO_FILTERS, filterGames, type GameFilters } from '~~/shared/game'

// The picker of a Game share (#715, spec #1042 stories 15 and 16): the Game pool's picker (StepPool), the game browser with its search, its filters and
// its Tags, local and never in the address, over the Host's games that are not Archived (`compact` leaves the filter „Archiviert“ out). „Alle auswählen“
// ticks every game on the list at that moment: the filtered list, not only the cards drawn on the first page. „Link erstellen“ hands the ticked ids on.
// The browser has a chip „Alle“ of its own, which clears the filters, so this button says „Alle auswählen“.
defineProps<{
  /** The share is being made: the button waits. */
  busy?: boolean
}>()
const emit = defineEmits<{ confirm: [gameIds: string[]] }>()

const { t } = useI18n()
const { games } = useGameLibrary()

const filters = ref<GameFilters>({ ...NO_FILTERS })
const picked = ref<Set<string>>(new Set())

// What the browser lists now: the same filter over the same list, so „Alle auswählen“ ticks exactly the games it shows.
const listed = computed(() => filterGames(games.value ?? [], filters.value))

function toggle(id: string) {
  const next = new Set(picked.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  picked.value = next
}

function pickAll() {
  picked.value = new Set([...picked.value, ...listed.value.map(game => game.id)])
}

// Only games that are still in the library and not Archived: one that left since it was ticked is not sent.
const chosen = computed(() => (games.value ?? []).filter(game => !game.archived && picked.value.has(game.id)).map(game => game.id))
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="m-0 text-[14px] text-pretty text-ink-2">
      {{ t('gameShare.pickText') }}
    </p>

    <GameBrowser
      v-model:filters="filters"
      compact
    >
      <template #toolbar>
        <AppButton
          variant="secondary"
          :disabled="listed.length === 0"
          @click="pickAll"
        >
          <template #icon>
            <AppIcon :icon="CheckCheck" />
          </template>
          {{ t('gameShare.selectAll') }}
        </AppButton>
      </template>
      <template #card-actions="{ game }">
        <IconButton
          v-if="picked.has(game.id)"
          :icon="Check"
          :label="t('gameShare.remove', { name: game.name })"
          tone="success"
          @click="toggle(game.id)"
        />
        <IconButton
          v-else
          :icon="Plus"
          :label="t('gameShare.add', { name: game.name })"
          @click="toggle(game.id)"
        />
      </template>
    </GameBrowser>

    <div class="sticky bottom-0 flex flex-wrap items-center gap-3 border-t-2 border-line-soft bg-surface py-3">
      <span
        role="status"
        class="min-w-[140px] flex-1 text-[14px] text-ink-2"
      >
        {{ t('gameShare.selected', { n: chosen.length }, chosen.length) }}
      </span>
      <AppButton
        size="lg"
        :disabled="chosen.length === 0 || busy"
        @click="emit('confirm', chosen)"
      >
        {{ t('gameShare.make') }}
      </AppButton>
    </div>
  </div>
</template>
