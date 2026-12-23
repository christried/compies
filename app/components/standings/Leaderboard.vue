<script setup lang="ts">
import { ArrowDown, ArrowUp, Ban, Check, Equal, Hand, Minus } from '@lucide/vue'
import { isOwn } from '~/utils/board/party-face'
import { countDurationMs, deltaPop, highlightRow, reducedMotion, STAMP_DELAY_MS, unwatched, winnerStamp } from '~/utils/common/motion'
import { claimCues, standingsCues } from '~/utils/sound/sound-cues'
import type { CatchupPill } from '~/utils/standings/catchup-pills'
import { CATCHUP_PILL_TRANSITION } from '~/utils/rounds/catchup-motion'
import { pointsDelta, rankMoves, type StandingsNews } from '~/utils/standings/standings-news'
import type { BoardTeam } from '~~/shared/event'
import type { LeagueRow } from '~~/shared/league'
import { isDecided } from '~~/shared/pairing-plan'
import type { EndView, StandingView } from '~~/shared/stage'
import { TrophyIcon } from '~/utils/common/memphis-icons'

// The Standings (#274, GLOSSARY: Standings, Shared place; 02-components § Leaderboard, 03-screens 17): every Party's
// rank and points, in the order the Event read gives (points descending, then team; `standingsOf` is the only place that ranks, so this
// sorts nothing). A shared rank prints the same text twice („1.“, „1.“, „3.“). A real table, so a screen reader walks it by rank, Party and
// points; its row layout is the artboard's card-like rows, drawn on the native cells (a border on each cell, rounded at the ends,
// `border-separate` for the gaps), because `display: flex` on a `tr` would drop the table semantics in some browsers.
// Rows are keyed by team, in free-for-all by the Party's Player (two who swap Seats change no rank, #1120), and carry `data-team`; the `tbody` is a Vue move group, so a row that takes a new place glides (`lb-swap`, #276).
// In motion (#276, 04-motion § Leaderboard): the page's `news` (useStandingsNews, one owner for both Leaderboards) says that a Result is new.
// Then each Party's points count up from what the page saw, a delta pill pops in the points cell, and on the stage (`celebrate`) the winners get a
// stamp and 18 sticker confetti from the first winner's row. A Standings change without news does nothing but move the rows. The announcement
// for screen readers is the page's live region, not this table's: with the stage and the side panel mounted together, two would read it twice.
// `framed` is the stage block's card; the „Tabelle“ tab (the side panel, the phone's view) is unframed.
// In free-for-all (#1057, 23-alle-gegen-alle § B) a Party is its Player (`useParties`): the Profile picture with the Team colour's ring and symbol in
// the TeamMark's place, „Du“ and a `paper-2` row for the viewer's own, a „=“ on the rank disc of a shared rank (said as „Rang 1, geteilt“) and the
// Leading Party's mark on every row on rank 1. A Teams table has none of these and stays as it was.
// While a catch-up turn is open (#1063, decision 1, 24-aufholjagd § Leaderboard) a pill after the name says what the Party does now: „Bannt“, or „Hat
// gebannt“ while another Trailing Party still bans, or „Sucht aus“ while one Party picks under Loser's Pick (#1064; `catchupPills`). It is a verb, ink on paper, with no row tint; it is part of the row's text, so it is read with it. It comes and goes with
// `CATCHUP_PILL_TRANSITION` (24-aufholjagd § 04-motion addition).
// In a League (#694, 31-turnierbaum-und-liga.md § The screens of the Liga) every row also says how many games the Party has played, won, drawn and lost: in columns of
// their own where the table is wide enough (480px), else in a second line under the name, so a phone shows them all. Under the table stand the reasons where
// Parties have the same points and are not on the same rank (LeagueTieBreaks).
const props = withDefaults(defineProps<{
  standings: StandingView[]
  end: EndView
  teams: BoardTeam[]
  framed?: boolean
  /** The stage block only: the stamp and the confetti (the side panel's scroll container would clip the stamp). */
  celebrate?: boolean
  news?: StandingsNews | null
  /** The stage block only (#442): the block has not arrived on top; the table keeps the Standings the news says the page saw before it, and the sequence starts in the render that turns `hold` off. */
  hold?: boolean
  /** The id of a heading outside this table that names it (#274): the phone's „Tabelle“ view, whose page h1 is the title; then the Leaderboard shows no h2 of its own. */
  labelledBy?: string
  /** The catch-up pill per team while a turn is open (`catchupPills`); none without. */
  catchup?: Partial<Record<number, CatchupPill>>
}>(), { framed: false, celebrate: false, news: null, hold: false, catchup: () => ({}) })

