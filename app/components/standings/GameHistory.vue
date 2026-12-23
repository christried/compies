<script setup lang="ts">
import { ChevronDown, Pencil } from '@lucide/vue'
import { isOwn } from '~/utils/board/party-face'
import { joinNames } from '~/utils/common/list'
import type { HistoryCorrections } from '~/utils/standings/history-corrections'
import type { BoardTeam } from '~~/shared/event'
import { winnersOf } from '~~/shared/results'
import type { ResultView, RoundView } from '~~/shared/stage'

// The history (#274, 02-components § GameHistory, the artboard's „Spielverlauf“): a numbered row for every Round with a Result, in the order given
// (by number), and the open Rounds after them as dashed rows without a number. A numbered row is a native `<details>`: its summary shows the
// game, the winners (the Parties on Place 1, so a Shared place names both) and the Scores; opened, it lists every Party's Place, points and
// Score. A row has no Price line: #338 put one under the name, #952 took it out again (game cards keep theirs). „korrigiert“ comes from `corrected`. With `corrections` (#275, the Host's, while the Event has not finished) every numbered row gets a
// pencil at its end that opens the result sheet on that Result. The pencil sits in the `<li>`, outside `<details>`: interactive content inside a
// `<summary>` is announced badly and its click fights the toggle. Without `corrections` nothing of it is in the DOM.
// A Party is named and drawn as `useParties` says (#1057): in free-for-all the winners and every line of an opened Round are Players, with their
// picture in the mark's place and „Du“ on the viewer's own line.
const props = withDefaults(defineProps<{
  results: ResultView[]
  /** The open Rounds (the page's `rounds`), shown after the numbered ones. */
  open: RoundView[]
  teams: BoardTeam[]
  /** What the Host's „Korrigieren“ needs (#275); null or missing: no button and no sheet (a Member, a finished Event). */
  corrections?: HistoryCorrections | null
  /** A fixed id for the heading, which a jump link then focuses (#1031: the finished stage's, `HISTORY_HEADING_ID`); missing: an id of its own. */
  jumpId?: string
}>(), { corrections: null, jumpId: undefined })

const { t } = useI18n()
const ownId = useId()
const headingId = computed(() => props.jumpId ?? ownId)

const { ffa, faceOf, nameOf } = useParties(() => props.teams)
// Under a Pairing plan (#693) a Round is a Pairing's: the row names it, and a Correction opens the sheet for two. A
// bracket's lines have no points; a League's (#694) have the plan's, and a game that ended level names nobody as its winner.
const { countsWins, pairingOf, titleOf } = usePairingPlan()

/** The Result whose sheet is open (#275): the button sets it, closing clears it. */
const correctionFor = ref<string | null>(null)
const chosen = computed(() => props.corrections ? props.results.find(result => result.roundId === correctionFor.value) ?? null : null)
const chosenPairing = computed(() => (chosen.value ? pairingOf(chosen.value.roundId) : null))
// The Event can finish while the sheet is open: the sheet goes, and `correctionFor` with it, so a later `corrections` cannot pop it open again.
watch(() => props.corrections, (corrections) => {
  if (!corrections) correctionFor.value = null
})

/** How many winners' marks the summary stacks, and from how many winners the names line gives the first one and „+N“: the row is narrow (#275). */
const MARKS_MAX = 3
const NAMES_MAX = 2

/** The winners' line: both names for one or two winners, the first and „+N“ for more, so the names keep their share of the row. */
function winnerText(winners: number[]): string {
  if (winners.length <= NAMES_MAX) return joinNames(winners.map(nameOf))
  return t('history.moreWinners', { name: nameOf(winners[0]!), n: winners.length - 1 })
}

/**
 * The Scores in Place order („16 : 12“); null when no Party has a Score. Beside a Score a Party without one reads 0 („3 : 0“, not „3 : –“,
 * #954). Display only: the Score stays optional, and the stored one stays null.
 */
function scoresOf(result: ResultView): string | null {
  if (result.places.every(line => line.score === null)) return null
  return result.places.map(line => line.score ?? '0').join(' : ')
}

// Each numbered row with what the template shows of it, computed once per change instead of per use (#288).
const rows = computed(() => props.results.map((result) => {
  const winners = winnersOf(result.places)
  const pairing = pairingOf(result.roundId)
  const level = pairing?.level === true
  const names = level ? t('history.levelBy', { names: joinNames(winners.map(nameOf)) }) : joinNames(winners.map(nameOf))
  return { result, pairing: pairing ? titleOf(pairing) : null, winners, level, names, text: level ? names : winnerText(winners), scores: scoresOf(result) }
}))
</script>

