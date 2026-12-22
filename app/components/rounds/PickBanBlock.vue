<script setup lang="ts">
import { Ban, Check, Clock, Eye, History, LayoutGrid, X } from '@lucide/vue'
import { leagueUpNext, pairingOnStage } from '~/utils/pairings/pairing-view'
import { reasonKey } from '~/utils/common/api-error'
import { joinNames } from '~/utils/common/list'
import { clockTick, revealTile } from '~/utils/common/motion'
import type { PickBanGameFace } from '~/composables/rounds/usePickBanNames'
import { catchupStamp, resultRowIn } from '~/utils/rounds/catchup-motion'
import { clockText } from '~/utils/rounds/veto-bar'
import { gamesToPlay, placesFree } from '~/utils/rounds/pick-ban-places'
import { drawSpins, drawStep, needsLastGame, pickBanFace, revealHoldEnd, turnSecondsLeft, turnWordKey } from '~/utils/rounds/pick-ban-stage'
import type { PickBanTileState } from '~/components/rounds/PickBanTile.vue'
import { leadersOf } from '~~/shared/finish'
import { msOf } from '~~/shared/instant'
import { partiesOf as pairingParties } from '~~/shared/pairing-plan'
import type { EventView } from '~~/shared/event'
import type { PickBanKind, TurnStartRejection } from '~~/shared/pick-ban'
import { turnSecondsOf } from '~~/shared/settings'
import type { PickBanChoiceView } from '~~/shared/stage'
import { GamepadIcon, PadlockIcon, WheelIcon } from '~/utils/common/memphis-icons'

// The Pick & Ban block of the stage (#1069, spec #1066 stories 7 to 24, 25-pick-und-ban § PickBanBoard, frames A1 to C6, E1 and E2), in the
// AufholjagdBlock shell. One block with three faces (`pickBanFace`):
// - `calm`: the counts (open, banned, waiting, free places of the Game count), the „Letzter Zug“ line after a reveal or the notice after a cancel, the
//   Stands' notice, the open games and the banned ones as chips, and for the Host the two starts, each with its help line or, while the read's rule
//   refuses it, its reason in words (never worked out here: the read's `start`).
// - `turn`: what the running turn asks of this viewer (`turn.own`, the read's: the viewer's own Party alone), its clock, a tile per Party and the open
//   games as cards. A Player whose Party has not chosen holds a card to choose it; the chooser sees their game with „Deine Wahl“, a teammate that the
//   Party has chosen, everyone else neither (spec § Secrecy: every other Party's tile reads „Geheim“ for everyone). A teammate's choice arrives by the
//   named `turn.chosen` and a read: the holds leave, and a hold that was running says „Jemand von euch war schneller.“, naming nobody.
// - `reveal`: every Party's choice, the result rows and, with more different picks than places, the draw on the mini Glücksrad. It holds 10 s after its
//   last tile or place, then folds into calm; any Host action ends it (`pickBanFace`).
// - `lastGame` (#1070): a Tie on place 1 after the last game, until the game that decides it has its Result: the tied Parties and the Glücksrad of
//   „Letztes Spiel“ over the open and the waiting games (PickBanLastGame). In this mode it stands in for the stage's Tie notice (decision 5 on #1066).
// A cancel toasts for everyone who saw the turn run. The page follows the room: a start, a cancel and a reveal arrive as `event.changed`, a timed-out
// reveal by the read at the turn's end (event-stage.ts). The faces' motion: the tiles turn over at a reveal this page watched, the rows rise in after them.
const props = defineProps<{
  view: EventView
  /** The server's time in epoch ms (useServerClock). */
  serverNow: () => number
  /** The Host starts a turn (useStageActions); resolves to whether the server took it. */
  startTurn: (kind: PickBanKind) => Promise<boolean>
  /** A Player chooses a game for their Party in the running turn; resolves to whether the server took it (the hold drains on false). */
  choose: (turnId: string, gameId: string) => Promise<boolean>
  /** The Host's „Letztes Spiel“ after a Tie (#1070): the last game and its spin. */
  lastGame: () => Promise<boolean>
  /** The Host spins again for the game that decides a Tie (#1070). */
  spin: () => Promise<boolean>
}>()

const { t } = useI18n()
const { toast } = useToast()
const { ffa, faceOf, nameOf } = useParties(() => props.view.teams)
const pairingTitle = usePairingTitle()

const pb = computed(() => props.view.pickBan!)
const turn = computed(() => pb.value.turn)
const last = computed(() => pb.value.last)
const isHost = computed(() => props.view.event.isHost)
const hostName = computed(() => props.view.members.find(member => member.isHost)?.name ?? '')
const turnSeconds = computed(() => turnSecondsOf(props.view.settings ?? {}))
const gameCount = computed(() => gamesToPlay(props.view))
const places = computed(() => placesFree(props.view))
/** The Pairing the turns are for; a reveal's is the one that follows from its choices, so there is none then. */
const pairing = computed(() => (face.value === 'calm' || face.value === 'turn' ? pairingOnStage(props.view.pairingPlan, props.view.rounds) : null))
/** The same, named above the tiles, unless a League's `upNext` block names it (#694). */
const namedPairing = computed(() => (leagueUpNext(props.view) ? null : pairing.value))

