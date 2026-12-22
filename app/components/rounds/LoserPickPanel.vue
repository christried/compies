<script setup lang="ts">
import { Check } from '@lucide/vue'
import { joinNames } from '~/utils/common/list'
import type { ComponentPublicInstance } from 'vue'
import { describeGame } from '~/utils/library/describe-game'
import { gameCover } from '~/utils/library/game-cover'
import { pickActing } from '~/utils/rounds/catchup-acting'
import { catchupForm } from '~/utils/rounds/catchup-copy'
import { catchupStamp, MARK_CARD_CLASS, pickFlip } from '~/utils/rounds/catchup-motion'
import { pickStage } from '~/utils/rounds/pick-stage'
import { opensWindow } from '~~/shared/rounds'
import type { BoardTeam, EventView, MemberView } from '~~/shared/event'
import type { PickView, ResultView, StandingView, VetoView } from '~~/shared/stage'
import { PawnsIcon, WheelIcon } from '~/utils/common/memphis-icons'

// The pick of Loser's Pick on the stage (#1064, spec #1060 stories 25 to 33 and 37, 24-aufholjagd § LoserPickPanel, frames B1 to B10), in the
// AufholjagdBlock shell. The Event read's pick turn (`picks`, #665) and the Vetoes' window decide its state (`pickStage`):
// - `pick`: a Player of the one Trailing Party (`own.rejection` null) sees the whole Game pool as cards, the games still in it markable one at a time
//   (a radio group with a roving tabindex), the played ones stamped „Gespielt“ and a vetoed one „Veto“, and holds „{Spiel} wählen“. Passing is not
//   offered (24-aufholjagd Decisions 4): a Party that does not pick waits for the Host. Everyone else sees which Party picks and that it thinks, and
//   whether a Veto comes after (`opensWindow`: only when a Party other than the picker has one left; no „60 Sekunden“, decision 17). After a Veto the
//   same Party picks again, and the pill counts the pick.
// - `chosen`: the pick's Veto window runs; the block says who picked what, the picking Party that it has no Veto on its own pick (the Veto window
//   below runs as for every draw).
// - `wheel`: nobody picks alone (before the first Result, everyone level, several trailing), so the Lucky Wheel beside the block decides.
// A Party is named by its face (useParties), never the Player who pressed (story 37); a lost race is the server's refusal, which `pick` toasts. A mark
// stays on the device (decision 5).
// A card and the pick's result show the game's players as a game card counts them (`describeGame`); a game has no play time, so there is none.
// On a phone the hold stands in the action bar above the tab bar (CatchupActionBar). What this page sees happen moves (24-aufholjagd § 04-motion
// addition): the pick of the game marked here flips that card into the result's cover, and a card that a Veto took out gets its „Veto“ stamp. A
// state the page finds on a load plays nothing.
const props = defineProps<{
  picks: PickView
  /** The Vetoes of the read: every Party's Vetoes left (does a Veto come after the pick?) and the pick's window once it is made. */
  vetoes: VetoView | null
  /** The games left in the Game pool (`wheel.slices`): the ones that can be picked. */
  slices: readonly { id: string, name: string }[]
  /** The Game pool (`EventView.pool`, open to every Member in this mode): the cards, in the pool's order. */
  pool: EventView['pool']
  /** The Results so far: a card of a played game says „Gespielt“, any other game no longer in the pool was vetoed. */
  results: readonly Pick<ResultView, 'game'>[]
  /** The Standings, for the points of the Parties that trail together. */
  standings: readonly StandingView[] | null
  members: readonly MemberView[]
  teams: readonly BoardTeam[]
  isHost: boolean
  /** Picks the game for the viewer's Party; resolves to whether the server took it (the hold drains on false). */
  pick: (gameId: string) => Promise<boolean>
}>()

const { t } = useI18n()
const { ffa, faceOf } = useParties(() => props.teams)

const stage = computed(() => pickStage(props.picks, props.vetoes))
const ownTeam = computed(() => props.picks.own?.team ?? null)
/** The viewer's Party picks now. */
const acting = computed(() => pickActing(props.picks, props.vetoes))
const emphasis = computed(() => (acting.value ? 'act' : stage.value === 'chosen' ? 'result' : 'wait'))
const form = (key: string) => catchupForm(key, ffa.value)
const nameOf = (team: number) => faceOf(team).name

