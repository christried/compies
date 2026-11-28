<script setup lang="ts">
// A range slider (#516, 02-components § RangeSlider): a native input[type=range] with a visible label and a value text,
// in the app's tokens. Built so another form could use it. The arrow keys, Home and End are the browser's: no key
// handler here. `change` forwards the native change (the thumb released, or a key step) with the same number.
// The thumb carries its on-colour text class only for test/unit/on-colour.ts (rule b: a state fill needs a text partner); the thumb has
// no text, so do not remove it.
// The Volume's sliders (#1032, 21-spieleabend § VolumeSlider) add a `help` line under the label, an outside description (`describedby`, the off
// note) and the `off` look: Ton is off, so the slider shows dashed and muted, yet stays focusable and movable (no `disabled`, spec #1029).
const props = withDefaults(defineProps<{
  min: number
  max: number
  step?: number
  /** Visible, and the input's accessible name. */
  label: string
  /** Visible, and the input's aria-valuetext. */
  valueText: string
  disabled?: boolean
  /** A short line under the label; it describes the input too. */
  help?: string
  /** The id of an element outside that describes the input as well (the Sound panel's off note). */
  describedby?: string
  /** The off look (Ton is off): dashed and muted, still movable. */
  off?: boolean
}>(), { step: 1, disabled: false, help: undefined, describedby: undefined, off: false })

const emit = defineEmits<{ change: [value: number] }>()
const model = defineModel<number>({ required: true })
const inputId = useId()
const helpId = `${inputId}-help`
const describedBy = computed(() => [props.help ? helpId : undefined, props.describedby].filter(Boolean).join(' ') || undefined)

function onInput(event: Event) {
  model.value = Number((event.target as HTMLInputElement).value)
}

function onChange(event: Event) {
  emit('change', Number((event.target as HTMLInputElement).value))
}
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <div
      class="flex items-baseline justify-between gap-3"
      :class="off && 'text-ink-2'"
    >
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
      :data-off="off || undefined"
      class="data-off:[&::-webkit-slider-runnable-track]:border-dashed data-off:[&::-webkit-slider-runnable-track]:border-ink-3 data-off:[&::-moz-range-track]:border-dashed data-off:[&::-moz-range-track]:border-ink-3 data-off:[&::-webkit-slider-thumb]:border-dashed data-off:[&::-webkit-slider-thumb]:border-ink-3 data-off:[&::-webkit-slider-thumb]:bg-paper-2 data-off:[&::-moz-range-thumb]:border-dashed data-off:[&::-moz-range-thumb]:border-ink-3 data-off:[&::-moz-range-thumb]:bg-paper-2 h-11 w-full appearance-none bg-transparent focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-60 [&::-webkit-slider-runnable-track]:h-2.5 [&::-webkit-slider-runnable-track]:rounded-pill [&::-webkit-slider-runnable-track]:border-(length:--cp-bw-thin) [&::-webkit-slider-runnable-track]:border-line [&::-webkit-slider-runnable-track]:bg-paper-2 [&::-moz-range-track]:h-2.5 [&::-moz-range-track]:rounded-pill [&::-moz-range-track]:border-(length:--cp-bw-thin) [&::-moz-range-track]:border-line [&::-moz-range-track]:bg-paper-2 [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:size-[18px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-pill [&::-webkit-slider-thumb]:border-(length:--cp-bw) [&::-webkit-slider-thumb]:border-line [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:text-on-primary [&::-moz-range-thumb]:size-[18px] [&::-moz-range-thumb]:rounded-pill [&::-moz-range-thumb]:border-(length:--cp-bw) [&::-moz-range-thumb]:border-line [&::-moz-range-thumb]:bg-primary [&::-moz-range-thumb]:text-on-primary"
      @input="onInput"
      @change="onChange"
    >
  </div>
</template>
