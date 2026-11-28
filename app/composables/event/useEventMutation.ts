import { apiErrorKey, apiFailure, type ReasonScreen } from '~/utils/common/api-error'
import type { ApiErrorCode } from '~~/shared/errors'
import { SLOTS_MAX } from '~~/shared/event'

// The one way the client changes an Event (#74): the Host's Session actions, the Slot editor and the Invite link
// all post through `send`, and so do the Game board's moves and the Team word. A refusal shows as a toast in the shared error copy (app/utils/common/api-error.ts), and the
// Event is refetched afterwards, taken or not (ADR 0001). Only the Votes keep their own optimistic loop
// (useOptimisticVotes), with the same error copy.

export interface SendOptions<Answer> {
  body?: Record<string, unknown>
  /** True while the request runs, e.g. a dialog's loading state. */
  busy?: Ref<boolean>
  /** The screen the refusal shows on, for the words that differ there (ReasonScreen in app/utils/common/api-error.ts). */
  screen?: ReasonScreen
  /** Runs with the server's answer when it took the change, before the refetch, e.g. to close a dialog. */
  done?: (answer: Answer) => void
  /** The toast copy for a refusal that has no copy of its own; `error.saveFailed` by default. */
  fallback?: string
  /** Runs when the change failed, before the toast and the refetch, e.g. to put an avatar back (#160) or roll a draft back (#161). */
  refused?: (failure: unknown) => void
  /** Codes that mean „already done“ (#278: a second press on the last game finds the count incomplete): no toast, no `refused`, and `send` resolves to true. The Event is refetched all the same. */
  quiet?: ApiErrorCode[]
  /** The toast text for a failure that has copy of its own (the lost race names the winner, #160); undefined keeps the shared copy. */
  refusalText?: (failure: unknown) => string | undefined
}

/** `refresh` refetches the Event, or asks the page to (a sheet emits `changed`). */
export function useEventMutation(slug: MaybeRefOrGetter<string>, refresh: () => unknown) {
  const { t } = useI18n()
  const { toast } = useToast()

  /** Sends one change to `/api/e/<slug>/<path>` and resolves to whether the server took it. Never throws. `''` is the Event itself, `/api/e/<slug>` (#333). */
  async function send<Answer = unknown>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, options: SendOptions<Answer> = {}) {
    const { body, busy, screen, done, fallback = 'error.saveFailed', quiet, refused, refusalText } = options
    if (busy) busy.value = true
    let taken = false
    try {
      const answer = await $fetch<Answer>(path === '' ? `/api/e/${toValue(slug)}` : `/api/e/${toValue(slug)}/${path}`, { method, body })
      taken = true
      // Nitro wraps `$fetch<Answer>`'s result in a conditional type that TypeScript cannot resolve for a generic Answer.
      done?.(answer as Answer)
    }
    catch (failure) {
      if (quiet?.includes(apiFailure(failure).code as ApiErrorCode)) return true
      refused?.(failure)
      // `{max}` is the one placeholder in the shared error copy (slots_max).
      toast({ tone: 'error', text: refusalText?.(failure) ?? t(apiErrorKey(failure, fallback, screen), { max: SLOTS_MAX }) })
    }
    finally {
      if (busy) busy.value = false
      await refresh()
    }
    return taken
  }

  return { send }
}
