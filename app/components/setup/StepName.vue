<script setup lang="ts">
import type { EventDraft, StepLocks } from '~/utils/setup/event-draft'
import { EVENT_NAME_MAX, eventNameProblem } from '~~/shared/event'

// The Event's name (#144). Every step v-models the whole draft, reports why Weiter is blocked through
// `v-model:blocker` (null = it can go on; the wizard reads that to block Weiter) and takes `locks`, which it may ignore.
defineProps<{ locks?: StepLocks }>()
const draft = defineModel<EventDraft>({ required: true })
const blocker = defineModel<string | null>('blocker', { default: null })

const { t } = useI18n()

const name = computed({
  get: () => draft.value.name,
  set: (value) => {
    draft.value = { ...draft.value, name: value }
  },
})

const problem = computed(() => eventNameProblem(name.value))
// The field says what is wrong once it was touched or Weiter was pressed (#797); Weiter's reason is the same text as before.
const error = computed(() => {
  if (problem.value === 'too_long') return t('error.nameTooLong', { max: EVENT_NAME_MAX })
  return problem.value === 'empty' ? t('error.nameRequired') : undefined
})

useStepBlocker(blocker, () => error.value)
</script>

<template>
  <div class="max-w-[520px]">
    <TextField
      v-model="name"
      :label="t('stepper.name.label')"
      :error="error"
      :maxlength="EVENT_NAME_MAX"
    />
  </div>
</template>
