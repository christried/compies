<script setup lang="ts">
import { Plus, X } from '@lucide/vue'
import { reasonKey } from '~/utils/common/api-error'
import { formatSlotWhen } from '~/utils/common/berlin-time'
import { SLOTS_MAX, slotProblems, type ChangedSlot } from '~~/shared/event'
import { berlinToUtc, utcToBerlin } from '~~/shared/time'

// The Host's Slot editor (#15), opened from the host dock while the Date poll is open. Lists the
// Slots with their Votes and adds one with the create form's Slot row. A Slot without Votes goes at
// once; with Votes it needs HoldToConfirmButton and says how many Votes go with it. „Ändern“ turns a
// row into the date and time field (#85); the Slot keeps its Votes, and Members are not told. The server
// checks every rule again (#1 § Domain rules); the checks here only save a round trip. Changes go
// through the one send (#74), and `changed` asks the page to refetch after each, taken or not.

export interface EditableSlot {
  id: string
  /** UTC ISO string, as the Event read returns it. */
  startsAt: string
  /** Votes on this Slot, from the last read. */
  votes: number
}

const props = defineProps<{
  open: boolean
  slug: string
  slots: EditableSlot[]
}>()

const emit = defineEmits<{ close: [], changed: [] }>()

const { t } = useI18n()
const { send } = useEventMutation(() => props.slug, () => emit('changed'))
const blockerId = useId()
const newSlot = ref('')
/** Berlin wall-clock now, minute precision, as the field's lower bound (ADR 0003). */
const now = ref(utcToBerlin(new Date()))
const busy = ref(false)
/** The Slot whose row shows the date and time field (#85), one at a time, and the Berlin time in it. */
const changingId = ref<string | null>(null)
const changedTime = ref('')
const saving = ref(false)
// „A press of the blocked button“ of each of the two forms (#797): the add form and the row being changed are one component, so no shared
// flag; each hands its own to its DateTimeField. Both go when the sheet opens, the change one when another row is changed.
const addTried = ref(false)
const changeTried = ref(false)

watch(() => props.open, (open) => {
  if (!open) return
  now.value = utcToBerlin(new Date())
  changingId.value = null
  addTried.value = false
})
watch(changingId, () => {
  changeTried.value = false
})

const rows = computed(() => props.slots.map(slot => ({ ...slot, label: formatSlotWhen(new Date(slot.startsAt)) })))

const full = computed(() => props.slots.length >= SLOTS_MAX)

/**
 * The Slot rule a Berlin time breaks, as the server would judge it (shared/event.ts), as copy. A Slot being
 * changed is left out, so its own minute is fine (#85).
 */
function problemText(value: string, changing: string | null = null) {
  if (value === '') return undefined
  const existing = props.slots.filter(slot => slot.id !== changing).map(slot => new Date(slot.startsAt))
  const problem = slotProblems([berlinToUtc(value)], existing, berlinToUtc(now.value))[0]
  return problem ? t(reasonKey(problem)) : undefined
}

const addProblem = computed(() => problemText(newSlot.value))
const addBlocked = computed(() => newSlot.value === '' || addProblem.value !== undefined)
const changeProblem = computed(() => problemText(changedTime.value, changingId.value))
const changeBlocked = computed(() => changedTime.value === '' || changeProblem.value !== undefined)

function add() {
  if (addBlocked.value) addTried.value = true
  if (addBlocked.value || busy.value) return
  send('POST', 'slots', {
    body: { startsAt: newSlot.value },
    busy,
    screen: 'slotEditor',
    done: () => {
      newSlot.value = ''
      addTried.value = false
    },
  })
}

function startChange(slot: EditableSlot) {
  changingId.value = slot.id
  changedTime.value = utcToBerlin(new Date(slot.startsAt))
}

/** Moves the Slot to the new time (#85). The row closes once the server took it; a Slot taken meanwhile says so. */
function saveChange() {
  if (changeBlocked.value) changeTried.value = true
  if (changeBlocked.value || saving.value) return
  const body = { startsAt: changedTime.value }
  send<ChangedSlot>('PATCH', `slots/${changingId.value}`, { body, busy: saving, screen: 'slotEditor', done: () => (changingId.value = null) })
}

