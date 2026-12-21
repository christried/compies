<script setup lang="ts">
import { checkFeedback, FEEDBACK_HONEYPOT, FEEDBACK_KINDS, FEEDBACK_TEXT_MAX, isFeedbackFormField, type FeedbackFormField, type FeedbackKind, type FeedbackProblem, type FeedbackSent, type FeedbackStatus } from '~~/shared/feedback'
import { apiErrorKey, apiFailure } from '~/utils/common/api-error'
import { feedbackPage } from '~/utils/shell/feedback-page'

// The Feedback dialog (#1144, spec #1143 stories 4 to 21, GLOSSARY: Feedback): „Feedback“ in the footer, or in the user menu's row below md, opens
// it over the page (`useFeedback`). Mounted once in app.vue. The sender picks a Feedback message, a Bug report or an Idea and writes; a Feedback
// message may carry a Reply address, typed by the sender and never filled in, and gone when the kind changes. The form checks the rules of
// shared/feedback.ts before it sends, with the pattern of the page it opened over; the server checks them again, and a field it refuses shows at that
// field. Two outcomes only: it arrived (a thank-you toast, the dialog closes and empties) or it did not (a line says to try again, or when, and what
// was typed stays). Without COMPIES' key the form shows, its send button off with a note why. A sheet (AppSheet), so it opens and closes in the
// calm variant under Reduced motion. Its honeypot (#1145) is a field that people and assistive technology never see or reach: what a bot fills in
// there goes along, and the server answers „arrived“ without forwarding it.
const { t } = useI18n()
const route = useRoute()
const { open } = useFeedback()
const { toast } = useToast()
const { attempt, reset } = provideFormAttempt()

const KIND_KEYS: Record<FeedbackKind, string> = { 'message': 'message', 'bug-report': 'bugReport', 'idea': 'idea' }
const kinds = computed(() => FEEDBACK_KINDS.map(value => ({ value, label: t(`feedback.kinds.${KIND_KEYS[value]}`) })))

const kind = ref<FeedbackKind>('message')
const text = ref('')
const replyAddress = ref('')
/** The honeypot: stays empty unless a bot fills it. */
const honeypot = ref('')
/** The field the server refused, shown there until it changes. */
const refused = ref<FeedbackFormField | null>(null)
/** The line under the form after a send that did not arrive. */
const sendError = ref<string | null>(null)
const sending = ref(false)
/** Whether COMPIES has its key for the service: null until asked, and while asking fails (the server then decides on sending). */
const canSend = ref<boolean | null>(null)
const blocked = computed(() => sending.value || canSend.value === false)
const offId = useId()

const textField = useTemplateRef<{ focus: () => void }>('textField')
const addressField = useTemplateRef<{ focus: () => void }>('addressField')

// A Reply address travels with a Feedback message only: a change of kind throws away what was typed.
watch(kind, () => {
  replyAddress.value = ''
})
watch(text, () => {
  if (refused.value === 'text') refused.value = null
})
watch(replyAddress, () => {
  if (refused.value === 'replyAddress') refused.value = null
})

// Each opening starts without the messages of the last; what was typed stays. The key is asked once per mount, again only after a failed ask.
watch(open, async (isOpen) => {
  if (!isOpen) return
  sendError.value = null
  refused.value = null
  reset()
  if (canSend.value !== null) return
  canSend.value = await $fetch<FeedbackStatus>('/api/feedback').then(status => status.canSend, () => null)
}, { immediate: true })

/** The request as the route will get it. */
const checked = computed(() => checkFeedback({
  kind: kind.value,
  text: text.value,
  ...(kind.value === 'message' && replyAddress.value.trim() ? { replyAddress: replyAddress.value } : {}),
  page: feedbackPage(route),
}))

/** What is wrong at a field: the form's own check first, then what the server refused there. */
function problemAt(field: FeedbackFormField): FeedbackProblem | null {
  const check = checked.value
  if (!check.ok && check.field === field) return check.problem
  return refused.value === field ? (field === 'text' ? 'long' : 'invalid') : null
}

