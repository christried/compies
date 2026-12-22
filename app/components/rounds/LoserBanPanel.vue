<script setup lang="ts">
import { Ban, Check, X } from '@lucide/vue'
import { isOwn } from '~/utils/board/party-face'
import { joinNames } from '~/utils/common/list'
import { shownPerson } from '~/utils/common/shown-person'
import { gameCover } from '~/utils/library/game-cover'
import { banActing } from '~/utils/rounds/catchup-acting'
import { catchupForm, thinkingOf } from '~/utils/rounds/catchup-copy'
import { catchupFade, catchupStamp, MARK_CHIP_CLASS } from '~/utils/rounds/catchup-motion'
import { sliceFill } from '~/utils/rounds/wheel-look'
import type { BoardTeam, EventView, MemberView } from '~~/shared/event'
import type { BanView } from '~~/shared/stage'
import type { ComponentPublicInstance } from 'vue'

// The ban of Loser's Advantage on the stage (#1063, spec #1060 stories 7 to 11 and 37, 24-aufholjagd § LoserBanPanel, frames A1 to A8), in the
// AufholjagdBlock shell. The Event read's ban turn (`bans`, #666) decides everything: a Player whose Party trails and may ban now (`own.rejection`
// null) marks one of the wheel's games (radio chips in the slices' order and colours) and holds „{Spiel} bannen“, or taps „Kein Ban“; everyone else
// sees which Party bans and that it thinks, never what it marked (a mark stays on the device, decision 5). Several Trailing Parties ban at the same
// time, each once (decision 3): a game one of them banned shows struck among the chips. Once every Party decided, the block shows what was banned or
// passed until the spin. A Party is named by its face (useParties), never the Player who pressed (story 37); a lost race is the server's refusal,
// which `ban` toasts. A banned game's cover shows only from the pool a viewer may read (decision 14), else the name alone.
// On a phone the hold and „Kein Ban“ stand in the action bar above the tab bar, „Kein Ban“ first (CatchupActionBar). A ban or a pass this page sees
// happen lands (24-aufholjagd § 04-motion addition): the Party's result fades in where the chips or its thinking stood, and its stamp lands; a state the
// page finds on a load plays nothing.
const props = defineProps<{
  bans: BanView
  /** The games on the wheel in slice order (`wheel.slices`): the chips and their dots' colours. */
  slices: readonly { id: string, name: string }[]
  members: readonly MemberView[]
  teams: readonly BoardTeam[]
  isHost: boolean
  /** The Game pool as this viewer reads it (`EventView.pool`), for a banned game's cover; null when the viewer may not see it. */
  pool: EventView['pool']
  /** Bans the game for the viewer's Party; resolves to whether the server took it (the hold drains on false). */
  ban: (gameId: string) => Promise<boolean>
  /** „Kein Ban“ for the viewer's Party. */
  pass: () => Promise<boolean>
}>()

const { t } = useI18n()
const { ffa, faceOf } = useParties(() => props.teams)

const parties = computed(() => props.bans.parties)
const openParties = computed(() => parties.value.filter(party => party.state === 'open'))
const ownTeam = computed(() => props.bans.own?.team ?? null)
/** The viewer's Party trails and may ban or pass now. */
const acting = computed(() => banActing(props.bans))
const emphasis = computed(() => (acting.value ? 'act' : openParties.value.length > 0 ? 'wait' : 'result'))

// A deleted Host reads „Gelöschtes Konto“ (shownPerson), as every person a read sends.
const hostName = computed(() => {
  const host = props.members.find(member => member.isHost)
  return host ? shownPerson(host, t).name : ''
})
const nameOf = (team: number) => faceOf(team).name
const names = (teams: number[]) => joinNames(teams.map(nameOf))
const thenSpins = computed(() => (props.isHost ? t('catchup.thenYouSpin') : t('catchup.thenHostSpins', { host: hostName.value })))
const form = (key: string) => catchupForm(key, ffa.value)

/** The banned games of this turn, in the Parties' order. */
const bannedGames = computed(() => parties.value.flatMap(party => (party.game ? [party.game] : [])))