const picker = computed(() => props.picks.picker ?? 0)
const again = computed(() => stage.value === 'pick' && props.picks.vetoed > 0)
const pill = computed(() => (again.value ? t('catchup.pick.attempt', { n: props.picks.vetoed + 1 }) : null))
const left = computed(() => props.vetoes?.left ?? [])
/** A Veto can come after the pick: a Party other than the picker has one left. */
const vetoAfter = computed(() => opensWindow(left.value, picker.value))
/** The viewer's own Party has a Veto left for the pick of another. */
const ownVeto = computed(() => ownTeam.value !== null && ownTeam.value !== picker.value && (left.value[ownTeam.value - 1] ?? 0) > 0)
/** A Member without a Party who is not the Host: told why they only watch. */
const stands = computed(() => props.picks.own === null && !props.isHost)

// The chosen state: the pick's window draw, its Party and whether the viewer is in it.
const draw = computed(() => props.vetoes?.draw ?? null)
const chooser = computed(() => draw.value?.team ?? 0)
const ownPick = computed(() => props.vetoes?.own?.rejection === 'own_pick')

const playedIds = computed(() => new Set(props.results.map(result => result.game.id)))
const tied = computed(() => props.picks.trailing)

const title = computed(() => {
  switch (stage.value) {
    case 'chosen': return ownPick.value ? t(form('catchup.pick.chosenWeTitle')) : t(form('catchup.pick.chosenTitle'), { party: nameOf(chooser.value) })
    case 'wheel': return t('catchup.pick.wheelTitle')
    default:
      if (acting.value) return again.value ? t(form('catchup.pick.againTitle')) : t(form('catchup.pick.weTitle'), { n: props.picks.number })
      return t(form(again.value ? 'catchup.pick.theyAgainTitle' : 'catchup.pick.theyTitle'), { party: nameOf(picker.value) })
  }
})

const text = computed(() => {
  switch (stage.value) {
    case 'chosen':
      if (ownPick.value) return t(form('catchup.pick.chosenWe'))
      return props.vetoes?.own?.rejection === null ? t(form('catchup.pick.chosenOther')) : t('catchup.pick.chosenStands')
    case 'wheel':
      if (tied.value.length > 1) return t('catchup.pick.wheelTied', { parties: joinNames(tied.value.map(nameOf)), n: props.picks.number })
      return props.results.length === 0 ? t('catchup.pick.wheelFirst') : t('catchup.pick.wheelLevel', { n: props.picks.number })
    default: {
      if (acting.value) {
        if (again.value) return t(form('catchup.pick.againText'))
        return t(form(vetoAfter.value ? 'catchup.pick.weText' : 'catchup.pick.weTextNoVeto'))
      }
      const party = nameOf(picker.value)
      const lead = again.value ? t(form('catchup.pick.theyAgainText'), { party }) : t(form('catchup.pick.theyText'), { party, n: props.picks.number })
      const after = ownVeto.value ? t(form('catchup.pick.afterOwn')) : props.picks.own === null && vetoAfter.value ? t('catchup.pick.afterOthers') : ''
      return after ? `${lead} ${after}` : lead
    }
  }
})

const pointsOf = (team: number) => props.standings?.find(standing => standing.team === team)?.points ?? 0

// The cards: the Game pool in its order, without an Archived game (it is not in the pool's play); a game that left the pool is played or vetoed.
type Card = { id: string, name: string, cover: string | null, players: string | null, state: 'open' | 'played' | 'vetoed' }
const playersOf = (game: { playersMin?: number | null, playersMax?: number | null }) => describeGame({ playersMin: game.playersMin ?? null, playersMax: game.playersMax ?? null, suitabilities: [] }, t).playersCompact
const cards = computed((): Card[] => {
  const open = new Set(props.slices.map(slice => slice.id))
  const games = props.pool?.filter(game => !('archived' in game && game.archived)) ?? props.slices.map(slice => ({ ...slice, imageUrl: null, youtubeId: null, playersMin: null, playersMax: null }))
  return games.map(game => ({
    id: game.id,
    name: game.name,
    cover: gameCover(game),
    players: playersOf(game),
    state: open.has(game.id) ? 'open' : playedIds.value.has(game.id) ? 'played' : 'vetoed',
  }))
})
const openCards = computed(() => cards.value.filter(card => card.state === 'open'))
const STAMP = {
  played: { key: 'catchup.pick.stampPlayed', aria: 'catchup.pick.ariaPlayed', classes: 'bg-surface text-ink' },
  vetoed: { key: 'catchup.pick.stampVetoed', aria: 'catchup.pick.ariaVetoed', classes: 'bg-hot text-on-hot' },
} as const
/** A card's name; a game that left the pool says why in it („Nebelhafen, gespielt“), as its stamp is decoration. */
const labelOf = (card: Card) => (card.state === 'open' ? card.name : t(STAMP[card.state].aria, { game: card.name }))