const CATCHUP = {
  bans: { icon: Ban, key: 'table.catchup.bans', classes: 'border-line bg-ink text-paper' },
  banned: { icon: Check, key: 'table.catchup.banned', classes: 'border-line bg-paper-2 text-ink-2' },
  picks: { icon: Hand, key: 'table.catchup.picks', classes: 'border-line bg-ink text-paper' },
} as const

const { t } = useI18n()
/** The Event page's player (#741): where nothing was provided it does nothing. */
const playCue = useImmediateCue()
const headingId = useId()
const root = useTemplateRef('root')
const confetti = useTemplateRef('confetti')

const { ffa, faceOf } = useParties(() => props.teams)

// A bracket's Standings (#693, 31-turnierbaum-und-liga.md): the points are games won, and a Party has its rank only once it is out. Until the final is
// decided the Parties still in share rank 1 in the read, which is nobody's lead yet, so their disc shows „–“ and no row is marked as first.
const { plan, countsWins, league } = usePairingPlan()
const stillIn = (standing: StandingView) => countsWins.value && !props.end.decided && standing.rank === 1
const left = computed(() => (countsWins.value && !props.end.decided ? props.standings.filter(stillIn).length : 0))
/** Nothing is decided yet, by a Result or by a Walkover. */
const empty = computed(() => props.end.played === 0 && !plan.value?.pairings.some(isDecided))
const kicker = computed(() => {
  const { played, gameCount } = props.end
  if (empty.value) return null
  if (played === 0) return left.value > 0 ? t('table.left', { left: left.value }) : null
  return left.value > 0 ? t('table.afterLeft', { n: played, total: gameCount, left: left.value }) : t('table.after', { n: played, total: gameCount })
})

/** A Leaderboard that mounts with a news younger than this plays it (the first Result creates the stage block in the render that brings the news); an older one is a tab opened later. */
const FRESH_MS = 1000
/** The confetti leaves just as the stamp lands (the stamp starts at 0.52 s and `DS Scoring` fires the burst at 0.56 s). */
const CONFETTI_AT_MS = 560
/** Where the burst starts, from the right edge of the winner's row. */
const CONFETTI_INSET = 60
const STAGGER_MS = 40
/** `lb-swap`: spring, the slower duration, each row after the one before it; the reduced twins do nothing. */
const MOVE_CLASS = 'transition-transform dur-slower ease-spring motion-reduce:transition-none reduced:transition-none [transition-delay:var(--lb-delay,0ms)]'

/** The news this Leaderboard plays: its own copy, so a news it did not play (a stale one at mount) shows nothing. */
const playing = shallowRef<StandingsNews | null>(null)
/** The news that waits for the block to arrive on top (#442, `hold`): the table shows its `before` until then. Two Results inside one wait are one sequence, from the table the viewer saw to the latest Result. */
const waiting = shallowRef<StandingsNews | null>(null)
let playedKey = 0
let burstTimer: ReturnType<typeof setTimeout> | undefined

