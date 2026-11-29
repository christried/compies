<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { NotesDoc } from '~~/shared/notes-doc'
import { NO_FILTERS, SUITABILITIES, filterGames, suitabilitiesOf, parseGameSort, parsePlayerCount, sortGames, sortTagsByLabel, type GameFilters, type GameSort, type GameView } from '~~/shared/game'
import { CHIP_BUTTON, CHIP_OFF, CHIP_ON } from '~/utils/form/chip-look'
import { GAME_CARD_GRID } from '~/utils/library/game-grid'
import { suitabilityLabel } from '~/utils/library/suitability'

// The one game browser (#173, review B4): the library page and both pool pickers show the Game library through it.
// It owns the single fetch (`useGameLibrary`), the search field with the magnifying glass, the filters, the five
// states, loading, error, empty library, no match and results, as one state machine, and the paging of the results
// (#369: 40 cards a page over the filtered list, more by a sentinel or „Mehr laden“). What differs is handed in: the
// filter state (`v-model:filters`, the library binds it to the address, the picker keeps it local), `compact` (only the
// search, „Alle“ and the Tag; the library page also has „Archiviert“, #467; the „Spiele“ step adds „Spielerzahl“ and „Passt zu“ with `fitSelects`, #690), `to` (the card links to the game), `#card-actions` (the picker's ＋ and ✕) and `#toolbar`
// („Neues Spiel anlegen“, on the search row), `marksEvents` (#733, the library page's „in 2 Events“ on each card), `marksPlayed` (#900, „zuletzt am …“ on each card: the library page and the „Spiele“ step), `cardNotes` (#837, #859: the Notes button of each card whose game has notes, in the card's place, with the footer „Bearbeiten“ in the library and without it in the pickers) and `eventNotesOf` (#859, the picker's Event notes by game). The filtering is client side (`filterGames`), so it follows every
// keystroke. The grid from 600 px up (sm, #707) and the rows below are CSS (GameCard `responsive`), not `matchMedia`.
const props = defineProps<{
  compact?: boolean
  /** The step's browser shows „Spielerzahl“ and „Passt zu“ although `compact`, because it starts from the Event's preset (#690). */
  fitSelects?: boolean
  /** Where a card leads; without it the cards are plain. */
  to?: (game: GameView) => RouteLocationRaw
  /** Each card says in how many live Events its game sits (#733): the library page only, the pickers leave it off. */
  marksEvents?: boolean
  /** Each card says when its game was last played (#900): the library page and the „Spiele“ step, not the picker of the next game. The sort „Lange nicht gespielt“ shows with it (#901): a sort by a date no card shows would be unreadable. */
  marksPlayed?: boolean
  /** Each card with Game notes carries the Notes button in its place (#837): `edit` adds the footer „Bearbeiten“ to the game's form (the library page), `view` has no footer (the pickers, #859). */
  cardNotes?: 'edit' | 'view'
  /** The Host's Event notes by game id (#859): read for the cards with `cardNotes` only, so the picker's cards show them with the Game notes. */
  eventNotesOf?: (gameId: string) => NotesDoc | null
}>()
const filters = defineModel<GameFilters>('filters', { required: true })
// The order of the list (#901): no field of GameFilters, because it hides nothing („Alle“ leaves it, and no preset of the „Spiele“ step ends on it).
// The library binds it to the address (`useRouteSort`); the step binds nothing, so the sort is local to the browser there.
const sort = defineModel<GameSort>('sort', { default: 'name' })

defineSlots<{
  'card-actions'?: (props: { game: GameView }) => unknown
  /** On the search row; it gets the list the browser shows now, filtered (#715: „Alle auswählen“ ticks exactly these). */
  'toolbar'?: (props: { games: GameView[] }) => unknown
  /** Between the filter row and the states: a line about the list (#690); it gets the browser's own list, `null` while it loads. */
  'notice'?: (props: { games: GameView[] | null }) => unknown
  /** Beside the empty library and the no-match notice: the way to a new game. */
  'empty-action'?: () => unknown
}>()

