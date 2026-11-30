<script setup lang="ts">
import { Check } from '@lucide/vue'
import { NO_FILTERS, canSeeLibrary, type GameFilters, type PoolGame } from '~~/shared/game'

// The Host sets the next game (#228, 02-components § NextGamePicker, screen 15 „Admin-Wahl“): a sheet that lists the games
// still left in the Game pool first, then the library search the app already has (GameBrowser, the one search). The Host
// picks a game, then sets it from the bar at the bottom; the sheet closes once the server took it (the page's `pick` resolves
// to whether it did). A Host without the library permission sees the pool only. A game set from the pool leaves it, a game from the
// library never joins it (the server decides which; nothing here differs). A game banned under Loser's Advantage (#1063) is no game left in the pool, and in
// the library its card says „Gebannt“ in the place of the select button.
const props = defineProps<{
  open: boolean
  /** The games of the Game pool that are still left, whole (the Host's pool view). */
  pool: PoolGame[]
  /** True while the request runs. */
  busy: boolean
  /** Whether some Party has a Veto left (#232, #1049): then the Host decides with a switch whether the Parties may veto the game. */
  vetoSwitch?: boolean
  /** Whether the switch is on when the sheet opens: under Host pick, where the Veto is the normal case; off under the Lucky Wheel (#1049). */
  vetoByDefault?: boolean
  /** The games a ban took out of the Event (#1063, decision 26, `setGame.banned`): the library lists them without a way to set them, as the server refuses them. */
  banned?: readonly string[]
  /** Under Loser's Pick while a Party picks (#1064, 24-aufholjagd § NextGamePicker C6): the line that says the set ends that pick; none otherwise. */
  interrupts?: string | null
  /**
   * Pick & Ban (#1070, 25-pick-und-ban § NextGamePicker): the waiting picks, whole, listed first with the tag „Wartet“; `pool` then holds the open games,
   * tagged „Offen“. Null in every other mode, and while the game that decides a Tie is still to be played, when no waiting pick is offered.
   */
  waiting?: PoolGame[] | null
  /** „Spiel starten“ (#1070, frame D1): the sheet lists the waiting picks alone, no pool and no library, and its button starts the chosen one. */
  waitingOnly?: boolean
}>()

const emit = defineEmits<{ close: [], pick: [gameId: string, vetoAllowed: boolean] }>()

const { t } = useI18n()
// The Host's Event notes by game id (#732) are the Event page's context's (#821): each game's notes button shows its entry above the Game notes.
const { notesOf: eventNotesOf } = useEventNotes()
const user = useAuthUser()
const library = computed(() => canSeeLibrary(user.value))
const filters = ref<GameFilters>({ ...NO_FILTERS })
const chosen = ref<{ id: string, name: string } | null>(null)
const vetoAllowed = ref(props.vetoByDefault)

// A sheet that opens again starts with nothing picked and the Veto as the mode has it by default.
watch(() => props.open, (open) => {
  if (open) {
    chosen.value = null
    vetoAllowed.value = props.vetoByDefault
    filters.value = { ...NO_FILTERS }
  }
})

const isChosen = (id: string) => chosen.value?.id === id
const pickBan = computed(() => props.waiting != null)
/** The sections of the sheet: the waiting picks under Pick & Ban, then the pool (its open games there), each with its heading and tag. */
const sections = computed(() => [
  ...(props.waiting && (props.waitingOnly || props.waiting.length > 0) ? [{ key: 'waiting', games: props.waiting, heading: t('nextGame.waitingCount', { n: props.waiting.length }), list: t('nextGame.waitingList'), tag: t('nextGame.tagWaiting'), empty: null }] : []),
  ...(props.waitingOnly
    ? []
    : [{ key: 'pool', games: props.pool, heading: t(pickBan.value ? 'nextGame.openCount' : 'nextGame.poolCount', { n: props.pool.length }), list: t('nextGame.poolList'), tag: pickBan.value ? t('nextGame.tagOpen') : null, empty: t('nextGame.poolEmpty') }]),
])
const line = computed(() => props.interrupts ?? (props.waitingOnly ? t('nextGame.waitingText') : pickBan.value ? t('nextGame.pickBanText') : null))
</script>

