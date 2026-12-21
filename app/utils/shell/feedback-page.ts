import type { RouteLocationNormalizedLoaded } from 'vue-router'

/**
 * The page a Feedback is sent from (#1144, spec #1143 § `page`): the pattern of the route the dialog opens over, with its parameters as `:name`
 * (`/e/:slug`, `/bibliothek/:id`), never the path in the address bar, so an Invite link's token or an Event's slug never leaves Compies. A page
 * without parameters is its path (`/profil`). Nuxt's own form of a parameter (`:slug()`, the catch-all's `:path(.*)*`) loses its brackets and
 * modifiers; no matched route sends no page.
 */
export function feedbackPage(route: Pick<RouteLocationNormalizedLoaded, 'matched'>): string {
  const pattern = route.matched.at(-1)?.path ?? ''
  return pattern.replace(/(:\w+)(?:\([^)]*\))?[*?+]?/g, '$1')
}
