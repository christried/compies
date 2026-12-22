<script setup lang="ts">
import { partiesOf } from '~~/shared/pairing-plan'
import type { SeenSeat } from '~~/shared/board'
import type { BoardTeam } from '~~/shared/event'
import type { PairingPlanView } from '~~/shared/stage'
import { TrophyIcon } from '~/utils/common/memphis-icons'

// The Host's Walkover (#693, GLOSSARY: Walkover): who wins a Pairing without a game. The same dialog gives it and changes it: a Pairing that has one offers the other Party and „Doch
// spielen“, which takes it back. Nothing is chosen at first, so a quick press on the button decides nothing.
const props = defineProps<{
  /** The number of the Pairing it is about; null closes the dialog. */
  number: number | null
  plan: PairingPlanView
  teams: readonly BoardTeam[]
  /** Gives the Walkover to a Party, in free-for-all with whom the Host saw on the two Seats (#1120), or takes it back (null); resolves to whether the server took it. */
  save: (number: number, team: number | null, seen?: SeenSeat[]) => Promise<boolean>
}>()

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const { parties: board, faceOf, nameOf } = useParties(() => props.teams)
const { seen, look } = useSeenSeats(() => board.value)
const pairingTitle = usePairingTitle()
const lineId = useId()

const pairing = computed(() => props.plan.pairings.find(entry => entry.number === props.number) ?? null)
const parties = computed(() => (pairing.value ? partiesOf(pairing.value) : null))
const change = computed(() => pairing.value?.walkover === true)
const title = computed(() => (pairing.value ? pairingTitle(pairing.value, props.plan.pairings) : ''))
// A read may take the Pairing away while the dialog is open (another tab gave its game): the dialog closes, there is nothing left to decide.
const open = computed(() => {
  const { host } = props.plan
  return pairing.value !== null && parties.value !== null && [...(host?.give ?? []), ...(host?.takeBack ?? [])].includes(pairing.value.number)
})
watch(open, (now) => {
  if (!now && props.number !== null) emit('close')
})

type Choice = number | 'play'
const choice = ref<Choice | null>(null)
const missing = ref(false)
const saving = ref(false)
watch(() => props.number, () => {
  choice.value = null
  missing.value = false
  look()
})

const options = computed(() => {
  const teams = (parties.value ?? []).filter(team => !change.value || team !== pairing.value?.winner)
  const wins = teams.map(team => ({ value: team as Choice, text: t('pairing.give.wins', { team: nameOf(team) }), face: faceOf(team) }))
  return change.value ? [{ value: 'play' as Choice, text: t('pairing.give.play') }, ...wins] : wins
})
const text = computed(() => {
  if (!pairing.value || !parties.value) return ''
  if (change.value) return t('pairing.give.textChange', { pairing: title.value, team: nameOf(pairing.value.winner!) })
  const [one, two] = parties.value
  return t(props.plan.kind === 'league' ? 'pairing.give.textLeague' : 'pairing.give.text', { pairing: title.value, matchup: t('pairing.matchup', { one: nameOf(one), two: nameOf(two) }) })
})
/** Until when it can be changed: a Pairing that leads to another one until that one begins, the last ones until the Event is finished. */
const until = computed(() => t(props.plan.pairings.some(entry => entry.sides.some(({ from }) => from?.pairing === props.number)) ? 'pairing.give.until' : 'pairing.give.untilFinish'))

async function confirm() {
  if (choice.value === null) {
    missing.value = true
    return
  }
  saving.value = true
  try {
    const seats = seen()?.filter(seat => parties.value?.includes(seat.team))
    if (await (choice.value === 'play' ? props.save(props.number!, null) : props.save(props.number!, choice.value, seats))) return emit('close')
    // The save has refetched the Event: when somebody else sits there by now, the choice was about them no more.
    await nextTick()
    if (look()) choice.value = null
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <ConfirmModal
    :open="open"
    :title="t(change ? 'pairing.give.change' : 'pairing.give.open')"
    :icon="TrophyIcon"
    :confirm-label="t(change ? 'pairing.give.save' : 'pairing.give.open')"
    :loading="saving"
    @confirm="confirm"
    @cancel="emit('close')"
  >
    <p class="m-0 wrap-anywhere">
      {{ text }} {{ until }}
    </p>
    <template #summary>
      <PartyChoice
        v-model="choice"
        :options="options"
        :label="t(change ? 'pairing.give.labelChange' : 'pairing.give.label')"
        :invalid="missing && choice === null"
        :described-by="missing && choice === null ? lineId : undefined"
      />
      <FieldError
        v-if="missing && choice === null"
        :id="lineId"
      >
        {{ t('pairing.give.missing') }}
      </FieldError>
    </template>
  </ConfirmModal>
</template>
