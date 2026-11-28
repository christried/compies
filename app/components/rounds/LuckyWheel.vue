<script setup lang="ts">
import { Play } from '@lucide/vue'
import { MD_QUERY } from '~/composables/common/useMediaQuery'
import { GAME_GRID } from '~/utils/library/game-grid'
import { reducedMotion, wheelLabelFlip } from '~/utils/common/motion'
import { SCRAMBLE_FRAME_MS, finalAngle, morphLength, morphStage, removalEase, removalEnd, revealStage, scramble, sliceSpans, wheelAngle, type WheelTiming } from '~/utils/rounds/wheel'
import { BULB_RADIUS, FLAPPER_HINGE, FLAPPER_PLACEMENT, PIN_RADIUS, PIN_RING_RADIUS, WHEEL_COLOURS, bulbPoints, sliceFill, pinAngles, wheelPoint } from '~/utils/rounds/wheel-look'
import { bulbsLit, nextBulbChange } from '~/utils/rounds/wheel-bulbs'
import { WHEEL_MAX_PX, mascotWidthFor } from '~/utils/rounds/wheel-mascot'
import { flapperKick, pinCrossings } from '~/utils/rounds/wheel-pins'
import { cardPop, labelPop, popOver } from '~/utils/rounds/wheel-stop'
import { clipStartAt, clipStarted, stopReached } from '~~/shared/draw-timeline'
import type { HostGameFacts } from '~~/shared/game'
import type { WheelView } from '~~/shared/stage'
import { characterCount, cutToCharacters } from '~~/shared/text'
import { refillAt, refillPlan, type RefillPlan, type RestSlice } from '~/utils/rounds/wheel-refill'

// The Lucky Wheel on the stage (#229, 02-components § LuckyWheel, 04-motion § Lucky Wheel, reference App Spielrunde ?s=wheel).
// It shows the games left on the wheel and, from the server's spin, turns toward a fixed stop: the angle is a function of the
// server's clock alone (utils/rounds/wheel.ts), so every device, a late joiner included, stands at the same angle at the same moment. The
// server ticker (useServerTicker) feeds it the server time: the spin's ticker (`clock`) every frame while a spin runs and shortly past its
// removal, idle at rest; the bulbs' ticker (`lampClock`) sleeps between the pattern's changes, 0.6 s at rest, and wakes at the chase's and
// the flash's steps during a spin (#584 Q1). Out of view nothing runs.
// At the stop the drawn slice gets its outline and its label pops; the result card pops in with the Clip, 1.5 s after the stop (#523, #959,
// utils/rounds/wheel-stop.ts: both are a function of the server time since their moment, so a late joiner sees the end state). Under a Hidden wheel a Member sees placeholders; the
// drawn label turns into the real game half a second after the stop (a scramble, under reduced motion a crossfade), and the
// drawn slice leaves at stop + 2.8 s instead of 2.2 s. The drawn slice shrinks and the others close the gap (0.6 s), or fade and
// jump under reduced motion. Since 0.13.2 (#519, spec #503) the wheel is drawn as the Show-Rad: a red band with a rim of 24 bulbs, a pin
// at every slice edge, a flapper at the top, in fixed colours (a stage piece, the same in Hell and Dunkel: utils/rounds/wheel-look.ts). The
// bulbs light by server time (#521) and the flapper kicks at every pin that passes the top (#522, utils/rounds/wheel-pins.ts); Compibert stands
// beside the wheel since #526 (LuckyWheelMascot) and the sounds come with 0.13.3. When the games change at rest (a put back, the Game pool),
// the slices move together over 0.6 s and a new slice pops in (#524, utils/rounds/wheel-refill.ts): on the page's own clock from the moment the data
// arrives, never during a spin. When the Host uncovers a Hidden wheel (#957), the read with the names arrives and every placeholder scrambles into
// its real name, on the page's own clock as well.
// The wheel is 340 px at most on a phone and 420 px from md up, and never changes size during a spin.
// `readOnly` (#1031, 21-spieleabend § FinishedWheel) is the disc alone, for the finished Event's uncovered wheel: no heading, no flapper, no Compibert, no
// result card, bulbs that stand still and labels upright on the left half, since it never turns. Its parent (FinishedWheel) sizes it and names it.
const props = withDefaults(defineProps<{
  /** The games on the wheel and the latest spin; the Veto part of the read is the Veto window's, not the wheel's. */
  wheel: Pick<WheelView, 'count' | 'slices' | 'spin'>
  /**
   * Whether the wheel hides its games now (`wheelHidden`: the Event's Hidden wheel setting until the Host uncovers it, #957): it delays the drawn
   * slice's removal for every viewer alike, so the devices stay in step.
   */
  hidden: boolean
  isHost: boolean
  /** The server's time in epoch ms (useServerClock). */
  serverNow: () => number
  /** The Tags and Notes of the games, for the Host's game dialog on the drawn game's tile (#443); null for every other Member. */
  hostGames?: Record<string, HostGameFacts> | null
  /** The finished Event's wheel (#1031): nothing turns and nothing can be pressed. */
  readOnly?: boolean
  /** With `readOnly`: the uncover has just arrived on this open page, so the placeholders flip to the real names once, at mount (wheelLabelFlip). */
  reveal?: boolean
}>(), { hostGames: null, readOnly: false, reveal: false })

