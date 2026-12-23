<script setup lang="ts">
import { Plus, X } from '@lucide/vue'
import { suitabilityLabel } from '~/utils/library/suitability'
import { addPoolGame, settingsOf, togglePoolGame, wheelPoolSize, type EventDraft, type StepLocks } from '~/utils/setup/event-draft'
import { NO_FILTERS, eventPreset, filterGames, suitabilitiesOf, type GameFilters, type GameView, type PoolGame } from '~~/shared/game'
import { hasWheel, isPickBan, knowsVetoes, partyVetoAllowances, poolHint } from '~~/shared/settings'

// The Game pool (#146; the Tiebreaker pool is gone, #279). The Host picks games in the game browser (#173, its filters are
// local, never the address) and can make a missing one in a sheet; it lands in the pool, and the wizard's other input stays
// where it is (the draft lives in the entry page). Empty pools are fine, so the step never blocks. Under the Lucky Wheel, and
// under Host-Wahl with Vetoes (#1049), a note says that Bonus Vetoes need a few more games (#279). A Host who lost the Host permission (`locks.library` false) may
// not browse the library: the step says so instead of the browser, and the pool's games stay and can be removed.
const props = defineProps<{
  locks?: StepLocks
}>()
const draft = defineModel<EventDraft>({ required: true })
const blocker = defineModel<string | null>('blocker', { default: null })

const { t } = useI18n()
const { toast } = useToast()

useStepBlocker(blocker)

const games = computed(() => draft.value.pool)
// The note on Bonus Vetoes (#279): under the Lucky Wheel, and under Host-Wahl once a Party has Vetoes (#1049; its own number under a Handicap, #1050).
const bonusNote = computed(() => knowsVetoes(draft.value.settings.selectionMode)
  && (hasWheel(draft.value.settings.selectionMode) || partyVetoAllowances(settingsOf(draft.value)).some(allowance => allowance > 0)))
const library = computed(() => props.locks?.library !== false)
// The browser starts from the Event (#690): „Spielerzahl“ and „Passt zu“ at the team count times Team size and its kind of play; in free-for-all
// with two Players „Passt zu“ is FFA and 1v1 together (#1055), one value of the select („FFA oder 1v1“) and one sentence of the line.
// The step is mounted fresh on every entry, so a changed team count reaches it through the draft; `following` holds until the Host
// changes one of the three filters or clicks „Alle“. The search does not end it: it narrows the preset's list, and the line stays
// for the way to a game the preset hides.
// Under a Pairing plan two Parties play at a time (#693), so the preset counts two.
const preset = computed(() => eventPreset(draft.value.settings.pairingPlan ? { ...draft.value.settings, teamCount: 2 } : draft.value.settings))
const presetSuitability = computed(() => suitabilityLabel(suitabilitiesOf(preset.value.suitability), t))
const ENDS_PRESET = ['players', 'suitability', 'tag'] as const
const own = ref<GameFilters>({ ...NO_FILTERS })
const following = ref(true)
const filters = computed<GameFilters>({
  get: () => (following.value ? { ...own.value, ...preset.value } : own.value),
  set(next) {
    if (following.value && ENDS_PRESET.some(field => next[field] !== filters.value[field])) following.value = false
    own.value = next
  },
})
// What the preset hides, for the line: the normal games it keeps out, never counting the search or the Tag.
function hiddenCount(games: GameView[]): number {
  const fitting = filterGames(games, { ...NO_FILTERS, ...preset.value })
  return games.filter(game => !game.archived).length - fitting.length
}
const pooled = computed(() => new Set(games.value.map(game => game.id)))
// The games that are on the wheel (#726): an Archived game is listed with its mark and kept, but the heading and the hint count the rest.
const onWheel = computed(() => wheelPoolSize(draft.value))