// Runs before the render of the update that carries the news, so the pills and the first number of the count are in that very render.
watch(() => props.news, (news, previous) => {
  if (!news) {
    playing.value = null
    waiting.value = null
    return
  }
  if (news.key === playedKey) return
  playedKey = news.key
  // `previous` is undefined only on the first run, at mount. The rule does not run again when `hold` ends.
  if (previous === undefined && Date.now() - news.at >= FRESH_MS) return
  if (!props.hold) {
    playing.value = news
    waiting.value = null
    return
  }
  // The pills of a news that still plays leave by their fade; its table is the one on screen, the `before` of the next.
  playing.value = null
  waiting.value = waiting.value ? { ...news, before: waiting.value.before } : news
}, { immediate: true })

// Declared after the news watcher: the news and the end of the hold may come in one update. The watcher of `playing` then starts the pills, the stamp and the confetti.
watch(() => props.hold, (hold) => {
  if (hold || !waiting.value) return
  playing.value = waiting.value
  waiting.value = null
})

/** A row of the table: in a League with the games behind its points. */
type Row = StandingView & Partial<LeagueRow>

/** The rows of a held table (#442): `before` in its order and with its points; a Party it lacks comes last with 0 points and its current rank, a Party the Standings lack is dropped. */
function heldTable(before: Row[], standings: Row[]): Row[] {
  const current = new Map(standings.map(standing => [standing.team, standing] as const))
  const kept = before.filter(standing => current.has(standing.team))
  const known = new Set(kept.map(standing => standing.team))
  return [...kept, ...standings.filter(standing => !known.has(standing.team)).map(({ team, rank }) => ({ team, rank, points: 0 }))]
}

/** The Standings the table shows: the new ones, or the ones before the Result while the news waits for the block. */
const current = computed((): Row[] => league.value?.table ?? props.standings ?? [])
const shown = computed(() => (waiting.value ? heldTable(waiting.value.before, current.value) : current.value))

/** A League's columns between the name and the points: the letters its head shows, and the word behind each. */
const TALLIES = [
  { key: 'played', word: 'table.colPlayed' },
  { key: 'won', word: 'table.colWon' },
  { key: 'level', word: 'table.colLevel' },
  { key: 'lost', word: 'table.colLost' },
] as const
function tallyOf({ won = 0, level = 0, lost = 0 }: Row) {
  const played = won + level + lost
  const count = (key: string, n: number) => t(key, { n }, n)
  return {
    counts: { played, won, level, lost },
    said: t('table.tally', { played: count('table.tallyPlayed', played), won: count('table.wins', won), level: count('table.tallyLevel', level), lost: count('table.tallyLost', lost) }),
  }
}

const deltas = computed(() => (playing.value ? pointsDelta(playing.value.before, props.standings) : null))
const moves = computed(() => new Map((playing.value ? rankMoves(playing.value.before, props.standings) : []).map(move => [move.team, move] as const)))
const startOf = (team: number) => playing.value?.before.find(standing => standing.team === team)?.points ?? (playing.value ? 0 : undefined)

type PillKind = 'up' | 'down' | 'same'
const PILLS = {
  up: { icon: ArrowUp, classes: 'bg-success text-on-success' },
  down: { icon: ArrowDown, classes: 'bg-surface text-ink' },
  same: { icon: Minus, classes: 'bg-paper-2 text-ink' },
} as const
function pillOf(team: number) {
  const move = moves.value.get(team)
  const kind: PillKind = move === undefined ? 'same' : move.to < move.from ? 'up' : 'down'
  const delta = deltas.value?.get(team) ?? 0
  // A real minus (U+2212), like the artboard's „−“; „+0“ for a Party that gained nothing.
  return { ...PILLS[kind], text: delta < 0 ? `−${-delta}` : `+${delta}` }
}

