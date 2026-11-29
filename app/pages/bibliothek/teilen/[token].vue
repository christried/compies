<script setup lang="ts">
import { Check, ChevronRight, Plus } from '@lucide/vue'
import { apiErrorKey } from '~/utils/common/api-error'
import { sameNameGame } from '~~/shared/game'
import type { GameShareAdded, GameShareView } from '~~/shared/game-share'

// The page behind a Game share's link (#1044, spec #1042 stories 26 to 34): whose games these are (the owner's Display name and Profile picture) and the
// offered games as the library's cards, each with what a Member may see of it. Every game is ticked that the receiver does not have yet; one they have by
// name (0.19's same-name rule against their whole library, Archived games included) is marked and left unticked, and can be ticked anyway. Copies keep no
// reference to their original, so a game taken before is marked by the same rule. „Zu meiner Bibliothek hinzufügen“ adds the ticked games in one write,
// all or none, then the library opens; a refusal shows above the cards. Its other states (#1045, stories 35 to 38, 24): signed out, the route guard
// sends the visitor through the sign-in and back here. A User without the Host permission gets a line that it is needed, and the read carries no game and
// no owner. The owner of the link sees the games as the receiver does, with a line that it is theirs, and nothing to tick or add. An ended or unknown link,
// and one whose owner has no Host permission now, answer 404 alike and show the page an invalid Invite link shows; any other failed read is a failed page
// with a retry, as the app's other reads.
const { t } = useI18n()
const route = useRoute()
const token = computed(() => String(route.params.token))

const { data: share, error, refresh } = useFetch<GameShareView>(() => `/api/game-shares/${token.value}`, { key: `game-share-${token.value}` })
const invalid = computed(() => error.value?.statusCode === 404)
const { games: library } = useGameLibrary()
const offered = computed(() => share.value?.games ?? null)
const own = computed(() => !!share.value?.owner && share.value.own)
const noHost = computed(() => share.value?.games === null)
useHead({ title: () => (share.value?.owner ? t('gameShare.pageTitle', { name: share.value.owner.name }) : t('nav.library')) })

/** The receiver's game of the same name, by 0.19's rule, for each offered game that has one. */
const owned = computed(() => {
  const map = new Map<string, string>()
  for (const game of offered.value ?? []) {
    const same = sameNameGame(game.name, library.value ?? [])
    if (same) map.set(game.id, same.name)
  }
  return map
})

const picked = ref<Set<string> | null>(null)
// The first ticks once both lists are there: every offered game the receiver does not have yet.
watchEffect(() => {
  if (picked.value || !offered.value || !library.value) return
  picked.value = new Set(offered.value.filter(game => !owned.value.has(game.id)).map(game => game.id))
})

function toggle(id: string) {
  const next = new Set(picked.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  picked.value = next
}

const chosen = computed(() => (offered.value ?? []).filter(game => picked.value?.has(game.id)).map(game => game.id))
const busy = ref(false)
const refusal = ref<string | null>(null)

async function take() {
  busy.value = true
  refusal.value = null
  try {
    await $fetch<GameShareAdded>(`/api/game-shares/${token.value}/add`, { method: 'POST', body: { gameIds: chosen.value } })
    await refreshGameLibrary()
    await navigateTo('/bibliothek')
  }
  catch (failure) {
    refusal.value = apiErrorKey(failure, undefined, 'gameShareTake')
  }
  finally {
    busy.value = false
  }
}

// The grid wraps as many cards as fit from 600 px up, as the library's does; below it the cards are rows.
const GRID = 'sm:grid sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] sm:items-stretch sm:gap-3'
</script>

<template>
  <AppShell
    v-if="invalid"
    kind="bare"
    flush
  >
    <div class="flex flex-1 flex-col items-center justify-center px-[22px] py-10 md:p-10">
      <FullScreenState kind="invalid">
        <template #actions>
          <AppButton
            to="/"
            size="lg"
          >
            {{ t('errorPage.home') }}
            <AppIcon :icon="ChevronRight" />
          </AppButton>
        </template>
      </FullScreenState>
    </div>
  </AppShell>

  <AppShell
    v-else
    kind="hub"
  >
    <div class="mx-auto flex w-full max-w-[1040px] flex-col gap-4">
      <FullScreenState
        v-if="error"
        kind="generic"
      >
        <template #actions>
          <AppButton
            size="lg"
            @click="refresh()"
          >
            {{ t('errorPage.generic.retry') }}
          </AppButton>
        </template>
      </FullScreenState>

      <template v-else-if="noHost">
        <h1 class="m-0 font-display text-[32px] leading-none md:text-[44px]">
          {{ t('gameShare.sharedTitle') }}
        </h1>
        <NoticeBanner>
          {{ t('gameShare.noHost') }}
        </NoticeBanner>
      </template>

      <header
        v-else-if="share?.owner"
        class="flex items-center gap-3"
      >
        <UserAvatar
          :name="share.owner.name"
          :image="share.owner.image"
          :size="64"
        />
        <h1 class="m-0 min-w-0 font-display text-[32px] leading-none text-balance break-words md:text-[44px]">
          {{ t('gameShare.pageTitle', { name: share.owner.name }) }}
        </h1>
      </header>

      <template v-if="!error && offered">
        <NoticeBanner v-if="own">
          {{ t('gameShare.ownText') }}
        </NoticeBanner>
        <p
          v-else
          class="m-0 text-[14px] text-pretty text-ink-2"
        >
          {{ t('gameShare.pageText') }}
        </p>

        <NoticeBanner
          v-if="refusal"
          tone="critical"
        >
          {{ t(refusal) }}
        </NoticeBanner>

        <ul
          :aria-label="t('gameShare.offered')"
          class="m-0 flex list-none flex-col gap-2 p-0"
          :class="GRID"
        >
          <li
            v-for="game in offered"
            :key="game.id"
            class="min-w-0"
          >
            <GameCard
              :game="game"
              layout="responsive"
              class="h-full"
            >
              <template
                v-if="!own"
                #actions
              >
                <div class="flex items-center gap-2">
                  <span
                    v-if="owned.has(game.id)"
                    class="min-w-0 flex-1 text-[12px] font-bold text-ink-2"
                  >
                    {{ t('gameShare.have') }}
                  </span>
                  <IconButton
                    v-if="picked?.has(game.id)"
                    :icon="Check"
                    :label="t('gameShare.remove', { name: game.name })"
                    tone="success"
                    class="ml-auto"
                    @click="toggle(game.id)"
                  />
                  <IconButton
                    v-else
                    :icon="Plus"
                    :label="t('gameShare.add', { name: game.name })"
                    class="ml-auto"
                    @click="toggle(game.id)"
                  />
                </div>
              </template>
            </GameCard>
          </li>
        </ul>

        <div
          v-if="!own"
          class="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t-2 border-line-soft bg-paper py-3"
        >
          <AppButton
            size="lg"
            :disabled="chosen.length === 0 || busy"
            @click="take"
          >
            {{ t('gameShare.take', { n: chosen.length }) }}
          </AppButton>
        </div>
      </template>
    </div>
  </AppShell>
</template>