// The clock: a turn counts down to its end, a reveal holds until it folds into calm. Read often enough for the timer's bar.
const holdEnd = computed(() => (turn.value ? msOf(turn.value.endsAt) : revealHoldEnd(pb.value)))
const ticker = useServerTicker(props.serverNow, { until: () => holdEnd.value, every: 100 })
const now = computed(() => ticker.value ?? props.serverNow())
const face = computed(() => pickBanFace(pb.value, props.view.rounds, now.value, needsLastGame(props.view)))

// The viewer's own Party: the turn's word while one runs (the read's), else the Seat the read gives the viewer.
const { ownTeam, partyOf, poolGameOf } = usePickBanNames(() => props.view, () => (turn.value ? turn.value.own?.team ?? null : undefined))
const partiesOf = (teams: readonly number[]) => joinNames(teams.map(partyOf))
const form = (key: string) => (ffa.value ? `${key}Ffa` : key)
const turnWord = (kind: PickBanKind) => t(turnWordKey(kind))
const hostForm = (key: string, params: Record<string, unknown> = {}) => (isHost.value ? t(`${key}Host`, params) : t(key, { host: hostName.value, ...params }))

/** A game's name, cover and players: the pool's face, or the read's name for a game that has left the pool. */
function gameOf(id: string): PickBanGameFace {
  const face = poolGameOf(id)
  if (face) return face
  const named = [...pb.value.banned, ...(last.value?.choices.flatMap(choice => (choice.game ? [choice.game] : [])) ?? [])].find(game => game.id === id)
  return { id, name: named?.name ?? '', cover: null, players: null }
}

const openGames = computed(() => pb.value.open.map(gameOf))
/** The Parties with a tile: all of them, or under a Pairing plan the two the turn is for, in the reveal the two that chose. */
const parties = computed(() => {
  if (!props.view.pairingPlan) return props.view.teams.map(team => team.position)
  return face.value === 'reveal' ? (last.value?.choices ?? []).map(choice => choice.team) : (turn.value?.parties ?? pb.value.parties)
})

// ---- calm ----
/** Under a Pairing plan (#693), why no turn can start now although turns may still come: a pick waits for its Pairing, or the Pairings left wait for a Result. */
const calmPairing = computed(() => {
  const plan = props.view.pairingPlan
  if (!plan || pb.value.places > 0) return null
  const next = plan.pairings.find(entry => entry.number === plan.next)
  const pick = pb.value.waiting[0]
  if (next && pick) {
    const more = plan.pairings.some(entry => entry.number !== next.number && (entry.state === 'ready' || entry.state === 'waiting'))
    const waits = t('pickBan.calm.waitsText', { pairing: pairingTitle(next, plan.pairings), game: gameOf(pick.gameId).name })
    return { title: t('pickBan.calm.waitsTitle'), text: more ? `${waits} ${t('pickBan.calm.waitsNext')}` : waits }
  }
  return plan.pairings.some(entry => entry.state === 'waiting') ? { title: t('pickBan.calm.resultTitle'), text: t('pickBan.calm.resultText') } : null
})
const calmTitle = computed(() => {
  if (calmPairing.value) return calmPairing.value.title
  if (pb.value.places === 0) return t('pickBan.calm.fullTitle')
  return last.value === null && pb.value.started === 0 ? t('pickBan.calm.firstTitle') : t('pickBan.calm.title')
})
const calmText = computed(() => {
  if (calmPairing.value) return calmPairing.value.text
  if (pb.value.places === 0) return t('pickBan.calm.fullText')
  return last.value === null && pb.value.started === 0 ? hostForm('pickBan.calm.firstText') : hostForm('pickBan.calm.text')
})
const counts = computed(() => [
  { key: 'open', value: pb.value.open.length, label: t('pickBan.count.open'), sub: t('pickBan.count.openSub'), strong: false },
  { key: 'banned', value: pb.value.banned.length, label: t('pickBan.count.banned'), sub: t('pickBan.count.bannedSub'), strong: false },
  { key: 'waiting', value: pb.value.waiting.length, label: t('pickBan.count.waiting'), sub: t('pickBan.count.waitingSub'), strong: false },
  { key: 'places', value: places.value, label: t('pickBan.count.places', places.value), sub: t('pickBan.count.placesSub', { n: gameCount.value }, gameCount.value), strong: true },
])

/** The groups of a reveal: each chosen game once, with the Parties that chose it, ascending. */
interface Group { game: { id: string, name: string, cover: string | null }, by: number[], result: PickBanChoiceView['result'] }
const groups = computed((): Group[] => {
  const byGame = new Map<string, Group>()
  for (const choice of last.value?.choices ?? []) {
    if (!choice.game) continue
    const known = byGame.get(choice.game.id)
    if (known) known.by.push(choice.team)
    else byGame.set(choice.game.id, { game: { ...gameOf(choice.game.id), name: choice.game.name || gameOf(choice.game.id).name }, by: [choice.team], result: choice.result })
  }
  return [...byGame.values()]
})