const { t, tm, rt } = useI18n()

/** How long past the stop the loop keeps running: the removal ends at 2.8 s + 0.6 s on a Hidden wheel. */
const TAIL_MS = 100
const RADIUS = 180
const HUB_RADIUS = 22
const LABEL_MAX = 22
/** The run a label has from its end (RADIUS - 12) to the hub's rim plus 4 units (#263), and the width of a glyph at weight 800 in em (an estimate). */
const LABEL_RUN = RADIUS - 12 - HUB_RADIUS - 4
const GLYPH_EM = 0.66
/** The Show-Rad's fixed colours, the bulbs' places and the rim's sizes (#519): utils/rounds/wheel-look.ts. */
const COLOURS = WHEEL_COLOURS
const BULBS = bulbPoints()
/** The flapper's shape in its local box (the reference's `pFlap`): a blade and its round head, drawn twice, once as the hard shadow. */
const FLAP_BLADE = 'M15 10 22 54 29 10Z'

const reduced = ref(false)

const spin = computed(() => props.wheel.spin)
const sameTiming = (a: WheelTiming, b: WheelTiming) => a.spinStartAt === b.spinStartAt && a.stopAt === b.stopAt && a.slices === b.slices && a.resultIndex === b.resultIndex && a.resultOffset === b.resultOffset
// Stable by value (#584 Q3): each refetch hands in a new `wheel`, but a spin that is equal keeps the object it had, so what is worked out from it
// (the pins' crossings, the mascot's spin) is not worked out again, as `litBulbs` below returns its `previous`.
const timing = computed((previous?: WheelTiming | null): WheelTiming | null => {
  const current = spin.value
  const next = current && { spinStartAt: Date.parse(current.spinStartAt), stopAt: Date.parse(current.stopAt), slices: current.slices, resultIndex: current.resultIndex, resultOffset: current.resultOffset }
  return previous && next && sameTiming(previous, next) ? previous : next
})
const rootEl = useTemplateRef<HTMLElement>('root')
/** The server time of this frame; null before the page has mounted, so the server's render and the first client render agree. */
const clock = useServerTicker(() => props.serverNow(), {
  until: () => (timing.value ? removalEnd(timing.value, props.hidden) + TAIL_MS : null),
  target: rootEl,
})
/** Whether the spin's own layout is on screen: from the commit until the drawn slice has left. */
const running = computed(() => timing.value !== null && clock.value !== null && clock.value < removalEnd(timing.value, props.hidden))
const stopped = computed(() => timing.value !== null && clock.value !== null && stopReached(timing.value, clock.value))

// Whether the User prefers reduced motion is read at mount and for each new spin.
onMounted(() => void (reduced.value = reducedMotion()))
watch(() => spin.value?.drawId, () => void (reduced.value = reducedMotion()))

/**
 * The bulbs' own clock (#521): it runs at rest too, for as long as the wheel is in view and motion is not reduced, since the bulbs blink
 * at rest. It reads only when the pattern changes (#584 Q1, `nextBulbChange`: 0.6 s at rest, the chase's and the flash's steps in a spin),
 * not at every frame. A new spin is not known to the wake it has pending (a late refetch could show the rest pattern up to 0.6 s into the
 * spin), so the ticker also reads at once when the spin changes. `clock` above stays as it is, so a finished moment (the removal, the pops,
 * the flapper) never flips back on a resync.
 */
const lampClock = useServerTicker(() => props.serverNow(), {
  until: () => (reduced.value || props.readOnly ? null : Number.POSITIVE_INFINITY),
  every: now => nextBulbChange(timing.value, now) - now,
  restartOn: timing,
  target: rootEl,
})

// A Member under a Hidden wheel gets only the count at rest (server/utils/stage-read.ts), so the names on its slices are the copy's placeholder
// list in its order, one per slice, and „???“ past its end (#949, 06-copy.md). A spin brings its own shuffled labels.
const placeholders = computed(() => (tm('wheel.placeholders') as unknown as Parameters<typeof rt>[0][]).map(message => rt(message)))
const placeholderAt = (index: number) => placeholders.value[index] ?? t('wheel.placeholderQ')

