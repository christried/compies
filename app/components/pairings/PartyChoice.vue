<script setup lang="ts" generic="T extends string | number">
import { Check } from '@lucide/vue'
import type { PartyFace } from '~/utils/board/party-face'

// The choice between the two Parties of a Pairing (#693): who won, or who goes on without a game. Native radio buttons, so the arrows, the group's name and „1 von 2“ come from the
// browser; nothing is chosen until the Host chooses. An option without a face is no Party („Doch spielen“, „Niemand, unentschieden“).
const props = withDefaults(defineProps<{
  options: { value: T, text: string, face?: PartyFace }[]
  /** The group's name, which is shown above it. */
  label: string
  /** The choice stands and cannot change; the line that says why is `describedBy`. */
  locked?: boolean
  /** The id of the line that says what is wrong or why it is locked. */
  describedBy?: string
  invalid?: boolean
}>(), { locked: false, describedBy: undefined, invalid: false })

const model = defineModel<T | null>({ required: true })
const name = useId()
</script>

<template>
  <fieldset
    class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    :aria-describedby="props.describedBy"
  >
    <legend class="mb-2 p-0 text-ui font-extrabold text-ink">
      {{ label }}
    </legend>
    <label
      v-for="option in options"
      :key="option.value"
      :data-option="option.value"
      class="relative flex min-h-14 min-w-0 items-center gap-3 rounded-md px-3 py-2 text-ink has-focus-visible:focus-ring"
      :class="[
        model === option.value ? 'border-3 border-line bg-surface shadow-card' : locked ? 'border-2 border-dashed border-ink-3 bg-paper-2' : 'border-2 bg-surface hover:bg-paper-2',
        model !== option.value && !locked && (invalid ? 'border-error-fg' : 'border-line'),
        locked ? '' : 'cursor-pointer',
      ]"
    >
      <input
        v-model="model"
        type="radio"
        :name="name"
        :value="option.value"
        :disabled="locked && model !== option.value"
        class="sr-only"
      >
      <PartyMark
        v-if="option.face"
        :face="option.face"
        :size="28"
        :picture="32"
      />
      <b class="line-clamp-2 min-w-0 flex-1 text-body leading-tight wrap-anywhere">{{ option.text }}</b>
      <span
        aria-hidden="true"
        class="grid size-6 flex-none place-items-center rounded-pill border-2 border-line"
        :class="model === option.value ? 'bg-primary text-on-primary' : 'bg-surface'"
      >
        <Check
          v-if="model === option.value"
          :size="14"
          :stroke-width="4"
        />
      </span>
    </label>
  </fieldset>
</template>