// The setup hint of the Game pool (#146), and on a running Event the Host's live warning (#234) instead: its lock is present there.
// Pick & Ban (#1071, spec #1066 story 5) has a warning of its own in their place: while the pool is smaller than the Game count, without Vetoes and
// without the possible last game of a Tie, which the Lucky Wheel then draws from the open and the waiting games or the Host sets.
const setupHint = computed(() => props.locks?.poolWarning === undefined)
const pickBan = computed(() => isPickBan(draft.value.settings))
const hint = computed(() => (setupHint.value && !pickBan.value ? poolHint(settingsOf(draft.value), onWheel.value) : null))
const gameCount = computed(() => settingsOf(draft.value).gameCount)
const pickBanShort = computed(() => setupHint.value && pickBan.value && onWheel.value < gameCount.value)
const liveWarning = computed(() => props.locks?.poolWarning ?? null)
// The sentence's keys (#146, #279): with Vetoes (the Lucky Wheel's sentence, under Host pick too since #1049) or without, for one game or more;
// `Last` when a Tie adds the possible last game.
const HINT_KEYS = {
  vetoes: { one: 'stepper.pool.hintWheelOne', many: 'stepper.pool.hintWheel', oneLast: 'stepper.pool.hintWheelOneLast', manyLast: 'stepper.pool.hintWheelLast' },
  noVetoes: { one: 'stepper.pool.hintAdminOne', many: 'stepper.pool.hintAdmin', oneLast: 'stepper.pool.hintAdminOneLast', manyLast: 'stepper.pool.hintAdminLast' },
} as const
// Loser's Advantage (#1063) adds a ban for every game after the first, so it has at least two games and never a key for one: with Vetoes or without.
const BAN_KEYS = {
  vetoes: { many: 'stepper.pool.hintBans', manyLast: 'stepper.pool.hintBansLast' },
  noVetoes: { many: 'stepper.pool.hintBansOnly', manyLast: 'stepper.pool.hintBansOnlyLast' },
} as const
const hintText = computed(() => {
  const numbers = hint.value
  if (!numbers) return ''
  if (numbers.bans > 0) {
    const keys = BAN_KEYS[numbers.vetoes > 0 ? 'vetoes' : 'noVetoes']
    const bans = t('stepper.pool.bans', { n: numbers.bans }, numbers.bans)
    return t(numbers.extra > 0 ? keys.manyLast : keys.many, { games: numbers.games, vetoes: numbers.vetoes, bans, needed: numbers.needed, have: numbers.have }, numbers.have)
  }
  // One key per whole sentence; the plural forms follow the count in the Pool („ist 1“ / „sind 12“), and a Game
  // count of 1 has its own key. With the Lucky Wheel the vetoes (Veto allowance × at least 2 teams) and the needed
  // games are always plural.
  const one = numbers.games === 1
  const keys = HINT_KEYS[numbers.vetoes > 0 ? 'vetoes' : 'noVetoes']
  const key = numbers.extra > 0 ? (one ? keys.oneLast : keys.manyLast) : (one ? keys.one : keys.many)
  return t(key, { games: numbers.games, vetoes: numbers.vetoes, needed: numbers.needed, have: numbers.have }, numbers.have)
})

const creating = ref(false)

function toggle(game: PoolGame) {
  draft.value = togglePoolGame(draft.value, game)
}

async function onSaved(game: GameView) {
  draft.value = addPoolGame(draft.value, game)
  creating.value = false
  toast({ tone: 'success', text: t('library.saved', { name: game.name }) })
  await refreshGameLibrary()
}

// „Das nehmen“ in the sheet's duplicate hint (#860): the game the Host already has goes into the pool, or stays there, and the sheet closes.
function onUseExisting(game: GameView) {
  draft.value = addPoolGame(draft.value, game)
  creating.value = false
}
</script>

