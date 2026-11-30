<script setup lang="ts">
import { Archive, Check, Gamepad2, Hourglass, Info, Lock, Play } from '@lucide/vue'
import { reasonKey } from '~/utils/common/api-error'
import { joinNames } from '~/utils/common/list'
import { leaveInPlace, CARD_REFLOW_CLASS, unwatched } from '~/utils/common/motion'
import { gameCover } from '~/utils/library/game-cover'
import { describeGame } from '~/utils/library/describe-game'
import { drawEnd, pickIsNew, pickNewWindow, waitingLocked } from '~/utils/rounds/pick-ban-stage'
import type { EventView } from '~~/shared/event'

// „Warten aufs Spielen“ (#1070, spec #1066 stories 25 to 31, 25-pick-und-ban § WaitingPicks, frames A1 to D5): the lasting block under Pick & Ban's
// block while a Session runs. Every waiting pick with the Parties that picked it („Pick von euch und Rote Socken“), „Neu“ for ten seconds after the
// reveal (or the draw's place) that made it wait, and the games played so far, the running ones last, as a strip. The Host plays any pick in any order
// („Spielen“: the set, so it starts with its Clip and no Veto window) or takes it out of the Event after a confirm („Herausnehmen“). Both are locked
// while a turn runs or the places are drawn (`waitingLocked`), and not offered while the game that decides a Tie is still to be played (decision 4 on
// #1066); a set the read refuses otherwise (the Game count is reached, a game is being drawn) says its reason. More picks than games left get a note.
const props = defineProps<{
  view: EventView
  /** The server's time in epoch ms (useServerClock). */
  serverNow: () => number
  /** The Host plays a waiting pick (the set); resolves to whether the server took it. */
  play: (gameId: string) => Promise<boolean>
  /** The Host takes a waiting pick out of the Event; resolves to whether the server took it. */
  takeOut: (gameId: string) => Promise<boolean>
}>()

const { t } = useI18n()
const { ffa, faceOf, nameOf } = useParties(() => props.view.teams)
const headingId = useId()

const pb = computed(() => props.view.pickBan!)
const isHost = computed(() => props.view.event.isHost)
const hostName = computed(() => props.view.members.find(member => member.isHost)?.name ?? '')
const gameCount = computed(() => props.view.settings?.gameCount ?? 0)

// The clock: the lock while the places are drawn and the „Neu“ pills both end at instants the read names.
const until = computed(() => Math.max(drawEnd(pb.value) ?? 0, ...pb.value.waiting.map(pick => pickNewWindow(pick, pb.value).to)))
const ticker = useServerTicker(props.serverNow, { until: () => until.value, every: 250 })
const now = computed(() => ticker.value ?? props.serverNow())

const ownTeam = computed(() => {
  const me = props.view.members.find(member => member.id === props.view.viewerId)
  return me?.zone === 'team' ? me.team : null
})
/** „euch“ / „dir“ for the viewer's own Party, else its name. */
const partyOf = (team: number) => (team === ownTeam.value ? t(ffa.value ? 'pickBan.usFfa' : 'pickBan.us') : nameOf(team))

/** A game's name, cover and players: the pool's face (a waiting pick is in the pool), else the name a Round or Result carries. */
function gameOf(id: string) {
  const face = props.view.pool?.find(game => game.id === id)
  if (face) return { id, name: face.name, cover: gameCover(face), players: describeGame({ playersMin: face.playersMin ?? null, playersMax: face.playersMax ?? null, suitabilities: [] }, t).playersCompact }
  return { id, name: '', cover: null, players: null }
}

const items = computed(() => pb.value.waiting.map((pick) => {
  const game = gameOf(pick.gameId)
  const by = t('pickBan.waiting.by', { parties: joinNames(pick.by.map(partyOf)) })
  return { ...game, by, marks: pick.by, isNew: pickIsNew(pick, pb.value, now.value), aria: t('pickBan.waiting.aria', { game: game.name, parties: joinNames(pick.by.map(nameOf)) }) }
}))

/** The games still to start before the Game count is reached: more waiting picks than these get the note. */
const gamesLeft = computed(() => Math.max(0, gameCount.value - pb.value.started))
const overNote = computed(() => {
  const n = pb.value.waiting.length
  if (n <= gamesLeft.value) return null
  if (gamesLeft.value === 0) return t('pickBan.waiting.overNone', { games: gameCount.value }, gameCount.value)
  return t('pickBan.waiting.over', { picks: n, left: t('pickBan.waiting.overLeft', { n: gamesLeft.value }, gamesLeft.value), games: gameCount.value }, gamesLeft.value)
})

// The Host's actions: locked while a turn runs or the places are drawn, not offered for the Tie's game, and a set the read refuses says its reason.
const locked = computed(() => waitingLocked(pb.value, now.value))
const playReason = computed(() => {
  const rejection = props.view.setGame?.rejection ?? null
  return rejection === null || rejection === 'turn_running' ? null : t(reasonKey(rejection))
})
const lockLine = computed(() => (pb.value.tieGame ? t('pickBan.waiting.tieLocked') : locked.value ? t('pickBan.waiting.locked') : playReason.value))
const canAct = computed(() => isHost.value && !pb.value.tieGame)

