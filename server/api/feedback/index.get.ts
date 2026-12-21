import { defineEventHandler } from 'h3'
import { feedbackService } from '../../utils/feedback'
import type { FeedbackStatus } from '../../../shared/feedback'

// Whether the Feedback dialog can send (#1144, spec #1143 § COMPIES' Feedback route): only while COMPIES has its key for christried-feedback.
// The dialog asks before it shows its send button; the key itself never leaves the server.
export default defineEventHandler((): FeedbackStatus => ({ canSend: feedbackService() !== null }))
