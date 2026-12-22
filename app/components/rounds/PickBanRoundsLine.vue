<script setup lang="ts">
import { Ban, Check, Hourglass } from '@lucide/vue'
import { clockText } from '~/utils/rounds/veto-bar'
import { drawEnd, drawSpins, drawStep, needsLastGame, turnSecondsLeft, turnWordKey } from '~/utils/rounds/pick-ban-stage'
import { gamesToPlay } from '~/utils/rounds/pick-ban-places'
import { msOf } from '~~/shared/instant'
import type { EventView } from '~~/shared/event'
import { WheelIcon } from '~/utils/common/memphis-icons'

// The status line of „Läuft aktuell“ under Pick & Ban (#1069, 25-pick-und-ban § EventPage „Offene Runden stays thin and in place“, decision 5 on #1066):
// while a turn runs, its kind and the time to the reveal (and the game that is played on meanwhile); while the places are drawn, the place being drawn;
// with nothing running, the next game's number and who starts what, or after a Tie that the Host spins „Letztes Spiel“ (#1070). The open Rounds' cards stay as in every mode; the stage asks for this line only while
// a turn runs or no Round is open.
const props = defineProps<{
  view: EventView
  /** The server's time in epoch ms (useServerClock). */
  serverNow: () => number
}>()

const { t } = useI18n()
const pb = computed(() => props.view.pickBan!)
const isHost = computed(() => props.view.event.isHost)
const hostName = computed(() => props.view.members.find(member => member.isHost)?.name ?? '')
const until = computed(() => (pb.value.turn ? msOf(pb.value.turn.endsAt) : drawEnd(pb.value)))
const ticker = useServerTicker(props.serverNow, { until: () => until.value, every: 250 })
const now = computed(() => ticker.value ?? props.serverNow())
const gameCount = computed(() => gamesToPlay(props.view))
const hostForm = (key: string) => (isHost.value ? t(`${key}Host`) : t(key, { host: hostName.value }))

const line = computed(() => {
  const { turn, last } = pb.value
  if (turn) {
    const left = clockText(turnSecondsLeft(turn, now.value))
    const playing = props.view.rounds[0]?.game.name
    const text = [t('pickBan.rounds.turnLine', { time: left }), playing ? t('pickBan.rounds.turnRunning', { game: playing }) : null].filter(part => part !== null).join(' ')
    return { icon: turn.kind === 'ban' ? Ban : Check, disc: turn.kind === 'ban' ? 'bg-hot text-on-hot' : 'bg-primary text-on-primary', name: t('pickBan.watchTitle', { turn: t(turnWordKey(turn.kind)) }), text }
  }
  const end = drawEnd(pb.value)
  if (last?.draw && end !== null && now.value < end) {
    const spins = drawSpins(last.draw, last.at)
    const step = drawStep(spins, now.value)
    return { icon: WheelIcon, disc: 'bg-paper-2 text-ink', name: t('pickBan.rounds.draw'), text: t('pickBan.rounds.drawLine', { n: step.placed + 1, total: spins.length }) }
  }
  // The game that decides a Tie (#1070): the Host spins the Glücksrad for it.
  if (pb.value.tieGame || needsLastGame(props.view)) return { icon: WheelIcon, disc: 'bg-primary text-on-primary', name: t('pickBan.rounds.lastGame'), text: hostForm('pickBan.rounds.lastGameLine') }
  return {
    icon: Hourglass,
    disc: 'bg-paper-2 text-ink',
    name: t('pickBan.rounds.next', { n: pb.value.started + 1 }),
    text: hostForm(pb.value.waiting.length > 0 ? 'pickBan.rounds.nextLine' : 'pickBan.rounds.nextTurn'),
  }
})
</script>

<template>
  <div
    data-rounds-line
    class="flex min-h-[52px] items-center gap-3 rounded-card border-(length:--cp-bw) border-edge bg-surface px-4 py-2 shadow-sm"
  >
    <span
      aria-hidden="true"
      class="grid size-9 flex-none place-items-center rounded-pill border-2 border-line"
      :class="line.disc"
    >
      <AppIcon
        :icon="line.icon"
        :size="17"
      />
    </span>
    <span class="flex min-w-0 flex-1 flex-col leading-tight">
      <b class="text-body">{{ line.name }}</b>
      <span class="text-small font-semibold text-pretty text-ink-2">{{ line.text }}</span>
    </span>
    <span class="flex-none text-small font-semibold text-ink-2">{{ t('pickBan.rounds.meta', { n: Math.min(pb.started + 1, Math.max(gameCount, 1)), total: gameCount }) }}</span>
  </div>
</template>
