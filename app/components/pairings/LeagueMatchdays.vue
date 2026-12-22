<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { matchdaysByNews } from '~/utils/pairings/matchdays'
import { pairingMark } from '~/utils/pairings/pairing-view'
import { partiesOf } from '~~/shared/pairing-plan'
import type { SeenSeat } from '~~/shared/board'
import type { BoardTeam } from '~~/shared/event'
import type { PairingPlanView, PairingView, ResultView } from '~~/shared/stage'

// The Matchdays of a League on the stage (#694, GLOSSARY: League, Matchday; 31-turnierbaum-und-liga.md § The screens of the Liga). One list for every width: the Matchday that is on comes
// first and open, its running and next Pairing on top; the ones to come and the played ones are closed below it, since a League of eight has 28 Pairings
// (`matchdaysByNews`). A Matchday is a native `<details>` whose summary says how far it is and who has the day off, so nobody has to open it for that. The Pairings are
// the bracket's cards (`PairingCard`), and the lines under the title say what is on now. Before the draw nobody is in a Pairing, so there is no list, only
// how many games on how many Matchdays are to come. The Host gives a Walkover from a card.
const props = defineProps<{
  plan: PairingPlanView
  teams: readonly BoardTeam[]
  results: readonly ResultView[]
  /** Gives the Walkover of a Pairing to a Party, or takes it back (null); resolves to whether the server took it. */
  setWalkover: (number: number, team: number | null, seen?: SeenSeat[]) => Promise<boolean>
}>()

const { t } = useI18n()
const headingId = useId()
const { nameOf } = useParties(() => props.teams)
const pairingTitle = usePairingTitle()

const days = computed(() => matchdaysByNews(props.plan))
const resultOf = (pairing: PairingView) => props.results.find(result => result.roundId === pairing.roundId) ?? null

/** Which Matchday the League is on: the one of the running or the next Pairing. */
const kicker = computed(() => {
  const now = days.value.find(day => day.state === 'now')
  return now && props.plan.drawn ? t('league.of', { n: now.matchday, total: days.value.length }) : null
})

/** What is on now, in one sentence each: the running Pairings and the next one; before the draw, what is to come. */
const lines = computed((): string[] => {
  const { pairings, drawn } = props.plan
  if (!drawn) {
    return [
      t('pairing.drawLine'),
      t('league.rounds', { games: t('stepper.summary.games', { n: pairings.length }, pairings.length), days: days.value.length }),
      ...(props.teams.length % 2 === 1 ? [t('league.oneOff')] : []),
    ]
  }
  const said = (key: string, pairing: PairingView) => {
    const [one, two] = partiesOf(pairing)!
    return t(key, { pairing: pairingTitle(pairing, pairings), matchup: t('pairing.matchup', { one: nameOf(one), two: nameOf(two) }) })
  }
  const marked = (mark: 'running' | 'next') => pairings.filter(pairing => pairingMark(props.plan, pairing) === mark)
  return [...marked('running').map(pairing => said('pairing.runningLine', pairing)), ...marked('next').map(pairing => said('pairing.nextLine', pairing))]
})

/** The Pairing whose Walkover dialog is open. */
const walkoverFor = ref<number | null>(null)
</script>

<template>
  <section
    :aria-labelledby="headingId"
    class="@container flex min-w-0 flex-col gap-4 rounded-card border-(length:--cp-bw) border-edge bg-surface p-4 text-ink shadow-stage"
  >
    <div class="flex flex-col gap-1">
      <p
        v-if="kicker"
        class="m-0 text-small font-bold text-ink-2"
      >
        {{ kicker }}
      </p>
      <h2
        :id="headingId"
        class="m-0 font-display text-h2 font-normal"
      >
        {{ t('league.title') }}
      </h2>
      <p
        v-for="line in lines"
        :key="line"
        data-now
        class="m-0 text-ui font-bold text-pretty wrap-anywhere"
      >
        {{ line }}
      </p>
    </div>

    <ol
      v-if="plan.drawn"
      class="m-0 flex list-none flex-col gap-2.5 p-0"
    >
      <li
        v-for="{ matchday, state, pairings, decided, off } in days"
        :key="matchday"
        :data-matchday="matchday"
        :data-state="state"
        class="min-w-0"
      >
        <details
          :open="state === 'now'"
          class="group rounded-md border-2 border-edge"
        >
          <summary class="flex min-h-12 cursor-pointer list-none items-center gap-2.5 rounded-md px-3 py-1.5 marker:content-none hover:bg-paper-2 focus-visible:focus-ring [&::-webkit-details-marker]:hidden">
            <span class="flex min-w-0 flex-1 flex-col leading-tight">
              <h3 class="m-0 text-body font-extrabold">
                {{ t('league.matchday', { n: matchday }) }}
              </h3>
              <span class="flex flex-wrap gap-x-2 text-small text-ink-2">
                <span data-decided>{{ state === 'played' ? t('league.allDecided') : t('league.decided', { n: decided, total: pairings.length }) }}</span>
                <span
                  v-if="off !== null"
                  data-off
                  class="min-w-0 wrap-anywhere"
                >{{ t('league.off', { team: nameOf(off) }) }}</span>
              </span>
            </span>
            <AppIcon
              :icon="ChevronDown"
              :size="16"
              class="flex-none group-open:rotate-180"
            />
          </summary>
          <ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] items-start gap-3 border-t-2 border-line-soft p-3">
            <li
              v-for="pairing in pairings"
              :key="pairing.number"
              class="flex min-w-0"
            >
              <PairingCard
                short
                :pairing="pairing"
                :plan="plan"
                :teams="teams"
                :result="resultOf(pairing)"
                @walkover="walkoverFor = pairing.number"
              />
            </li>
          </ul>
        </details>
      </li>
    </ol>

    <PairingWalkoverDialog
      v-if="plan.host"
      :number="walkoverFor"
      :plan="plan"
      :teams="teams"
      :save="setWalkover"
      @close="walkoverFor = null"
    />
  </section>
</template>
