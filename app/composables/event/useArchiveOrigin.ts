/**
 * The Archive's address when the viewer came to this page from there, else null (#1106, 22-breadcrumbs § Trails): an Event is reached from anywhere, so
 * its trail „Archiv › {Event}“ is true only for who took that way. Asked of vue-router's entry in the browser's history, as `BackLink` does: it names
 * the in-app address before this one, with the Archive's chips and search, stays through a reload and a way back, and is gone in a copied link, a new
 * tab and on any other way here. The server cannot know it, so after a reload the answer comes once the page is mounted.
 */
export function useArchiveOrigin(): Readonly<Ref<string | null>> {
  const origin = ref<string | null>(null)
  const read = () => {
    const back: unknown = window.history.state?.back
    origin.value = typeof back === 'string' && /^\/archiv(?:\?|$)/.test(back) ? back : null
  }
  if (import.meta.client && !useNuxtApp().isHydrating) read()
  else onMounted(read)
  return readonly(origin)
}
