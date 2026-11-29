<script setup lang="ts">
import { apiErrorKey } from '~/utils/common/api-error'
import { formatFullDay } from '~/utils/common/berlin-time'
import { priceSourceLabel, type PriceDraft } from '~/utils/library/price'
import {
  PRICE_SOURCES, STORE_URL_MAX, formatPriceAmount, parsePriceAmount, priceTakesAmount, storeUrlProblem, type GamePrice, type GameView, type PriceSource,
} from '~~/shared/game'

// The Price group of the game form (#337, #361; GLOSSARY: Price): the amount, the source, the „Stand“ line with
// „Preis stimmt noch“, „Preis entfernen“, and the Store link (#1025), which is independent of the Price: any source or none takes one,
// and „Preis entfernen“ leaves it. The form reads the link as typed through `v-model:store-url`; the link is no member of the amount and source
// group (§ Copy): it has its own line under its field, and its problem reaches the form apart, through `storeUrlError`. It owns its inputs and its rules' wording; the form reads the Price
// through `v-model` (the amount as typed, the source, null while neither is set) and the one blocker of the Price
// through `error`, which carries the problems as they are: the form shows its reason after a try, and the fields show
// their line only once touched or after a try, as one line under both (#797). The rules themselves are the shared ones (shared/game.ts). `failure` tells the form why the
// confirm was refused, for its banner.
const model = defineModel<PriceDraft>({ required: true })
/** The Store link as typed (#1025); empty is none. */
const storeUrl = defineModel<string>('storeUrl', { required: true })
const props = defineProps<{
  /** The Price the server holds: the „Stand“ line and „Preis stimmt noch“ read it (#337). */
  stored: GamePrice | null
  /** Edit mode: the game „Preis stimmt noch“ PATCHes. Undefined in create mode. */
  gameId?: string
}>()
const emit = defineEmits<{
  error: [message: string | null]
  storeUrlError: [message: string | null]
  failure: [message: string | null]
}>()

const { t } = useI18n()
const { toast } = useToast()

// The model is read once, here: the field's own refs are the Price while the User types.
const initialCents = model.value?.cents ?? null
const priceText = ref(typeof initialCents === 'number' ? formatPriceAmount(initialCents) : (initialCents ?? ''))
const priceSource = ref<PriceSource | ''>(model.value?.source ?? '')
const storedPrice = ref<GamePrice | null>(props.stored)
const confirming = ref(false)
const sourceId = useId()

// Free-to-play and Abo take no amount, so choosing one empties the amount field. The amount is the shared
// rule's (parsePriceAmount); the problems are computed as they stand, and the fields decide when they show (#797).
const amountless = computed(() => priceSource.value !== '' && !priceTakesAmount(priceSource.value))
watch(priceSource, (source) => {
  if (source !== '' && !priceTakesAmount(source)) priceText.value = ''
})
const priceCents = computed(() => parsePriceAmount(priceText.value))
const priceEntered = computed(() => priceText.value.trim() !== '')
const amountError = computed(() => {
  if (amountless.value) return undefined
  if (priceEntered.value && priceCents.value === null) return t('gameEdit.priceRange')
  if (priceSource.value !== '' && !priceEntered.value) return t('gameEdit.priceRange')
  return undefined
})
// Only a source without an amount explains itself; the hint „z. B. 19,99“ is the placeholder of the field (#804).
const amountHelp = computed(() => (amountless.value ? t('gameEdit.priceNoAmount') : undefined))
const sourceError = computed(() => (priceEntered.value && priceSource.value === '' ? t('gameEdit.priceNeedsSource') : undefined))
const sourceOptions = computed(() => PRICE_SOURCES.map(source => ({ value: source, label: priceSourceLabel(source, t) })))
/** The source the FilterSelect chose: a value that is no source is „none chosen“ (#362). */
function setSource(value: string) {
  priceSource.value = PRICE_SOURCES.find(source => source === value) ?? ''
}

// The Price as the form holds it (#337): the amount as cents, or as its text when the shared rule refuses it, so the
// rules refuse the body too; the source, or null while none is chosen.
const price = computed<PriceDraft>(() => (priceEntered.value || priceSource.value !== ''
  ? { cents: amountless.value ? null : (priceCents.value ?? priceText.value), source: priceSource.value || null }
  : null))
