<script setup lang="ts">
// A range slider (#516, 02-components § RangeSlider): a native input[type=range] with a visible label and a value text,
// in the app's tokens. Built so another form could use it. The keys are the browser's, unless `keyStep` is given: then the
// arrow keys move by it, PageUp and PageDown by `pageStep`, Home and End to `min` and `max`, while a drag still moves by
// `step` (the Volume, #1032). `change` forwards the native change (the thumb released, or a key step) with the same number,
// and a handled key step emits it once too.
// The thumb carries its on-colour text class only for test/unit/on-colour.ts (rule b: a state fill needs a text partner); the thumb has
// no text, so do not remove it.
// The look `volume` (#1032, 21-spieleabend § SoundPanel, VolumeSlider, frames C2a–C2e): the Volume's sliders. The native input stays the control
// (keys, pointer, screen reader) but is see-through, over a drawn track: a 10 px pill on `paper-2`, the `primary` fill with a 2 px `line` right edge
// (none at the ends) and a 26 px `surface` thumb, both inset 13 px, so the native thumb (26 px too) sits where the drawn one does. Pressed, the thumb
// grows to 1.12 and loses its shadow; keyboard focus rings it. `off` is Ton off: dashed `ink-3` track and thumb, a `paper-2` thumb, a hatched fill,
// `ink-2` texts, and still movable (no `disabled`, spec #1029). `help` is a line under the label that describes the input, `describedby` an element
// outside that does too (the off note). `wide` lays label, slider and value in one row from md up (the Profil card, frame C6); the other looks keep
// label and value over the slider. The plain look is unchanged.
const props = withDefaults(defineProps<{
  min: number
  max: number
  step?: number
  /** Visible, and the input's accessible name. */
  label: string
  /** Visible, and the input's aria-valuetext. */
  valueText: string
  disabled?: boolean
  look?: 'plain' | 'volume'
  /** A short line under the label; it describes the input too. */
  help?: string
  /** The id of an element outside that describes the input as well (the Sound panel's off note). */
  describedby?: string
  /** The look `volume` with Ton off: dashed and muted, still movable. */
  off?: boolean
  /** The look `volume` from md up: label, slider and value in one row (`190px minmax(0,1fr) 52px`). */
  wide?: boolean
  /** The arrow keys' step, when it differs from the drag's `step`; with it the slider handles the keys itself. */
  keyStep?: number
  /** PageUp's and PageDown's step, with `keyStep`; ten `step`s unless given. */
  pageStep?: number
}>(), { step: 1, disabled: false, look: 'plain', help: undefined, describedby: undefined, off: false, wide: false, keyStep: undefined, pageStep: undefined })

const emit = defineEmits<{ change: [value: number] }>()
const model = defineModel<number>({ required: true })
const inputId = useId()
const helpId = `${inputId}-help`
const describedBy = computed(() => [props.help ? helpId : undefined, props.describedby].filter(Boolean).join(' ') || undefined)

/** From md up, one row: label, slider, value (21-spieleabend § SettingsCard, frame C6). */
const WIDE = 'md:grid-cols-[190px_minmax(0,1fr)_52px] md:[grid-template-areas:"l_s_v"]'

/** Where the value sits between `min` and `max`, 0 to 1: the drawn fill's and thumb's place. */
const share = computed(() => (props.max > props.min ? Math.min(1, Math.max(0, (model.value - props.min) / (props.max - props.min))) : 0))
/** The fill's right edge: only while the fill ends inside the track. */
const edge = computed(() => !props.off && share.value > 0 && share.value < 1)

const pressed = ref(false)
function release() {
  pressed.value = false
}
function onPointerdown() {
  pressed.value = true
  document.addEventListener('pointerup', release, { once: true })
  document.addEventListener('pointercancel', release, { once: true })
}
onBeforeUnmount(() => {
  document.removeEventListener('pointerup', release)
  document.removeEventListener('pointercancel', release)
})

function onInput(event: Event) {
  model.value = Number((event.target as HTMLInputElement).value)
}

function onChange(event: Event) {
  emit('change', Number((event.target as HTMLInputElement).value))
}

/** Where a key moves the value from `value`, or null for a key the slider leaves alone. */
function keyTarget(key: string, value: number, keyStep: number): number | null {
  const page = props.pageStep ?? props.step * 10
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp': return value + keyStep
    case 'ArrowLeft':
    case 'ArrowDown': return value - keyStep
    case 'PageUp': return value + page
    case 'PageDown': return value - page
    case 'Home': return props.min
    case 'End': return props.max
    default: return null
  }
}

function onKeydown(event: KeyboardEvent) {
  if (props.keyStep === undefined || props.disabled) return
  const target = keyTarget(event.key, model.value, props.keyStep)
  if (target === null) return
  event.preventDefault()
  const value = Math.min(props.max, Math.max(props.min, target))
  model.value = value
  emit('change', value)
}
</script>