// A change of the games at rest (#524): the slices of the resting wheel, each with the key that tells it from the others across the change. A
// viewer who has the slices keys them by the game's id; a Member under a Hidden wheel has only the count, so the key is the slot's number and
// nothing of the pool reaches the plan that the server did not send. The keys are never rendered.
const restSlices = computed((): RestSlice[] => props.wheel.slices
  ? props.wheel.slices.map(slice => ({ key: slice.id, name: slice.name }))
  : Array.from({ length: props.wheel.count }, (_, index) => ({ key: `slot-${index}`, name: placeholderAt(index) })))
/** The slices the last change was measured against; set at setup, so a page opened after a change plays nothing. */
let baseline = restSlices.value
/** Whether the baseline was the placeholders of a Member under a Hidden wheel (the count only). */
let baselineCovered = props.wheel.slices === null
const refill = shallowRef<{ plan: RefillPlan, startedAt: number } | null>(null)
/**
 * The uncover (#957): the page's own time at which the read with the names arrived on a wheel that showed placeholders. Every slice then plays
 * the stop's scramble into its real name (utils/rounds/wheel.ts morphStage); there is no shared instant, the moment is the read's arrival.
 */
const uncoveredAt = shallowRef<number | null>(null)
// A change while a spin runs (its commit takes the drawn game off the wheel: the count falls by one) or its removal plays nothing: the
// baseline moves to the new data silently and the wheel shows it as soon as the removal is over. At rest, a change starts a plan; a second
// change inside the first starts from the layout the first one ends in.
watch([restSlices, running], ([next, isRunning]) => {
  const previous = baseline
  const wasCovered = baselineCovered
  baseline = next
  baselineCovered = props.wheel.slices === null
  if (isRunning) {
    refill.value = null
    return
  }
  // The uncover (#957): the names take the placeholders' places slot for slot, so no slice moves and no refill plays; every label morphs instead.
  if (wasCovered && !baselineCovered) {
    refill.value = null
    reduced.value = reducedMotion()
    uncoveredAt.value = performance.now()
    return
  }
  const plan = refillPlan(previous, next, reducedMotion())
  if (plan) refill.value = { plan, startedAt: performance.now() }
})
// The local clock: the app's frame ticker with this page's own time, not the server's (the refill answers a change of data, not a moment the
// server sets, ADR 0013). `ready` is true at once, since it does not wait for the Event page's server clock. It stops itself at the plan's end
// and, out of view or in a hidden tab, reads again on return: the plan has then run out unseen and the final layout shows, with no replay.
const refillClock = useServerTicker(() => performance.now(), {
  ready: () => true,
  until: () => (refill.value ? refill.value.startedAt + refill.value.plan.ms : null),
  target: rootEl,
})
// The uncover's clock (#957): the page's own time, like the refill's, until the morph is over; out of view it reads again on return, and the names show.
const uncoverClock = useServerTicker(() => performance.now(), {
  ready: () => true,
  until: () => (uncoveredAt.value === null ? null : uncoveredAt.value + morphLength(reduced.value)),
  target: rootEl,
})
const uncoverStage = computed(() => (uncoveredAt.value !== null && uncoverClock.value !== null && !running.value ? morphStage(uncoverClock.value - uncoveredAt.value, reduced.value) : null))
const refilling = computed(() => {
  const current = refill.value
  if (!current || running.value || refillClock.value === null) return null
  const elapsed = refillClock.value - current.startedAt
  return elapsed < current.plan.ms ? refillAt(current.plan, elapsed) : null
})
/** Only under reduced motion does the refill fade: the rotor then rises from 0 to 1 (the layout itself jumps). */
const refillOpacity = computed(() => (refilling.value && refilling.value.opacity < 1 ? refilling.value.opacity : undefined))

// The wheel as drawn: the spin's slices while it runs, else the games left on the wheel (a Member under a Hidden wheel sees placeholders, #949).
const count = computed(() => (running.value ? spin.value!.slices : props.wheel.count))
const spans = computed(() => {
  const current = timing.value
  if (running.value && current) return sliceSpans(current.slices, current.resultIndex, removalEase(current, clock.value!, props.hidden, reduced.value))
  return refilling.value ? refilling.value.slices : sliceSpans(count.value, -1, 0)
})
const names = computed(() => {
  if (running.value) return spin.value!.labels ?? Array.from({ length: count.value }, () => t('wheel.placeholderQ'))
  if (refilling.value) return refilling.value.slices.map(slice => slice.name)
  return props.wheel.slices ? props.wheel.slices.map(slice => slice.name) : Array.from({ length: count.value }, (_, index) => placeholderAt(index))
})

