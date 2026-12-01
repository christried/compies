<script setup lang="ts">
import { Pause, Play } from '@lucide/vue'
import { teamSurfaceStyle } from '~/utils/common/team-style'
import type { Gsap } from '~/utils/common/gsap'
import { raceAt, raceBeats, raceGames, raceLanes, raceLeft, raceSpeech } from '~/utils/replay/race'
import { buildRace, CROWN_RISE, nextRaceLabel, poseRace, type RaceOptions, type RaceParts, type RaceRig } from '~/utils/replay/race-timeline'
import type { BoardTeam } from '~~/shared/event'
import type { ResultView } from '~~/shared/stage'

// The Battle replay (#684, spec #1073 § The replay; 05-assets.md § Battle replay storyboard, reference/BattleReplay.dc.html): one lane per Party
// that moves on game by game to the final Standings, the Winner in front (every Winner in a Tie). Purely on this device: nothing is sent or
// stored. Its data is what the finished page's read carries: the Rounds with their Results as they stand now, and the Parties (`useParties`:
// a team's mark and name, a free-for-all Player's picture and Display name). Vue owns the facts, GSAP the pixels: the full variant is one
// paused GSAP timeline (`buildRace`) with a label per game; the calm one (Reduced motion, or a GSAP chunk that failed) is still frames, one
// per game, with „Weiter“, and needs no GSAP. A screen reader hears what it is (`replay.intro`), the calm frames' Standings, and the end.
const props = withDefaults(defineProps<{
  /** The finished Event's Rounds with a Result (the read's `results`), in any order: the replay takes them by number. */
  results: readonly Pick<ResultView, 'number' | 'game' | 'places'>[]
  /** The read's teams: one lane per position. Without the Event page's Parties, their Team names. */
  teams: readonly BoardTeam[]
  /** The full variant starts by itself once GSAP is there. */
  autoplay?: boolean
  /** The id of the sentence that says what this is, for the layer's `aria-describedby`. */
  introId?: string
}>(), { autoplay: true, introId: undefined })

const { t, tm, rt } = useI18n()
const { faceOf } = useParties(() => props.teams)
const roomy = useRoomy()
const ownIntroId = useId()

const count = computed(() => props.teams.length)
const faces = computed(() => Array.from({ length: count.value }, (_, index) => faceOf(index + 1)))
const games = computed(() => raceGames(props.results))
const beats = computed(() => raceBeats(count.value, games.value))
const geometry = computed(() => raceLanes(count.value))
const max = computed(() => Math.max(1, ...(beats.value.at(-1)?.totals ?? [0])))
const winners = computed(() => beats.value.at(-1)?.leaders ?? [])
const speech = computed(() => raceSpeech(beats.value, games.value, team => faces.value[team - 1]!.name, t))
const refs = computed(() => (tm('replay.refs') as unknown as Parameters<typeof rt>[0][]).map(message => rt(message)))
/** The Profile picture's size in a token: the largest that fits it. */
const picture = computed(() => ({ 42: 40, 34: 32, 28: 28 } as const)[geometry.value.token as 42 | 34 | 28])

/** Decided once mounted: the calm variant under Reduced motion and when GSAP does not load. null: not yet (the server, the first paint). */
const variant = ref<'full' | 'calm' | null>(null)
const calm = computed(() => variant.value === 'calm')
/** Compibert's pose beside the track. */
const rig = ref<RaceRig>('idle')
/** What the polite live region says: the calm frame's Standings, and the end. Silent while the full variant runs. */
const announcement = ref('')

// ---- the calm variant: still frames, one per game

/** -1: the start; 0 … n-1: after that game; n: the end. */
const frame = ref(-1)
const ended = computed(() => frame.value >= games.value.length)
const frameTotals = computed(() => (frame.value < 0 ? faces.value.map(() => 0) : beats.value[Math.min(frame.value, beats.value.length - 1)]!.totals))
const stepLabel = computed(() => {
  if (frame.value < 0) return t('replay.start')
  if (ended.value) return t('replay.done')
  return frame.value === games.value.length - 1 ? t('replay.result') : t('replay.step')
})
const calmCounter = computed(() => (frame.value < 0 ? t('replay.start') : t('replay.counter', { n: Math.min(frame.value + 1, games.value.length), count: games.value.length })))
const calmCut = computed(() => {
  if (frame.value < 0) return null
  if (ended.value) return { a: t('replay.win'), b: winners.value.map(team => faces.value[team - 1]!.name).join(' & ') }
  return { a: t('replay.game', { n: frame.value + 1 }), b: games.value[frame.value]!.name }
})
const won = (party: number) => ended.value && winners.value.includes(party + 1)