<template>
  <div class="flex flex-col gap-[18px]">
    <PoolWarning
      v-if="liveWarning"
      :warning="liveWarning"
    />
    <!-- 25-pick-und-ban § PoolStep (G3): the pool's number against the Game count, a bar and the line that says it does not block. -->
    <NoticeBanner
      v-if="pickBanShort"
      tone="warning"
    >
      <span class="flex flex-col gap-2.5">
        <span
          data-pool-count
          class="flex flex-wrap items-baseline gap-2"
        >
          <b class="font-num text-h2 leading-none">{{ onWheel }}</b>
          <span class="text-body font-extrabold">{{ t('stepper.pool.pickBanCount', { games: gameCount }, onWheel) }}</span>
        </span>
        <span
          aria-hidden="true"
          class="block h-3 overflow-hidden rounded-pill border-2 border-current"
        >
          <span
            class="block h-full bg-current"
            :style="{ width: `${(onWheel / gameCount) * 100}%` }"
          />
        </span>
        <span class="font-bold">{{ t('stepper.pool.pickBanShort') }}</span>
      </span>
    </NoticeBanner>
    <NoticeBanner
      v-if="hint"
      tone="warning"
    >
      <b>{{ t('stepper.pool.hintTitle') }}</b> {{ hintText }}
    </NoticeBanner>

    <section class="flex flex-col gap-2">
      <h2 class="m-0 font-display text-h3 leading-tight font-normal">
        {{ t('stepper.pool.mainCount', { n: onWheel }, onWheel) }}
      </h2>
      <p
        v-if="games.length === 0"
        class="m-0 text-body text-ink-2"
      >
        {{ t('stepper.pool.empty') }}
      </p>
      <ul
        v-else
        :aria-label="t('stepper.pool.listMain')"
        class="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2"
      >
        <li
          v-for="game in games"
          :key="game.id"
          class="min-w-0"
        >
          <GameCard
            :game="game"
            :archived="game.archived"
            :notes="game.notes"
            layout="row"
          >
            <template #actions>
              <IconButton
                :icon="X"
                :label="t('stepper.pool.remove', { name: game.name })"
                tone="error"
                :size="36"
                @click="toggle(game)"
              />
            </template>
          </GameCard>
        </li>
      </ul>
    </section>

    <NoticeBanner
      v-if="bonusNote"
      tone="info"
    >
      {{ t('stepper.pool.bonusNote') }}
    </NoticeBanner>

    <GameBrowser
      v-if="library"
      v-model:filters="filters"
      compact
      fit-selects
      marks-played
      card-notes="view"
    >
      <template #notice="{ games: loaded }">
        <NoticeBanner
          v-if="following && loaded && loaded.length > 0"
          tone="info"
        >
          {{ t('stepper.pool.presetLine', { suitability: presetSuitability, players: t('library.players', { n: preset.players }) }) }}
          <template
            v-for="hidden in [hiddenCount(loaded)]"
            :key="hidden"
          >
            <template v-if="hidden > 0">
              {{ t('stepper.pool.presetHidden', { n: hidden }, hidden) }}
            </template>
          </template>
          <template #action>
            <AppButton
              variant="secondary"
              @click="filters = { ...NO_FILTERS }"
            >
              {{ t('stepper.pool.presetShowAll') }}
            </AppButton>
          </template>
        </NoticeBanner>
      </template>
      <template #toolbar>
        <AppButton
          variant="secondary"
          size="lg"
          @click="creating = true"
        >
          <template #icon>
            <AppIcon :icon="Plus" />
          </template>
          {{ t('stepper.pool.create') }}
        </AppButton>
      </template>
      <template #card-actions="{ game }">
        <IconButton
          v-if="pooled.has(game.id)"
          :icon="X"
          :label="t('stepper.pool.remove', { name: game.name })"
          tone="error"
          @click="toggle(game)"
        />
        <IconButton
          v-else
          :icon="Plus"
          :label="t('stepper.pool.add', { name: game.name })"
          @click="toggle(game)"
        />
      </template>
    </GameBrowser>
    <NoticeBanner
      v-else
      tone="warning"
    >
      {{ t('stepper.pool.noLibrary') }}
    </NoticeBanner>

    <AppSheet
      v-if="library"
      :open="creating"
      :title="t('stepper.pool.create')"
      @close="creating = false"
    >
      <GameForm
        offer-existing
        @saved="onSaved"
        @use-existing="onUseExisting"
      />
    </AppSheet>
  </div>
</template>
