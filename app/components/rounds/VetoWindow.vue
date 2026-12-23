<script setup lang="ts">
import { isOwn, type PartyFace } from '~/utils/board/party-face'
import { joinNames } from '~/utils/common/list'
import { clockTick, revealTile, vetoStamp } from '~/utils/common/motion'
import { clockText } from '~/utils/rounds/veto-bar'
import { teamSurfaceStyle, teamVar } from '~/utils/common/team-style'
import { stopsAtCommit } from '~~/shared/draw-timeline'
import type { BoardTeam } from '~~/shared/event'
import type { PairingView, VetoView } from '~~/shared/stage'

// The Veto window on the stage (#231, 02-components § VetoWindow, 04-motion § Veto window, reference App Spielrunde „Clip + Veto-Fenster“,
// „Eigenes Veto versiegelt“, „Aufdecken“). It opens at the wheel's stop and runs until `vetoEndsAt`: the game it is about (for a game
// the Host set this card is the only place on the stage that names it, F6), the time left (rendered from the server's clock, the last
// ten seconds tick) and every Party's Vetoes left in its Team colour. The hold-to-veto button is not here: it sits in the VetoBar, a
// fixed layer (review 0.7, F4). Nobody sees another Party's cast before the end: the numbers and tiles come from the server per
// viewer. At the end the page reads again (useInstantRefresh), and the tiles turn over, with a „VETO“ stamp on every Party that
// vetoed (the Party, never the Player: nobody learns who cast it, #355), then the outcome says what happens to the game. A Party's tile after a reload shows the same, without the turning.
// In free-for-all (#1057, spec #1053 story 25; 23-alle-gegen-alle § D) a Party is its Player (`useParties`): the tile carries the band in the Seat's
// colour and pattern, the picture and the Display name, and the reveal names the Players whose Parties vetoed. The Vetoes left stay on the tile:
// under a Handicap they differ.
const props = withDefaults(defineProps<{
  /** The Vetoes of the read (#816): the wheel's own, or under Host pick their own (#1049). */
  vetoes: VetoView
  teams: readonly BoardTeam[]
  /** Under a Pairing plan (#693) the Pairing the game was drawn for: the window names it, and only its two Parties have a tile, since nobody else may veto. */
  pairing?: PairingView | null
  /** The server's time in epoch ms (useServerClock). */
  serverNow: () => number
}>(), { pairing: null })

const { t } = useI18n()
const { ffa, faceOf, nameOf } = useParties(() => props.teams)

const vetoes = computed(() => props.vetoes)
// The draw the window belongs to: the latest one of any kind (#232), a spin or a game the Host set; a set draw's window opens at once.
const draw = computed(() => vetoes.value.draw)
const { open, ended, secondsLeft, fraction } = useVetoClock(() => draw.value, props.serverNow)
const revealed = computed(() => vetoes.value.revealed)
/** Shown from the stop on while the window runs, and after it as long as this draw is the latest with a window. */
const shown = computed(() => open.value || ended.value)
/** The window has ended but the reveal has not come in yet: the page reads again in a moment. */
const revealing = computed(() => shown.value && !open.value && revealed.value === null)

const timer = useTemplateRef<HTMLElement>('timer')
watch(secondsLeft, (seconds) => {
  if (open.value && seconds <= 10 && timer.value) clockTick(timer.value)
})

interface Tile {
  team: number
  face: PartyFace
  left: number
  /** The Party vetoed (known from the reveal on). */
  cast: boolean
  /** The viewer's own free-for-all Party while the window runs (hand-off 23 § D, „Own, running“): the 3 px focus border. */
  ownRunning: boolean
}
const tiles = computed((): Tile[] => vetoes.value.left.flatMap((left, index) => {
  const team = index + 1
  if (props.pairing && !props.pairing.sides.some(side => side.team === team)) return []
  return [{
    team,
    face: faceOf(team),
    left,
    cast: revealed.value?.some(entry => entry.team === team) ?? false,
    ownRunning: open.value && isOwn(faceOf(team)),
  }]
}))

const vetoed = computed(() => (revealed.value?.length ?? 0) > 0)
const outcome = computed(() => {
  if (revealed.value === null) return null
  const game = draw.value?.game?.name ?? ''
  if (!vetoed.value) return t('veto.outcomeSet', { game })
  const list = joinNames(revealed.value.map(entry => nameOf(entry.team)))
  // A vetoed spin flies off the wheel and the wheel spins again; a vetoed set game is chosen anew (#232), and a vetoed pick by the same Party (#665, #1064).
  if (picker.value !== null) return t(ffa.value ? 'veto.outcomeVetoPickFfa' : 'veto.outcomeVetoPick', { list, game, party: nameOf(picker.value) })
  return t(draw.value && stopsAtCommit(draw.value.kind) ? 'veto.outcomeVetoSet' : 'veto.outcomeVeto', { list, game })
})
/** The Party that picked the game under Loser's Pick (#1064): the window's line under the game names it, never the Player (story 37). */
const picker = computed(() => (draw.value?.kind === 'pick' ? draw.value.team : null))

