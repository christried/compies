<script setup lang="ts">
import { loadGsap, type Gsap } from '~/utils/common/gsap'
import { teamSurfaceStyle } from '~/utils/common/team-style'
import { raceAt, raceBeats, raceLanes, type RaceGame, type RaceParty } from '~/utils/replay/race'
import { buildRace, nextRaceLabel, poseRace, type RaceOptions, type RaceParts } from '~/utils/replay/race-timeline'

// The Battle replay's prototype (#1075): the storyboard's race as one GSAP timeline, fed with made-up data, eight lanes with 10 or
// 30 games (`?games=30`). Only the dev server and the staging build serve it (the module `replay-prototype` in nuxt.config.ts,
// test/build/replay-prototype.test.ts). Throwaway: it answers whether the race runs smoothly on a mid-range phone. #684 builds the
// real replay on app/utils/replay/ and turns this page into a harness for it.

const { t, tm, rt } = useI18n()
const route = useRoute()
const gameCount = computed(() => (route.query.games === '30' ? 30 : 10))

// Made-up data, the same on every load (a seeded generator).
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}
const PARTIES: RaceParty[] = [
  { colour: 1, name: 'Wilde Gurken Bande', short: 'GU' },
  { colour: 2, name: 'Team Orange', short: 'OR' },
  { colour: 3, name: 'Käse Turbo', short: 'KÄ' },
  { colour: 4, name: 'Nacht Eulen', short: 'EU' },
  { colour: 5, name: 'Die Pixelpiraten', short: 'PI' },
  { colour: 6, name: 'Couch Kommando', short: 'CO' },
  { colour: 7, name: 'Lagfreie Zone', short: 'LA' },
  { colour: 8, name: 'Controller-Chaoten mit sehr langem Namen', short: 'CC' },
]
const GAME_NAMES = ['Rocket League', 'Mario Kart 8', 'Counter-Strike 2', 'Overcooked 2', 'Codenames', 'Gang Beasts', 'Tetris 99',
  'Fall Guys', 'Among Us', 'Golf With Your Friends', 'Super Smash Bros.', 'Jackbox Party Pack', 'Worms W.M.D', 'Pummel Party', 'Gartic Phone']
const POINTS = [8, 6, 5, 4, 3, 2, 1, 0]
function madeUpGames(count: number): RaceGame[] {
  const random = seeded(684)
  return Array.from({ length: count }, (_, game) => {
    const order = PARTIES.map((_, party) => party).sort(() => random() - 0.5)
    const points: number[] = []
    order.forEach((party, place) => {
      // Now and then a Shared place: the same points as the one before.
      const shared = place > 0 && random() < 0.12
      points[party] = shared ? points[order[place - 1]!]! : POINTS[place]!
    })
    return { name: GAME_NAMES[game % GAME_NAMES.length]!, points }
  })
}

const games = computed(() => madeUpGames(gameCount.value))
const beats = computed(() => raceBeats(PARTIES, games.value))
const geometry = raceLanes(PARTIES.length)
const refs = computed(() => (tm('replay.refs') as unknown as Parameters<typeof rt>[0][]).map(message => rt(message)))
const winners = computed(() => beats.value.at(-1)?.leaders ?? [])

const options = computed<RaceOptions>(() => ({
  parties: PARTIES,
  games: games.value,
  beats: beats.value,
  texts: {
    start: 'Start',
    counter: (game, count) => `Spiel ${game} / ${count}`,
    cutNumber: game => `Spiel ${game}`,
    win: 'Sieg',
    lead: t('replay.lead'),
    refs: refs.value,
    finale: winners.value.map(party => `${PARTIES[party]!.name} gewinnt mit ${beats.value.at(-1)!.totals[party]} Punkten.`).join(' '),
  },
}))

const track = ref<HTMLElement>()
const fx = ref<HTMLElement>()
const counter = ref<HTMLElement>()
const cut = ref<HTMLElement>()
const cutA = ref<HTMLElement>()
const cutB = ref<HTMLElement>()
const finale = ref<HTMLElement>()
// Function refs, so the arrays keep the parties' order.
const lanes: HTMLElement[] = []
const tokens: HTMLElement[] = []
const points: HTMLElement[] = []

const state = ref<'idle' | 'playing' | 'paused' | 'done'>('idle')
const fast = ref(false)
let gsap: Gsap | undefined
let timeline: ReturnType<Gsap['timeline']> | undefined
let width = 0

function parts(): RaceParts {
  return {
    track: track.value!, fx: fx.value!, counter: counter.value!, cut: cut.value!, cutA: cutA.value!, cutB: cutB.value!,
    lanes, tokens, points, finale: finale.value!,
  }
}

function build(keep: boolean) {
  if (!gsap || !track.value) return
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
    const game = nextRaceLabel(was, games.value.length) - 1
    poseRace(gsap, parts(), width, options.value, game)
    gsap.set(lanes, { scaleX: 1 })
    if (playing) timeline.play()
  }
  else {
    state.value = 'idle'
  }
}

