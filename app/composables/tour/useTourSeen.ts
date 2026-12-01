import { TOUR_VERSIONS, type TourKind, type TourSeen } from '~~/shared/tour'
import type { AuthUser, SavedTourSeen } from '~~/shared/auth'

// The one home of the User's stored Tour versions (`user.tourSeen` for the Members' Tour, #785; `user.hostTourSeen` for the Host tour, #462;
// `user.demoSeen` for the demo chapter's offer, #1098; GLOSSARY: Tour, Host tour): who reads them and who writes them, with the routes. `useTour` finishes or skips with `markSeen(kind)`, the Profil's „Rundgang“ row
// sets one back with `reset(kind)`. Like useNewsSeen, the number is shown at once and the server's number comes back with the next `GET /api/me`.

/** The field of AuthUser that holds a Tour's number. */
const FIELD = { member: 'tourSeen', host: 'hostTourSeen', demo: 'demoSeen' } as const satisfies Record<TourKind, keyof AuthUser>

export function useTourSeen() {
  const user = useAuthUser()

  /** Both stored versions; null when nobody is signed in. */
  const stored = computed<TourSeen | null>(() => (user.value ? { member: user.value.tourSeen, host: user.value.hostTourSeen, demo: user.value.demoSeen } : null))

  /** The current version of that Tour is seen at once and never lowered, like the server; the save runs in the background and is never awaited. */
  function markSeen(kind: TourKind = 'member') {
    const current = user.value
    if (!current) return
    const field = FIELD[kind]
    user.value = { ...current, [field]: Math.max(current[field], TOUR_VERSIONS[kind]) }
    void save(kind)
  }

  async function save(kind: TourKind) {
    try {
      await $fetch('/api/me/tour-seen', { method: 'POST', body: { version: TOUR_VERSIONS[kind], tour: kind } })
    }
    catch {
      // The client stays „seen“ until the next page load, whose `GET /api/me` brings the server's number back: the Tour shows again at the next visit.
    }
  }

  /**
   * Sets that Tour's number back to what the server says (0), so it shows again on the next Event page that calls for it; the other Tour stays as
   * it is. A failed reset throws and changes nothing: the caller says so.
   */
  async function reset(kind: TourKind = 'member') {
    const saved = await $fetch<SavedTourSeen>('/api/me/tour-reset', { method: 'POST', body: { tour: kind } })
    if (user.value) user.value = { ...user.value, [FIELD[kind]]: saved[FIELD[kind]] }
  }

  return { stored, markSeen, reset }
}