<template>
  <div
    v-if="look === 'plain'"
    class="flex flex-col gap-1.5"
  >
    <div class="flex items-baseline justify-between gap-3">
      <span class="flex min-w-0 flex-col leading-[1.3]">
        <label
          :for="inputId"
          class="text-[14px] font-bold"
        >{{ label }}</label>
        <span
          v-if="help"
          :id="helpId"
          class="text-[12px] text-ink-2"
        >{{ help }}</span>
      </span>
      <span class="font-num text-[14px] font-bold">{{ valueText }}</span>
    </div>
    <input
      :id="inputId"
      type="range"
      :min="min"
      :max="max"
      :step="step"
      :value="model"
      :aria-valuetext="valueText"
      :aria-describedby="describedBy"
      :disabled="disabled"
      class="h-11 w-full appearance-none bg-transparent focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-60 [&::-webkit-slider-runnable-track]:h-2.5 [&::-webkit-slider-runnable-track]:rounded-pill [&::-webkit-slider-runnable-track]:border-(length:--cp-bw-thin) [&::-webkit-slider-runnable-track]:border-line [&::-webkit-slider-runnable-track]:bg-paper-2 [&::-moz-range-track]:h-2.5 [&::-moz-range-track]:rounded-pill [&::-moz-range-track]:border-(length:--cp-bw-thin) [&::-moz-range-track]:border-line [&::-moz-range-track]:bg-paper-2 [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:size-[18px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-pill [&::-webkit-slider-thumb]:border-(length:--cp-bw) [&::-webkit-slider-thumb]:border-line [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:text-on-primary [&::-moz-range-thumb]:size-[18px] [&::-moz-range-thumb]:rounded-pill [&::-moz-range-thumb]:border-(length:--cp-bw) [&::-moz-range-thumb]:border-line [&::-moz-range-thumb]:bg-primary [&::-moz-range-thumb]:text-on-primary"
      @input="onInput"
      @change="onChange"
      @keydown="onKeydown"
    >
  </div>

  <div
    v-else
    data-slider="volume"
    class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 [grid-template-areas:'l_v'_'s_s']"
    :class="wide && WIDE"
  >
    <span class="flex min-w-0 flex-col leading-[1.25] [grid-area:l]">
      <label
        :for="inputId"
        class="text-[14px] font-extrabold"
        :class="off ? 'text-ink-2' : 'text-ink'"
      >{{ label }}</label>
      <span
        v-if="help"
        :id="helpId"
        class="text-[12px] text-ink-2"
      >{{ help }}</span>
    </span>
    <span
      data-slider-part="value"
      class="w-[52px] justify-self-end text-right font-num text-[14px] font-extrabold tabular-nums [grid-area:v]"
      :class="off ? 'text-ink-2' : 'text-ink'"
    >{{ valueText }}</span>
    <div class="relative h-11 [grid-area:s]">
      <input
        :id="inputId"
        type="range"
        :min="min"
        :max="max"
        :step="step"
        :value="model"
        :aria-valuetext="valueText"
        :aria-describedby="describedBy"
        :disabled="disabled"
        class="peer absolute inset-0 m-0 size-full cursor-pointer appearance-none bg-transparent opacity-0 disabled:cursor-not-allowed [&::-moz-range-thumb]:size-[26px] [&::-moz-range-thumb]:border-0 [&::-webkit-slider-thumb]:size-[26px] [&::-webkit-slider-thumb]:appearance-none"
        @input="onInput"
        @change="onChange"
        @keydown="onKeydown"
        @pointerdown="onPointerdown"
      >
      <span
        data-slider-part="track"
        class="pointer-events-none absolute inset-x-0 top-[17px] h-2.5 overflow-hidden rounded-pill border-2 bg-paper-2"
        :class="off ? 'border-dashed border-ink-3' : 'border-line'"
        aria-hidden="true"
      >
        <span
          data-slider-part="fill"
          class="block h-full"
          :class="[off ? 'bg-[repeating-linear-gradient(-45deg,transparent_0_5px,var(--cp-line-soft)_5px_10px)]' : 'bg-primary', edge && 'border-r-2 border-line']"
          :style="{ width: `calc(11px + (100% - 22px) * ${share})` }"
        />
      </span>
      <span
        data-slider-part="thumb"
        class="pointer-events-none absolute top-1/2 size-[26px] -translate-1/2 rounded-pill border-(length:--cp-bw) transition-[scale,box-shadow] dur-fast ease-snap peer-focus-visible:focus-ring motion-reduce:transition-none reduced:transition-none"
        :class="[off ? 'border-dashed border-ink-3 bg-paper-2' : 'border-line bg-surface', pressed && 'scale-[1.12]', off || pressed ? 'shadow-none' : 'shadow-sm']"
        :style="{ left: `calc(13px + (100% - 26px) * ${share})` }"
        aria-hidden="true"
      />
    </div>
  </div>
</template>