/** The wheel rests where the last spin stopped (a multiple of a full turn off the final angle); 0 before the first one. */
const angle = computed(() => {
  const current = timing.value
  if (!current || clock.value === null) return 0
  // + 0 turns a -0 into 0 (utils/rounds/wheel.ts wheelAngle does the same for the spin).
  return (running.value ? wheelAngle(current, clock.value, reduced.value) : finalAngle(current) % 360) + 0
})

// The drawn label under a Hidden wheel (a Member's): the placeholder until 0.5 s after the stop, then it turns into the game.
// The read that follows the stop already carries the real name there, so the placeholder is kept from the read before it.
const concealed = computed(() => props.hidden && !props.isHost)
const held = ref<{ drawId: string, labels: string[] } | null>(null)
// The server's time is read here, not the ticker's: out of view the ticker stands still (#257), and a read that brings the real name
// while the wheel is scrolled away would still count as „before the stop“.
watchEffect(() => {
  const current = spin.value
  if (current?.labels && concealed.value && timing.value && clock.value !== null && !stopReached(timing.value, props.serverNow())) held.value = { drawId: current.drawId, labels: current.labels }
})

/** A label in the middle of its morph into `text`: scrambled letters, or under reduced motion the real name fading in. `seed` sets the letters apart per slice. */
function morphed(text: string, progress: number, seed = 0): { text: string, opacity: number } {
  return reduced.value ? { text, opacity: progress } : { text: scramble(text, Math.floor(progress * (300 / SCRAMBLE_FRAME_MS)) + seed), opacity: 1 }
}

function labelOf(index: number): { text: string, opacity: number } {
  const text = names.value[index] ?? ''
  // The uncover (#957): every slice morphs at rest, each with letters of its own.
  const uncovering = uncoverStage.value
  if (uncovering?.stage === 'morph') return morphed(text, uncovering.progress, (index + 1) * 1000)
  const current = timing.value
  if (!running.value || !concealed.value || !current || index !== current.resultIndex) return { text, opacity: 1 }
  const stage = revealStage(current, clock.value!, reduced.value)
  if (stage.stage === 'real') return { text, opacity: 1 }
  if (stage.stage === 'placeholder') return { text: held.value?.drawId === spin.value!.drawId ? held.value.labels[index] ?? t('wheel.placeholderQ') : t('wheel.placeholderQ'), opacity: 1 }
  return morphed(text, stage.progress)
}

const shortened = (text: string) => (characterCount(text) > LABEL_MAX ? `${cutToCharacters(text, LABEL_MAX - 1)}…` : text)
const fontSize = computed(() => Math.max(10, Math.min(19, 230 / Math.max(count.value, 1) + 6)))
/** A label's size: the slice's size, or less so the shortened text fits the run from the rim to the hub; the hub would cover a long name (#263). */
const labelSize = (text: string) => Math.max(9, Math.min(fontSize.value, Math.floor(LABEL_RUN / (characterCount(text) * GLYPH_EM))))

/** A point on the wheel `degrees` clockwise from the top. */
function point(degrees: number, radius: number): string {
  const { x, y } = wheelPoint(degrees, radius)
  return `${x.toFixed(2)},${y.toFixed(2)}`
}
function pathOf({ start, end }: { start: number, end: number }): string {
  if (end - start < 0.01) return ''
  if (end - start >= 359.99) return `M200,${200 - RADIUS}A${RADIUS},${RADIUS} 0 1 1 200,${200 + RADIUS}A${RADIUS},${RADIUS} 0 1 1 200,${200 - RADIUS}Z`
  return `M200,200L${point(start, RADIUS)}A${RADIUS},${RADIUS} 0 ${end - start > 180 ? 1 : 0} 1 ${point(end, RADIUS)}Z`
}
// The last slice takes the surface colour when it would otherwise share the first one's fill (#263): a single slice has no neighbour, so it keeps the first fill.
// During a refill a slice takes the fill of its place in the new layout (in the old one while it leaves), so no colour changes at the end.
function fillOf(slot: number) {
  const slice = refilling.value?.slices[slot]
  const index = slice ? slice.fillIndex : slot
  const total = slice ? slice.fillCount : count.value
  return sliceFill(index, total)
}

