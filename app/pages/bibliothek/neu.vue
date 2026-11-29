<script setup lang="ts">
import { canSeeLibrary, type GameView } from '~~/shared/game'

// Create a game (screen 24, `?s=edit`, #141). Only Users with the Host permission (#455) get the
// form; everyone else sees the Construction page, like for any missing route.
const { t } = useI18n()
useHead({ title: () => t('gameEdit.title') })
const user = useAuthUser()
const { toast } = useToast()
// The breadcrumb (#815): „Bibliothek › Neues Spiel“; the h1 names the action („Spiel anlegen“, 22-breadcrumbs § Page heads).
const crumbs = computed(() => [{ label: t('nav.library'), to: '/bibliothek' }, { label: t('breadcrumb.newGame') }])

// „Noch eins“ (#806): the toast after „Spiel anlegen“ opens a fresh form for the next game, as „Speichern und noch eins“
// does after a save. A new route, so the form starts empty.
async function onSaved(game: GameView) {
  toast({
    tone: 'success',
    text: t('library.saved', { name: game.name }),
    action: { label: t('library.nextOne'), run: () => { void navigateTo('/bibliothek/neu') } },
  })
  await refreshGameLibrary()
  await navigateTo(`/bibliothek/${game.id}`)
}

const formRound = ref(0)

// „Speichern und noch eins“ (#456): the form starts over with a new key, so every field, the image and the preview
// are empty. No navigation.
async function onSavedAndNext(game: GameView) {
  formRound.value++
  toast({ tone: 'success', text: t('library.saved', { name: game.name }) })
  await refreshGameLibrary()
}
</script>

<template>
  <AppShell
    v-if="!canSeeLibrary(user)"
    kind="hub"
  >
    <ConstructionPage area="generic" />
  </AppShell>

  <AppShell
    v-else
    kind="hub"
    no-tabs
  >
    <div class="mx-auto flex w-full max-w-[1040px] flex-col gap-[18px]">
      <PageBreadcrumb :crumbs="crumbs" />
      <div class="flex flex-col gap-0.5">
        <h1 class="m-0 font-display text-[34px] leading-none md:text-[44px]">
          {{ t('gameEdit.title') }}
        </h1>
      </div>
      <GameForm
        :key="formRound"
        :focus-name="formRound > 0"
        save-and-next
        offer-existing
        @use-existing="existing => navigateTo(`/bibliothek/${existing.id}/bearbeiten`)"
        @saved="onSaved"
        @saved-and-next="onSavedAndNext"
      />
    </div>
  </AppShell>
</template>
