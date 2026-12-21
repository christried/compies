import { defineEventHandler, readBody } from 'h3'
import { useClock } from '../../utils/clock'
import { apiError } from '../../utils/errors'
import { countFeedback, feedbackService, forwardFeedback } from '../../utils/feedback'
import { CURRENT_RELEASE } from '../../utils/release'
import { checkFeedback, type FeedbackSent } from '../../../shared/feedback'

// Sends a Feedback to christried-feedback (#1144, spec #1143 § COMPIES' Feedback route): its kind, the text, the Reply address the sender typed, the
// page's pattern and COMPIES' version, nothing else about the sender. The checks run in this order, and the first refusal is the answer:
// 1. Origin: a foreign page's request is refused (0.36.2-2, #1145).
// 2. Key: without FEEDBACK_KEY nothing is called, 503 („not arrived“ to the sender).
// 3. The rules (shared/feedback.ts): a broken field, 400 with its name in `data.field`.
// 4. Honeypot: a filled one answers „arrived“ and forwards nothing (0.36.2-2, #1145).
// 5. The limits: 429 with the seconds in `data.retryAfter`; signed out, 401 until 0.36.2-2 (#1145) counts per IP address.
// 6. Forwarding: 200 when it arrived, else 502, and the count is given back.
export default defineEventHandler(async (event): Promise<FeedbackSent> => {
  const service = feedbackService()
  if (!service) throw apiError('feedback_unavailable')

  const checked = checkFeedback(await readBody<unknown>(event).catch(() => undefined))
  if (!checked.ok) throw apiError('invalid_feedback', { field: checked.field })

  const giveBack = await countFeedback(event, useClock(event).now())

  if (!await forwardFeedback(service, { ...checked.feedback, appVersion: CURRENT_RELEASE })) {
    giveBack()
    throw apiError('feedback_not_arrived')
  }
  return { status: 'arrived' }
})