// Each row with its pill, computed once per change instead of three times per row (#288). The pill is set exactly while the news plays.
// `shared` and the free-for-all row's look are read off the shown table, so a held table (#442) marks what it shows.
const rows = computed(() => shown.value.map((standing) => {
  const face = faceOf(standing.team)
  return {
    standing,
    face,
    pill: playing.value ? pillOf(standing.team) : null,
    stillIn: stillIn(standing),
    tally: league.value ? tallyOf(standing) : null,
    first: standing.rank === 1 && !stillIn(standing),
    shared: ffa.value && !stillIn(standing) && shown.value.some(other => other.team !== standing.team && other.rank === standing.rank),
    lead: ffa.value && standing.rank === 1 && !stillIn(standing),
    fill: isOwn(face) ? 'bg-paper-2' : 'bg-surface',
  }
}))

function burst(news: StandingsNews) {
  const card = root.value
  const row = card?.querySelector(`tr[data-team="${news.winners[0]}"]`)
  if (!card || !row) return
  const cardBox = card.getBoundingClientRect()
  const rowBox = row.getBoundingClientRect()
  confetti.value?.burst(rowBox.right - cardBox.left - CONFETTI_INSET, rowBox.top + rowBox.height / 2 - cardBox.top)
}

function play(news: StandingsNews) {
  const card = root.value
  if (!card) return
  // The sounds of the sequence (#741), whichever Leaderboard starts first asks for the swap and the ticks, the stage's for the winner.
  for (const cue of claimCues(news.cuesAsked, standingsCues({
    before: news.before, after: props.standings, winners: news.winners, celebrate: props.celebrate, reducedMotion: reducedMotion(), countMs: countDurationMs(), stampDelayMs: STAMP_DELAY_MS,
  }))) playCue(cue.id, cue.delayMs)
  clearTimeout(burstTimer)
  for (const pill of card.querySelectorAll('[data-delta]')) deltaPop(pill)
  for (const move of rankMoves(news.before, props.standings)) {
    const row = card.querySelector(`tr[data-team="${move.team}"]`)
    if (row) highlightRow(row)
  }
  if (!props.celebrate) return
  for (const stamp of card.querySelectorAll('[data-stamp]')) winnerStamp(stamp)
  if (news.winners.length > 0) burstTimer = setTimeout(() => burst(news), CONFETTI_AT_MS)
}

onMounted(() => {
  if (playing.value) play(playing.value)
})
watch(playing, (news) => {
  if (news) play(news)
}, { flush: 'post' })
onBeforeUnmount(() => clearTimeout(burstTimer))
</script>