function step() {
  if (ended.value) return
  frame.value++
  rig.value = ended.value ? 'dance' : 'idle'
  announcement.value = ended.value ? speech.value.finale : speech.value.after[frame.value]!
}

/** A token's, its points' and its crown's place in a calm frame. */
function calmToken(party: number) {
  const { token } = geometry.value
  return { left: raceLeft(frameTotals.value[party]!, max.value, token), transform: won(party) ? 'scale(1.25)' : undefined, opacity: ended.value && !won(party) ? 0.6 : undefined }
}
function calmPoints(party: number) {
  const { token } = geometry.value
  return won(party)
    ? { left: `calc(${raceLeft(max.value, max.value, token)} + ${token + 16}px)` }
    : { left: `calc(${raceLeft(frameTotals.value[party]!, max.value, token)} + ${token + 10}px)` }
}

// ---- the full variant: one GSAP timeline

const track = useTemplateRef<HTMLElement>('track')
const fx = useTemplateRef<HTMLElement>('fx')
const counter = useTemplateRef<HTMLElement>('counter')
const cut = useTemplateRef<HTMLElement>('cut')
const cutA = useTemplateRef<HTMLElement>('cutA')
const cutB = useTemplateRef<HTMLElement>('cutB')
const finale = useTemplateRef<HTMLElement>('finale')
// Function refs, so the arrays keep the order of the Parties.
const lanes: HTMLElement[] = []
const tokens: HTMLElement[] = []
const points: HTMLElement[] = []

const state = ref<'idle' | 'playing' | 'paused' | 'done'>('idle')
const fast = ref(false)
let gsap: Gsap | undefined
let timeline: ReturnType<Gsap['timeline']> | undefined
let width = 0

const options = computed<RaceOptions>(() => ({
  parties: faces.value,
  games: games.value,
  beats: beats.value,
  texts: {
    start: t('replay.start'),
    counter: (n, all) => t('replay.counter', { n, count: all }),
    cutNumber: n => t('replay.game', { n }),
    win: t('replay.win'),
    lead: t('replay.lead'),
    refs: refs.value,
    finale: speech.value.finale,
  },
  // The storyboard's sound cues (`br-cutin` …) have no files yet: `onCue` is where they will play.
  onRig: (pose) => {
    rig.value = pose
  },
  onBeat: (game) => {
    if (game >= games.value.length) announcement.value = speech.value.finale
  },
}))

function parts(): RaceParts {
  return {
    track: track.value!, fx: fx.value!, counter: counter.value!, cut: cut.value!, cutA: cutA.value!, cutB: cutB.value!,
    lanes, tokens, points, finale: finale.value!,
  }
}

function build(keep: boolean) {
  if (!gsap || !track.value || !fx.value) return
  const was = timeline?.time() ?? 0
  const playing = state.value === 'playing'
  timeline?.kill()
  width = track.value.clientWidth
  timeline = buildRace(gsap, parts(), width, options.value)
  timeline.timeScale(fast.value ? 2 : 1)
  timeline.eventCallback('onComplete', () => {
    state.value = 'done'
  })
  if (keep && was > 0) {
    timeline.time(Math.min(was, timeline.duration()), true)
    poseRace(gsap, parts(), width, options.value, nextRaceLabel(was, games.value.length) - 1)
    gsap.set(lanes, { scaleX: 1 })
    if (playing) timeline.play()
  }
  else {
    state.value = 'idle'
  }
}

function play() {
  if (!timeline) return
  if (timeline.progress() >= 1) restart()
  else {
    timeline.play()
    state.value = 'playing'
  }
}
function toggle() {
  if (state.value !== 'playing') return play()
  timeline?.pause()
  state.value = 'paused'
  rig.value = 'idle'
}
function next() {
  if (!timeline || !gsap) return
  const game = nextRaceLabel(timeline.time(), games.value.length)
  timeline.seek(raceAt(game), true)
  poseRace(gsap, parts(), width, options.value, game - 1)
  gsap.set(lanes, { scaleX: 1 })
  rig.value = 'idle'
  if (state.value !== 'playing') timeline.pause()
}
function speed() {
  fast.value = !fast.value
  timeline?.timeScale(fast.value ? 2 : 1)
}
function restart() {
  announcement.value = ''
  rig.value = 'idle'
  if (calm.value) {
    frame.value = -1
    return
  }
  build(false)
  timeline?.play()
  state.value = 'playing'
}