const title = computed(() => {
  if (acting.value) return t(form('catchup.ban.weTitle'))
  const waiting = openParties.value
  if (waiting.length === 1) return t(form('catchup.ban.theyTitle'), { party: nameOf(waiting[0]!.team) })
  if (waiting.length > 1) return t('catchup.ban.tiedTitle', { parties: names(waiting.map(party => party.team)) })
  const games = bannedGames.value
  return games.length > 0 ? t('catchup.ban.doneTitle', { games: joinNames(games.map(game => game.name)) }, games.length) : t('catchup.ban.passedTitle')
})

const text = computed(() => {
  if (acting.value) {
    const others = parties.value.filter(party => party.team !== ownTeam.value).map(party => party.team)
    if (others.length > 0) return t(form('catchup.ban.weTied'), { parties: names(others), thenSpins: thenSpins.value })
    return t(form('catchup.ban.weText'), { spins: props.isHost ? t('catchup.youSpin') : t('catchup.hostSpins', { host: hostName.value }) })
  }
  const waiting = openParties.value
  if (waiting.length === 1 && parties.value.length === 1) return t(form('catchup.ban.theyText'), { party: nameOf(waiting[0]!.team), thenSpins: thenSpins.value })
  if (waiting.length > 0) return t('catchup.ban.tiedText', { thenSpins: thenSpins.value })
  const left = props.slices.length
  return `${t('catchup.ban.left', { n: left }, left)} ${props.isHost ? t('catchup.ban.nextYou') : t('catchup.ban.next', { host: hostName.value })}`
})

/** Whom the Stands are told why they only watch: a Member without a Party who is not the Host. */
const stands = computed(() => emphasis.value === 'wait' && props.bans.own === null && !props.isHost)

// A row's „überlegen“ line, the one CatchupThinking shows in a Party's card.
const thinking = (team: number) => thinkingOf(team, props.members, { ffa: ffa.value, partyName: nameOf(team) }, t).line

const coverOf = (gameId: string) => {
  const game = props.pool?.find(entry => entry.id === gameId)
  return game ? gameCover(game) : null
}

// The chips: the wheel's games, marked one at a time (a radio group with a roving tabindex: the arrows move the mark), and a game another Trailing Party banned
// in this turn at the end, struck and not markable.
const marked = ref<string | null>(null)
const chosen = computed(() => props.slices.find(slice => slice.id === marked.value) ?? null)
const chipRefs = ref<HTMLElement[]>([])
const focusIndex = computed(() => Math.max(0, props.slices.findIndex(slice => slice.id === marked.value)))
function mark(index: number) {
  const slice = props.slices[index]
  if (!slice) return
  marked.value = slice.id
  nextTick(() => chipRefs.value[index]?.focus())
}
function onChipKey(event: KeyboardEvent, index: number) {
  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
  if (step === 0) return
  event.preventDefault()
  mark((index + step + props.slices.length) % props.slices.length)
}

// A Party that decided while this page watched: its result fades in and its stamp lands. Only a change from „open“ counts, so a load plays nothing.
const block = useTemplateRef<ComponentPublicInstance>('block')
watch(() => parties.value.map(party => [party.team, party.state] as const), (now, before) => {
  const root = block.value?.$el as Element | undefined
  if (!root) return
  for (const [team, state] of now) {
    if (state === 'open' || before.find(([was]) => was === team)?.[1] !== 'open') continue
    const result = root.querySelector(`[data-party="${team}"]`)
    if (!result) continue
    catchupFade(result)
    const stamp = result.querySelector('[data-stamp]')
    if (stamp) catchupStamp(stamp)
  }
}, { flush: 'post' })

const holdAction = () => (chosen.value ? props.ban(chosen.value.id) : Promise.resolve(false))
const passing = ref(false)
async function passTurn() {
  if (passing.value) return
  passing.value = true
  try {
    await props.pass()
  }
  finally {
    passing.value = false
  }
}
</script>

