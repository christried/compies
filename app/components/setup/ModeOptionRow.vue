<script setup lang="ts">
import { PadlockIcon } from '~/utils/common/memphis-icons'

// One option of a Selection mode as a card (25-pick-und-ban § ModeStep, frames G1, G2, G4): the title and its help on the left, the control in the
// default slot on the right. `locked` is the option the mode does not offer or fixes: dashed `ink-3` on `paper-2`, `aria-disabled`, and a lock before
// the help, which then is the reason. The control gets the ids that name and describe it (`labelId`, `helpId`), so a switch without a label of its own
// is named by the title and described by the help. Pick & Ban's options are its first users (#1071).
withDefaults(defineProps<{
  title: string
  help: string
  locked?: boolean
}>(), { locked: false })

const uid = useId()
const labelId = `${uid}-label`
const helpId = `${uid}-help`
</script>

<template>
  <div
    :aria-disabled="locked ? 'true' : undefined"
    class="flex flex-wrap items-start gap-x-3.5 gap-y-2 rounded-xl border-2 px-3.5 py-3"
    :class="locked ? 'border-dashed border-ink-3 bg-paper-2' : 'border-line bg-surface'"
  >
    <div class="flex min-w-[150px] flex-1 flex-col gap-[3px]">
      <b
        :id="labelId"
        class="text-[15px] font-extrabold"
      >{{ title }}</b>
      <span
        :id="helpId"
        class="flex items-start gap-1.5 text-[13px] font-semibold text-pretty text-ink-2"
      >
        <AppIcon
          v-if="locked"
          :icon="PadlockIcon"
          :size="13"
          class="mt-0.5 flex-none text-ink"
        />
        {{ help }}
      </span>
    </div>
    <slot
      :label-id="labelId"
      :help-id="helpId"
    />
  </div>
</template>