function remove(slotId: string) {
  return send('DELETE', `slots/${slotId}`, { screen: 'slotEditor' })
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="t('mvp.slots.title')"
    @close="emit('close')"
  >
    <section class="flex flex-col gap-2.5">
      <h3 class="m-0 font-display text-[20px] leading-tight font-normal">
        {{ t('mvp.slots.listTitle') }}
      </h3>
      <p
        v-if="rows.length === 0"
        class="m-0 text-small text-ink-2"
      >
        {{ t('mvp.slots.empty') }}
      </p>
      <ul
        v-else
        class="m-0 flex list-none flex-col gap-2.5 p-0"
      >
        <li
          v-for="row in rows"
          :key="row.id"
          class="flex flex-col gap-2 rounded-xl border-(length:--cp-bw) border-line bg-surface p-3"
        >
          <form
            v-if="row.id === changingId"
            novalidate
            class="flex flex-col gap-3"
            @submit.prevent="saveChange"
          >
            <DateTimeField
              v-model="changedTime"
              :label="row.label"
              :error="changeProblem"
              :attempted="changeTried"
            />
            <div class="flex flex-wrap items-center gap-3">
              <AppButton
                type="submit"
                :aria-disabled="changeBlocked || saving ? 'true' : undefined"
              >
                {{ t('common.save') }}
              </AppButton>
              <AppButton
                variant="secondary"
                @click="changingId = null"
              >
                {{ t('common.cancel') }}
              </AppButton>
            </div>
          </form>
          <template v-else>
            <div class="flex items-center gap-3">
              <span class="flex-1 font-num text-[16px] font-bold">{{ row.label }}</span>
              <AppButton
                variant="secondary"
                @click="startChange(row)"
              >
                {{ t('mvp.slots.change') }}
              </AppButton>
              <IconButton
                v-if="row.votes === 0"
                :icon="X"
                :label="t('mvp.slots.remove')"
                @click="remove(row.id)"
              />
            </div>
            <template v-if="row.votes > 0">
              <p class="m-0 text-small font-bold text-ink-2">
                {{ t('mvp.slots.votesLost', { n: row.votes }, row.votes) }}
              </p>
              <HoldToConfirmButton
                variant="hot"
                :label="t('mvp.slots.remove')"
                :icon="X"
                :action="() => remove(row.id)"
              />
            </template>
          </template>
        </li>
      </ul>
    </section>

    <form
      v-if="!full"
      novalidate
      class="flex flex-col gap-3 border-t-(length:--cp-bw) border-line pt-4"
      @submit.prevent="add"
    >
      <DateTimeField
        v-model="newSlot"
        :label="t('mvp.slots.newLabel')"
        :error="addProblem"
        :attempted="addTried"
      />
      <p class="m-0 text-small text-pretty text-ink-2">
        {{ t('mvp.slots.addHelp', { max: SLOTS_MAX }) }}
      </p>
      <div class="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          class="hit-44 inline-flex min-h-11 items-center gap-1.5 self-start rounded-pill border-[2.5px] border-dashed border-line px-3.5 text-small font-bold text-ink outline-memphis lift aria-disabled:text-ink-3 aria-disabled:hover:translate-y-0 aria-disabled:hover:shadow-none aria-disabled:hover:bg-none"
          :aria-disabled="addBlocked || busy ? 'true' : undefined"
          :aria-describedby="addTried && newSlot === '' ? blockerId : undefined"
        >
          <AppIcon
            :icon="Plus"
            :size="16"
          />
          {{ t('mvp.slots.add') }}
        </button>
        <span
          v-if="addTried && newSlot === ''"
          :id="blockerId"
          class="text-small font-bold text-error-fg"
        >{{ t('mvp.slots.incomplete') }}</span>
      </div>
    </form>
    <p
      v-else
      class="m-0 text-small font-bold text-ink-2"
    >
      {{ t('error.slotsMax', { max: SLOTS_MAX }) }}
    </p>
  </AppSheet>
</template>