const { t } = useI18n()
const { games, tagsInUse, eventCounts, lastPlayed, error, refresh } = useGameLibrary()
const { setArchived } = useGameArchive()

const PLAYER_CHOICES = Array.from({ length: 24 }, (_, index) => index + 1)

// The Tags offered: the ones some game carries, by label (German collation); `tagsInUse` comes by key (#336).
const tagOptions = computed(() => sortTagsByLabel(tagsInUse.value))
// An active Tag that no game carries (an old address, or its last game lost it): shown as the chip's value so the filter says what it does, but not offered.
const strayTag = computed(() => {
  const key = filters.value.tag
  return key !== null && !tagsInUse.value.some(tag => tag.key === key) ? key : null
})

// The options of the three filter selects (FilterSelect, #362): the empty option is the „nothing chosen“ value ''.
// An active count above the 24 offered (the step's preset, or an old address) is shown as the value, like a stray Tag, but not offered (#690).
const strayPlayers = computed(() => {
  const { players } = filters.value
  return players !== null && players > PLAYER_CHOICES.length ? players : null
})
const playerOptions = computed(() => [
  ...PLAYER_CHOICES.map(n => ({ value: String(n), label: t('library.players', { n }) })),
  ...(strayPlayers.value ? [{ value: String(strayPlayers.value), label: t('library.players', { n: strayPlayers.value }) }] : []),
])
// Several Suitabilities at once (the step's preset in free-for-all with two Players, #1055) are shown as one value, „FFA oder 1v1“, but not offered.
const suitabilityValue = computed(() => (filters.value.suitability === null ? '' : suitabilitiesOf(filters.value.suitability).join(',')))
const suitabilityOptions = computed(() => {
  const own = SUITABILITIES.map(suitability => ({ value: suitability, label: t(`library.suitability.${suitability}`) }))
  const { suitability } = filters.value
  if (suitability === null || typeof suitability === 'string') return own
  return [...own, { value: suitabilityValue.value, label: suitabilityLabel(suitability, t) }]
})
const tagChoices = computed(() => [
  ...tagOptions.value.map(tag => ({ value: tag.key, label: tag.label })),
  ...(strayTag.value ? [{ value: strayTag.value, label: strayTag.value }] : []),
])
// The one option of the sort select besides „Name“, which is the empty option (#901).
const sortOptions = computed(() => [{ value: 'last_played', label: t('library.sortLastPlayed') }])

// The sort runs after the search and the filters, and only where the dates show (`marksPlayed`, #901): the picker of the next game never sorts.
const shown = computed(() => {
  const found = filterGames(games.value ?? [], filters.value)
  return props.marksPlayed ? sortGames(found, sort.value, lastPlayed.value) : found
})
// Loading means no list yet: a revalidation of a list we already hold shows no skeleton.
const state = computed(() => {
  if (!games.value) return error.value ? 'error' : 'loading'
  if (games.value.length === 0) return 'empty'
  return shown.value.length === 0 ? 'noMatch' : 'results'
})
const anyFilter = computed(() => {
  const { q, players, suitability, tag, archived } = filters.value
  return Boolean(q.trim() || players !== null || suitability || tag !== null || archived)
})

// The paging (#369): the search and the filters run over the whole library, only the cards drawn are cut. The dev
// library's ~1500 cards cost 1.1-1.5 s at the open of the picker sheet.
// The games the current list covers (#467): the normal list or the Archived ones; the search placeholder counts those.
const covered = computed(() => (games.value ?? []).filter(item => item.archived === filters.value.archived).length)

// The Archived filter turns every card into one with a restore button (#467); the pickers never offer it.
const showRestore = computed(() => filters.value.archived && !props.compact)

