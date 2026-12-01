import type { AuthUser } from '~~/shared/auth'
import { HOST_TOUR_VERSION, TOUR_VERSION } from '~~/shared/tour'

export const kitty: AuthUser = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'kitty_tv',
  image: null,
  hasOwnImage: false,
  displayName: 'Kitty',
  canHost: false,
  isAdmin: false,
  newsSeen: null,
  appearance: 'light',
  // Has seen both Tours, so no component test of kitty opens one; a Tour test seeds 0 itself (#646, the Host tour #462).
  tourSeen: TOUR_VERSION,
  hostTourSeen: HOST_TOUR_VERSION,
  hostNoticeWaiting: false,
}

/** Seeds what the auth middleware would load from `GET /api/me`; null signs out. */
export function signInAs(user: AuthUser | null) {
  useAuthUser().value = user
  useState('auth-user-loaded').value = true
}
