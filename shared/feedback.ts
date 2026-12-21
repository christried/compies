import { isRecord } from './record'
import { characterCount } from './text'

// The rules of a Feedback (GLOSSARY: Feedback; #1144, spec #1143 § The rules). Pure: the Feedback dialog checks its form with them before it sends,
// and the route checks the request again before it forwards it to christried-feedback. They follow that service's contract `POST /v1/feedback`
// (christried-feedback docs/integrating.md), so that what the dialog lets through the service takes.

/** The three kinds of Feedback, as the service names them: a Feedback message, a Bug report and an Idea. */
export const FEEDBACK_KINDS = ['message', 'bug-report', 'idea'] as const
export type FeedbackKind = typeof FEEDBACK_KINDS[number]

/** The most characters a text may have once trimmed, counted as a person sees them (`characterCount`). */
export const FEEDBACK_TEXT_MAX = 5000
/** The most characters of `page`. */
const FEEDBACK_PAGE_MAX = 200
/** The most characters of `appVersion` the service takes. */
const FEEDBACK_VERSION_MAX = 50
/** The most bytes the service takes as a body: the JSON in UTF-8. */
const FEEDBACK_BODY_MAX_BYTES = 16384

/**
 * The honeypot (#1145, spec #1143 § The dialog and the footer): a field of the dialog that people and assistive technology never see or reach. A
 * bot that fills it hears that its Feedback arrived; the route forwards nothing and counts nothing. Its name means nothing on purpose: a browser or
 * a password manager would fill in a field named like `website` or `email` for a person, and their Feedback would be dropped as a bot's.
 */
export const FEEDBACK_HONEYPOT = 'fbk_q7'

/** The fields a request may carry; any other is refused by its name, so a typo shows up in the tests. */
const FEEDBACK_FIELDS: readonly string[] = ['kind', 'text', 'replyAddress', 'page', FEEDBACK_HONEYPOT]

/** What the dialog sends to `POST /api/feedback`, once checked. An absent optional field is left out, never sent empty. */
export interface FeedbackRequest {
  kind: FeedbackKind
  /** As the sender wrote it, untrimmed. */
  text: string
  /** Only on a Feedback message, trimmed. */
  replyAddress?: string
  /** The pattern of the route the dialog opened over (`/e/:slug`), never the real path. */
  page?: string
}

/** What `GET /api/feedback` answers: whether COMPIES has a key for the service, so the dialog can send. Never the key. */
export interface FeedbackStatus {
  canSend: boolean
}

/** What `POST /api/feedback` answers when the service took the Feedback. Any other answer means it did not arrive. */
export interface FeedbackSent {
  status: 'arrived'
}

/** What is wrong with a refused field: a text that is empty or too long, or any other broken field. */
export type FeedbackProblem = 'empty' | 'long' | 'invalid'

/** The fields the dialog shows a refusal at: the text and the Reply address. A refusal of any other field is a bug of the dialog. */
const FEEDBACK_FORM_FIELDS = ['text', 'replyAddress'] as const
export type FeedbackFormField = typeof FEEDBACK_FORM_FIELDS[number]

/** Whether a refused field's name, the rules' or the route's `data.field`, is one the dialog shows the refusal at. */
export function isFeedbackFormField(field: unknown): field is FeedbackFormField {
  return FEEDBACK_FORM_FIELDS.some(known => known === field)
}

/**
 * A request that passes the rules, or the field it breaks: `field` is the name the form shows the refusal at. `trapped`: the honeypot is filled, so
 * the request is a bot's; `feedback` never carries the honeypot.
 */
export type FeedbackCheck = { ok: true, feedback: FeedbackRequest, trapped: boolean } | { ok: false, field: string, problem: FeedbackProblem }

const refuse = (field: string, problem: FeedbackProblem = 'invalid'): FeedbackCheck => ({ ok: false, field, problem })

/** Checks what the dialog sends, or what the route was sent. */
export function checkFeedback(input: unknown): FeedbackCheck {
  if (!isRecord(input)) return refuse('body')
  const unknown = Object.keys(input).find(field => !FEEDBACK_FIELDS.includes(field))
  if (unknown !== undefined) return refuse(unknown)
  const kind = FEEDBACK_KINDS.find(known => known === input.kind)
  if (!kind) return refuse('kind')
  const text = typeof input.text === 'string' ? input.text : ''
  const length = characterCount(text.trim())
  if (length === 0) return refuse('text', 'empty')
  if (length > FEEDBACK_TEXT_MAX) return refuse('text', 'long')
  const feedback: FeedbackRequest = { kind, text }
  const honeypot = input[FEEDBACK_HONEYPOT]
  if (honeypot !== undefined && typeof honeypot !== 'string') return refuse(FEEDBACK_HONEYPOT)

  if (input.replyAddress !== undefined) {
    if (typeof input.replyAddress !== 'string') return refuse('replyAddress')
    const replyAddress = input.replyAddress.trim()
    if (replyAddress && (kind !== 'message' || !ADDRESS.test(replyAddress))) return refuse('replyAddress')
    if (replyAddress) feedback.replyAddress = replyAddress
  }
  if (input.page !== undefined) {
    if (typeof input.page !== 'string' || (input.page && !isPage(input.page))) return refuse('page')
    if (input.page) feedback.page = input.page
  }
  if (bodyBytes(feedback) > FEEDBACK_BODY_MAX_BYTES) return refuse('text', 'long')
  return { ok: true, feedback, trapped: !!honeypot }
}

const encoder = new TextEncoder()
const jsonBytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length

/** The longest `page` and `appVersion` in bytes: a page of 200 ASCII characters (every route pattern is ASCII) and a version of 50. */
const LONGEST_PAGE = `/${'x'.repeat(FEEDBACK_PAGE_MAX - 1)}`
const LONGEST_VERSION = 'x'.repeat(FEEDBACK_VERSION_MAX)

/**
 * The bytes of the body the route sends for this request (16384 at most, the service's limit), with `page` and `appVersion` at their longest: the
 * dialog's count and the route's never hang on either, so a text that passes the form never comes back too long. A page longer in bytes than the
 * longest ASCII one (only a request the dialog did not make) counts as itself.
 */
function bodyBytes(feedback: FeedbackRequest): number {
  const page = feedback.page && jsonBytes(feedback.page) > jsonBytes(LONGEST_PAGE) ? feedback.page : LONGEST_PAGE
  return jsonBytes({ ...feedback, page, appVersion: LONGEST_VERSION })
}

/** A path as the service takes it: a slash first, no query or fragment, no control character, at most 200 (counted in code units, never fewer than the service counts). */
function isPage(value: string): boolean {
  return value.startsWith('/') && !/[?#]/.test(value) && !CONTROL.test(value) && value.length <= FEEDBACK_PAGE_MAX
}

const CONTROL = /\p{Cc}/u

// The service's address check (zod's email), so the dialog refuses exactly what the service would (as wsnet's shared/feedback.ts).
const ADDRESS = /^(?:[\w'+-]+\.)*[\w'+-]*[\w+-]@(?:[A-Z0-9][A-Z0-9-]*\.)+[A-Z]{2,}$/i
