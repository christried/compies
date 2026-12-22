import type { MaybeRefOrGetter, Ref } from 'vue'
import { eventRequestPath } from '~~/shared/links'
import type { ShareFormat, ShareLook } from '~~/shared/share-image'

// The real PNG of the Share image for the sheet (#313): one request per format and version (#686) while the sheet is open, kept for as long
// as it stays open, so toggling back asks nothing. A newer choice aborts the older request, and an answer that arrives late is dropped. Every
// object URL is revoked when the sheet closes, and the sheet asks nothing while it is closed. The blob is kept next to its URL because
// „Teilen“ must hand the file to `navigator.share` inside the click (iOS Safari refuses after an awaited fetch).

export type ShareImageStatus = 'loading' | 'ready' | 'error'

interface Entry {
  status: ShareImageStatus
  url: string | null
  blob: Blob | null
}

/** One picture: a format in a version. */
interface Choice { format: ShareFormat, look: ShareLook }
type Key = `${ShareFormat}:${ShareLook}`
const keyOf = ({ format, look }: Choice): Key => `${format}:${look}`

export function useShareImage(slug: MaybeRefOrGetter<string>, format: Ref<ShareFormat>, look: Ref<ShareLook>, active: Ref<boolean>) {
  const entries = ref<Partial<Record<Key, Entry>>>({})
  let loading: { key: Key, controller: AbortController } | null = null

  function drop(key: Key) {
    const url = entries.value[key]?.url
    if (url) URL.revokeObjectURL(url)
    entries.value[key] = undefined
  }

  function abort() {
    if (!loading) return
    loading.controller.abort()
    drop(loading.key)
    loading = null
  }

  async function load(choice: Choice) {
    abort()
    const key = keyOf(choice)
    const controller = new AbortController()
    const mine = { key, controller }
    loading = mine
    entries.value[key] = { status: 'loading', url: null, blob: null }
    try {
      const blob = await $fetch<Blob>(eventRequestPath(toValue(slug), 'share-image'), { query: { ...choice }, responseType: 'blob', retry: 0, signal: controller.signal })
      if (loading !== mine) return
      entries.value[key] = { status: 'ready', url: URL.createObjectURL(blob), blob }
    }
    catch {
      if (loading !== mine) return
      entries.value[key] = { status: 'error', url: null, blob: null }
    }
    loading = null
  }

  function dropAll() {
    abort()
    for (const key of Object.keys(entries.value) as Key[]) drop(key)
  }

  watch([active, format, look], ([isActive, which, version]) => {
    if (!isActive) return dropAll()
    const key = keyOf({ format: which, look: version })
    // Another picture was loading: its answer is not wanted any more.
    if (loading && loading.key !== key) abort()
    const entry = entries.value[key]
    if (!entry || (entry.status === 'error')) void load({ format: which, look: version })
  }, { immediate: true })

  onBeforeUnmount(dropAll)

  const current = computed(() => entries.value[keyOf({ format: format.value, look: look.value })])

  return {
    status: computed<ShareImageStatus>(() => current.value?.status ?? 'loading'),
    url: computed(() => current.value?.url ?? null),
    blob: computed(() => current.value?.blob ?? null),
    retry: () => load({ format: format.value, look: look.value }),
  }
}