/** „Letzter Zug“ after a reveal, until the next turn starts. */
const lastLine = computed(() => {
  if (last.value?.outcome !== 'revealed') return null
  const taken = groups.value.filter(group => group.result === 'banned' || group.result === 'picked')
  const kind = last.value.kind
  if (taken.length === 0) return t(kind === 'ban' ? 'pickBan.lastBanNone' : 'pickBan.lastPickNone')
  const by = [...new Set(taken.flatMap(group => group.by))].sort((a, b) => a - b)
  return t(kind === 'ban' ? 'pickBan.lastBan' : 'pickBan.lastPick', { games: joinNames(taken.map(group => group.game.name)), parties: partiesOf(by) }, taken.length)
})

const stands = computed(() => !isHost.value && ownTeam.value === null)
const calmNotice = computed(() => {
  if (last.value?.outcome === 'cancelled') return { icon: X, text: hostForm('pickBan.cancelled', { turn: turnWord(last.value.kind) }) }
  if (last.value?.outcome === 'dropped') return { icon: X, text: t('pickBan.dropped', { turn: turnWord(last.value.kind) }) }
  return stands.value ? { icon: Eye, text: t('pickBan.noticeStands') } : null
})

/** The words of a start the read's rule refuses: the hand-off's long reasons with their numbers, any other reason in the shared words. */
function blockedText(rejection: TurnStartRejection): string {
  switch (rejection) {
    case 'places_full': return t('pickBan.blockedFull', {
      games: t('pickBan.blockedGames', { n: gameCount.value }, gameCount.value),
      started: pb.value.started,
      waiting: t('pickBan.blockedWaiting', { n: pb.value.waiting.length }, pb.value.waiting.length),
    })
    case 'too_few_open_games': return t('pickBan.blockedFew', { need: pb.value.parties.length + 1, n: pb.value.open.length }, pb.value.open.length)
    case 'no_open_game': return t('pickBan.blockedNone')
    default: return t(reasonKey(rejection))
  }
}
const reasonIds = { ban: useId(), pick: useId() }
const starts = computed(() => (['ban', 'pick'] as const).map((kind) => {
  const rejection = pb.value.start?.[kind] ?? null
  const help = props.view.pairingPlan
    ? t(kind === 'ban' ? 'pickBan.startBanHelpPairing' : 'pickBan.startPickHelpPairing', { s: turnSeconds.value })
    : kind === 'ban'
      ? t('pickBan.startBanHelp', { s: turnSeconds.value })
      : t('pickBan.startPickHelp', { n: pb.value.places, s: turnSeconds.value }, pb.value.places)
  return { kind, label: t(kind === 'ban' ? 'pickBan.startBan' : 'pickBan.startPick'), icon: kind === 'ban' ? Ban : Check, blocked: rejection !== null, line: rejection === null ? help : blockedText(rejection), id: reasonIds[kind] }
}))
const starting = ref(false)
async function start(kind: PickBanKind, blocked: boolean) {
  if (blocked || starting.value) return
  starting.value = true
  try {
    await props.startTurn(kind)
  }
  finally {
    starting.value = false
  }
}

// ---- turn ----
const own = computed(() => turn.value?.own ?? null)
const acting = computed(() => own.value?.state === 'open')
const kind = computed((): PickBanKind => (face.value === 'turn' ? turn.value!.kind : last.value?.kind ?? 'ban'))
const turnTitle = computed(() => {
  const current = turn.value!
  switch (own.value?.state) {
    case 'open': return t(form(current.kind === 'ban' ? 'pickBan.doBan' : 'pickBan.doPick'))
    case 'chosen': return t(form(current.kind === 'ban' ? 'pickBan.choseBan' : 'pickBan.chosePick'))
    case 'party_chose': return t('pickBan.mateTitle')
    default: return t('pickBan.watchTitle', { turn: turnWord(current.kind) })
  }
})
const turnText = computed(() => {
  const current = turn.value!
  switch (own.value?.state) {
    case 'open': return `${t(form('pickBan.doText'))} ${t(current.kind === 'ban' ? 'pickBan.effectBan' : 'pickBan.effectPick')}`
    case 'chosen': return t(form('pickBan.choseText'), { game: gameOf(own.value.gameId ?? '').name })
    case 'party_chose': return t(current.kind === 'ban' ? 'pickBan.mateBan' : 'pickBan.matePick')
    default:
      if (props.view.pairingPlan) return t(current.kind === 'ban' ? 'pickBan.watchBanPairing' : 'pickBan.watchPickPairing', { parties: partiesOf(current.parties) }, current.parties.length)
      return t(current.kind === 'ban' ? 'pickBan.watchBan' : 'pickBan.watchPick')
  }
})
const turnNotice = computed(() => {
  if (own.value?.state === 'not_counted') {
    // Under a Pairing plan (#693) a Party outside the turn's Pairing has no next turn to be promised: it may be out.
    const outside = pairing.value !== null && !pairingParties(pairing.value)?.includes(own.value.team)
    return t(form(outside ? 'pickBan.noticeOther' : 'pickBan.noticeLater'))
  }
  if (own.value !== null) return null
  return isHost.value ? t('pickBan.noticeHostOut') : t('pickBan.noticeStands')
})
const msLeft = computed(() => (turn.value ? Math.max(0, msOf(turn.value.endsAt) - now.value) : 0))
const secondsLeft = computed(() => (turn.value ? turnSecondsLeft(turn.value, now.value) : 0))
const fraction = computed(() => {
  if (!turn.value) return 0
  const length = msOf(turn.value.endsAt) - msOf(turn.value.startedAt)
  return length > 0 ? Math.min(1, msLeft.value / length) : 0
})
const lastTen = computed(() => secondsLeft.value <= 10)