// The tiles turn over when the reveal arrives while the page is open, not when a reload shows a window that ended long ago.
const turning = useTemplateRef<HTMLElement[]>('tile')
const stamps = useTemplateRef<HTMLElement[]>('stamp')
watch(revealed, (now, before) => {
  if (before !== null || now === null) return
  turning.value?.forEach((element, index) => revealTile(element, index))
  stamps.value?.forEach(element => vetoStamp(element))
}, { flush: 'post' })
</script>

<template>
  <section
    v-if="shown"
    :aria-label="t('veto.title')"
    class="flex flex-col gap-3 rounded-card border-(length:--cp-bw) border-edge bg-surface p-4 text-ink"
  >
    <div class="flex items-baseline justify-between gap-3">
      <h2 class="m-0 font-display text-h3 leading-tight font-normal">
        {{ t('veto.title') }}
      </h2>
      <p
        ref="timer"
        role="timer"
        class="m-0 origin-right text-ui font-bold tabular-nums"
        :class="open && secondsLeft <= 10 ? 'text-error-fg' : 'text-ink-2'"
      >
        {{ open ? t('veto.timeLeft', { time: clockText(secondsLeft) }) : revealing ? t('veto.revealing') : t('veto.revealed') }}
      </p>
    </div>

    <PairingMatchup
      v-if="pairing"
      :pairing="pairing"
      :teams="teams"
    />
    <GameCard
      v-if="draw?.game"
      :game="draw.game"
      layout="row"
    />
    <p
      v-if="picker !== null"
      class="m-0 text-ui font-bold text-ink-2"
    >
      {{ t(ffa ? 'veto.pickedFfa' : 'veto.picked', { party: nameOf(picker) }) }}
    </p>

    <div
      v-if="open || revealing"
      aria-hidden="true"
      class="h-2.5 overflow-hidden rounded-pill border-2 border-line bg-paper-2"
    >
      <div
        class="h-full origin-left bg-hot"
        :style="{ transform: `scaleX(${fraction})` }"
      />
    </div>

    <ul
      :aria-label="t('veto.parties')"
      class="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2 p-0"
    >
      <li
        v-for="tile in tiles"
        :key="tile.team"
        ref="tile"
        data-testid="veto-tile"
        class="flex min-h-20 flex-col gap-1 rounded-lg p-2.5"
        :class="[revealed !== null && !tile.cast ? 'bg-paper-2' : 'bg-surface', tile.ownRunning ? 'border-[3px] border-focus' : 'border-(length:--cp-bw)']"
        :style="tile.ownRunning ? undefined : { borderColor: teamVar(tile.team) }"
      >
        <span
          v-if="ffa"
          data-band
          aria-hidden="true"
          class="-mx-2.5 -mt-2.5 mb-1 h-2.5 rounded-t-lg-in border-b-2 border-edge"
          :style="teamSurfaceStyle(tile.team)"
        />
        <PartyChip :face="tile.face" />
        <template v-if="revealed === null">
          <p class="m-0 text-ui font-bold text-ink-2">
            {{ t('veto.left', tile.left) }}
          </p>
        </template>
        <!-- The stamp sits in the row, beside the text, so at 390 px it never covers it (F8). A Veto names no Player (#355): the TeamChip names the Party. -->
        <div
          v-else
          class="flex items-end justify-between gap-2"
        >
          <div class="min-w-0">
            <p class="m-0 text-ui font-bold">
              {{ tile.cast ? t('veto.tileVeto') : t('veto.tileNone') }}
            </p>
            <p
              v-if="!tile.cast"
              class="m-0 text-small text-ink-2"
            >
              {{ t('veto.tileSpared') }}
            </p>
          </div>
          <span
            v-if="tile.cast"
            ref="stamp"
            aria-hidden="true"
            class="flex-none -rotate-[8deg] rounded-sm border-[3px] border-line bg-hot px-2.5 py-0.5 font-display text-h4 tracking-wide text-on-hot uppercase shadow-sm"
          >{{ t('veto.tileVeto') }}</span>
        </div>
      </li>
    </ul>

    <p
      v-if="outcome"
      role="status"
      class="m-0 font-bold"
    >
      {{ outcome }}
    </p>
  </section>
</template>