const marked = ref<string | null>(null)
// A mark on a game that left the pool (a refetch after a Veto) is dropped.
const chosen = computed(() => openCards.value.find(card => card.id === marked.value) ?? null)
const cardRefs = ref<Record<string, HTMLElement>>({})
const focusId = computed(() => chosen.value?.id ?? openCards.value[0]?.id ?? null)
function mark(id: string) {
  marked.value = id
  nextTick(() => cardRefs.value[id]?.focus())
}
function onCardKey(event: KeyboardEvent, id: string) {
  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
  if (step === 0) return
  event.preventDefault()
  const list = openCards.value
  const index = list.findIndex(card => card.id === id)
  const next = list[(index + step + list.length) % list.length]
  if (next) mark(next.id)
}
const holdAction = () => (chosen.value ? props.pick(chosen.value.id) : Promise.resolve(false))

const pickedCover = computed(() => (draw.value?.game ? gameCover(draw.value.game) : null))
const pickedPlayers = computed(() => (draw.value?.game ? playersOf(draw.value.game) : null))

// The pick of the game marked here lands: before the render that shows the result, the marked card's box is read; after it, the result's cover flips
// from there to its place. Another game than the one marked (a teammate's) has no card to come from.
const block = useTemplateRef<ComponentPublicInstance>('block')
const rootOf = () => block.value?.$el as Element | undefined
let flipFrom: DOMRect | null = null
watch(stage, (now, before) => {
  const card = marked.value ? cardRefs.value[marked.value] : undefined
  flipFrom = before === 'pick' && now === 'chosen' && card && draw.value?.game?.id === marked.value ? card.getBoundingClientRect() : null
}, { flush: 'pre' })
watch(stage, () => {
  const from = flipFrom
  flipFrom = null
  const cover = from ? rootOf()?.querySelector('[data-picked-cover]') : null
  if (from && cover) pickFlip(cover, from, cover.getBoundingClientRect())
}, { flush: 'post' })

// A card that a Veto took out while this page watched gets its „Veto“ stamp, once the cards show it (the Party that picks again sees them).
const vetoedIds = computed(() => cards.value.filter(card => card.state === 'vetoed').map(card => card.id))
const seenVetoed = new Set(vetoedIds.value)
watch([vetoedIds, acting], ([ids]) => {
  const root = rootOf()
  for (const id of ids.filter(id => !seenVetoed.has(id))) {
    const stamp = root?.querySelector(`[data-card="${id}"] [data-stamp]`)
    if (!stamp) continue
    seenVetoed.add(id)
    catchupStamp(stamp)
  }
}, { flush: 'post' })
</script>