const busy = ref(false)
async function playGame(gameId: string) {
  if (locked.value || playReason.value !== null || busy.value) return
  busy.value = true
  try {
    await props.play(gameId)
  }
  finally {
    busy.value = false
  }
}

// „Herausnehmen“ asks once (25-pick-und-ban § Dialogs, frame D2); the dialog closes once the server took it.
const outGame = ref<{ id: string, name: string } | null>(null)
const takingOut = ref(false)
function askTakeOut(game: { id: string, name: string }) {
  if (locked.value || busy.value) return
  outGame.value = game
}
async function confirmTakeOut() {
  const game = outGame.value
  if (!game || takingOut.value) return
  takingOut.value = true
  try {
    if (await props.takeOut(game.id)) outGame.value = null
  }
  finally {
    takingOut.value = false
  }
}

/** The games played so far, by their number, then the ones running now. */
const played = computed(() => [
  ...props.view.results.map(result => ({ key: result.roundId, no: result.number, name: result.game.name, running: false })),
  ...props.view.rounds.map((round, index) => ({ key: round.id, no: props.view.results.length + index + 1, name: round.game.name, running: true })),
])
</script>

<template>
  <section
    data-pick-ban-waiting
    :aria-labelledby="headingId"
    class="flex min-w-0 flex-col gap-3.5 rounded-[16px] border-(length:--cp-bw) border-line bg-surface p-4 text-ink shadow-sm md:px-[22px] md:py-5"
  >
    <div class="flex items-start gap-3">
      <span
        aria-hidden="true"
        class="grid size-10 flex-none place-items-center rounded-pill border-[2.5px] border-line"
        :class="items.length > 0 ? 'bg-primary text-on-primary' : 'bg-paper-2 text-ink'"
      >
        <AppIcon
          :icon="Hourglass"
          :size="20"
        />
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-1.5">
        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span class="text-[12px] font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ t('pickBan.kicker') }}</span>
          <span
            data-pill="waiting"
            class="inline-flex h-6 items-center rounded-pill border-2 border-line px-[9px] text-[12px] font-extrabold whitespace-nowrap"
            :class="items.length > 0 ? 'bg-ink text-paper' : 'bg-surface text-ink'"
          >{{ t('pickBan.waiting.pill', { n: items.length }, items.length) }}</span>
          <span
            data-pill="places"
            class="inline-flex h-6 items-center rounded-pill border-2 border-line bg-surface px-[9px] text-[12px] font-extrabold whitespace-nowrap"
          >{{ t('pickBan.pillPlaces', { n: pb.places }, pb.places) }}</span>
        </div>
        <h2
          :id="headingId"
          class="m-0 font-display text-[26px] leading-[1.02] font-normal md:text-[28px]"
        >
          {{ t('pickBan.waiting.title') }}
        </h2>
        <p class="m-0 text-[15px] font-semibold text-pretty text-ink-2">
          {{ isHost ? t('pickBan.waiting.textHost') : t('pickBan.waiting.text', { host: hostName }) }}
        </p>
      </div>
    </div>

    <p
      v-if="overNote"
      data-over
      role="status"
      class="m-0 flex items-start gap-2.5 rounded-[14px] border-2 border-line bg-paper-2 px-3.5 py-3 text-[14px] font-bold text-pretty"
    >
      <AppIcon
        :icon="Info"
        :size="17"
        class="mt-px flex-none"
      />
      {{ overNote }}
    </p>

    <p
      v-if="items.length === 0"
      data-empty
      class="m-0 rounded-[14px] border-2 border-dashed border-ink-3 bg-paper-2 px-4 py-3.5 text-[15px] font-bold text-pretty text-ink-2"
    >
      {{ isHost ? t('pickBan.waiting.emptyHost') : t('pickBan.waiting.empty') }}
    </p>
    <TransitionGroup
      v-else
      tag="ul"
      :aria-label="t('pickBan.waiting.list')"
      enter-active-class="animate-enter"
      leave-active-class="transition-opacity dur-base ease-in"
      leave-to-class="opacity-0"
      :move-class="unwatched() ? undefined : CARD_REFLOW_CLASS"
      class="relative m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-3"
      @before-leave="leaveInPlace"
    >
      <li
        v-for="item in items"
        :key="item.id"
        data-waiting
        :data-game="item.id"
        :data-new="item.isNew ? '' : undefined"
        :aria-label="item.aria"
        class="flex min-w-0 flex-col gap-2.5 rounded-[14px] bg-surface p-2.5 transition-shadow dur-base"
        :class="item.isNew ? 'border-[3px] border-line shadow-card' : 'border-2 border-line'"
      >
        <div class="flex min-w-0 items-center gap-2.5">
          <img
            v-if="item.cover"
            :src="item.cover"
            alt=""
            class="size-[52px] flex-none rounded-[10px] border-2 border-line object-cover"
          >
          <span
            v-else
            aria-hidden="true"
            class="grid size-[52px] flex-none place-items-center rounded-[10px] border-2 border-line bg-paper text-ink-2"
          >
            <AppIcon
              :icon="Gamepad2"
              :size="20"
            />
          </span>
          <span
            aria-hidden="true"
            class="flex min-w-0 flex-1 flex-col gap-[3px] leading-[1.25]"
          >
            <span class="flex flex-wrap items-center gap-1.5">
              <b class="text-[15px] font-extrabold [overflow-wrap:anywhere]">{{ item.name }}</b>
              <Transition
                leave-active-class="transition-opacity dur-base"
                leave-to-class="opacity-0"
              >
                <span
                  v-if="item.isNew"
                  data-new-pill
                  class="grid h-5 place-items-center rounded-pill border-[1.5px] border-line bg-primary px-[7px] text-[11px] font-extrabold text-on-primary"
                >{{ t('pickBan.waiting.new') }}</span>
              </Transition>
            </span>
            <span
              v-if="item.players"
              class="text-[12px] font-bold text-ink-2"
            >{{ item.players }}</span>
            <span class="flex flex-wrap items-center gap-1.5 text-[12px] font-bold text-ink-2">
              <span class="flex gap-0.5">
                <PartyMark
                  v-for="team in item.marks"
                  :key="team"
                  :face="faceOf(team)"
                  :size="20"
                  :picture="24"
                />
              </span>
              {{ item.by }}
            </span>
          </span>
        </div>
        <div
          v-if="canAct"
          class="flex flex-col gap-1.5"
        >
          <div class="flex flex-wrap gap-2">
            <AppButton
              data-play
              variant="secondary"
              class="h-11 flex-auto border-2 border-line"
              :aria-disabled="locked || playReason !== null || busy ? 'true' : undefined"
              :aria-label="t('pickBan.waiting.playAria', { game: item.name })"
              @click="playGame(item.id)"
            >
              <AppIcon
                :icon="Play"
                :size="15"
              />
              {{ t('pickBan.waiting.play') }}
            </AppButton>
            <button
              data-take-out
              type="button"
              class="outline-memphis hit-44 inline-flex h-11 flex-none items-center justify-center gap-1.5 rounded-pill border-2 bg-transparent px-3.5 text-[14px] font-extrabold whitespace-nowrap hover:tint aria-disabled:border-dashed aria-disabled:border-ink-3 aria-disabled:bg-paper-2 aria-disabled:text-ink-2 aria-disabled:hover:bg-none"
              :class="locked ? '' : 'border-transparent text-ink'"
              :aria-disabled="locked || busy ? 'true' : undefined"
              :aria-label="t('pickBan.waiting.takeOutAria', { game: item.name })"
              @click="askTakeOut(item)"
            >
              <AppIcon
                :icon="Archive"
                :size="15"
              />
              {{ t('pickBan.waiting.takeOut') }}
            </button>
          </div>
        </div>
      </li>
    </TransitionGroup>

    <p
      v-if="isHost && items.length > 0 && lockLine"
      data-lock
      class="m-0 flex items-center gap-1.5 text-[12px] font-bold text-ink-2"
    >
      <AppIcon
        :icon="Lock"
        :size="12"
      />
      {{ lockLine }}
    </p>

    <div
      v-if="played.length > 0"
      data-played
      class="flex flex-wrap items-center gap-2 border-t-2 border-line-soft pt-3"
    >
      <span class="text-[12px] font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ t('pickBan.waiting.played') }}</span>
      <span
        v-for="game in played"
        :key="game.key"
        :data-played-game="game.running ? 'running' : 'done'"
        class="inline-flex h-8 items-center gap-1.5 rounded-pill pr-2.5 pl-1"
        :class="game.running ? 'border-2 border-line bg-hot text-on-hot' : 'border-2 border-line-soft bg-paper-2 text-ink-2'"
      >
        <span class="grid h-6 min-w-6 place-items-center rounded-pill border-2 border-line bg-surface px-1 font-num text-[11px] text-ink">{{ game.no }}</span>
        <span class="text-[13px] font-extrabold">{{ game.name }}</span>
        <AppIcon
          :icon="game.running ? Play : Check"
          :size="13"
        />
      </span>
    </div>

    <ConfirmModal
      :open="outGame !== null"
      :title="t('pickBan.waiting.takeOutDialog.title', { game: outGame?.name ?? '' })"
      :icon="Archive"
      tone="hot"
      :confirm-label="t('pickBan.waiting.takeOut')"
      :cancel-label="t('common.back')"
      :loading="takingOut"
      @confirm="confirmTakeOut"
      @cancel="outGame = null"
    >
      <p class="m-0">
        {{ t('pickBan.waiting.takeOutDialog.text', { game: outGame?.name ?? '' }) }}
      </p>
    </ConfirmModal>
  </section>
</template>