let resize: ResizeObserver | undefined
let gone = false
onMounted(async () => {
  if (reducedMotion()) {
    variant.value = 'calm'
    return
  }
  try {
    gsap = await loadGsap()
  }
  catch {
    if (!gone) variant.value = 'calm'
    return
  }
  if (gone) return
  variant.value = 'full'
  await nextTick()
  build(false)
  if (props.autoplay) play()
  if (typeof ResizeObserver === 'undefined' || !track.value) return
  resize = new ResizeObserver(() => {
    if (track.value && track.value.clientWidth !== width) build(true)
  })
  resize.observe(track.value)
})
onBeforeUnmount(() => {
  gone = true
  resize?.disconnect()
  timeline?.kill()
})

/** The built timeline, for the tests of its labels. */
defineExpose({ timeline: () => timeline })

const playLabel = computed(() => (state.value === 'playing' ? t('replay.pause') : state.value === 'done' ? t('replay.again') : t('replay.play')))
</script>

<template>
  <section
    data-replay
    :data-variant="variant"
    :data-state="calm ? (ended ? 'done' : `frame-${frame}`) : state"
    class="relative flex flex-col gap-3 overflow-hidden rounded-[16px] border-(length:--cp-bw) border-line tex-paper px-4 pt-3.5 pb-4"
  >
    <p
      :id="introId ?? ownIntroId"
      class="sr-only"
    >
      {{ t('replay.intro') }}
    </p>

    <!-- The counter and the game's cut-in. GSAP writes the full variant's texts; Vue the calm frames'. -->
    <div
      class="flex min-h-[34px] items-center gap-2.5"
      aria-hidden="true"
    >
      <template v-if="calm">
        <span
          data-counter
          class="flex-none rounded-pill border-2 border-line bg-surface px-2.5 py-1 text-[13px] font-extrabold"
        >{{ calmCounter }}</span>
        <div
          v-if="calmCut"
          data-cut
          class="flex min-w-0 items-baseline gap-2 overflow-hidden rounded-[10px] border-[2.5px] border-line bg-primary px-3.5 py-1.5 whitespace-nowrap text-on-primary shadow-[3px_3px_0_var(--cp-line)]"
        >
          <b class="font-num text-[13px] font-normal">{{ calmCut.a }}</b>
          <span class="truncate font-display text-[22px] leading-none">{{ calmCut.b }}</span>
        </div>
      </template>
      <template v-else>
        <span
          ref="counter"
          data-counter
          class="flex-none rounded-pill border-2 border-line bg-surface px-2.5 py-1 text-[13px] font-extrabold"
        >{{ t('replay.start') }}</span>
        <div
          ref="cut"
          data-cut
          class="invisible flex min-w-0 items-baseline gap-2 overflow-hidden rounded-[10px] border-[2.5px] border-line bg-primary px-3.5 py-1.5 whitespace-nowrap text-on-primary shadow-[3px_3px_0_var(--cp-line)]"
        >
          <b
            ref="cutA"
            class="font-num text-[13px] font-normal"
          />
          <span
            ref="cutB"
            class="truncate font-display text-[22px] leading-none"
          />
        </div>
      </template>
    </div>

    <!-- The race: the Parties' names beside their lanes, the track, Compibert beside it on a wide screen. Hidden from assistive technology,
         which hears the live region instead. -->
    <div
      class="flex items-end gap-3"
      aria-hidden="true"
    >
      <ol
        class="relative w-[28%] max-w-40 flex-none"
        :style="{ height: `${count * geometry.lane + 14}px` }"
      >
        <li
          v-for="(face, index) in faces"
          :key="face.position"
          data-lane-name
          class="absolute inset-x-0 flex items-center text-[13px] leading-tight font-bold"
          :style="{ top: `${7 + index * geometry.lane}px`, height: `${geometry.lane}px` }"
        >
          <span class="truncate">{{ face.name }}</span>
        </li>
      </ol>
      <div
        class="relative min-w-0 flex-1 rounded-[12px] border-[3px] border-line bg-surface"
        :style="{ height: `${count * geometry.lane + 14}px` }"
      >
        <div class="absolute top-0 right-0 bottom-0 w-3 rounded-r-[9px] border-l-[3px] border-line bg-[repeating-linear-gradient(0deg,var(--cp-line)_0_12px,var(--cp-surface)_12px_24px)]" />
        <div
          ref="track"
          class="absolute top-1 right-[15px] bottom-1 left-1"
        >
          <template
            v-for="(face, index) in faces"
            :key="face.position"
          >
            <div
              class="absolute right-0 left-0 border-dashed border-line/25"
              :class="index < count - 1 && 'border-b-2'"
              :style="{ top: `${index * geometry.lane}px`, height: `${geometry.lane}px` }"
            >
              <div
                :ref="el => { lanes[index] = el as HTMLElement }"
                class="absolute inset-y-1 left-0 w-full rounded-[6px] opacity-30"
                :style="teamSurfaceStyle(face.position)"
              />
            </div>
            <div
              :ref="el => { tokens[index] = el as HTMLElement }"
              data-token
              :data-team="face.position"
              class="absolute left-0 z-2 grid place-items-center rounded-full shadow-[3px_3px_0_var(--cp-line)]"
              :style="{
                top: `${index * geometry.lane + geometry.lane / 2 - geometry.token / 2}px`,
                width: `${geometry.token}px`,
                height: `${geometry.token}px`,
                ...(calm ? calmToken(index) : {}),
              }"
            >
              <PartyMark
                :face="face"
                :size="geometry.token"
                :picture="picture"
              />
            </div>
            <span
              v-if="calm"
              data-points
              class="absolute z-2 font-num text-[16px] leading-none"
              :style="{ top: `${index * geometry.lane + geometry.lane / 2 - 8}px`, ...calmPoints(index) }"
            >{{ frameTotals[index] }}</span>
            <span
              v-else
              :ref="el => { points[index] = el as HTMLElement }"
              data-points
              class="absolute left-0 z-2 font-num text-[16px] leading-none"
              :style="{ top: `${index * geometry.lane + geometry.lane / 2 - 8}px` }"
            >0</span>
            <!-- The calm end frame's crowns; the full variant's are GSAP's, in the fx layer. -->
            <svg
              v-if="calm && won(index)"
              data-crown
              viewBox="0 0 40 26"
              width="34"
              height="22"
              class="absolute z-7"
              :style="{
                top: `${index * geometry.lane + geometry.lane / 2 - geometry.token / 2 - CROWN_RISE}px`,
                left: `calc(${raceLeft(frameTotals[index]!, max, geometry.token)} + ${geometry.token / 2 - 17}px)`,
              }"
            >
              <path
                d="M3 23L6 5L14 14L20 2L26 14L34 5L37 23Z"
                style="fill:var(--cp-primary);stroke:var(--cp-line);stroke-width:3;stroke-linejoin:round"
              />
            </svg>
          </template>
          <div
            ref="fx"
            class="pointer-events-none absolute inset-0 z-6"
          />
        </div>
      </div>
      <div
        v-if="roomy"
        class="h-24 w-28 flex-none"
      >
        <CompibertRig
          variant="full"
          :size="112"
          :state="rig"
        />
      </div>
    </div>

    <p
      v-if="calm"
      data-finale
      class="min-h-6 font-bold"
    >
      {{ ended ? speech.finale : '' }}
    </p>
    <p
      v-else
      ref="finale"
      data-finale
      class="invisible min-h-6 font-bold"
    />

    <div class="flex flex-wrap items-center gap-2">
      <template v-if="calm">
        <AppButton
          data-step
          :aria-disabled="ended ? 'true' : undefined"
          @click="step"
        >
          {{ stepLabel }}
        </AppButton>
      </template>
      <template v-else>
        <AppButton
          data-play
          :aria-label="state === 'playing' ? t('replay.pauseLabel') : t('replay.playLabel')"
          @click="toggle"
        >
          <AppIcon
            :icon="state === 'playing' ? Pause : Play"
            :size="14"
          />
          {{ playLabel }}
        </AppButton>
        <AppButton
          variant="secondary"
          data-next
          @click="next"
        >
          {{ t('replay.next') }}
        </AppButton>
        <AppButton
          :variant="fast ? 'primary' : 'secondary'"
          class="min-w-13 font-num font-normal"
          :aria-pressed="fast"
          :aria-label="t('replay.fast')"
          @click="speed"
        >
          {{ t('replay.speed') }}
        </AppButton>
      </template>
      <AppButton
        variant="secondary"
        data-restart
        @click="restart"
      >
        {{ t('replay.restart') }}
      </AppButton>
      <div
        v-if="!roomy"
        class="ml-auto h-[65px] w-[76px] flex-none"
      >
        <CompibertRig
          variant="full"
          :size="76"
          :state="rig"
        />
      </div>
    </div>

    <p
      role="status"
      aria-live="polite"
      class="sr-only"
    >
      {{ announcement }}
    </p>
  </section>
</template>