const textError = computed(() => {
  const problem = problemAt('text')
  return problem === 'empty' ? t('feedback.textEmpty') : problem ? t('feedback.textLong') : undefined
})
const addressError = computed(() => (problemAt('replyAddress') ? t('feedback.addressInvalid') : undefined))

function focusAt(field: FeedbackFormField) {
  if (field === 'replyAddress') addressField.value?.focus()
  else textField.value?.focus()
}

/** „Abschicken“: a form the rules refuse shows its messages and focuses the field; otherwise it goes, once. */
async function send() {
  if (blocked.value) return
  attempt()
  sendError.value = null
  const check = checked.value
  if (!check.ok) {
    // The form sends no other field it could break: `kind` comes from its control, `page` from the route.
    if (isFeedbackFormField(check.field)) focusAt(check.field)
    return
  }
  sending.value = true
  try {
    const body = honeypot.value ? { ...check.feedback, [FEEDBACK_HONEYPOT]: honeypot.value } : check.feedback
    await $fetch<FeedbackSent>('/api/feedback', { method: 'POST', body })
    kind.value = 'message'
    text.value = ''
    replyAddress.value = ''
    honeypot.value = ''
    open.value = false
    toast({ tone: 'success', text: t('feedback.thanks') })
  }
  catch (failure) {
    const { code, data } = apiFailure(failure)
    if (code === 'invalid_feedback' && isFeedbackFormField(data?.field)) {
      refused.value = data.field
      focusAt(data.field)
    }
    else {
      const minutes = Math.max(1, Math.ceil((Number(data?.retryAfter) || 60) / 60))
      sendError.value = t(apiErrorKey(failure, 'feedback.notArrived', 'feedback'), { n: minutes }, minutes)
    }
  }
  finally {
    sending.value = false
  }
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="t('feedback.title')"
    tall
    @close="open = false"
  >
    <div class="flex flex-col gap-4">
      <SegmentedControl
        v-model="kind"
        :options="kinds"
        :label="t('feedback.kind')"
      />
      <p class="text-small text-ink-2">
        {{ t('feedback.answerNote') }}
      </p>
      <TextField
        ref="textField"
        v-model="text"
        :label="t(`feedback.textLabel.${KIND_KEYS[kind]}`)"
        multiline
        :maxlength="FEEDBACK_TEXT_MAX"
        :error="textError"
      />
      <TextField
        v-if="kind === 'message'"
        ref="addressField"
        v-model="replyAddress"
        :label="t('feedback.replyAddress')"
        :tag="t('feedback.optional')"
        type="email"
        autocomplete="off"
        :error="addressError"
      />
      <!-- The honeypot: off the screen, inert (never focusable, not even by a click) and hidden from assistive technology. Autofill and the
           password managers (1Password, LastPass, Bitwarden, Dashlane) keep out of it, so a person's Feedback never goes as a bot's. -->
      <div
        class="absolute top-0 -left-[10000px] size-px overflow-hidden"
        aria-hidden="true"
        inert
      >
        <input
          v-model="honeypot"
          :name="FEEDBACK_HONEYPOT"
          type="text"
          tabindex="-1"
          autocomplete="off"
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          data-form-type="other"
        >
      </div>
      <NoticeBanner
        v-if="canSend === false"
        :id="offId"
        tone="info"
      >
        {{ t('feedback.off') }}
      </NoticeBanner>
      <NoticeBanner
        v-if="sendError"
        tone="critical"
      >
        {{ sendError }}
      </NoticeBanner>
    </div>

    <template #footer>
      <div class="flex justify-end">
        <AppButton
          :aria-disabled="blocked ? 'true' : undefined"
          :aria-describedby="canSend === false ? offId : undefined"
          @click="send"
        >
          {{ sending ? t('feedback.sending') : t('feedback.send') }}
        </AppButton>
      </div>
    </template>
  </AppSheet>
</template>
