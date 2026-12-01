<script setup lang="ts">
import type { BoardTeam } from '~~/shared/event'
import type { ResultView } from '~~/shared/stage'

// The Battle replay's harness (#1075, #684): the real replay layer (`BattleReplayLayer`) fed with made-up data, eight lanes with 10 or 30
// games (`?games=30`), so the operator judges the real thing on a phone. Only the dev server and the staging build serve it (the module
// `replay-prototype` in nuxt.config.ts, test/build/replay-prototype.test.ts). It goes once the operator's verdict on #1075 is in.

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
const TEAMS: BoardTeam[] = ['Wilde Gurken Bande', 'Team Orange', 'Käse Turbo', 'Nacht Eulen', 'Die Pixelpiraten', 'Couch Kommando',
  'Lagfreie Zone', 'Controller-Chaoten mit sehr langem Namen'].map((name, index) => ({ position: index + 1, name }))
const GAME_NAMES = ['Rocket League', 'Mario Kart 8', 'Counter-Strike 2', 'Overcooked 2', 'Codenames', 'Gang Beasts', 'Tetris 99',
  'Fall Guys', 'Among Us', 'Golf With Your Friends', 'Super Smash Bros.', 'Jackbox Party Pack', 'Worms W.M.D', 'Pummel Party', 'Gartic Phone']
const POINTS = [8, 6, 5, 4, 3, 2, 1, 0]

/** `count` Results of eight Parties, now and then with a Shared place. */
function madeUpResults(count: number): ResultView[] {
  const random = seeded(684)
  return Array.from({ length: count }, (_, game) => {
    const order = TEAMS.map(team => team.position).sort(() => random() - 0.5)
    const places: ResultView['places'] = []
    order.forEach((team, index) => {
      const shared = index > 0 && random() < 0.12
      const place = shared ? places[index - 1]!.place : index + 1
      places.push({ team, place, points: POINTS[place - 1]!, score: null })
    })
    const name = GAME_NAMES[game % GAME_NAMES.length]!
    return {
      roundId: `made-up-${game + 1}`,
      number: game + 1,
      game: { id: `made-up-game-${game}`, name } as ResultView['game'],
      places,
      corrected: false,
      correctedAt: null,
      resultAt: '2026-11-30T20:00:00.000Z',
    }
  })
}

const view = computed(() => ({ results: madeUpResults(gameCount.value), teams: TEAMS }))
const open = ref(false)
onMounted(() => {
  open.value = true
})
// A new count is a new replay from the start.
watch(gameCount, async () => {
  open.value = false
  await nextTick()
  open.value = true
})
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
    <AppButton @click="open = true">
      Replay ansehen
    </AppButton>
    <BattleReplayLayer
      :open="open"
      :view="view"
      @close="open = false"
    />
  </main>
</template>