// The Show-Rad's look (#519): the pins, the bulbs and the flapper, each a function of the server's clock, and the template reads only these.
/** A pin at every slice edge, drawn in the rotor from the one place that works the positions out (utils/rounds/wheel-look.ts). */
const pins = computed(() => pinAngles(spans.value).map(degrees => wheelPoint(degrees, PIN_RING_RADIUS)))
/**
 * Which of the 24 bulbs are lit (#521): a function of the server time alone (utils/rounds/wheel-bulbs.ts). The lamp clock wakes at the pattern's changes, so the
 * same array comes back while the lit set is unchanged and the wheel renders only when a bulb switches (every 0.6 s at rest).
 */
const litBulbs = computed((previous?: boolean[]): boolean[] => {
  const next = bulbsLit(timing.value, lampClock.value, reduced.value)
  return previous && previous.every((lit, index) => lit === next[index]) ? previous : next
})
/** The pins' crossings of this spin: worked out once, when the spin changes (utils/rounds/wheel-pins.ts); not for reduced motion, which has no kicks (#522). */
const crossings = computed(() => (timing.value && !reduced.value ? pinCrossings(timing.value) : []))
/** The flapper's angle in degrees about its hinge, SVG sense (positive turns clockwise): a kick at every pin that passes, a function of the server's clock alone (#522). */
const flapperAngle = computed((): number => (running.value && clock.value !== null ? flapperKick(crossings.value, clock.value, reduced.value) : 0))

/**
 * Compibert at the wheel (#526): told the spin's two instants and his width, nothing of the draw. His width follows the wheel card's own content
 * width, not the window (#604): the big bust only where the card holds it inside its border. The disc's cap is the theme's md, not `useRoomy`'s
 * narrower one, which is why `wide` still picks the cap.
 */
const wide = useMediaQuery(MD_QUERY)
/** The card's content width, observed on the section; null until the first report, and where there is no ResizeObserver (the server, happy-dom). */
const cardWidth = ref<number | null>(null)
let cardObserver: ResizeObserver | undefined
onMounted(() => {
  if (typeof ResizeObserver === 'undefined' || !rootEl.value) return
  cardObserver = new ResizeObserver(entries => (cardWidth.value = entries[0]?.contentRect.width ?? null))
  cardObserver.observe(rootEl.value)
})
onBeforeUnmount(() => cardObserver?.disconnect())
const mascotWidth = computed(() => mascotWidthFor(cardWidth.value, wide.value ? WHEEL_MAX_PX.md : WHEEL_MAX_PX.sm))
const mascotSpin = computed(() => (timing.value ? { spinStartAt: timing.value.spinStartAt, stopAt: timing.value.stopAt } : null))

/** The drawn slice has its outline from the stop on, until it leaves. */
const winner = computed(() => (running.value && stopped.value && timing.value ? timing.value.resultIndex : -1))
/** How far the drawn slice has faded under reduced motion (the redistribution then jumps). */
const drawnOpacity = computed(() => {
  const current = timing.value
  if (!current || !running.value || !reduced.value || clock.value === null) return 1
  return removalEase(current, clock.value, props.hidden, true) === 1 ? 0 : 1
})

// The pops at the stop (#523): the time since the stop from the server's clock, null before it. The pop functions clamp it to their run, so a
// late joiner or a returning tab reads the end state at once, and nothing here compares with the stop itself (`stopped` is the one gate).
const stopElapsed = computed(() => (stopped.value && clock.value !== null && timing.value ? clock.value - timing.value.stopAt : null))
/**
 * The result card comes with the Clip (#959): at the spin's Clip start, 1.5 s after the stop, once every device shows the drawn game's name;
 * its pop runs from then on. The time since that start from the server's clock, null before it (`clipStarted` is the gate, not
 * `clipRunning`: the card stays after the Clip's end).
 */
const clipStart = computed(() => (timing.value ? clipStartAt({ kind: 'spin', stopAt: timing.value.stopAt }) : null))
const cardElapsed = computed(() => (clock.value !== null && clipStart.value !== null && clipStarted({ startAt: clipStart.value }, clock.value) ? clock.value - clipStart.value : null))
const cardStyle = computed(() => {
  // Once the pop is over the card has no style at all: a late joiner gets none (#584 P4).
  if (!card.value || cardElapsed.value === null || popOver(cardElapsed.value, reduced.value)) return undefined
  const { scale, opacity } = cardPop(cardElapsed.value, reduced.value)
  return { transform: `scale(${scale})`, opacity: String(opacity) }
})
/** Only the drawn label pops. Its scaleY pivots on its own centre line in the rotated frame (its y is 200 before the rotation). */
const isDrawn = (index: number) => index === winner.value && stopElapsed.value !== null
function labelTransform(index: number): string {
  const scale = isDrawn(index) ? labelPop(stopElapsed.value!, reduced.value).scaleY : 1
  const span = spans.value[index]!
  return `rotate(${(span.start + span.end) / 2 - 90} 200 200) translate(0 200) scale(1 ${scale}) translate(0 -200)`
}
/** The Hidden reveal's crossfade times the pop's opacity (reduced motion fades the drawn label in). */
const labelOpacity = (index: number) => labelOf(index).opacity * (isDrawn(index) ? labelPop(stopElapsed.value!, reduced.value).opacity : 1)

