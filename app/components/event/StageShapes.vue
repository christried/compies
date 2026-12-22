<script setup lang="ts">
import { reducedMotion } from '~/utils/common/motion'
import { driftRate, nextDriftEdge, slowWindows, type StageShapesInput } from '~/utils/event/stage-shapes'
import { STAGE_SHAPES } from '~/utils/shell/memphis-shapes'

// The shapes behind the Event page's stage (#1138, note 29-memphis-formen): the page's background shapes in their lively set, left of the panel. What this
// adds to `MemphisShapes` is their rate, half speed in the five moments the note names (`stage-shapes.ts`), and the dim under a Clip: read from the Event
// read the page already has and the server clock it already keeps (ADR 0013: no new field, message or timer on the server).
const props = defineProps<{
  view: StageShapesInput
  serverNow: () => number
  /** The Clip shows on this device (`clipOpen && data.clip`): the shapes dim to half and drift at half speed until it is closed. */
  clipShown: boolean
}>()

const layer = useTemplateRef<{ $el: HTMLElement }>('layer')
const windows = computed(() => slowWindows(props.view))
// Reads the clock at the edges of the windows only: the rate changes there and nowhere else. Null until the clock is usable: full speed.
const now = useServerTicker(() => props.serverNow(), {
  until: () => windows.value.reduce<number | null>((latest, w) => (latest === null || w.to > latest ? w.to : latest), null),
  every: (at) => {
    const edge = nextDriftEdge(windows.value, at)
    return edge === null ? 1000 : edge - at
  },
})
const rate = computed(() => (props.clipShown || (now.value !== null && driftRate(windows.value, now.value) === 0.5) ? 0.5 : 1))

/** `updatePlaybackRate` keeps the position of an animation, so the change of speed has no jump. A transition of the layer (the dim) is left alone. */
function applyRate() {
  const element = layer.value?.$el
  if (!element || typeof element.getAnimations !== 'function' || reducedMotion()) return
  for (const animation of element.getAnimations({ subtree: true })) {
    if (typeof CSSTransition !== 'undefined' && animation instanceof CSSTransition) continue
    if (animation.playbackRate !== rate.value) animation.updatePlaybackRate(rate.value)
  }
}

watch(rate, applyRate, { flush: 'post' })
onMounted(applyRate)
</script>

<template>
  <!-- A CSS animation that starts later runs at 1 (a shape that shows only from a breakpoint on): `animationstart` applies the rate to it. -->
  <MemphisShapes
    ref="layer"
    :shapes="STAGE_SHAPES"
    class="transition-opacity motion-reduce:transition-none md:right-(--cp-panel-w) reduced:transition-none"
    :class="clipShown ? 'opacity-50 dur-slower ease-out' : 'opacity-100 dur-slow ease-in'"
    @animationstart="applyRate"
  />
</template>