<template>
  <AppSheet
    :open="open"
    :title="t(waitingOnly ? 'nextGame.waitingTitle' : 'nextGame.title')"
    @close="emit('close')"
  >
    <p
      v-if="line"
      data-interrupts
      class="m-0 text-[14px] font-semibold text-pretty text-ink-2"
    >
      {{ line }}
    </p>
    <section
      v-for="section in sections"
      :key="section.key"
      :data-section="section.key"
      class="flex flex-col gap-2"
    >
      <h3 class="m-0 text-[15px] font-extrabold">
        {{ section.heading }}
      </h3>
      <p
        v-if="section.games.length === 0 && section.empty"
        class="m-0 text-[14px] text-ink-2"
      >
        {{ section.empty }}
      </p>
      <ul
        v-else-if="section.games.length > 0"
        :aria-label="section.list"
        class="m-0 flex list-none flex-col gap-2 p-0"
      >
        <li
          v-for="game in section.games"
          :key="game.id"
          class="min-w-0"
        >
          <GameCard
            :game="game"
            :notes="game.notes"
            :event-notes="eventNotesOf(game.id)"
            layout="row"
          >
            <template #actions>
              <span
                v-if="section.tag"
                data-tag
                class="inline-flex h-6 items-center rounded-pill border-2 border-line px-2 text-[12px] font-extrabold whitespace-nowrap"
                :class="section.key === 'waiting' ? 'bg-primary text-on-primary' : 'bg-paper-2 text-ink'"
              >{{ section.tag }}</span>
              <IconButton
                :icon="Check"
                :label="t(isChosen(game.id) ? 'nextGame.selected' : 'nextGame.select', { name: game.name })"
                :tone="isChosen(game.id) ? 'success' : undefined"
                :pressed="isChosen(game.id)"
                @click="chosen = { id: game.id, name: game.name }"
              />
            </template>
          </GameCard>
        </li>
      </ul>
    </section>

    <section
      v-if="library && !waitingOnly"
      class="flex flex-col gap-2"
    >
      <h3 class="m-0 text-[15px] font-extrabold">
        {{ t('nextGame.library') }}
      </h3>
      <GameBrowser
        v-model:filters="filters"
        compact
        card-notes="view"
        :event-notes-of="eventNotesOf"
      >
        <template #card-actions="{ game }">
          <span
            v-if="banned?.includes(game.id)"
            class="inline-flex h-8 items-center rounded-pill border-2 border-dashed border-ink-3 bg-paper-2 px-2.5 text-[12px] font-extrabold text-ink-2"
          >{{ t('catchup.ban.out') }}</span>
          <IconButton
            v-else
            :icon="Check"
            :label="t(isChosen(game.id) ? 'nextGame.selected' : 'nextGame.select', { name: game.name })"
            :tone="isChosen(game.id) ? 'success' : undefined"
            :pressed="isChosen(game.id)"
            @click="chosen = { id: game.id, name: game.name }"
          />
        </template>
      </GameBrowser>
    </section>

    <template #footer>
      <ToggleSwitch
        v-if="vetoSwitch"
        v-model="vetoAllowed"
        :label="t('nextGame.vetoAllowed')"
        :help="t('nextGame.vetoAllowedHelp')"
        class="mb-2"
      />
      <div class="flex items-center gap-3">
        <p class="m-0 flex min-w-0 flex-1 flex-col leading-tight">
          <b class="truncate text-[15px]">{{ chosen?.name ?? t('nextGame.choose') }}</b>
          <span
            v-if="chosen"
            class="text-[12px] text-ink-2"
          >{{ t('nextGame.chosen') }}</span>
        </p>
        <!-- A natively disabled button has no look of its own in AppButton (only aria-disabled does), so the dashed look is set here (#228). -->
        <AppButton
          :disabled="chosen === null || busy"
          class="disabled:border-dashed disabled:border-ink-3 disabled:bg-paper-2 disabled:text-ink-3 disabled:shadow-none"
          @click="chosen && emit('pick', chosen.id, vetoSwitch && vetoAllowed)"
        >
          {{ t(waitingOnly ? 'nextGame.waitingConfirm' : 'nextGame.confirm') }}
        </AppButton>
      </div>
    </template>
  </AppSheet>
</template>
