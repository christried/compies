import { apiErrorKey } from '~/utils/common/api-error'
import type { GameShareSummary } from '~~/shared/game-share'

/** The fetch key of the Host's running Game shares; making and ending one refreshes it. */
const SHARES_KEY = 'game-shares'

/**
 * The Host's running Game shares (#715, `/api/game-shares`): the list on the library page, and making and ending one. `shares` is null before the first answer.
 * Making answers the new share (with its link) or throws the refusal for the caller to word; ending reloads the list and says so in a toast, or shows the error toast.
 */
export function useGameShares() {
  const { t } = useI18n()
  const { toast } = useToast()
  const { data, error, refresh } = useFetch<GameShareSummary[]>('/api/game-shares', { key: SHARES_KEY })

  async function make(gameIds: string[]): Promise<GameShareSummary> {
    const share = await $fetch<GameShareSummary>('/api/game-shares', { method: 'POST', body: { gameIds } })
    await refreshNuxtData(SHARES_KEY)
    return share
  }

  async function end(token: string): Promise<boolean> {
    try {
      await $fetch(`/api/game-shares/${token}`, { method: 'DELETE' })
    }
    catch (failure) {
      toast({ tone: 'error', text: t(apiErrorKey(failure)) })
      return false
    }
    await refreshNuxtData(SHARES_KEY)
    toast({ tone: 'success', text: t('gameShare.ended') })
    return true
  }

  return { shares: computed(() => data.value ?? null), error, refresh, make, end }
}