/** The tile of a Party while the turn runs: the viewer's own Party as the read says, every other Party „Geheim“; one that does not count says why. */
function turnTile(team: number): PickBanTileState {
  const current = turn.value!
  if (own.value?.team === team) {
    switch (own.value.state) {
      case 'open': return 'open'
      case 'chosen': return 'chosen'
      case 'party_chose': return 'mate'
      default: return 'later'
    }
  }
  if (current.parties.includes(team)) return 'secret'
  return pb.value.parties.includes(team) ? 'later' : 'empty'
}

// A hold that runs while a teammate's choice arrives: the holds leave, and the toast names nobody (25-pick-und-ban § PickBanBoard „Too slow“).
const pressing = ref(false)
watch(() => own.value?.state, (state, before) => {
  if (before === 'open' && state === 'party_chose' && pressing.value) toast({ tone: 'info', text: t('error.choiceAlreadyMade') })
  pressing.value = false
})
const chooseGame = (gameId: string) => (turn.value ? props.choose(turn.value.id, gameId) : Promise.resolve(false))
const cardColumns = computed(() => (openGames.value.length > 8 ? 'md:grid-cols-6' : 'md:grid-cols-4'))

// The last ten seconds tick: the number pulses once a second (`clockTick`, VetoWindow's; none under reduced motion).
const timer = useTemplateRef<HTMLElement>('timer')
watch(secondsLeft, (seconds, before) => {
  if (face.value === 'turn' && seconds <= 10 && seconds !== before && timer.value) clockTick(timer.value)
})

// The clock's announcements: 30, 10 and 5 seconds left (VetoWindow's rule), once each while the page watches.
const timerAnnouncement = ref('')
watch(secondsLeft, (seconds, before) => {
  if (face.value !== 'turn' || before === undefined) return
  const mark = [30, 10, 5].find(at => seconds <= at && before > at)
  if (mark !== undefined) timerAnnouncement.value = t('pickBan.timerLeft', { n: mark }, mark)
})

// ---- reveal ----
const spins = computed(() => (last.value?.outcome === 'revealed' && last.value.draw ? drawSpins(last.value.draw, last.value.at) : []))
const step = computed(() => drawStep(spins.value, now.value))
const drawing = computed(() => spins.value.length > 0 && !step.value.done)
const revealTitle = computed(() => {
  const current = last.value!
  if (current.draw) return t('pickBan.revealDrawTitle')
  const n = groups.value.length
  if (current.kind === 'ban') return n === 0 ? t('pickBan.revealBanNone') : t('pickBan.revealBanTitle', { n }, n)
  return n === 0 ? t('pickBan.revealPickNone') : t('pickBan.revealPickTitle', { n }, n)
})
const revealText = computed(() => {
  const current = last.value!
  const extras = [
    groups.value.some(group => group.by.length > 1) ? t('pickBan.revealTwice') : null,
    current.choices.some(choice => choice.game === null) ? t('pickBan.revealLate') : null,
  ].filter(text => text !== null)
  if (current.draw) {
    const places = t('pickBan.pillPlaces', { n: current.draw.places }, current.draw.places)
    return [t('pickBan.revealDraw', { n: current.draw.games.length, places }), ...extras].join(' ')
  }
  if (current.kind === 'ban') return [t('pickBan.revealAll'), t('pickBan.revealBanOut'), ...extras].join(' ')
  return [t('pickBan.revealAll'), ...extras, hostForm('pickBan.revealPickDecides')].join(' ')
})
type RowStatus = 'out' | 'waits' | 'inWheel' | 'place' | 'stays'
const rows = computed(() => groups.value.map((group) => {
  const placeIndex = spins.value.findIndex(spin => spin.game === group.game.id)
  let status: RowStatus = last.value?.kind === 'ban' ? 'out' : 'waits'
  if (spins.value.length > 0) status = placeIndex >= 0 && placeIndex < step.value.placed ? 'place' : step.value.done ? 'stays' : 'inWheel'
  const label = status === 'place' ? t('pickBan.stPlace', { n: placeIndex + 1 }) : t(`pickBan.st${status[0]!.toUpperCase()}${status.slice(1)}`)
  const by = t(last.value?.kind === 'ban' ? 'pickBan.byBan' : 'pickBan.byPick', { parties: partiesOf(group.by) })
  return { ...group, status, label, byText: by, aria: t('pickBan.resultAria', { game: group.game.name, by, status: label }) }
}))
const STATUS = {
  out: { icon: Ban, classes: 'bg-hot text-on-hot' },
  waits: { icon: Check, classes: 'bg-primary text-on-primary' },
  place: { icon: Check, classes: 'bg-primary text-on-primary' },
  inWheel: { icon: WheelIcon, classes: 'bg-paper-2 text-ink' },
  stays: { icon: LayoutGrid, classes: 'bg-surface text-ink' },
} as const
const resultsHead = computed(() => t(last.value?.kind === 'ban' ? 'pickBan.headBan' : last.value?.draw ? 'pickBan.headDraw' : 'pickBan.headPick'))
/** The tile of a Party in the reveal: its game, or none in time; a Party that did not count in the turn has no line. */
function revealedTile(team: number): { state: PickBanTileState, game: { name: string, cover: string | null } | null, count: number } {
  const choice = last.value?.choices.find(entry => entry.team === team)
  if (!choice) return { state: 'empty', game: null, count: 1 }
  if (!choice.game) return { state: 'none', game: null, count: 1 }
  const group = groups.value.find(entry => entry.game.id === choice.game!.id)
  return { state: 'result', game: group?.game ?? null, count: group?.by.length ?? 1 }
}