<template>
  <AufholjagdBlock
    ref="block"
    :kicker="t('catchup.kicker.pick')"
    :icon="stage === 'wheel' ? WheelIcon : Check"
    :title="title"
    :text="text"
    :pill="pill"
    :emphasis="emphasis"
    tone="primary"
  >
    <!-- The picking Party's choice: the whole Game pool, four columns from md, two on a phone. -->
    <div
      v-if="acting"
      role="radiogroup"
      :aria-label="t('catchup.pick.gridAria')"
      class="grid grid-cols-2 gap-3 md:grid-cols-4"
    >
      <template
        v-for="card in cards"
        :key="card.id"
      >
        <button
          v-if="card.state === 'open'"
          :ref="element => { if (element) cardRefs[card.id] = element as HTMLElement }"
          type="button"
          role="radio"
          :aria-label="labelOf(card)"
          :aria-checked="marked === card.id ? 'true' : 'false'"
          :tabindex="card.id === focusId ? 0 : -1"
          class="relative flex min-w-0 flex-col overflow-hidden rounded-[14px] bg-surface text-left text-ink focus-visible:focus-ring"
          :class="[MARK_CARD_CLASS, marked === card.id ? '-translate-y-0.5 border-[3px] border-focus shadow-card motion-reduce:translate-y-0 reduced:translate-y-0' : 'border-2 border-line shadow-sm']"
          @click="mark(card.id)"
          @keydown="onCardKey($event, card.id)"
        >
          <PickCardFace :card="card" />
          <span
            v-if="marked === card.id"
            aria-hidden="true"
            class="absolute top-2 right-2 grid size-[30px] place-items-center rounded-pill border-2 border-line bg-primary text-on-primary"
          >
            <AppIcon
              :icon="Check"
              :size="16"
            />
          </span>
        </button>
        <div
          v-else
          :data-card="card.id"
          role="radio"
          aria-checked="false"
          aria-disabled="true"
          :aria-label="labelOf(card)"
          class="relative flex min-w-0 flex-col overflow-hidden rounded-[14px] border-2 border-dashed border-ink-3 bg-paper-2 text-ink-2"
        >
          <div class="opacity-45">
            <PickCardFace :card="card" />
          </div>
          <span
            data-stamp
            aria-hidden="true"
            class="absolute top-[30%] left-1/2 inline-flex h-[30px] -translate-x-1/2 -rotate-8 items-center rounded-[8px] border-[2.5px] border-line px-3 font-display text-[17px] shadow-sm"
            :class="STAMP[card.state].classes"
          >{{ t(STAMP[card.state].key) }}</span>
        </div>
      </template>
    </div>

    <!-- Everyone else while a Party picks: the Party that thinks. -->
    <div
      v-else-if="stage === 'pick'"
      :data-party="picker"
      class="flex flex-wrap items-center gap-3 rounded-[14px] border-2 border-edge bg-paper-2 p-3"
    >
      <CatchupThinking
        :team="picker"
        :members="members"
        :teams="teams"
      />
    </div>

    <!-- The pick, while its Veto window runs: the game and the Party that picked it, never the Player. -->
    <div
      v-else-if="stage === 'chosen' && draw?.game"
      class="flex items-center gap-3 rounded-[14px] border-2 border-edge bg-paper-2 p-3"
    >
      <img
        v-if="pickedCover"
        :src="pickedCover"
        data-picked-cover
        alt=""
        class="h-14 w-[84px] flex-none rounded-[12px] border-[2.5px] border-edge object-cover md:h-[72px] md:w-28"
      >
      <span
        v-else
        data-picked-cover
        aria-hidden="true"
        class="grid h-14 w-[84px] flex-none place-items-center rounded-[12px] border-[2.5px] border-edge bg-paper md:h-[72px] md:w-28"
      >
        <AppIcon
          :icon="Check"
          :size="24"
        />
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <b class="text-[18px] font-extrabold [overflow-wrap:anywhere]">{{ draw.game.name }}</b>
        <span class="flex flex-wrap items-center gap-x-1.5 text-[13px] font-bold text-ink-2">
          <template v-if="pickedPlayers">
            <span
              data-players
              class="inline-flex items-center gap-1"
            ><AppIcon
              :icon="PawnsIcon"
              :size="13"
            />{{ pickedPlayers }}</span>
            <span aria-hidden="true">·</span>
          </template>
          <span>{{ t('catchup.pick.by', { party: nameOf(chooser) }) }}</span>
        </span>
      </div>
    </div>

    <!-- The wheel's turn with Parties that trail together: one row each, with its points. -->
    <ul
      v-else-if="stage === 'wheel' && tied.length > 1"
      class="m-0 flex list-none flex-col gap-2 p-0"
    >
      <li
        v-for="team in tied"
        :key="team"
        :data-party="team"
        class="flex min-h-[52px] items-center gap-2.5 rounded-[12px] border-2 border-line-soft bg-paper-2 px-3 py-1.5"
      >
        <PartyMark
          :face="faceOf(team)"
          :size="26"
          :picture="28"
        />
        <b class="min-w-0 flex-1 text-[14px] font-extrabold [overflow-wrap:anywhere]">{{ nameOf(team) }}</b>
        <span class="flex-none text-[14px] font-extrabold tabular-nums">{{ t('catchup.pick.points', { n: pointsOf(team) }, pointsOf(team)) }}</span>
      </li>
    </ul>

    <p
      v-if="stage === 'pick' && !acting && stands"
      class="m-0 text-[13px] font-bold text-pretty text-ink-2"
    >
      {{ t('catchup.pick.stands') }}
    </p>

    <template
      v-if="acting"
      #actions="{ narrow }"
    >
      <div
        class="flex flex-1 flex-col"
        :class="narrow ? 'min-w-0' : 'min-w-60'"
      >
        <HoldToConfirmButton
          :label="chosen ? t('catchup.pick.hold', { game: chosen.name }) : t('catchup.pick.holdEmpty')"
          variant="primary"
          :icon="Check"
          :disabled="chosen === null"
          block
          :action="holdAction"
        />
      </div>
    </template>
  </AufholjagdBlock>
</template>
