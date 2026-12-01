import type { NoticeTone } from '~/utils/common/notice'

/** Profil's line after „Verbinden“ came back without a link: its de.json key (with `{provider}`) and the tone of its notice. */
export interface LinkNotice { key: string, tone: NoticeTone }

// Better Auth's callback sends the browser back to Profil with `?error=<code>` (#1080). One line per code a User can do something about; any other code,
// and a start that failed, get the plain one. A cancel at the service is no failure, so it is not an alert.
const LINK_NOTICES: Record<string, LinkNotice> = {
  account_already_linked_to_different_user: { key: 'accounts.link.taken', tone: 'critical' },
  // Under today's settings the library links only the same email (ADR 0009); #1081 turns `allowDifferentEmails` on and this entry goes.
  email_does_not_match: { key: 'accounts.link.emailDiffers', tone: 'critical' },
  // The service vouched for no email (a Twitch account without one, ADR 0008): the library refuses it before anything else.
  unable_to_link_account: { key: 'accounts.link.noEmail', tone: 'critical' },
  // The state cookie of the start did not come back: another browser, or the cookie ran out.
  state_mismatch: { key: 'accounts.link.otherBrowser', tone: 'critical' },
  access_denied: { key: 'accounts.link.cancelled', tone: 'info' },
}

const LINK_FAILED: LinkNotice = { key: 'accounts.link.failed', tone: 'critical' }

/** The line for Better Auth's `error` code after a link; `null` (a start that failed before leaving Profil) gets the plain one. */
export function linkNotice(code: string | null): LinkNotice {
  return (code !== null && Object.hasOwn(LINK_NOTICES, code) ? LINK_NOTICES[code] : undefined) ?? LINK_FAILED
}