<template>
  <AufholjagdBlock
    ref="block"
    :kicker="t('catchup.kicker.ban')"
    :icon="emphasis === 'result' && bannedGames.length === 0 ? Check : Ban"
    :title="title"
    :text="text"
    :emphasis="emphasis"
    :turn-runs="openParties.length > 0"
    tone="hot"
  >
    <!-- The acting Party's choice: the wheel's games, two columns on every width. -->
    <div
      v-if="acting"
      role="radiogroup"
      :aria-label="t('catchup.ban.gridAria')"
      class="grid grid-cols-2 gap-2"
    >
      <button
        v-for="(slice, index) in slices"
        :key="slice.id"
        ref="chipRefs"
        type="button"
        role="radio"
        :aria-checked="marked === slice.id ? 'true' : 'false'"
        :tabindex="index === focusIndex ? 0 : -1"
        class="flex min-h-12 min-w-0 items-center gap-2.5 rounded-md border-line py-1.5 pr-2.5 pl-3 text-left focus-visible:focus-ring"
        :class="[MARK_CHIP_CLASS, marked === slice.id ? 'border-[3px] bg-hot text-on-hot shadow-btn' : 'border-2 bg-surface text-ink']"
        @click="mark(index)"
        @keydown="onChipKey($event, index)"
      >
        <span
          aria-hidden="true"
          class="size-[18px] flex-none rounded-pill border-2 border-line"
          :style="{ background: sliceFill(index, slices.length) }"
        />
        <span class="min-w-0 flex-1 text-body leading-tight font-extrabold hyphens-auto [overflow-wrap:break-word]">{{ slice.name }}</span>
        <span
          v-if="marked === slice.id"
          aria-hidden="true"
          class="hidden size-[26px] flex-none place-items-center rounded-pill border-2 border-line bg-surface text-ink md:grid"
        >
          <AppIcon
            :icon="Ban"
            :size="14"
          />
        </span>
      </button>
      <div
        v-for="game in bannedGames"
        :key="`out-${game.id}`"
        role="radio"
        aria-checked="false"
        aria-disabled="true"
        class="flex min-h-12 min-w-0 items-center gap-2.5 rounded-md border-2 border-dashed border-ink-3 bg-paper-2 py-1.5 pr-2.5 pl-3 text-ink-2"
      >
        <span
          aria-hidden="true"
          class="size-[18px] flex-none rounded-pill border-2 border-dashed border-ink-3"
        />
        <span class="min-w-0 flex-1 text-body leading-tight font-extrabold line-through hyphens-auto [overflow-wrap:break-word]">{{ game.name }}</span>
        <span class="flex-none text-caption font-extrabold">{{ t('catchup.ban.out') }}</span>
      </div>
    </div>

    <!-- One Party: its card. While it thinks: its mark, its Players and the static dots (nothing loops); once decided: the banned game or „Kein Ban“. -->
    <template v-else-if="parties.length === 1">
      <div
        v-for="party in parties"
        :key="party.team"
        :data-party="party.team"
        class="flex flex-wrap items-center gap-3 rounded-lg border-2 border-edge bg-paper-2 p-3"
      >
        <CatchupThinking
          v-if="party.state === 'open'"
          :team="party.team"
          :members="members"
          :teams="teams"
        />
        <template v-else>
          <img
            v-if="party.game && coverOf(party.game.id)"
            :src="coverOf(party.game.id)!"
            alt=""
            class="size-16 flex-none rounded-md border-[2.5px] border-edge object-cover opacity-55"
          >
          <span
            v-else
            aria-hidden="true"
            class="grid size-16 flex-none place-items-center rounded-md border-[2.5px] border-edge bg-paper font-display text-h2"
            :class="party.game ? 'opacity-55' : ''"
          >
            <AppIcon
              v-if="party.game"
              :icon="Ban"
              :size="26"
            />
            <template v-else>{{ slices.length }}</template>
          </span>
          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <b
              v-if="party.game"
              data-banned-game
              class="text-h4 font-extrabold line-through [overflow-wrap:anywhere]"
            >{{ party.game.name }}</b>
            <b
              v-else
              class="text-h4 font-extrabold"
            >{{ t('catchup.ban.keep', { n: slices.length }, slices.length) }}</b>
            <span class="text-small font-bold text-ink-2">
              {{ party.game ? t('catchup.ban.by', { party: nameOf(party.team) }) : t('catchup.ban.passedBy', { party: nameOf(party.team) }) }}
            </span>
          </div>
          <span
            data-stamp
            class="inline-flex h-[34px] flex-none -rotate-8 items-center gap-1.5 rounded-sm border-[2.5px] border-line px-3.5 font-display text-h4 shadow-sm"
            :class="party.game ? 'bg-hot text-on-hot' : 'bg-surface text-ink'"
          >
            <AppIcon
              :icon="party.game ? Ban : Check"
              :size="16"
            />{{ party.game ? t('catchup.ban.stamp') : t('catchup.ban.stampPass') }}
          </span>
        </template>
      </div>
    </template>

    <!-- Several Trailing Parties: one row each, side by side in no order, with its state. -->
    <ul
      v-else
      class="m-0 flex list-none flex-col gap-2 p-0"
    >
      <li
        v-for="party in parties"
        :key="party.team"
        :data-party="party.team"
        class="flex min-h-[52px] items-center gap-2.5 rounded-md border-2 bg-paper-2 px-3 py-1.5"
        :class="party.state === 'open' ? 'border-line' : 'border-line-soft'"
      >
        <PartyMark
          :face="faceOf(party.team)"
          :size="26"
          :picture="28"
        />
        <span class="flex min-w-0 flex-1 flex-col leading-tight">
          <span class="flex min-w-0 items-center gap-2">
            <b class="text-ui font-extrabold [overflow-wrap:anywhere]">{{ nameOf(party.team) }}</b>
            <YouTag v-if="isOwn(faceOf(party.team))" />
          </span>
          <span class="text-caption font-bold text-ink-2">
            <template v-if="party.state === 'open'">{{ thinking(party.team) }}</template>
            <template v-else-if="party.game">{{ t('catchup.ban.rowBanned', { game: party.game.name }) }}</template>
            <template v-else>{{ t('catchup.ban.rowPassed') }}</template>
          </span>
        </span>
        <span
          v-if="party.state !== 'open'"
          data-stamp
          aria-hidden="true"
          class="grid size-6 flex-none place-items-center rounded-pill border-2 border-line"
          :class="party.game ? 'bg-hot text-on-hot' : 'bg-success text-on-success'"
        >
          <AppIcon
            :icon="party.game ? Ban : Check"
            :size="13"
          />
        </span>
      </li>
    </ul>

    <p
      v-if="stands"
      class="m-0 text-small font-bold text-pretty text-ink-2"
    >
      {{ t('catchup.ban.stands') }}
    </p>

    <!-- On a phone (`narrow`) the bar holds them, „Kein Ban“ first and the hold taking the rest of the row; in the block the hold comes first.
         Below 375 px „Kein Ban“ gives its icon and some padding, so the hold's label keeps to its two lines. -->
    <template
      v-if="acting"
      #actions="{ narrow }"
    >
      <template
        v-for="part in (narrow ? ['pass', 'hold'] : ['hold', 'pass'])"
        :key="part"
      >
        <div
          v-if="part === 'hold'"
          class="flex flex-1 flex-col"
          :class="narrow ? 'min-w-0' : 'min-w-60'"
        >
          <HoldToConfirmButton
            :label="chosen ? t('catchup.ban.hold', { game: chosen.name }) : t('catchup.ban.holdEmpty')"
            variant="hot"
            :icon="Ban"
            :disabled="chosen === null"
            block
            :action="holdAction"
          />
        </div>
        <AppButton
          v-else
          variant="secondary"
          size="lg"
          class="max-[375px]:px-3.5"
          :disabled="passing"
          @click="passTurn"
        >
          <AppIcon
            :icon="X"
            :size="18"
            class="max-[375px]:hidden"
          />
          {{ t('catchup.ban.pass') }}
        </AppButton>
      </template>
    </template>
  </AufholjagdBlock>
</template>