// The result card names the game only while its spin is the latest draw (a later set, a veto or a put back takes it away, F6); a vetoed
// game is then named in the Veto window's outcome line only.
// The result is announced at the stop, with the flash, Compibert's cheer and the name's reveal; the card shows from the Clip's start on (#959).
const result = computed(() => (stopped.value && spin.value?.current && spin.value.game ? spin.value.game : null))
const card = computed(() => (cardElapsed.value !== null ? result.value : null))
/** „Zum Video“ on the card (#956), for every viewer who closed the Clip, while it runs: the Event page provides it. */
const reopenClip = useClipReopen()
// An empty wheel says nothing here: its accessible name counts 0 games (#802). The spin's line shows only under reduced motion, where the
// wheel turns only in its last 1.2 s; a viewer who sees it turn needs no line (#955, 16-compibert-gluecksrad.md § Reduced).
const status = computed(() => (reduced.value && timing.value && clock.value !== null && !stopReached(timing.value, clock.value) ? t('wheel.spinning') : null))
const headingId = useId()

/**
 * A label of the read-only wheel (#1031), upright: the right half reads outward from the hub as the live wheel does, the left half is turned half a
 * turn and reads inward, so no name stands on its head. The wheel never turns, so this holds.
 */
function upright(index: number): { transform: string, x: number, anchor: 'start' | 'end' } {
  const span = spans.value[index]!
  const middle = (span.start + span.end) / 2
  return middle > 180
    ? { transform: `rotate(${middle + 90} 200 200)`, x: 200 - (RADIUS - 12), anchor: 'start' }
    : { transform: `rotate(${middle - 90} 200 200)`, x: 200 + RADIUS - 12, anchor: 'end' }
}

// The uncover, live (#1031): the placeholders stand over the real names until their flip, then go. A viewer who opens the page later gets no `reveal`.
const flipping = ref(props.readOnly && props.reveal && (props.wheel.slices?.length ?? 0) > 0)
onMounted(() => {
  if (!flipping.value) return
  const root = rootEl.value
  const animations = (props.wheel.slices ?? []).flatMap((_, index) => {
    const outgoing = root?.querySelector(`[data-flip-out="${index}"]`)
    const incoming = root?.querySelector(`[data-flip-in="${index}"]`)
    return outgoing && incoming ? wheelLabelFlip(outgoing, incoming, index) : []
  })
  if (animations.length === 0) flipping.value = false
  else void Promise.all(animations.map(animation => animation.finished)).catch(() => {}).finally(() => (flipping.value = false))
})
</script>

