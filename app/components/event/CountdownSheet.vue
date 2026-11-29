<script setup lang="ts">
import { COUNTDOWN_TITLE_MAX, countdownRejection, countdownSeconds, countdownTitle } from '~~/shared/countdown'
import { characterCount } from '~~/shared/text'
import type { CountdownView } from '~~/shared/stage'

// The Host sets the Countdown (#236, spec #218 § Countdown): the minutes (0 to 99) and seconds (0 to 59) it runs for, 5 s to 99:59.
// The dock's „Countdown“ opens it. While one runs the sheet says so and does not let the Host set another (the server refuses it
// too). Out of range it says so under the fields, as a NoticeBanner, and sends nothing. Under the fields the optional Countdown title (#1026,
// 21-spieleabend § CountdownSheet): at most 40 characters as the User sees them, cut there, with no help line until the limit, where „Mehr passt nicht.“ shows and the counter turns warning (the operator dropped the help line); Enter in it
// sends like „Stellen“. The page's dialogs send the length and the title and close the sheet once the server took it (EventHostDialogs).
const props = defineProps<{
  open: boolean
  /** True while the request runs. */
  busy: boolean
  /** The Event's Countdown, or null while it has none. */
  countdown: CountdownView | null
  /** The server's clock in epoch ms: whether the Countdown runs is decided against it. */
  serverNow: () => number
}>()

const emit = defineEmits<{ close: [], set: [seconds: number, title: string | null] }>()

const { t } = useI18n()
const minutes = ref('1')
const seconds = ref('0')
const title = ref('')

// A sheet that opens again starts from one minute and an empty title: the last Countdown's title does not stick to the next.
watch(() => props.open, (open) => {
  if (open) {
    minutes.value = '1'
    seconds.value = '0'
    title.value = ''
  }
})

/** The title at its limit: the help slot says that no more fits. */
const titleFull = computed(() => characterCount(title.value) >= COUNTDOWN_TITLE_MAX)

/** The length the fields hold in seconds, or null while they hold none that is allowed. */
const length = computed(() => countdownSeconds(minutes.value, seconds.value))

/** Whether a Countdown runs now (countdownRejection `set`, against the server's clock). Read at each render, as the sheet is. */
const running = () => props.countdown !== null && countdownRejection('set', props.countdown, props.serverNow()) === 'countdown_running'

function submit() {
  const total = length.value
  const parsed = countdownTitle(title.value)
  if (total === null || !parsed.ok || props.busy || running()) return
  emit('set', total, parsed.title)
}

/** Enter in the title field sends like „Stellen“, unless it ends a composition (an input method's Enter picks a word). */
function submitOnEnter(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  submit()
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="t('countdown.sheetTitle')"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-3">
      <div class="grid grid-cols-2 gap-2.5">
        <TextField
          v-model="minutes"
          :label="t('countdown.minutes')"
          inputmode="numeric"
          autocomplete="off"
        />
        <TextField
          v-model="seconds"
          :label="t('countdown.seconds')"
          inputmode="numeric"
          autocomplete="off"
        />
      </div>
      <TextField
        v-model="title"
        :label="t('countdown.titleField')"
        :tag="t('countdown.titleOptional')"
        :placeholder="t('countdown.titlePlaceholder')"
        :help="titleFull ? t('countdown.titleFull') : undefined"
        :maxlength="COUNTDOWN_TITLE_MAX"
        cut-at-max
        warn-at-max
        autocomplete="off"
        enterkeyhint="done"
        @keydown.enter="submitOnEnter"
      />
      <NoticeBanner
        v-if="length === null"
        tone="critical"
      >
        {{ t('countdown.range') }}
      </NoticeBanner>
      <NoticeBanner
        v-if="running()"
        tone="info"
      >
        {{ t('countdown.running') }}
      </NoticeBanner>
    </div>

    <template #footer>
      <div class="flex justify-end">
        <AppButton
          :disabled="busy || running()"
          @click="submit"
        >
          {{ t('countdown.set') }}
        </AppButton>
      </div>
    </template>
  </AppSheet>
</template>