// ---- lastGame ----
/** The tied Parties on place 1 and their points: the Standings' leaders. */
const lastGameText = computed(() => {
  const standings = props.view.standings ?? []
  const leaders = leadersOf(standings)
  const points = standings.find(standing => standing.team === leaders[0])?.points ?? 0
  return t('pickBan.lastGame.text', { parties: joinNames(leaders.map(nameOf)), points: t('pickBan.lastGame.points', { n: points }, points) })
})
const inWheel = computed(() => pb.value.tieSpin?.slices.length ?? pb.value.open.length + pb.value.waiting.length)

// ---- the shell ----
const shell = computed(() => {
  if (face.value === 'lastGame') {
    return { kicker: t('pickBan.lastGame.kicker'), icon: WheelIcon, title: t('pickBan.lastGame.title'), text: lastGameText.value, pill: t('pickBan.lastGame.pill', { n: inWheel.value }, inWheel.value), pillTone: 'paper' as const, emphasis: 'result' as const }
  }
  if (face.value === 'turn') {
    const current = turn.value!
    return {
      kicker: t('pickBan.kickerTurn', { turn: turnWord(current.kind) }),
      icon: current.kind === 'ban' ? Ban : Check,
      title: turnTitle.value,
      text: turnText.value,
      pill: current.kind === 'ban' ? t('pickBan.pillOpen', { n: pb.value.open.length }) : t('pickBan.pillPlaces', { n: places.value }, places.value),
      pillTone: 'paper' as const,
      emphasis: acting.value ? 'act' as const : 'wait' as const,
    }
  }
  if (face.value === 'reveal') {
    const current = last.value!
    return {
      kicker: t('pickBan.kickerTurn', { turn: turnWord(current.kind) }),
      icon: current.draw ? WheelIcon : current.kind === 'ban' ? Ban : Check,
      title: revealTitle.value,
      text: revealText.value,
      pill: t('pickBan.pillRevealed'),
      pillTone: 'ink' as const,
      emphasis: 'result' as const,
    }
  }
  return { kicker: t('pickBan.kicker'), icon: LayoutGrid, title: calmTitle.value, text: calmText.value, pill: t('pickBan.pillTime', { s: turnSeconds.value }), pillTone: 'paper' as const, emphasis: 'wait' as const }
})

// A cancel the page saw: the toast for everyone who watched the turn run (25-pick-und-ban § Dialogs and toasts). A load says it in calm's notice only.
const watchedTurn = ref<string | null>(turn.value?.id ?? null)
watch(() => turn.value?.id ?? null, (id) => {
  if (id !== null) watchedTurn.value = id
})
watch(() => last.value?.id, () => {
  const current = last.value
  if (current?.outcome === 'cancelled' && current.id === watchedTurn.value) toast({ tone: 'info', text: hostForm('pickBan.cancelToast', { turn: turnWord(current.kind) }) })
  if (current?.outcome === 'dropped' && current.id === watchedTurn.value) toast({ tone: 'info', text: t('pickBan.dropToast', { turn: turnWord(current.kind) }) })
  if (current && current.id === watchedTurn.value) watchedTurn.value = null
})

// The reveal this page watched: the tiles turn over, then the result rows rise in, a ban's „Raus“ lands as a stamp. A reveal found on a load plays nothing.
const block = useTemplateRef<{ $el: HTMLElement }>('block')
watch(face, (next, before) => {
  if (next !== 'reveal' || before !== 'turn') return
  const root = block.value?.$el
  root?.querySelectorAll('[data-tile]').forEach((element, index) => revealTile(element, index))
  root?.querySelectorAll('[data-result]').forEach((element, index) => resultRowIn(element, index))
  if (last.value?.kind === 'ban') root?.querySelectorAll('[data-status-pill]').forEach(element => catchupStamp(element))
}, { flush: 'post' })
</script>

