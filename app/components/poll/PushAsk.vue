<script setup lang="ts">
import { BellRing, Check } from '@lucide/vue'
import { parsePushAskEntry, pushAsk, PUSH_ASK_STORAGE_KEY, type PushAskEntry } from '~/utils/common/push'

// The Event page's question about Push messages (#1089, spec #1085 stories 1 to 3, 6 to 8): the hand-off's `PushAsk` (screen 28, the artboard's „Eigene Frage“)
// as a card under the poll's saved notice, not a dialog. It shows once the User's first Vote on the page is saved, where the browser can push and has not
// been asked, and nothing is stored. Its copy is new (decision 6 of 0.34): the three moments and no person, nothing about an open Session, „Später“.
// „Ja, gern“ stores `answered`, lets the browser ask and, on its yes, registers the device; a toast says how it ended. „Später“ stores `later`. Either way the
// card is gone for good on this device (`compies-push-ask`, named in the Datenschutzerklärung). On an iPhone or iPad in the browser, where push needs the
// installed app, the button is „App installieren“ and opens the install steps (#929) instead; that is an answer too.
const props = defineProps<{ voted: boolean }>()

const { t } = useI18n()
const { toast } = useToast()
const push = usePushDevice()
const titleId = useId()
// Read after mount, with the device: the server render and the first client render show nothing.
const entry = ref<PushAskEntry | null>(null)
const busy = ref(false)
const guide = ref(false)

onMounted(() => {
  try {
    entry.value = parsePushAskEntry(localStorage.getItem(PUSH_ASK_STORAGE_KEY))
  }
  catch {
    entry.value = 'none'
  }
})

const ask = computed(() => {
  if (entry.value === null || push.state.value === null) return 'none'
  return pushAsk({ state: push.state.value, permission: push.permission.value, entry: entry.value, voted: props.voted })
})
// The card stays while the browser's dialog is open, so its button can wait.
const shown = computed(() => ask.value !== 'none' || busy.value)

/** Stores the answer and hides the card; blocked storage hides it for this page view only. */
function remember(answer: 'later' | 'answered') {
  entry.value = answer
  try {
    localStorage.setItem(PUSH_ASK_STORAGE_KEY, answer)
  }
  catch {
    // Nothing is stored: the card can come back on the next load.
  }
}

const OUTCOME = { on: 'pushAsk.granted', blocked: 'pushAsk.blocked' } as const

async function yes() {
  if (busy.value) return
  if (ask.value === 'install') {
    remember('answered')
    guide.value = true
    return
  }
  busy.value = true
  remember('answered')
  try {
    const state = await push.turnOn()
    toast({ tone: state === 'on' ? 'success' : 'info', text: t(state === 'on' || state === 'blocked' ? OUTCOME[state] : 'pushAsk.notNow') })
  }
  catch {
    toast({ tone: 'error', text: t('pushAsk.failed') })
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <section
    v-if="shown"
    :aria-labelledby="titleId"
    class="outline-memphis flex max-w-[440px] flex-col gap-3.5 rounded-[20px] bg-surface p-[22px] shadow-card"
  >
    <div class="flex items-center gap-3.5">
      <span
        class="grid size-14 flex-none place-items-center rounded-full border-(length:--cp-bw) border-line bg-primary text-on-primary"
        aria-hidden="true"
      >
        <AppIcon
          :icon="BellRing"
          :size="26"
        />
      </span>
      <h3
        :id="titleId"
        class="m-0 font-display text-[26px] leading-none font-normal text-pretty max-sm:text-[22px]"
      >
        {{ t('pushAsk.title') }}
      </h3>
    </div>
    <ul class="m-0 flex list-none flex-col gap-2 p-0 text-[14px]">
      <li
        v-for="what in ['pushAsk.whatDate', 'pushAsk.whatReminder', 'pushAsk.whatStart']"
        :key="what"
        class="flex items-center gap-2"
      >
        <AppIcon
          :icon="Check"
          :size="15"
        />
        {{ t(what) }}
      </li>
    </ul>
    <p class="m-0 text-[13px] text-pretty text-ink-2">
      {{ ask === 'install' ? t('pwa.iosNote') : t('pushAsk.note') }}
    </p>
    <AppButton
      size="lg"
      :aria-busy="busy || undefined"
      @click="yes()"
    >
      {{ ask === 'install' ? t('pushAsk.install') : t('pushAsk.yes') }}
    </AppButton>
    <button
      type="button"
      class="inline-flex h-11 items-center self-center px-3 text-[14px] font-bold text-ink"
      @click="remember('later')"
    >
      {{ t('pushAsk.later') }}
    </button>
  </section>

  <!-- The install steps (#929). Outside the card's `v-if`: the card goes when its button is tapped, the sheet stays. -->
  <IosInstallSheet
    :open="guide"
    @close="guide = false"
  />
</template>