function play() {
  if (!timeline) return
  if (timeline.progress() >= 1) timeline.restart()
  else timeline.play()
  state.value = 'playing'
}
function toggle() {
  if (state.value === 'playing') {
    timeline?.pause()
    state.value = 'paused'
  }
  else {
    play()
  }
}
function next() {
  if (!timeline || !gsap) return
  const game = nextRaceLabel(timeline.time(), games.value.length)
  timeline.seek(raceAt(game), true)
  poseRace(gsap, parts(), width, options.value, game - 1)
  gsap.set(lanes, { scaleX: 1 })
  if (state.value !== 'playing') timeline.pause()
}
function speed() {
  fast.value = !fast.value
  timeline?.timeScale(fast.value ? 2 : 1)
}
function restart() {
  build(false)
  play()
}

let resize: ResizeObserver | undefined
onMounted(async () => {
  gsap = await loadGsap()
  build(false)
  resize = new ResizeObserver(() => {
    if (track.value && track.value.clientWidth !== width) build(true)
  })
  if (track.value) resize.observe(track.value)
})
watch(gameCount, () => nextTick(() => build(false)))
onBeforeUnmount(() => {
  resize?.disconnect()
  timeline?.kill()
})

const playLabel = computed(() => (state.value === 'playing' ? t('replay.pause') : state.value === 'done' ? 'Nochmal' : t('replay.play')))
const BUTTON = 'h-11 rounded-pill border-[2.5px] border-line px-4 font-bold text-[15px] shadow-[3px_3px_0_var(--cp-line)] active:translate-[3px] active:shadow-none'
</script>

<template>
  <main class="mx-auto w-full max-w-3xl px-4 py-6">
    <h1 class="mb-1 text-[28px]">
      Replay-Prototyp
    </h1>
    <p class="mb-4 text-small text-ink-2">
      Erfundene Daten, acht Lanes.
      <NuxtLink
        to="?games=10"
        class="underline"
        :class="gameCount === 10 && 'font-bold'"
      >10 Spiele</NuxtLink> ·
      <NuxtLink
        to="?games=30"
        class="underline"
        :class="gameCount === 30 && 'font-bold'"
      >30 Spiele</NuxtLink>
    </p>

    <section
      data-replay
      :data-state="state"
      :data-games="gameCount"
      class="tex-paper relative flex flex-col gap-3 overflow-hidden rounded-[16px] border-(length:--cp-bw) border-line px-4 pt-3.5 pb-4"
    >
      <div class="flex min-h-[34px] items-center gap-2.5">
        <span
          ref="counter"
          class="flex-none rounded-pill border-2 border-line bg-surface px-2.5 py-1 text-[13px] font-extrabold"
        >Start</span>
        <div
          ref="cut"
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
      </div>

      <div
        class="relative min-w-0 rounded-[12px] border-[3px] border-line bg-surface"
        :style="{ height: `${PARTIES.length * geometry.lane + 14}px` }"
      >
        <div class="absolute top-0 right-0 bottom-0 w-3 rounded-r-[9px] border-l-[3px] border-line bg-[repeating-linear-gradient(0deg,var(--cp-line)_0_12px,var(--cp-surface)_12px_24px)]" />
        <div
          ref="track"
          class="absolute top-1 right-[15px] bottom-1 left-1"
        >
          <template
            v-for="(party, index) in PARTIES"
            :key="party.colour"
          >
            <div
              class="absolute right-0 left-0 border-dashed border-line/25"
              :class="index < PARTIES.length - 1 && 'border-b-2'"
              :style="{ top: `${index * geometry.lane}px`, height: `${geometry.lane}px` }"
            >
              <div
                :ref="el => { lanes[index] = el as HTMLElement }"
                class="absolute inset-y-1 left-0 w-full rounded-[6px] opacity-30"
                :style="teamSurfaceStyle(party.colour)"
              />
            </div>
            <div
              :ref="el => { tokens[index] = el as HTMLElement }"
              class="absolute left-0 z-2 grid place-items-center rounded-full border-[3px] border-line text-[11px] font-extrabold shadow-[3px_3px_0_var(--cp-line)]"
              :style="{ ...teamSurfaceStyle(party.colour), top: `${index * geometry.lane + geometry.lane / 2 - geometry.token / 2}px`, width: `${geometry.token}px`, height: `${geometry.token}px` }"
            >
              <span
                class="rounded-[5px] px-[3px]"
                :style="{ background: `var(--cp-team-${party.colour})` }"
              >{{ party.short }}</span>
            </div>
            <span
              :ref="el => { points[index] = el as HTMLElement }"
              class="absolute left-0 z-2 font-num text-[16px] leading-none"
              :style="{ top: `${index * geometry.lane + geometry.lane / 2 - 8}px` }"
            >0</span>
          </template>
          <div
            ref="fx"
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 z-6"
          />
        </div>
      </div>

      <p
        ref="finale"
        class="invisible min-h-6 font-bold"
      />

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          :class="[BUTTON, 'bg-primary text-on-primary']"
          data-play
          @click="toggle"
        >
          {{ playLabel }}
        </button>
        <button
          type="button"
          :class="[BUTTON, 'bg-surface']"
          @click="next"
        >
          {{ t('replay.next') }}
        </button>
        <button
          type="button"
          :class="[BUTTON, 'min-w-13 font-num font-normal', fast ? 'bg-primary text-on-primary' : 'bg-surface']"
          :aria-pressed="fast"
          aria-label="Doppelte Geschwindigkeit"
          @click="speed"
        >
          {{ t('replay.speed') }}
        </button>
        <button
          type="button"
          :class="[BUTTON, 'bg-surface']"
          @click="restart"
        >
          Von vorn
        </button>
      </div>
    </section>
  </main>
</template>