<template>
  <section
    ref="root"
    :aria-labelledby="labelledBy ?? headingId"
    class="flex min-w-0 flex-col gap-2"
    :class="framed && 'relative rounded-card border-(length:--cp-bw) border-edge bg-surface p-4 shadow-stage'"
  >
    <div class="mb-1 flex flex-col leading-tight">
      <!-- No kicker before the first Result (#274): „Nach Spiel 0 von 6“ says nothing; the empty line below does. -->
      <p
        v-if="kicker"
        class="m-0 text-small font-bold text-ink-2"
      >
        {{ kicker }}
      </p>
      <h2
        v-if="!labelledBy"
        :id="headingId"
        class="m-0 font-display text-h2 font-normal"
      >
        {{ t('table.title') }}
      </h2>
    </div>

    <p
      v-if="empty"
      class="m-0 text-ink-2"
    >
      {{ t('table.empty') }}
    </p>

    <!-- The box a League's table asks for its width. -->
    <div
      v-else
      :class="league && '@container'"
    >
      <table
        :aria-labelledby="labelledBy ?? headingId"
        class="-my-2 w-full border-separate border-spacing-y-2"
      >
        <!-- A bracket shows the head of its last column: the numbers are games won, not points (#693). A League (#694) shows the letters of its columns. -->
        <thead :class="!countsWins && !league && 'sr-only'">
          <tr>
            <th scope="col">
              <span class="sr-only">{{ t('table.colRank') }}</span>
            </th>
            <th scope="col">
              <span class="sr-only">{{ t('table.colParty') }}</span>
            </th>
            <template v-if="league">
              <th
                v-for="{ key, word } in TALLIES"
                :key="key"
                scope="col"
                class="hidden px-1 text-center text-small font-bold text-ink-2 @min-[480px]:table-cell"
              >
                <span aria-hidden="true">{{ t(`table.short.${key}`) }}</span>
                <span class="sr-only">{{ t(word) }}</span>
              </th>
            </template>
            <th
              scope="col"
              class="pr-3 text-right text-small font-bold text-ink-2"
            >
              {{ t(countsWins ? 'table.colWins' : 'table.colPoints') }}
            </th>
          </tr>
        </thead>
        <!-- `lb-swap` (04-motion): the rows glide into their new order, each 0.04 s after the one before it. The class names are the motion tokens; under reduced motion the move does nothing and the changed rows get the highlight. -->
        <TransitionGroup
          tag="tbody"
          :move-class="unwatched() ? undefined : MOVE_CLASS"
        >
          <tr
            v-for="({ standing, face, pill, shared, lead, fill, stillIn: playsOn, first, tally }, index) in rows"
            :key="face.kind === 'player' ? face.userId : standing.team"
            :data-team="standing.team"
            :style="{ '--lb-delay': `${index * STAGGER_MS}ms` }"
          >
            <td
              class="w-px rounded-l-md border-y-2 border-l-2 border-edge py-1.5 pr-2.5 pl-1.5"
              :class="fill"
            >
              <span class="relative grid">
                <span
                  data-rank
                  :aria-hidden="shared || playsOn ? 'true' : undefined"
                  class="grid size-[38px] place-items-center rounded-sm border-edge font-display text-h4"
                  :class="first ? 'border-[3px] bg-primary text-on-primary' : 'border-[2.5px] bg-surface text-ink'"
                >{{ playsOn ? '–' : `${standing.rank}.` }}</span>
                <span
                  v-if="playsOn"
                  class="sr-only"
                >{{ t('table.stillIn') }}</span>
                <!-- A shared rank (23-alle-gegen-alle § B): the same number on each of its rows and the „=“ on the disc; read out as one phrase. -->
                <template v-if="shared">
                  <span
                    data-shared
                    aria-hidden="true"
                    class="absolute -top-1.5 -right-1.5 grid size-[17px] place-items-center rounded-pill border-2 border-edge bg-surface text-ink"
                  >
                    <Equal
                      :size="10"
                      :stroke-width="3"
                    />
                  </span>
                  <span class="sr-only">{{ t('table.shared', { n: standing.rank }) }}</span>
                </template>
              </span>
            </td>
            <td
              class="w-full max-w-0 border-y-2 border-edge py-1.5 pr-2.5"
              :class="fill"
            >
              <div class="flex items-center gap-2.5">
                <PartyMark
                  :face="face"
                  :size="28"
                  :picture="36"
                />
                <div class="flex min-w-0 flex-1 flex-col">
                  <div class="flex items-center gap-2.5">
                    <CutText
                      as="b"
                      :text="face.name"
                      data-name
                      class="min-w-0 truncate text-ui"
                    />
                    <YouTag v-if="isOwn(face)" />
                    <Transition v-bind="CATCHUP_PILL_TRANSITION">
                      <span
                        v-if="catchup[standing.team]"
                        data-catchup
                        class="inline-flex h-[26px] flex-none items-center gap-[5px] rounded-pill border-2 pr-2.5 pl-[7px] text-caption font-extrabold whitespace-nowrap"
                        :class="CATCHUP[catchup[standing.team]!].classes"
                      >
                        <AppIcon
                          :icon="CATCHUP[catchup[standing.team]!].icon"
                          :size="13"
                        /><span :class="league && '@max-[379px]:sr-only'">{{ t(CATCHUP[catchup[standing.team]!].key) }}</span>
                      </span>
                    </Transition>
                    <span
                      v-if="lead"
                      data-lead
                      class="grid size-[26px] flex-none place-items-center rounded-pill border-2 border-line bg-primary text-on-primary shadow-[2px_2px_0_var(--cp-shadow-ink)]"
                    >
                      <AppIcon
                        :icon="TrophyIcon"
                        :size="14"
                      />
                      <span class="sr-only">{{ t('table.lead') }}</span>
                    </span>
                  </div>
                  <!-- A League's games on a narrow table: numbers with the letters of the wide table's head, read out in words. -->
                  <div
                    v-if="tally"
                    data-tally
                    class="mt-0.5 text-caption leading-tight text-ink-2 @min-[480px]:hidden"
                  >
                    <span class="sr-only">{{ tally.said }}</span>
                    <span
                      aria-hidden="true"
                      class="flex flex-wrap gap-x-1 @min-[300px]:gap-x-1.5"
                    >
                      <span
                        v-for="{ key } in TALLIES"
                        :key="key"
                        class="whitespace-nowrap"
                      ><b class="font-extrabold text-ink">{{ tally.counts[key] }}</b>&thinsp;{{ t(`table.short.${key}`) }}</span>
                    </span>
                  </div>
                </div>
              </div>
            </td>
            <template v-if="tally">
              <td
                v-for="{ key } in TALLIES"
                :key="key"
                :data-tally="key"
                class="hidden min-w-9 border-y-2 border-edge px-1 py-1.5 text-center font-num text-body @min-[480px]:table-cell"
                :class="fill"
              >
                {{ tally.counts[key] }}
              </td>
            </template>
            <td
              class="relative rounded-r-md border-y-2 border-r-2 border-edge py-1.5 pr-3 pl-1 text-right align-middle"
              :class="fill"
            >
              <div class="flex items-center justify-end gap-2">
                <Transition
                  leave-active-class="transition-opacity dur-fast ease-in"
                  leave-to-class="opacity-0"
                >
                  <span
                    v-if="pill"
                    data-delta
                    aria-hidden="true"
                    class="h-6 flex-none items-center gap-1 rounded-pill border-2 border-edge px-2 text-small leading-none font-extrabold"
                    :class="[pill.classes, league ? 'hidden @min-[380px]:inline-flex' : 'inline-flex']"
                  >
                    <component
                      :is="pill.icon"
                      :size="12"
                      :stroke-width="3"
                    />{{ pill.text }}
                  </span>
                </Transition>
                <CpNum
                  class="text-h2 leading-none"
                  :value="standing.points"
                  :from="startOf(standing.team)"
                  :say="t(countsWins ? 'table.wins' : 'table.points', { n: standing.points }, standing.points)"
                />
              </div>
              <!-- The stamp is a physical sticker: the yellow is the same in both Appearances (`DS Scoring` data-won), its border and ink are tokens so they stay visible on Dunkel (#406). Decorative: the live region says who won. -->
              <Transition
                leave-active-class="transition-opacity dur-fast ease-in"
                leave-to-class="opacity-0"
              >
                <span
                  v-if="celebrate && playing?.winners.includes(standing.team)"
                  data-stamp
                  aria-hidden="true"
                  class="absolute -top-6 -right-2.5 rounded-sm border-[3px] border-line bg-primary px-2.5 py-0.5 font-display text-body-lg leading-tight whitespace-nowrap text-on-primary shadow-sm"
                  style="transform: rotate(8deg)"
                >{{ t(playing.kind === 'entered' ? 'table.winStamp' : 'table.wonStamp', { n: playing.number }) }}</span>
              </Transition>
            </td>
          </tr>
        </TransitionGroup>
      </table>
    </div>

    <p
      v-if="league && !empty"
      aria-hidden="true"
      class="m-0 text-caption text-ink-2"
    >
      {{ t('table.legend') }}
    </p>
    <LeagueTieBreaks
      v-if="league && !waiting"
      :teams="teams"
    />

    <StickerConfetti
      v-if="celebrate"
      ref="confetti"
    />
  </section>
</template>
