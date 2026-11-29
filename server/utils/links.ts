import { getRequestURL, type H3Event } from 'h3'
import { gameSharePath } from '../../shared/game-share'
import { invitePath, eventPath } from '../../shared/links'

// Absolute addresses for answers and calendar files (ADR 0006), on the origin of the request: an Event's, its Invite link's and a Game share's (#715).

export function eventUrl(event: H3Event, slug: string): string {
  return `${getRequestURL(event).origin}${eventPath(slug)}`
}

export function inviteUrl(event: H3Event, slug: string, token: string): string {
  return `${getRequestURL(event).origin}${invitePath(slug, token)}`
}

export function gameShareUrl(event: H3Event, token: string): string {
  return `${getRequestURL(event).origin}${gameSharePath(token)}`
}
