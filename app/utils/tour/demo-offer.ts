import { DEMO_TOUR_VERSION, TOUR_VERSION, type TourSeen } from '~~/shared/tour'

// Whether the viewer is offered the Tour's demo (#1098, spec #1095 § The offer, decision 7): a pure rule of the User's stored numbers and the visit. Where
// the offer's card sits (a Session with a Date, none running, not finished; Members only) is the Stage module's piece `offer`.

/**
 * The demo is offered to a signed-in User who has not seen it (finished, left or dismissed its offer) and has seen or skipped the first chapter, the
 * Members' Tour, but never in the visit that showed the first chapter: one chapter per visit.
 */
export function demoOffered({ seen, firstChapterThisVisit }: { seen: TourSeen | null, firstChapterThisVisit: boolean }): boolean {
  return seen !== null && seen.demo < DEMO_TOUR_VERSION && seen.member >= TOUR_VERSION && !firstChapterThisVisit
}

/**
 * How the demo ended (#1097): its chapter's last step was done („Fertig“), the User left it at a step („Demo beenden“, Esc, the browser's Back), or the
 * real Event stopped being calm (a Session of it starts, story 16). `DemoEventPage` says which (`ended`) and stores the demo as seen by `demoEndSeen`.
 */
export type DemoEnd = 'finished' | 'left' | 'interrupted'

/**
 * Whether the way the demo ended stores it as seen (decision 3): watching it to its end and leaving it are the User's choice and do; a real Session
 * that starts on the Event (`interrupted`, story 16) is not, so the offer stays for a calmer moment.
 */
export function demoEndSeen(how: DemoEnd): boolean {
  return how !== 'interrupted'
}
