import type { NoticeTone } from '~/utils/common/notice'

/** Profil's line after „Verbinden“ came back without a link: its de.json key (with `{provider}`) and the tone of its notice. */
export interface LinkNotice { key: string, tone: NoticeTone }

// Better Auth's callback sends the browser back to Profil with `?error=<code>` (#1080). Its own codes, not `ApiErrorCode`s, so they are worded here and not in
// `api-error.ts`. One line per code a User can do something about; any other code,
// and a start that failed, get the plain one. A cancel at the service is no failure, so it is not an alert.
const LINK_NOTICES: Record<string, LinkNotice> = {
  account_already_linked_to_different_user: { key: 'accounts.link.taken', tone: 'critical' },
  // Mostly: the service vouched for no email (a Twitch account without one, ADR 0008), which the library refuses before anything else. The same code comes
  // when the account could not be created, as for a second account at a service the User is connected with since (server/utils/auth.ts).
  unable_to_link_account: { key: 'accounts.link.refused', tone: 'critical' },
  // The state cookie of the start did not come back: another browser, or the cookie ran out.
  state_mismatch: { key: 'accounts.link.otherBrowser', tone: 'critical' },
  access_denied: { key: 'accounts.link.cancelled', tone: 'info' },
  // Refused at the start, by the app's own rule (server/utils/auth.ts): Profil offered „Verbinden“ at a service a link from another tab has connected since.
  provider_already_connected: { key: 'accounts.link.alreadyConnected', tone: 'info' },
}

const LINK_FAILED: LinkNotice = { key: 'accounts.link.failed', tone: 'critical' }

/** The line for Better Auth's `error` code after a link or its refusal of the start; `null` (a start that failed with no code) gets the plain one. */
export function linkNotice(code: string | null): LinkNotice {
  return (code !== null && Object.hasOwn(LINK_NOTICES, code) ? LINK_NOTICES[code] : undefined) ?? LINK_FAILED
}