<template>
  <component
    :is="readOnly ? 'div' : 'section'"
    ref="root"
    :aria-labelledby="readOnly ? undefined : headingId"
    :class="readOnly ? 'w-full' : '@container flex flex-col items-center gap-3 rounded-[16px] border-(length:--cp-bw) border-line bg-surface p-4 text-ink'"
  >
    <div
      v-if="!readOnly"
      class="flex w-full items-baseline justify-between gap-3"
    >
      <h2
        :id="headingId"
        class="m-0 font-display text-[22px] leading-tight font-normal"
      >
        {{ t('wheel.title') }}
      </h2>
      <p
        v-if="status"
        class="m-0 text-[14px] font-bold text-ink-2"
      >
        {{ status }}
      </p>
    </div>

    <!-- The disc is the Show-Rad (#519): a stage piece in fixed colours, hooked for the Dunkel-Check. The top margin
         clears the flapper, which hangs past the box's top edge; the shadow reaches past its right and bottom edge, inside the card's padding. -->
    <div
      data-testid="wheel-disc"
      class="relative isolate aspect-square w-full"
      :class="readOnly ? undefined : 'mt-4 max-w-[340px] md:max-w-[420px]'"
    >
      <!-- Compibert peeks out from behind the wheel (#526): under the wheel's layer, which is why the svg is positioned. Mounted only while he is there. -->
      <LuckyWheelMascot
        v-if="mascotSpin && spin && !readOnly"
        :key="spin.drawId"
        :width="mascotWidth"
        :spin="mascotSpin"
        :hidden="hidden"
        :now="clock"
        :reduced="reduced"
      />
      <svg
        viewBox="0 0 400 400"
        :role="readOnly ? undefined : 'img'"
        :aria-label="readOnly ? undefined : t('wheel.aria', { n: count }, count)"
        :aria-hidden="readOnly ? 'true' : undefined"
        class="relative z-1 size-full overflow-visible"
      >
        <g aria-hidden="true">
          <!-- The wheel's hard shadow, the backing disc (what an empty wheel and the last slice's surface fill show) and the red band with its outline. -->
          <circle
            cx="207"
            cy="208"
            r="204"
            :fill="COLOURS.ink"
          />
          <circle
            cx="200"
            cy="200"
            :r="RADIUS"
            :fill="COLOURS.paper"
          />
          <circle
            cx="200"
            cy="200"
            r="190"
            fill="none"
            :stroke="COLOURS.red"
            stroke-width="22"
          />
          <circle
            cx="200"
            cy="200"
            r="201"
            fill="none"
            :stroke="COLOURS.ink"
            stroke-width="3.5"
          />
        </g>
        <g
          data-testid="wheel-rotor"
          :style="{ transform: `rotate(${angle}deg)`, transformOrigin: '200px 200px', opacity: refillOpacity }"
        >
          <template
            v-for="(span, index) in spans"
            :key="index"
          >
            <path
              v-if="pathOf(span) !== ''"
              data-testid="wheel-slice"
              :d="pathOf(span)"
              :fill="fillOf(index)"
              :stroke="COLOURS.ink"
              :stroke-width="winner === index ? 7 : 3"
              stroke-linejoin="round"
              :opacity="winner === index ? drawnOpacity : 1"
            />
            <!-- The read-only wheel's labels (#1031) stand upright and turn from the placeholders on a live uncover: the flip animates each text, so the
                 placement is on the group around it (a CSS transform would replace a text's own `transform`). -->
            <g
              v-if="readOnly && pathOf(span) !== '' && span.end - span.start > 4"
              :transform="upright(index).transform"
            >
              <text
                :data-testid="`wheel-label-${index}`"
                :data-flip-in="flipping ? index : undefined"
                :x="upright(index).x"
                y="200"
                :text-anchor="upright(index).anchor"
                dominant-baseline="central"
                :font-size="labelSize(shortened(labelOf(index).text))"
                font-weight="800"
                :fill="COLOURS.ink"
                style="transform-box: fill-box; transform-origin: center"
              >{{ shortened(labelOf(index).text) }}</text>
              <text
                v-if="flipping"
                :data-testid="`wheel-placeholder-${index}`"
                :data-flip-out="index"
                :x="upright(index).x"
                y="200"
                :text-anchor="upright(index).anchor"
                dominant-baseline="central"
                :font-size="labelSize(shortened(placeholderAt(index)))"
                font-weight="800"
                :fill="COLOURS.ink"
                style="transform-box: fill-box; transform-origin: center"
              >{{ shortened(placeholderAt(index)) }}</text>
            </g>
            <text
              v-else-if="pathOf(span) !== '' && span.end - span.start > 4"
              :data-testid="`wheel-label-${index}`"
              :transform="labelTransform(index)"
              :x="200 + RADIUS - 12"
              y="200"
              text-anchor="end"
              dominant-baseline="central"
              :font-size="labelSize(shortened(labelOf(index).text))"
              font-weight="800"
              :fill="COLOURS.ink"
              :opacity="labelOpacity(index)"
            >{{ shortened(labelOf(index).text) }}</text>
          </template>
          <!-- The pins sit on the slice edges, last in the rotor so they turn with it and lie over the outlines. -->
          <g
            data-testid="wheel-pins"
            aria-hidden="true"
          >
            <circle
              v-for="(pin, index) in pins"
              :key="index"
              data-testid="wheel-pin"
              :cx="pin.x.toFixed(2)"
              :cy="pin.y.toFixed(2)"
              :r="PIN_RADIUS"
              :fill="COLOURS.cream"
              :stroke="COLOURS.ink"
              stroke-width="2.5"
            />
          </g>
        </g>
        <g aria-hidden="true">
          <!-- What stands still over the rotor: the rim ring and the hub with its hard shadow. -->
          <circle
            cx="200"
            cy="200"
            :r="RADIUS"
            fill="none"
            :stroke="COLOURS.ink"
            stroke-width="5"
          />
          <circle
            cx="204"
            cy="204"
            :r="HUB_RADIUS"
            :fill="COLOURS.ink"
          />
          <circle
            cx="200"
            cy="200"
            :r="HUB_RADIUS"
            :fill="COLOURS.red"
            :stroke="COLOURS.ink"
            stroke-width="4"
          />
        </g>
        <!-- The 24 bulbs on the band (#521 lights them by server time). They stand still. -->
        <g
          data-testid="wheel-bulbs"
          aria-hidden="true"
        >
          <circle
            v-for="(bulb, index) in BULBS"
            :key="index"
            data-testid="wheel-bulb"
            :data-lit="litBulbs[index] ? 'true' : 'false'"
            :cx="bulb.x.toFixed(2)"
            :cy="bulb.y.toFixed(2)"
            :r="BULB_RADIUS"
            :fill="litBulbs[index] ? COLOURS.bulbLit : COLOURS.bulbUnlit"
            :stroke="COLOURS.ink"
            stroke-width="2"
          />
        </g>
        <!-- The flapper at the top, in place of the pointer: it stays where it is while the wheel turns, and its arm kicks at the pins (#522). -->
        <g
          v-if="!readOnly"
          data-testid="wheel-flapper"
          aria-hidden="true"
          :transform="FLAPPER_PLACEMENT"
        >
          <g
            data-testid="wheel-flapper-arm"
            :transform="`rotate(${flapperAngle} ${FLAPPER_HINGE.x} ${FLAPPER_HINGE.y})`"
          >
            <!-- Its hard shadow, the same shape offset by (3, 3), drawn as shapes: a CSS filter on an inner SVG element draws badly in Safari. -->
            <g transform="translate(3 3)">
              <path
                :d="FLAP_BLADE"
                :fill="COLOURS.ink"
                :stroke="COLOURS.ink"
                stroke-width="3.5"
                stroke-linejoin="round"
              />
              <circle
                :cx="FLAPPER_HINGE.x"
                :cy="FLAPPER_HINGE.y"
                r="10"
                :fill="COLOURS.ink"
                :stroke="COLOURS.ink"
                stroke-width="3.5"
                stroke-linejoin="round"
              />
            </g>
            <path
              :d="FLAP_BLADE"
              :fill="COLOURS.flapper"
              :stroke="COLOURS.ink"
              stroke-width="3.5"
              stroke-linejoin="round"
            />
            <circle
              :cx="FLAPPER_HINGE.x"
              :cy="FLAPPER_HINGE.y"
              r="10"
              :fill="COLOURS.flapper"
              :stroke="COLOURS.ink"
              stroke-width="3.5"
              stroke-linejoin="round"
            />
            <circle
              :cx="FLAPPER_HINGE.x"
              :cy="FLAPPER_HINGE.y"
              r="3.5"
              :fill="COLOURS.ink"
            />
          </g>
        </g>
      </svg>
    </div>

    <!-- The card hugs its tile (#585). The tile is the pool's grid's track as it was at the card's old width C (up to 420 px): two
         columns from C = 324 px, so the tile is (C − 40) / 2, and the card is that plus its padding and border, (C + 16) / 2. Below 324 px
         the grid has one column and the card fills its width, as before. The card's width is set from the section's (@container). -->
    <div
      v-if="card && !readOnly"
      data-testid="wheel-card"
      :style="cardStyle"
      class="flex w-full max-w-[420px] @min-[324px]:w-[calc((min(100%,420px)_+_16px)/2)] flex-col gap-2 rounded-[14px] border-2 border-line bg-surface-2 p-3"
    >
      <p class="m-0 text-[13px] font-extrabold tracking-wide text-ink-2 uppercase">
        {{ running ? t('wheel.says') : t('wheel.last') }}
      </p>
      <!-- The drawn game as a tile in the pool's grid (#435): the one track the card's width leaves, so the tile fills the card. -->
      <div :class="GAME_GRID">
        <GameTile
          :game="card"
          :audience="isHost ? 'host' : 'member'"
          :facts="hostGames?.[card.id] ?? null"
          notes-button
        />
      </div>
      <!-- „Zum Video“ (#956): the Clip this device closed, back at the second everybody is at, while it runs. -->
      <AppButton
        v-if="reopenClip"
        variant="secondary"
        size="md"
        @click="reopenClip()"
      >
        <AppIcon
          :icon="Play"
          :size="16"
        />
        {{ t('clip.reopen') }}
      </AppButton>
    </div>

    <!-- The result for screen readers, announced when the wheel stops. -->
    <p
      v-if="!readOnly"
      role="status"
      aria-live="polite"
      class="sr-only"
    >
      {{ result ? t('activity.wheel', { game: result.name }) : '' }}
    </p>
  </component>
</template>