// `flush: 'sync'`: the form's submit reads its Price in the same tick as the click, so the model must not lag a flush (#361).
watch(price, (value) => {
  model.value = value
}, { flush: 'sync' })

// The Store link's rule is the shared one (storeUrlProblem); an empty field is none and no problem (#1025).
const storeUrlError = computed(() => {
  const problem = storeUrlProblem(storeUrl.value)
  if (problem === 'not_https') return t('gameEdit.storeUrlNotHttps')
  if (problem === 'too_long') return t('gameEdit.storeUrlTooLong', { max: STORE_URL_MAX })
  return undefined
})

const blocker = computed<string | null>(() => amountError.value ?? sourceError.value ?? null)
watch(blocker, message => emit('error', message), { flush: 'sync' })
watch(storeUrlError, message => emit('storeUrlError', message ?? null), { flush: 'sync' })

/** „Preis entfernen“ (#337): empties both fields; in edit mode nothing is deleted until the form's save sends `price: null`. */
function removePrice() {
  priceText.value = ''
  priceSource.value = ''
}

/**
 * „Preis stimmt noch“ (#337, edit mode): stamps today's day on the stored Price. It sends the flag alone (#360): the server
 * restamps the day on its own row, so nothing the page holds, and nothing a Host changed since the page loaded, is written back.
 */
async function confirmPrice() {
  const gameId = props.gameId
  if (!gameId || confirming.value) return
  confirming.value = true
  emit('failure', null)
  try {
    const answer = await $fetch<GameView>(`/api/games/${gameId}`, {
      method: 'PATCH',
      body: { priceChecked: true },
    })
    storedPrice.value = answer.price
    toast({ tone: 'success', text: t('gameEdit.priceConfirmed') })
    // The page does not navigate: the list and the game's own page show the new day (no `saved` event).
    await Promise.all([refreshGameLibrary(), refreshNuxtData(libraryGameKey(gameId))])
  }
  catch (error) {
    emit('failure', t(apiErrorKey(error)))
  }
  finally {
    confirming.value = false
  }
}
</script>

<template>
  <fieldset class="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
    <legend class="mb-1.5 text-[14px] font-bold">
      {{ t('gameEdit.price') }}
    </legend>
    <FieldGroup>
      <div class="grid grid-cols-2 gap-2.5">
        <TextField
          v-model="priceText"
          :label="t('gameEdit.priceAmount')"
          :help="amountHelp"
          :error="amountError"
          :disabled="amountless"
          :placeholder="amountless ? undefined : t('gameEdit.pricePlaceholder')"
          inputmode="text"
          autocomplete="off"
        />
        <FieldGroupMember
          v-slot="{ invalid, describedBy, touch }"
          :error="sourceError"
        >
          <div class="flex min-w-0 flex-col gap-1.5">
            <label
              :for="sourceId"
              class="text-[14px] font-bold"
            >{{ t('gameEdit.priceSource') }}</label>
            <FilterSelect
              :id="sourceId"
              :model-value="priceSource"
              variant="field"
              :options="sourceOptions"
              :empty-label="t('gameEdit.priceSourceNone')"
              :invalid="invalid"
              :aria-describedby="describedBy"
              @update:model-value="setSource($event); touch()"
              @blur="touch"
            />
          </div>
        </FieldGroupMember>
      </div>
    </FieldGroup>
    <div
      v-if="storedPrice"
      class="flex flex-wrap items-center gap-3"
    >
      <span class="text-small text-ink-2">{{ t('gameEdit.priceChecked', { day: formatFullDay(new Date(storedPrice.checkedAt)) }) }}</span>
      <AppButton
        variant="secondary"
        :disabled="confirming"
        @click="confirmPrice"
      >
        {{ t('gameEdit.priceConfirm') }}
      </AppButton>
    </div>
    <div v-if="priceText !== '' || priceSource !== ''">
      <AppButton
        variant="secondary"
        @click="removePrice"
      >
        {{ t('gameEdit.priceRemove') }}
      </AppButton>
    </div>
    <TextField
      v-model="storeUrl"
      :label="t('gameEdit.storeUrl')"
      :error="storeUrlError"
      :placeholder="t('gameEdit.storeUrlPlaceholder')"
      type="url"
      inputmode="url"
      autocomplete="off"
    />
  </fieldset>
</template>
