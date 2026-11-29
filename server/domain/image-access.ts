import { canSeeLibrary } from '../../shared/game'
import { canSeeGame, type GameFacts } from './pool-preview'

/**
 * The owner of an image: a signed-in viewer with the Host permission who made a game row with its key (#723, ADR 0018).
 * Copies share a key, so `ownerIds` is the `created_by` of every row that names it. The Platform admin owns nothing through their role.
 */
export function ownsImage(viewer: { id: string, canHost: boolean } | null, ownerIds: readonly string[]): boolean {
  return viewer !== null && canSeeLibrary(viewer) && ownerIds.includes(viewer.id)
}

/**
 * Who may see a game's image (#143, #148, #723, #1044). The owner (ownsImage) always. Anyone else (signed in) only as a Member of a
 * live Event whose pool holds a game with the key or whose Round has set one, and only where canSeeGame lets them see it (#183, #228),
 * or on a Game share's page (#1044): a viewer with the Host permission whose request carries the token of a running share, one of whose games that are not
 * Archived names the key, while the share's owner has the Host permission.
 * Another Host and the Platform admin get nothing extra; signed out never.
 * `gameEvents` are the live Events that fit, as the facts canSeeGame asks for; it is empty for a viewer who is signed out
 * and for an owner, who needs no Event. `shareOwners` are the owners of the share the request names whose games that are not Archived name the key,
 * one per such game, each with whether they have the Host permission now; empty without a token, or for a token that is no running share's.
 */
export function canSeeImage({ viewer, ownerIds, gameEvents, shareOwners = [] }: {
  viewer: { id: string, canHost: boolean } | null
  ownerIds: readonly string[]
  gameEvents: GameFacts[]
  shareOwners?: { canHost: boolean }[]
}): boolean {
  if (ownsImage(viewer, ownerIds)) return true
  if (viewer === null) return false
  if (canSeeLibrary(viewer) && shareOwners.some(owner => owner.canHost)) return true
  return gameEvents.some(canSeeGame)
}
