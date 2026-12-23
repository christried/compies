<script setup lang="ts">
import { bracketLayout, stagesByNews } from '~/utils/pairings/bracket-layout'
import { pairingMark } from '~/utils/pairings/pairing-view'
import { partiesOf } from '~~/shared/pairing-plan'
import type { SeenSeat } from '~~/shared/board'
import type { BoardTeam } from '~~/shared/event'
import type { PairingPlanView, PairingView, ResultView } from '~~/shared/stage'

// The Tournament bracket on the stage (#693, GLOSSARY: Tournament bracket, Knockout stage; 31-turnierbaum-und-liga.md § The screens of the Turnierbaum): every Pairing from the first stage to the final,
// before the draw with its empty places. Where the stage is wide enough for the columns it is a tree: a column per stage, each Pairing in the middle of the two it follows from, and
// lines of plain borders between them (`bracketLayout`). Where it is not, no tree is squeezed in: the stages stand below each other, first the one that is
// played, with the running and the next Pairing on top (`stagesByNews`). Both are lists of the same cards under headings, so a screen reader reads „Halbfinale,
// 2 Einträge“ and never a drawing; the browser shows one of the two. The line under the title says what is on now. The Host gives a Walkover from a card.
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

const tree = computed(() => bracketLayout(props.plan.pairings))
const stages = computed(() => stagesByNews(props.plan))
const resultOf = (pairing: PairingView) => props.results.find(result => result.roundId === pairing.roundId) ?? null

/** What is on now, in one sentence each: the running Pairings, the next one, who won, or that the draw is still to come. */
const lines = computed((): string[] => {
  const { pairings, drawn } = props.plan
  if (!drawn) return [t('pairing.drawLine')]
  const said = (key: string, pairing: PairingView) => {
    const [one, two] = partiesOf(pairing)!
    return t(key, { pairing: pairingTitle(pairing, pairings), matchup: t('pairing.matchup', { one: nameOf(one), two: nameOf(two) }) })
  }
  const marked = (mark: 'running' | 'next') => pairings.filter(pairing => pairingMark(props.plan, pairing) === mark)
  const winner = pairings.find(pairing => pairing.stage === 'final')?.winner ?? null
  return [
    ...(winner === null ? [] : [t('bracket.wonLine', { team: nameOf(winner) })]),
    ...marked('running').map(pairing => said('pairing.runningLine', pairing)),
    ...marked('next').map(pairing => said('pairing.nextLine', pairing)),
  ]
})

/** The Pairing whose Walkover dialog is open. */
const walkoverFor = ref<number | null>(null)

const COLUMNS: Record<number, string> = { 2: 'grid-cols-2', 3: 'grid-cols-3' }
</script>

<template>
  <section
    :aria-labelledby="headingId"
    class="@container flex min-w-0 flex-col gap-4 rounded-card border-(length:--cp-bw) border-edge bg-surface p-4 text-ink shadow-stage"
  >
    <div class="flex flex-col gap-1">
      <h2
        :id="headingId"
        class="m-0 font-display text-h2 font-normal"
      >
        {{ t('bracket.title') }}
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

    <!-- The tree: the cells carry their own space above and below instead of a gap between the rows, so the lines meet the cards' middles exactly. -->
    <div
      data-view="tree"
      class="hidden flex-col gap-4"
      :class="tree.columns.length > 2 ? '@min-[700px]:flex' : '@min-[480px]:flex'"
    >
      <ol
        class="m-0 grid list-none gap-x-10 p-0"
        :class="COLUMNS[tree.columns.length]"
      >
        <li
          v-for="(column, at) in tree.columns"
          :key="column.stage"
          class="flex min-w-0 flex-col gap-1"
        >
          <h3 class="m-0 text-body font-extrabold">
            {{ t(`bracket.stage.${column.stage}`) }}
          </h3>
          <ul
            class="m-0 grid flex-1 list-none p-0"
            :style="{ gridTemplateRows: `repeat(${tree.rows}, minmax(min-content, 1fr))` }"
          >
            <li
              v-for="cell in column.cells"
              :key="cell.pairing.number"
              class="relative flex min-w-0 items-center py-2"
              :style="{ gridRow: `${cell.start} / span ${cell.span}` }"
            >
              <span
                v-if="cell.line"
                data-line
                aria-hidden="true"
                class="absolute -left-5 w-0 border-l-2 border-line"
                :style="{ top: `calc(${cell.line[0] * 100}% - 1px)`, bottom: `calc(${(1 - cell.line[1]) * 100}% - 1px)` }"
              />
              <span
                v-if="cell.line"
                aria-hidden="true"
                class="absolute top-1/2 -left-5 w-5 -translate-y-1/2 border-t-2 border-line"
              />
              <span
                v-if="at < tree.columns.length - 1"
                aria-hidden="true"
                class="absolute top-1/2 -right-5 w-5 -translate-y-1/2 border-t-2 border-line"
              />
              <PairingCard
                class="relative"
                short
                :pairing="cell.pairing"
                :plan="plan"
                :teams="teams"
                :result="resultOf(cell.pairing)"
                @walkover="walkoverFor = cell.pairing.number"
              />
            </li>
          </ul>
        </li>
      </ol>
      <div
        v-if="tree.third"
        class="grid gap-x-10"
        :class="COLUMNS[tree.columns.length]"
      >
        <div class="-col-start-2 flex min-w-0 flex-col gap-3">
          <h3 class="m-0 text-body font-extrabold">
            {{ t('bracket.stage.third') }}
          </h3>
          <PairingCard
            short
            :pairing="tree.third"
            :plan="plan"
            :teams="teams"
            :result="resultOf(tree.third)"
            @walkover="walkoverFor = tree.third.number"
          />
        </div>
      </div>
    </div>

    <ol
      data-view="stages"
      class="m-0 flex list-none flex-col gap-5 p-0"
      :class="tree.columns.length > 2 ? '@min-[700px]:hidden' : '@min-[480px]:hidden'"
    >
      <li
        v-for="{ stage, pairings } in stages"
        :key="stage"
        class="flex min-w-0 flex-col gap-2"
      >
        <h3 class="m-0 text-body font-extrabold">
          {{ t(`bracket.stage.${stage}`) }}
        </h3>
        <ul class="m-0 flex list-none flex-col gap-3 p-0">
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