const PAGE_SIZE = 40
const limit = ref(PAGE_SIZE)
const visible = computed(() => shown.value.slice(0, limit.value))
const remaining = computed(() => shown.value.length - visible.value.length)
// Some game of the filtered list has Tags (#711): then every card keeps the room of two Tag lines. The whole list, not the 40 drawn: a game with Tags on page 2 must not change the cards of page 1 when it loads.
const anyTags = computed(() => shown.value.some(game => game.tags.length > 0))
// Any change of the filters starts at the first page again (#369): after a search narrowed the list and „Alle“ widened it, 40 cards, not the 120 loaded before.
// Compared by value, not by identity (#369): „Alle“ replaces the object with `{ ...NO_FILTERS }`, and with nothing chosen that click must keep the loaded cards; a deep watch would reset them.
// The sort starts the first page again too (#901), as a filter does.
watch([() => JSON.stringify(filters.value), sort], () => {
  limit.value = PAGE_SIZE
})

const sentinel = useTemplateRef<HTMLElement>('sentinel')
const status = useTemplateRef<HTMLElement>('status')
const moreButton = useTemplateRef<ComponentPublicInstance>('moreButton')
let observer: IntersectionObserver | undefined
function more() {
  limit.value += PAGE_SIZE
}
// The page that draws the last card removes the button it was on: focus goes to the status line, not to the page.
async function focusStatusWhenDone() {
  if (remaining.value === 0) {
    await nextTick()
    status.value?.focus()
  }
}
async function onMore() {
  more()
  await focusStatusWhenDone()
}
// The sentinel draws a page too (#369): when „Mehr laden“ had the focus, the same focus rule applies; any other focus stays where it is.
async function onSentinel() {
  const onButton = document.activeElement === moreButton.value?.$el
  more()
  if (onButton) await focusStatusWhenDone()
}
// A fresh observer per page and per sentinel: one that still sees the sentinel after a page (a tall screen) fires again at once, which a long-lived observer would not.
watch([sentinel, () => visible.value.length], () => {
  observer?.disconnect()
  observer = undefined
  const element = sentinel.value
  if (!element || typeof IntersectionObserver === 'undefined') return
  observer = new IntersectionObserver((entries) => {
    if (entries.some(entry => entry.isIntersecting)) void onSentinel()
  }, { rootMargin: '0px 0px 400px 0px' })
  observer.observe(element)
}, { flush: 'post' })
onBeforeUnmount(() => observer?.disconnect())

