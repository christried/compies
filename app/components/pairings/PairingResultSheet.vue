<script setup lang="ts">
import type { SeenSeat } from '~~/shared/board'
import type { BoardTeam } from '~~/shared/event'
import { partiesOf, winnerFixed } from '~~/shared/pairing-plan'
import type { RoundGame } from '~~/shared/game'
import { normalizeScore, SCORE_MAX, winnersOf, type ResultPlace } from '~~/shared/results'
import type { PairingView, ResultView } from '~~/shared/stage'
import { cutToCharacters } from '~~/shared/text'

// The result sheet of a Pairing (#693, 31-turnierbaum-und-liga.md): ResultEntry's sibling for exactly two Parties. The Host says who won; there is no Shared place and there are no
// points, so nothing has to be ordered. Nothing is chosen at first: a preselected Party would be one tap away from a wrong winner. The Score stays optional and counts for
// nothing. A League's game can also end level (#694): „Niemand, unentschieden“ is a third choice there, and puts both on Place 1. In a Correction the winner is locked once the next Pairing has begun (`winnerFixed`, the server's rule), and the Scores stay open.
const props = withDefaults(defineProps<{
  open: boolean
  pairing: PairingView
  game: RoundGame | null
  /** Which game of the Event this will be; missing in a Correction. */
  kicker?: { number: number, total: number } | null
  correction?: Pick<ResultView, 'number' | 'places'> | null
  teams: BoardTeam[]
  /** Sends the Places, in free-for-all with whom the Host saw on the two Seats (#1120); resolves to whether the server took them. */
  save: (places: ResultPlace[], seen?: SeenSeat[]) => Promise<boolean>
}>(), { kicker: null, correction: null })

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const { plan, titleOf } = usePairingPlan()
const { parties: board, faceOf, nameOf } = useParties(() => props.teams)
const { seen, look } = useSeenSeats(() => board.value)
const messageId = useId()

const parties = computed(() => partiesOf(props.pairing) ?? [])
const mayBeLevel = computed(() => plan.value?.kind === 'league')
const options = computed(() => [
  ...parties.value.map(team => ({ value: team as number | 'level', text: nameOf(team), face: faceOf(team) })),
  ...(mayBeLevel.value ? [{ value: 'level' as const, text: t('pairing.result.level') }] : []),
])
const winner = ref<number | 'level' | null>(null)
const scores = ref<Record<number, string>>({})
const missing = ref(false)
const busy = ref(false)

function reset() {
  const places = props.correction?.places ?? []
  const first = winnersOf(places)
  winner.value = first.length > 1 ? 'level' : first[0] ?? null
  scores.value = Object.fromEntries(places.map(line => [line.team, line.score ?? '']))
  missing.value = false
  busy.value = false
  look()
}
reset()
watch(() => props.open, (open) => {
  if (open) reset()
})

/** The Round that waits for a respin, if any: the one the next Draw is for already (`nextPairing`). It does not lock the winner. */
const respinRoundId = computed(() => plan.value?.pairings.find(pairing => pairing.number === plan.value?.next)?.roundId ?? null)
const fixed = computed(() => props.correction !== null && winnerFixed(plan.value?.pairings ?? [], props.pairing.number, respinRoundId.value))
const unchosen = computed(() => missing.value && winner.value === null)

function typeScore(team: number, event: Event) {
  const input = event.target as HTMLInputElement
  const cut = cutToCharacters(input.value, SCORE_MAX)
  // Written back directly: when the cut value equals the stored one, Vue would not patch the input.
  if (cut !== input.value) input.value = cut
  scores.value = { ...scores.value, [team]: cut }
}

async function onSave() {
  if (busy.value) return
  if (winner.value === null) {
    missing.value = true
    return
  }
  busy.value = true
  const places = parties.value
    .map(team => ({ team, place: winner.value === 'level' || team === winner.value ? 1 : 2, score: normalizeScore(scores.value[team] ?? '') }))
    .sort((a, b) => a.place - b.place)
  try {
    if (await props.save(places, seen()?.filter(seat => places.some(line => line.team === seat.team)))) return emit('close')
    // The save has refetched the Event: with other Players on the Seats the sheet starts again on the board of now, as ResultEntry does.
    await nextTick()
    if (look()) reset()
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="correction ? t('result.correction', { n: correction.number }) : t('result.title')"
    full
    @close="emit('close')"
  >
    <div class="flex flex-col gap-1">
      <p class="m-0 text-small font-bold text-ink-2">
        {{ kicker && !correction ? t('pairing.result.kicker', { pairing: titleOf(pairing), n: kicker.number, total: kicker.total }) : titleOf(pairing) }}
      </p>
      <p
        v-if="game"
        class="m-0 font-display text-h3 leading-tight break-words"
      >
        {{ game.name }}
      </p>
    </div>

    <NoticeBanner
      v-if="correction"
      tone="info"
    >
      {{ t(mayBeLevel ? 'result.correctionNote' : 'pairing.result.correctionNote', { n: correction.number }) }}
    </NoticeBanner>

    <div class="flex flex-col gap-2">
      <PartyChoice
        v-model="winner"
        :options="options"
        :label="t('pairing.result.winner')"
        :locked="fixed"
        :invalid="unchosen"
        :described-by="fixed || unchosen ? messageId : undefined"
      />
      <p
        v-if="fixed"
        :id="messageId"
        class="m-0 text-small text-ink-2"
      >
        {{ t('pairing.result.fixed') }}
      </p>
      <FieldError
        v-else-if="unchosen"
        :id="messageId"
      >
        {{ t('pairing.result.missing') }}
      </FieldError>
    </div>

    <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend class="mb-1 p-0 text-ui font-extrabold">
        {{ t('result.score') }}
      </legend>
      <p class="m-0 text-small text-ink-2">
        {{ t('pairing.result.help') }}
      </p>
      <div
        v-for="team in parties"
        :key="team"
        class="flex min-w-0 items-center gap-2.5"
      >
        <PartyMark
          :face="faceOf(team)"
          :size="28"
          :picture="32"
        />
        <span
          aria-hidden="true"
          class="line-clamp-2 min-w-0 flex-1 text-ui leading-tight font-bold wrap-anywhere"
        >{{ nameOf(team) }}</span>
        <input
          :value="scores[team] ?? ''"
          type="text"
          :aria-label="t('result.scoreLabel', { team: nameOf(team) })"
          class="h-control-md w-28 flex-none rounded-sm border-(length:--cp-bw) border-line bg-surface px-3 text-body text-ink"
          @input="typeScore(team, $event)"
        >
      </div>
    </fieldset>

    <template #footer>
      <AppButton
        class="w-full disabled:border-dashed disabled:border-ink-3 disabled:bg-paper-2 disabled:text-ink-3 disabled:shadow-none"
        size="lg"
        :disabled="busy"
        @click="onSave"
      >
        {{ t(correction ? 'result.saveCorrection' : 'result.save') }}
      </AppButton>
    </template>
  </AppSheet>
</template>
