import de from '../../i18n/locales/de.json'
import { eventPath } from '../../shared/links'
import { beforeFinish, type Phase } from '../../shared/phase'
import { berlinDay, splitBerlinLocal, utcToBerlin } from '../../shared/time'
import { fillCopy } from './ics'

// Push messages (#1087, spec #1085 § Sending, GLOSSARY: Push message): who gets one for a moment and what it says, pure. The sender
// (server/utils/push-sender.ts) reads the facts in the write's transaction and sends after the response. A message names the Event and the time
// in Berlin (ADR 0003), and Compies adds no person's name to it (story 17; the Event's name is the Host's own text): it passes through the push service
// of the browser's maker.
//
// A new kind (#1088's reminder) is one entry in PUSH_TEXTS and its text under `push.*` in de.json; whether its causer is left out is the moment's
// `causedBy` (null: nobody is, the Host gets it like everyone else).

/** The moments a Push message is sent for. */
export type PushKind = 'date_set' | 'date_rescheduled' | 'date_reopened' | 'session_started' | 'reminder'

/** What happened: its kind, the Session, the Session's Date where it has one, and the User who caused it (left out), or null when nobody did. */
export interface PushMoment {
  kind: PushKind
  sessionId: string
  startsAt: Date | null
  causedBy: string | null
}

/** What the rules read of the Event. */
export interface PushEventFacts {
  name: string
  slug: string
  phase: Phase
  deletedAt: Date | null
}

/** A stored registration of a live Member's device (`push_registrations`). */
export interface PushRegistrationRow {
  userId: string
  endpoint: string
  p256dh: string
  auth: string
}

/** The payload the service worker shows (public/sw-push.js): `url` is the Event page's path, `tag` lets a newer message of a Session replace an older one. */
export interface PushMessage {
  title: string
  body: string
  url: string
  tag: string
}

/** Each kind's text: `{day}` and `{time}` are the Session's Date in Berlin. */
const PUSH_TEXTS: Record<PushKind, string> = {
  date_set: de.push.dateSet,
  date_rescheduled: de.push.dateRescheduled,
  date_reopened: de.push.dateReopened,
  session_started: de.push.sessionStarted,
  reminder: de.push.reminder,
}

/** How long before its Date a Session is reminded (story 13). */
export const REMINDER_LEAD_MS = 60 * 60 * 1000

/**
 * Whether a Date is in the reminder's window at `now`: later than now and at most an hour ahead. The reminder's route reminds such a Session once; a write
 * that sets or moves a Date into the window marks it as reminded at once, so its own message is the only one (story 19, decision 8 of 0.34).
 */
export function inReminderWindow(startsAt: Date, now: Date): boolean {
  return startsAt > now && startsAt.getTime() - now.getTime() <= REMINDER_LEAD_MS
}

/**
 * The instant the earliest reminder of these Dates is due, which a write that set them hands to the Worker's timer (ADR 0013, amendment of 2026-12-10): an
 * hour before the Date. A Date in the window has none, since the write marked it as reminded at once (`inReminderWindow`); null when no Date has one.
 */
export function reminderDueAt(dates: readonly (Date | null)[], now: Date): Date | null {
  const due = dates.filter((date): date is Date => date !== null && date.getTime() - now.getTime() > REMINDER_LEAD_MS).map(date => date.getTime() - REMINDER_LEAD_MS)
  return due.length > 0 ? new Date(Math.min(...due)) : null
}

/** The message of a moment: the Event's name as its title, the kind's text with the Date in Berlin as its body. */
export function pushMessageOf(moment: PushMoment, event: Pick<PushEventFacts, 'name' | 'slug'>): PushMessage {
  const when: Record<string, string> = moment.startsAt ? { day: berlinDay(moment.startsAt, false), time: splitBerlinLocal(utcToBerlin(moment.startsAt)).time } : {}
  return {
    title: event.name,
    body: fillCopy(PUSH_TEXTS[moment.kind], when),
    url: eventPath(event.slug),
    tag: `session-${moment.sessionId}`,
  }
}

/**
 * The registrations a moment's message goes to, out of those of the Event's live Members (a removed Member has no membership and is not among them):
 * every device but the causer's, and none at all for a Deleted Event or a finished one.
 */
export function pushRecipients(event: Pick<PushEventFacts, 'phase' | 'deletedAt'>, registrations: readonly PushRegistrationRow[], causedBy: string | null): PushRegistrationRow[] {
  if (event.deletedAt !== null || !beforeFinish(event.phase)) return []
  return registrations.filter(registration => registration.userId !== causedBy)
}
