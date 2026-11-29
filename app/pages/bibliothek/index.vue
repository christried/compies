<script setup lang="ts">
import { Plus, Share2 } from '@lucide/vue'
import { canSeeLibrary } from '~~/shared/game'

// The Game library (screen 23, `?s=lib`, #141, #142): every game, as cards from md up and as rows below. Only Users
// with the Host permission and the Platform admin see it; for everyone else the page looks like any missing one.
// The list, the search and the filters are the game browser's (#173); here its filters and its sort (#901) live in the
// address, so reload and back keep them. „Spiele teilen“ makes a Game share (#715), and the running ones are listed above the games.
const { t } = useI18n()
useHead({ title: () => t('nav.library') })
const user = useAuthUser()
const viewer = computed(() => canSeeLibrary(user.value))
const filters = useRouteFilters()
const sort = useRouteSort()
const sharing = ref(false)
</script>

<template>
  <AppShell
    v-if="!viewer"
    kind="hub"
  >
    <ConstructionPage area="generic" />
  </AppShell>

  <AppShell
    v-else
    kind="hub"
  >
    <div class="mx-auto flex w-full max-w-[1040px] flex-col gap-4">
      <header class="flex flex-wrap items-end gap-3">
        <div class="flex min-w-[200px] flex-1 flex-col gap-0.5">
          <h1 class="m-0 font-display text-[32px] leading-none md:text-[44px]">
            {{ t('library.title') }}
          </h1>
        </div>
        <AppButton
          variant="secondary"
          size="lg"
          @click="sharing = true"
        >
          <template #icon>
            <AppIcon :icon="Share2" />
          </template>
          {{ t('gameShare.open') }}
        </AppButton>
        <AppButton
          to="/bibliothek/neu"
          size="lg"
          aura
        >
          <template #icon>
            <AppIcon :icon="Plus" />
          </template>
          {{ t('library.create') }}
        </AppButton>
      </header>

      <GameShareList />

      <GameBrowser
        v-model:filters="filters"
        v-model:sort="sort"
        marks-events
        marks-played
        card-notes="edit"
        :to="game => `/bibliothek/${game.id}`"
      >
        <template #empty-action>
          <AppButton
            to="/bibliothek/neu"
            size="lg"
          >
            <template #icon>
              <AppIcon :icon="Plus" />
            </template>
            {{ t('library.create') }}
          </AppButton>
        </template>
      </GameBrowser>
    </div>

    <GameShareSheet
      :open="sharing"
      @close="sharing = false"
    />
  </AppShell>
</template>
