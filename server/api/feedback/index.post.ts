import { defineEventHandler, readBody } from 'h3'
import { useClock } from '../../utils/clock'
import { apiError } from '../../utils/errors'
import { countFeedback, feedbackService, forwardFeedback, fromOwnOrigin } from '../../utils/feedback'
import { CURRENT_RELEASE } from '../../utils/release'
import { checkFeedback, type FeedbackSent } from '../../../shared/feedback'

// Sends a Feedback to christried-feedback (#1144, spec #1143 § COMPIES' Feedback route), signed in or not (#1145): its kind, the text, the Reply
// address the sender typed, the page's pattern and COMPIES' version, nothing else about the sender. The checks run in this order, and the first
// refusal is the answer:
// 1. Origin: a missing or foreign `Origin` is refused, 403.
// 2. Key: without FEEDBACK_KEY nothing is called, and the answer is „not arrived“, 502, as a forward that failed.
// 3. The rules (shared/feedback.ts): a broken field, 400 with its name in `data.field`.
// 4. Honeypot: a filled one answers „arrived“, and nothing is forwarded or counted.
// 5. The limits: 429 with the seconds in `data.retryAfter`; per User signed in, per IP address and for all together signed out.
// 6. Forwarding: 200 when it arrived, else 502, and the counts are given back.
export default defineEventHandler(async (event): Promise<FeedbackSent> => {
  if (!fromOwnOrigin(event)) throw apiError('foreign_origin')

  const service = feedbackService()
  if (!service) throw apiError('feedback_not_arrived')

  const checked = checkFeedback(await readBody<unknown>(event).catch(() => undefined))
  if (!checked.ok) throw apiError('invalid_feedback', { field: checked.field })

  if (checked.trapped) return { status: 'arrived' }

  const giveBack = await countFeedback(event, useClock(event).now())

  if (!await forwardFeedback(service, { ...checked.feedback, appVersion: CURRENT_RELEASE })) {
    giveBack()
    throw apiError('feedback_not_arrived')
  }
  return { status: 'arrived' }
})
