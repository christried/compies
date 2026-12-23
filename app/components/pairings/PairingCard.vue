<script setup lang="ts">
import { Check } from '@lucide/vue'
import { isOwn } from '~/utils/board/party-face'
import { pairingMark, sideLabel, titleParts } from '~/utils/pairings/pairing-view'
import type { BoardTeam } from '~~/shared/event'
import type { PairingPlanView, PairingView, ResultView } from '~~/shared/stage'

// One Pairing of a plan (#693, 31-turnierbaum-und-liga.md; GLOSSARY: Pairing, Bye, Walkover): its two sides one below the other, each with its Party, a Bye's „Freilos“, its Score and
// the mark of the one that won. A side whose Party is not known says who it waits for („Wer Halbfinale 1 gewinnt“), before the draw „Wird ausgelost“. The running
// Pairing has the strong border and the shadow `now` (28-gedrucktes-dunkel.md), the next one the strong border. The card knows no tree: its place is its parent's.
// In a League (#694) a game can end level: the card says „Unentschieden“, and neither side is marked.
// `short`: the stage stands above the card already, so it shows only its number; a screen reader hears the whole name.
const props = withDefaults(defineProps<{
  pairing: PairingView
  plan: PairingPlanView
  teams: readonly BoardTeam[]
  /** The Pairing's Result, for the Scores; null while it has none. */
  result?: ResultView | null
  short?: boolean
}>(), { result: null, short: false })

const emit = defineEmits<{
  /** The Host's „Kampflos entscheiden“ or „Kampflos ändern“. */
  walkover: []
}>()

const { t } = useI18n()
const { faceOf } = useParties(() => props.teams)
const pairingTitle = usePairingTitle()

const title = computed(() => pairingTitle(props.pairing, props.plan.pairings))
const shortTitle = computed(() => {
  const { index } = titleParts(props.pairing, props.plan.pairings)
  return index === null ? null : t('pairing.short', { n: index })
})
const mark = computed(() => pairingMark(props.plan, props.pairing))
/** The word at the card's corner: what is on, or how it ended when no side's mark says it. */
const tag = computed(() => mark.value ?? (props.pairing.walkover ? 'walkover' : props.pairing.level ? 'level' : null))
const sides = computed(() => props.pairing.sides.map((side, index) => {
  const label = sideLabel(props.pairing, side, props.plan.pairings)
  const team = label.kind === 'party' ? label.team : null
  return {
    key: index,
    face: team === null ? null : faceOf(team),
    text: label.kind === 'from' ? t(label.as === 'winner' ? 'pairing.fromWinner' : 'pairing.fromLoser', { pairing: pairingTitle(label.pairing, props.plan.pairings) }) : t('pairing.open'),
    bye: label.kind !== 'from' && label.bye,
    won: team !== null && team === props.pairing.winner,
    out: team !== null && props.pairing.winner !== null && team !== props.pairing.winner,
    score: props.result?.places.find(line => line.team === team)?.score ?? null,
  }
}))
const action = computed(() => {
  if (props.plan.host?.takeBack.includes(props.pairing.number)) return t('pairing.give.change')
  return props.plan.host?.give.includes(props.pairing.number) ? t('pairing.give.open') : null
})
</script>

<template>
  <article
    :data-pairing="pairing.number"
    :data-state="pairing.state"
    :data-mark="mark ?? undefined"
    class="flex w-full min-w-0 flex-col rounded-md bg-surface text-ink"
    :class="mark === 'running' ? 'border-3 border-line shadow-now' : mark === 'next' ? 'border-3 border-line' : 'border-2 border-edge'"
  >
    <header
      class="flex items-center justify-between gap-2 px-2.5 pt-2"
      :class="short && !shortTitle && !tag && 'sr-only'"
    >
      <h4 class="m-0 min-w-0 text-small font-bold text-ink-2">
        <template v-if="short">
          <span aria-hidden="true">{{ shortTitle }}</span>
          <span class="sr-only">{{ title }}</span>
        </template>
        <template v-else>
          {{ title }}
        </template>
      </h4>
      <span
        v-if="tag"
        data-tag
        class="flex-none rounded-pill border-2 px-2 py-0.5 text-caption leading-tight font-extrabold"
        :class="mark === 'running' ? 'border-line bg-primary text-on-primary' : 'border-line bg-surface text-ink'"
      >{{ t(`pairing.${tag}`) }}</span>
    </header>
    <ul class="m-0 flex list-none flex-col p-0">
      <li
        v-for="{ key, face, text, bye, won, out, score } in sides"
        :key="key"
        :data-side="key + 1"
        class="flex min-h-10 min-w-0 items-center gap-2 px-2.5 py-1.5 not-first:border-t-2 not-first:border-line-soft"
      >
        <template v-if="face">
          <PartyMark
            :face="face"
            :size="20"
            :picture="24"
          />
          <span
            data-name
            class="line-clamp-2 min-w-0 text-ui leading-tight wrap-anywhere"
            :class="won ? 'font-extrabold' : out ? 'text-ink-2' : 'font-bold'"
          >{{ face.name }}</span>
          <YouTag v-if="isOwn(face)" />
        </template>
        <span
          v-else
          data-waits
          class="min-w-0 text-small leading-tight text-ink-2"
        >{{ text }}</span>
        <span
          v-if="bye"
          data-bye
          class="flex-none rounded-chip border-[1.5px] border-edge px-1.5 text-caption font-extrabold text-ink"
        >{{ t('pairing.bye') }}</span>
        <span class="ml-auto flex min-w-0 max-w-[45%] shrink-0 items-center gap-1.5 empty:hidden">
          <CutText
            v-if="score !== null"
            :text="score"
            data-score
            class="min-w-0 truncate font-num text-ui"
          />
          <span
            v-if="won"
            data-won
            class="grid size-5 flex-none place-items-center rounded-pill border-2 border-line bg-primary text-on-primary"
          >
            <Check
              :size="12"
              :stroke-width="4"
              aria-hidden="true"
            />
            <span class="sr-only">{{ t('pairing.won') }}</span>
          </span>
        </span>
      </li>
    </ul>
    <button
      v-if="action"
      type="button"
      data-walkover
      :aria-label="t('pairing.action', { action, pairing: title })"
      class="min-h-11 rounded-b-md border-t-2 border-line-soft px-2.5 text-left text-small font-bold underline underline-offset-4 hover:bg-paper-2"
      @click="emit('walkover')"
    >
      {{ action }}
    </button>
  </article>
</template>