function set(changes: Partial<GameFilters>) {
  filters.value = { ...filters.value, ...changes }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center gap-2.5">
      <SearchField
        v-if="state !== 'empty'"
        :model-value="filters.q"
        :label="t('library.search')"
        :placeholder="games ? t('library.searchPlaceholder', { n: covered }) : t('library.search')"
        @update:model-value="set({ q: $event })"
      />

      <slot
        name="toolbar"
        :games="shown"
      />

      <div
        v-if="state !== 'empty'"
        class="flex flex-wrap items-center gap-2"
      >
        <button
          type="button"
          :aria-pressed="anyFilter ? 'false' : 'true'"
          :class="[CHIP_BUTTON, anyFilter ? CHIP_OFF : CHIP_ON]"
          @click="filters = { ...NO_FILTERS }"
        >
          {{ t('library.all') }}
        </button>
        <template v-if="!compact || fitSelects">
          <FilterSelect
            :model-value="filters.players === null ? '' : String(filters.players)"
            :options="playerOptions"
            :empty-label="t('library.filterPlayers')"
            :aria-label="t('library.filterPlayers')"
            @update:model-value="set({ players: parsePlayerCount($event) })"
          />
          <FilterSelect
            :model-value="suitabilityValue"
            :options="suitabilityOptions"
            :empty-label="t('library.filterSuitability')"
            :aria-label="t('library.filterSuitability')"
            @update:model-value="set({ suitability: SUITABILITIES.find(suitability => suitability === $event) ?? null })"
          />
        </template>
        <FilterSelect
          capped
          :model-value="filters.tag ?? ''"
          :options="tagChoices"
          :empty-label="t('library.filterTag')"
          :aria-label="t('library.filterTag')"
          @update:model-value="set({ tag: $event || null })"
        />
        <FilterSelect
          v-if="marksPlayed"
          :model-value="sort === 'name' ? '' : sort"
          :options="sortOptions"
          :empty-label="t('library.sortName')"
          :aria-label="t('library.sort')"
          @update:model-value="sort = parseGameSort($event)"
        />
        <button
          v-if="!compact"
          type="button"
          :aria-pressed="filters.archived ? 'true' : 'false'"
          :class="[CHIP_BUTTON, filters.archived ? CHIP_ON : CHIP_OFF]"
          @click="set({ archived: !filters.archived })"
        >
          {{ t('library.filterArchived') }}
        </button>
      </div>
    </div>

    <slot
      name="notice"
      :games="games"
    />

    <NoticeBanner
      v-if="state === 'error'"
      tone="critical"
    >
      {{ t('library.listFailed') }}
      <template #action>
        <AppButton
          variant="secondary"
          @click="refresh()"
        >
          {{ t('errorPage.generic.retry') }}
        </AppButton>
      </template>
    </NoticeBanner>

    <div
      v-else-if="state === 'loading'"
      aria-busy="true"
      :aria-label="t('library.loading')"
      class="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3"
    >
      <SkeletonCard
        v-for="n in 8"
        :key="n"
      />
    </div>

    <EmptyState
      v-else-if="state === 'empty'"
      :title="t('empty.library.title')"
      :text="t('empty.library.text')"
    >
      <template
        v-if="$slots['empty-action']"
        #action
      >
        <slot name="empty-action" />
      </template>
    </EmptyState>

    <EmptyState
      v-else-if="state === 'noMatch'"
      mood="confused"
      :title="filters.q.trim() ? t('library.noMatch', { q: filters.q.trim() }) : t('empty.search.title')"
      :text="t('empty.search.text')"
    >
      <template
        v-if="$slots['empty-action']"
        #action
      >
        <slot name="empty-action" />
      </template>
    </EmptyState>

    <ul
      v-else-if="state === 'results'"
      :aria-label="t('library.title')"
      class="m-0 flex list-none flex-col gap-2 p-0"
      :class="GAME_CARD_GRID"
    >
      <li
        v-for="game in visible"
        :key="game.id"
        class="min-w-0"
      >
        <GameCard
          :game="game"
          layout="responsive"
          :to="to?.(game)"
          :in-events="marksEvents ? eventCounts[game.id] ?? 0 : 0"
          :last-played="marksPlayed ? lastPlayed[game.id] ?? null : null"
          :notes="cardNotes ? game.notes : null"
          :event-notes="cardNotes && eventNotesOf ? eventNotesOf(game.id) : null"
          :tags-room="anyTags"
          :notes-edit-to="cardNotes === 'edit' ? `/bibliothek/${game.id}/bearbeiten` : undefined"
          class="h-full"
        >
          <template
            v-if="$slots['card-actions'] || showRestore"
            #actions
          >
            <slot
              name="card-actions"
              :game="game"
            >
              <AppButton
                variant="secondary"
                size="card"
                :aria-label="t('library.restoreLabel', { name: game.name })"
                @click="setArchived(game.id, false)"
              >
                {{ t('library.restore') }}
              </AppButton>
            </slot>
          </template>
        </GameCard>
      </li>
    </ul>

    <template v-if="state === 'results' && shown.length > PAGE_SIZE">
      <div
        v-if="remaining > 0"
        ref="sentinel"
        aria-hidden="true"
        class="h-px"
      />
      <p
        ref="status"
        role="status"
        tabindex="-1"
        class="m-0 text-center text-small text-ink-2"
      >
        {{ t('library.shownOf', { shown: visible.length, total: shown.length }) }}
      </p>
      <AppButton
        v-if="remaining > 0"
        ref="moreButton"
        variant="secondary"
        class="self-center"
        @click="onMore"
      >
        {{ t('library.loadMore') }}
      </AppButton>
    </template>
  </div>
</template>