<template>
  <section
    :aria-labelledby="headingId"
    class="flex min-w-0 flex-col gap-2"
  >
    <h2
      :id="headingId"
      :tabindex="jumpId ? -1 : undefined"
      class="m-0 text-body-lg font-bold"
    >
      {{ t('history.title') }}
    </h2>

    <p
      v-if="results.length === 0 && open.length === 0"
      class="m-0 text-ink-2"
    >
      {{ t('history.empty') }}
    </p>

    <ol
      v-else
      :aria-labelledby="headingId"
      class="m-0 flex list-none flex-col gap-2 p-0"
    >
      <li
        v-for="{ result, pairing, winners, level, names, text, scores } in rows"
        :key="result.roundId"
        class="@container relative min-w-0"
      >
        <details class="group rounded-md border-2 border-edge bg-surface">
          <summary
            class="flex min-h-12 cursor-pointer list-none items-center gap-2.5 py-1.5 pl-3 marker:content-none [&::-webkit-details-marker]:hidden @max-[440px]:flex-wrap @max-[440px]:gap-y-0.5"
            :class="corrections ? 'pr-14' : 'pr-3'"
          >
            <span
              data-number
              class="grid size-[26px] flex-none place-items-center rounded-full border-2 border-edge text-caption font-extrabold"
            >{{ result.number }}</span>
            <span class="flex min-w-24 flex-1 flex-col leading-tight @max-[440px]:relative">
              <CutText
                as="b"
                :text="result.game.name"
                data-game
                class="truncate text-small"
                :class="result.corrected && '@max-[440px]:pr-16'"
              />
              <span
                v-if="pairing"
                data-pairing-title
                class="text-caption font-bold text-ink-2"
              >{{ pairing }}</span>
              <span
                data-winners
                class="flex gap-1.5 text-caption font-bold"
                :class="pairing ? ffa ? 'mt-1.5 items-center' : 'items-center' : 'items-start'"
              >
                <span
                  v-if="!level"
                  class="sr-only"
                >{{ t('history.wonBy') }}</span>
                <span class="flex flex-none -space-x-1.5 pt-px">
                  <PartyMark
                    v-for="team in winners.slice(0, MARKS_MAX)"
                    :key="team"
                    :face="faceOf(team)"
                    :size="16"
                    :picture="24"
                  />
                </span>
                <span
                  data-names
                  class="min-w-0"
                  :class="level ? 'wrap-anywhere' : 'line-clamp-2'"
                  :aria-hidden="winners.length > NAMES_MAX ? 'true' : undefined"
                >{{ text }}<AppTooltip :cut="text === names">{{ names }}</AppTooltip></span>
                <span
                  v-if="winners.length > NAMES_MAX"
                  class="sr-only"
                >{{ names }}</span>
                <span
                  v-if="result.corrected"
                  class="flex-none rounded-chip border-[1.5px] border-edge px-1.5 text-caption font-extrabold @max-[440px]:absolute @max-[440px]:top-0 @max-[440px]:right-0"
                >{{ t('history.corrected') }}</span>
              </span>
            </span>
            <CutText
              v-if="scores"
              :text="scores"
              data-scores
              class="shrink-[4] truncate font-num text-small text-ink-2 @max-[440px]:order-1 @max-[440px]:basis-full @max-[440px]:max-w-full @max-[440px]:pl-9"
              :class="corrections ? 'max-w-[30%]' : 'max-w-[38%]'"
            />
            <AppIcon
              :icon="ChevronDown"
              :size="16"
              class="group-open:rotate-180"
            />
          </summary>
          <ol class="m-0 flex list-none flex-col gap-1.5 border-t-2 border-line-soft px-3 py-2.5">
            <li
              v-for="line in result.places"
              :key="line.team"
              class="flex items-center gap-2 text-small"
            >
              <span
                data-place
                class="w-6 flex-none font-display text-body"
              >{{ line.place }}.</span>
              <PartyMark
                :face="faceOf(line.team)"
                :size="20"
                :picture="28"
              />
              <span class="flex min-w-0 flex-1 items-center gap-1.5">
                <CutText
                  as="b"
                  :text="nameOf(line.team)"
                  data-name
                  class="min-w-0 truncate"
                />
                <YouTag v-if="isOwn(faceOf(line.team))" />
              </span>
              <span
                v-if="!countsWins"
                data-earns
                class="flex-none font-num text-ink-2"
              >{{ t('result.earns', { n: line.points }, line.points) }}</span>
              <CutText
                v-if="line.score !== null"
                :text="line.score"
                data-score
                class="max-w-[30%] flex-none truncate font-num"
              />
            </li>
          </ol>
        </details>
        <!-- Over the end of the summary row (its right padding makes room), 6px = the border + (48px row - 40px button) / 2. -->
        <IconButton
          v-if="corrections"
          :icon="Pencil"
          :label="t('history.correct', { n: result.number })"
          :size="40"
          class="absolute top-1.5 right-1.5"
          @click="correctionFor = result.roundId"
        />
      </li>

      <li
        v-for="round in open"
        :key="round.id"
        class="flex min-h-11 min-w-0 items-center gap-2.5 rounded-md border-2 border-dashed border-ink-3 px-3 py-1.5 text-ink-2"
      >
        <span
          class="size-[26px] flex-none rounded-full border-2 border-dashed border-ink-3"
          aria-hidden="true"
        />
        <CutText
          as="b"
          :text="round.game.name"
          data-game
          class="min-w-0 flex-1 truncate text-small"
        />
        <span class="flex-none rounded-pill border-2 border-line bg-primary px-2.5 py-0.5 text-caption font-extrabold whitespace-nowrap text-on-primary">
          {{ t('rounds.playing') }}
        </span>
      </li>
    </ol>

    <PairingResultSheet
      v-if="corrections && chosenPairing"
      open
      :pairing="chosenPairing"
      :game="chosen?.game ?? null"
      :correction="chosen"
      :teams="teams"
      :save="(places, seen) => corrections!.save(chosen!.roundId, places, seen)"
      @close="correctionFor = null"
    />
    <ResultEntry
      v-if="corrections"
      :open="chosen !== null && chosenPairing === null"
      :game="chosen?.game ?? null"
      :correction="chosen"
      :teams="teams"
      :points-table="corrections.pointsTable"
      :save="(places, seen) => corrections!.save(chosen!.roundId, places, seen)"
      @close="correctionFor = null"
    />
  </section>
</template>
