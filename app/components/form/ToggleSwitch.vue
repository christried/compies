<script setup lang="ts">
// An on/off setting (02-components § ToggleSwitch): „Pseudo-Games“ in the Lucky Wheel's options (#145) and „Pool vorher zeigen“ (#225). The
// whole row is the switch, so the label is clickable; the optional help is its description. The knob slides with the
// same ease as the other motion, and not at all with reduced motion (the device's, or the app's own switch, #680). `disabled` (#225) keeps the switch where it is: it
// is announced as disabled (aria-disabled, like the other disabled controls, so it stays focusable and its help, which
// can say why, is still read), looks muted and asks for nothing when it is clicked. Without a label it is the track alone,
// named and described from outside (SettingsRow on the Profil page, #400).
const props = defineProps<{
  modelValue: boolean
  /** Shown next to the track and names the switch. Leave it out when `labelledby` names the switch from outside (SettingsRow, #400). */
  label?: string
  help?: string
  /** Without `label`: the id of the element outside that names the switch, and of the one that describes it (#400). */
  labelledby?: string
  describedby?: string
  disabled?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

function toggle() {
  if (!props.disabled) emit('update:modelValue', !props.modelValue)
}

const uid = useId()
const labelId = `${uid}-label`
const helpId = `${uid}-help`
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue ? 'true' : 'false'"
    :aria-disabled="disabled ? 'true' : undefined"
    :aria-labelledby="label ? labelId : labelledby"
    :aria-describedby="label ? (help ? helpId : undefined) : describedby"
    class="flex min-h-11 items-center focus-visible:focus-ring aria-disabled:cursor-not-allowed aria-disabled:text-ink-3"
    :class="label ? 'w-full gap-3 text-left' : 'flex-none'"
    @click="toggle"
  >
    <span
      class="relative flex-none h-[30px] w-[52px] rounded-pill border-[2.5px]"
      :class="disabled ? 'border-dashed border-ink-3 bg-paper-2' : modelValue ? 'border-line bg-primary' : 'border-line bg-paper-2'"
      aria-hidden="true"
    >
      <span
        class="absolute top-[3px] left-[3px] size-[19px] rounded-pill transition-transform dur-base ease-snap motion-reduce:transition-none reduced:transition-none"
        :class="[modelValue ? 'translate-x-[22px]' : '', disabled ? 'bg-ink-3' : modelValue ? 'bg-on-primary' : 'bg-surface']"
      />
    </span>
    <span
      v-if="label"
      class="flex min-w-0 flex-1 flex-col leading-tight"
    >
      <b
        :id="labelId"
        class="text-body"
      >{{ label }}</b>
      <span
        v-if="help"
        :id="helpId"
        class="text-caption"
        :class="disabled ? 'text-ink-3' : 'text-ink-2'"
      >{{ help }}</span>
    </span>
  </button>
</template>