<template>
  <AufholjagdBlock
    ref="block"
    data-pick-ban
    :data-face="face"
    :kicker="shell.kicker"
    :icon="shell.icon"
    :title="shell.title"
    :text="shell.text"
    :pill="shell.pill"
    :pill-tone="shell.pillTone"
    :emphasis="shell.emphasis"
    :turn-runs="face === 'turn'"
    :tone="face === 'lastGame' ? 'primary' : kind === 'ban' ? 'hot' : 'primary'"
  >
    <PairingMatchup
      v-if="namedPairing"
      :pairing="namedPairing"
      :teams="view.teams"
      :lead="t('pairing.next')"
    />
    <!-- ================= lastGame ================= -->
    <PickBanLastGame
      v-if="face === 'lastGame'"
      :view="view"
      :server-now="serverNow"
      :last-game="lastGame"
      :spin="spin"
    />

    <!-- ================= calm ================= -->
    <template v-else-if="face === 'calm'">
      <NoticeBanner
        v-if="calmNotice"
        data-notice
        :icon="calmNotice.icon"
      >
        {{ calmNotice.text }}
      </NoticeBanner>
      <dl class="m-0 grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <div
          v-for="count in counts"
          :key="count.key"
          :data-count="count.key"
          class="flex min-h-14 items-center gap-2.5 rounded-lg px-3 py-1.5"
          :class="count.strong ? 'border-[3px] border-line bg-surface' : 'border-2 border-edge bg-paper-2'"
        >
          <dd class="m-0 font-num text-h2 leading-none">
            <CpNum :value="count.value" />
          </dd>
          <dt class="flex flex-col leading-tight">
            <b class="text-ui font-extrabold">{{ count.label }}</b>
            <span class="text-caption font-bold text-ink-2">{{ count.sub }}</span>
          </dt>
        </div>
      </dl>
      <p
        v-if="lastLine"
        data-last
        class="m-0 flex items-start gap-2 text-ui font-bold text-pretty"
      >
        <AppIcon
          :icon="History"
          :size="16"
          class="mt-px flex-none"
        />
        {{ lastLine }}
      </p>
      <div
        v-if="isHost"
        role="group"
        :aria-label="t('pickBan.starts')"
        class="grid gap-3 md:grid-cols-2"
      >
        <div
          v-for="entry in starts"
          :key="entry.kind"
          class="flex min-w-0 flex-col gap-1.5"
        >
          <AppButton
            :data-start="entry.kind"
            :variant="entry.kind === 'ban' ? 'hot' : 'primary'"
            size="lg"
            class="w-full"
            :aria-disabled="entry.blocked || starting ? 'true' : undefined"
            :aria-describedby="entry.id"
            @click="start(entry.kind, entry.blocked)"
          >
            <AppIcon
              :icon="entry.icon"
              :size="18"
            />
            {{ entry.label }}
            <AppIcon
              v-if="entry.blocked"
              :icon="PadlockIcon"
              :size="15"
            />
          </AppButton>
          <span
            :id="entry.id"
            class="text-center text-small font-bold text-pretty"
            :class="entry.blocked ? 'text-ink' : 'text-ink-2'"
          >{{ entry.line }}</span>
        </div>
      </div>
      <div class="flex flex-col gap-2">
        <span class="text-caption font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ t('pickBan.poolOpen', { n: openGames.length }) }}</span>
        <ul
          :aria-label="t('pickBan.openGames')"
          class="m-0 flex list-none flex-wrap gap-2 p-0"
        >
          <li
            v-for="game in openGames"
            :key="game.id"
            data-open-chip
            class="inline-flex h-[38px] items-center gap-2 rounded-pill border-2 border-edge bg-surface pr-3 pl-1"
          >
            <img
              v-if="game.cover"
              :src="game.cover"
              alt=""
              class="size-7 rounded-pill border-2 border-edge object-cover"
            >
            <span
              v-else
              aria-hidden="true"
              class="grid size-7 place-items-center rounded-pill border-2 border-edge bg-paper"
            >
              <AppIcon
                :icon="GamepadIcon"
                :size="13"
              />
            </span>
            <b class="text-ui font-extrabold">{{ game.name }}</b>
          </li>
          <li
            v-if="openGames.length === 0"
            class="inline-flex h-[38px] items-center rounded-pill border-2 border-dashed border-ink-3 bg-paper-2 px-3.5 text-ui font-bold text-ink-2"
          >
            {{ t('pickBan.poolNone') }}
          </li>
        </ul>
      </div>
    </template>

    <!-- ================= turn ================= -->
    <template v-else-if="face === 'turn' && turn">
      <NoticeBanner
        v-if="turnNotice"
        data-notice
        :icon="Eye"
      >
        {{ turnNotice }}
      </NoticeBanner>
      <div class="flex flex-col gap-2">
        <div class="flex items-end justify-between gap-3">
          <span class="flex flex-col gap-0.5">
            <span class="text-small font-bold text-ink-2">{{ t('pickBan.timerLabel') }}</span>
            <b class="text-body font-extrabold">{{ acting ? t(form('pickBan.timerAct')) : t('pickBan.timerWatch') }}</b>
          </span>
          <span
            ref="timer"
            role="timer"
            :aria-label="t('pickBan.timerLeft', { n: secondsLeft }, secondsLeft)"
            class="inline-block origin-right font-num text-num-lg tabular-nums transition-colors dur-base"
            :class="lastTen ? 'text-hot' : 'text-ink'"
          >{{ clockText(secondsLeft) }}</span>
        </div>
        <div
          aria-hidden="true"
          class="relative h-4 overflow-hidden rounded-pill border-2 border-line bg-paper-2"
        >
          <span
            data-bar
            class="absolute inset-y-0 left-0 w-full origin-left"
            :class="lastTen ? 'bg-hot' : 'bg-ink'"
            :style="{ transform: `scaleX(${fraction})` }"
          />
        </div>
      </div>
      <div class="flex flex-col gap-2">
        <div class="flex flex-wrap items-baseline gap-x-2.5">
          <span class="text-caption font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ t('pickBan.tilesTitle') }}</span>
          <span class="text-small font-bold text-ink-2">{{ t('pickBan.tilesSub') }}</span>
        </div>
        <ul
          :aria-label="t('pickBan.tilesTitle')"
          class="m-0 grid list-none grid-cols-2 gap-2.5 p-0"
          :class="parties.length > 4 ? 'md:grid-cols-4' : parties.length === 3 ? 'md:grid-cols-3' : parties.length === 4 ? 'md:grid-cols-4' : 'md:grid-cols-2'"
        >
          <PickBanTile
            v-for="team in parties"
            :key="team"
            :team="team"
            :teams="view.teams"
            :state="turnTile(team)"
            :own="team === ownTeam"
            :kind="turn.kind"
            :game="own?.team === team && own.gameId ? gameOf(own.gameId) : null"
          />
        </ul>
      </div>
      <div class="flex flex-col gap-2">
        <span class="text-caption font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ t(turn.kind === 'ban' ? 'pickBan.poolBan' : 'pickBan.poolPick', { n: openGames.length }, openGames.length) }}</span>
        <ul
          :aria-label="t('pickBan.openGames')"
          class="m-0 grid list-none grid-cols-3 gap-2 p-0 md:gap-3"
          :class="cardColumns"
        >
          <li
            v-for="game in openGames"
            :key="game.id"
            :data-card="game.id"
            :role="acting ? 'group' : undefined"
            :aria-label="own?.gameId === game.id ? t('pickBan.cardMine', { game: game.name }) : game.name"
            class="relative flex min-w-0 flex-col rounded-lg bg-surface"
            :class="own?.state === 'chosen' && own.gameId === game.id ? 'border-[3px] border-line shadow-card' : 'border-2 border-line shadow-sm'"
          >
            <img
              v-if="game.cover"
              :src="game.cover"
              alt=""
              class="h-11 w-full rounded-t-lg-in border-b-2 border-edge object-cover md:h-[52px]"
            >
            <span
              v-else
              aria-hidden="true"
              class="grid h-11 w-full place-items-center rounded-t-lg-in border-b-2 border-edge bg-paper text-ink-2 md:h-[52px]"
            >
              <AppIcon
                :icon="GamepadIcon"
                :size="20"
              />
            </span>
            <span class="flex flex-1 flex-col gap-px px-2 pt-1.5 pb-2">
              <b class="line-clamp-2 text-small leading-tight font-extrabold hyphens-auto [overflow-wrap:break-word] md:text-ui">{{ game.name }}</b>
              <span
                v-if="game.players"
                class="text-caption leading-tight font-bold text-ink-2"
              >{{ game.players }}</span>
            </span>
            <Transition
              leave-active-class="transition-opacity dur-fast ease-out"
              leave-to-class="opacity-0"
            >
              <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- only notes that a hold runs; the button inside is the control -->
              <div
                v-if="acting"
                data-hold
                class="px-[7px] pb-[7px]"
                @pointerdown="pressing = true"
                @pointerup="pressing = false"
                @pointerleave="pressing = false"
                @keydown.space="pressing = true"
                @keydown.enter="pressing = true"
                @keyup="pressing = false"
              >
                <HoldToConfirmButton
                  :label="t(turn.kind === 'ban' ? 'pickBan.holdBan' : 'pickBan.holdPick')"
                  :aria-label="t(turn.kind === 'ban' ? 'pickBan.holdAriaBan' : 'pickBan.holdAriaPick', { game: game.name })"
                  :icon="turn.kind === 'ban' ? Ban : Check"
                  :variant="turn.kind === 'ban' ? 'hot' : 'primary'"
                  size="dock"
                  hint="none"
                  quiet
                  block
                  :action="() => chooseGame(game.id)"
                />
              </div>
            </Transition>
            <span
              v-if="own?.state === 'chosen' && own.gameId === game.id"
              data-badge
              aria-hidden="true"
              class="absolute -top-2.5 -right-2 inline-flex h-[26px] items-center gap-1 rounded-pill border-[2.5px] border-line px-[9px] text-caption font-extrabold whitespace-nowrap shadow-sm"
              :class="turn.kind === 'ban' ? 'bg-hot text-on-hot' : 'bg-primary text-on-primary'"
            >
              <AppIcon
                :icon="Check"
                :size="12"
              />
              {{ t('pickBan.tile.mine') }}
            </span>
          </li>
        </ul>
      </div>
      <p
        role="status"
        aria-live="polite"
        class="sr-only"
      >
        {{ timerAnnouncement }}
      </p>
    </template>

    <!-- ================= reveal ================= -->
    <template v-else-if="face === 'reveal' && last">
      <div class="flex flex-col gap-2">
        <span class="text-caption font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ t('pickBan.tilesRevealed') }}</span>
        <ul
          :aria-label="t('pickBan.tilesRevealed')"
          class="m-0 grid list-none grid-cols-2 gap-2.5 p-0"
          :class="parties.length > 4 ? 'md:grid-cols-4' : parties.length === 3 ? 'md:grid-cols-3' : parties.length === 4 ? 'md:grid-cols-4' : 'md:grid-cols-2'"
        >
          <PickBanTile
            v-for="team in parties"
            :key="`${last.id}-${team}`"
            :team="team"
            :teams="view.teams"
            :state="revealedTile(team).state"
            :own="team === ownTeam"
            :kind="last.kind"
            :game="revealedTile(team).game"
            :count="revealedTile(team).count"
          />
        </ul>
      </div>
      <div
        v-if="rows.length > 0"
        class="flex flex-col gap-2"
      >
        <span class="text-caption font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ resultsHead }}</span>
        <ul class="m-0 grid list-none gap-2 p-0 md:grid-cols-2">
          <li
            v-for="row in rows"
            :key="row.game.id"
            data-result
            :data-game="row.game.id"
            :data-status="row.status"
            :aria-label="row.aria"
            class="flex min-h-[60px] items-center gap-2.5 rounded-lg px-2.5 py-2"
            :class="row.status === 'stays' ? 'border-2 border-dashed border-ink-3 bg-paper-2' : row.status === 'place' ? 'border-[3px] border-line bg-surface' : 'border-2 border-edge bg-surface'"
          >
            <img
              v-if="row.game.cover"
              :src="row.game.cover"
              alt=""
              class="size-11 flex-none rounded-sm border-2 border-edge object-cover"
              :class="row.status === 'out' ? 'opacity-50' : ''"
            >
            <span
              v-else
              aria-hidden="true"
              class="grid size-11 flex-none place-items-center rounded-sm border-2 border-edge bg-paper text-ink-2"
              :class="row.status === 'out' ? 'opacity-50' : ''"
            >
              <AppIcon
                :icon="GamepadIcon"
                :size="18"
              />
            </span>
            <span
              aria-hidden="true"
              class="flex min-w-0 flex-1 flex-col gap-[3px] leading-tight"
            >
              <span class="flex flex-wrap items-center gap-1.5">
                <b
                  class="text-body font-extrabold [overflow-wrap:anywhere]"
                  :class="row.status === 'out' ? 'line-through' : ''"
                >{{ row.game.name }}</b>
                <span
                  v-if="row.by.length > 1"
                  class="grid h-5 place-items-center rounded-pill bg-ink px-[7px] font-num text-caption text-paper"
                >{{ t('pickBan.times', { n: row.by.length }) }}</span>
              </span>
              <span class="flex flex-wrap items-center gap-1.5 text-caption font-bold text-ink-2">
                <span class="flex gap-0.5">
                  <PartyMark
                    v-for="team in row.by"
                    :key="team"
                    :face="faceOf(team)"
                    :size="20"
                    :picture="24"
                  />
                </span>
                {{ row.byText }}
              </span>
            </span>
            <span
              data-status-pill
              aria-hidden="true"
              class="inline-flex h-[26px] flex-none items-center gap-[5px] rounded-pill border-2 border-edge px-[9px] text-caption font-extrabold whitespace-nowrap"
              :class="STATUS[row.status].classes"
            >
              <AppIcon
                :icon="STATUS[row.status].icon"
                :size="12"
              />
              {{ row.label }}
            </span>
          </li>
        </ul>
      </div>
      <PickBanDraw
        v-if="last.draw"
        :draw="last.draw"
        :at="last.at"
        :game-of="gameOf"
        :server-now="serverNow"
      />
      <p
        v-if="!drawing"
        data-back
        class="m-0 flex items-center gap-2 text-small font-bold text-ink-2"
      >
        <AppIcon
          :icon="Clock"
          :size="14"
        />
        {{ t('pickBan.back') }}
      </p>
    </template>

    <!-- The banned games, in calm and while a turn runs: struck, for good. -->
    <div
      v-if="(face === 'calm' || face === 'turn') && pb.banned.length > 0"
      class="flex flex-wrap items-center gap-2 border-t-2 border-line-soft pt-3"
    >
      <span class="text-caption font-extrabold tracking-[.08em] text-ink-2 uppercase">{{ t('pickBan.poolBanned', { n: pb.banned.length }) }}</span>
      <span
        v-for="game in pb.banned"
        :key="game.id"
        data-banned-chip
        class="inline-flex h-[30px] items-center gap-1.5 rounded-pill border-2 border-dashed border-ink-3 bg-paper-2 px-2.5"
      >
        <AppIcon
          :icon="Ban"
          :size="13"
          class="text-ink-2"
        />
        <span class="text-small font-bold line-through">{{ game.name }}</span>
      </span>
    </div>
  </AufholjagdBlock>
</template>
