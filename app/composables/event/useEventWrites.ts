import { inject, provide, toValue, type InjectionKey, type MaybeRefOrGetter } from 'vue'

// The one way the Event page's writes leave it (#624, spec #1095 story 13): every change a page makes to its Event, `useEventMutation`'s `send` and the
// Votes' own loop (`useOptimisticVotes`) alike, goes through `useEventWrite`. On a real page it is the request to `/api/e/<slug>/<path>`; on the Tour's
// demo Event a sink provided above the page takes it instead (`provideEventWrites`), and nothing is sent. A refusal throws as the server's answer does
// (`apiFailure` reads it), so the toast, the roll-back and the refetch are the page's own either way.

/** One change of the Event: the method and the path under `/api/e/<slug>/` (`''` is the Event itself), with its body. */
export interface EventWrite {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: string
  body?: Record<string, unknown>
}

/** Takes a write in place of the server: resolves to the answer, or throws a refusal shaped as the server's (`eventWriteRefusal`). */
export type EventWriteSink = (write: EventWrite) => Promise<unknown>

const eventWritesKey: InjectionKey<EventWriteSink> = Symbol('eventWrites')

/** Takes every write of the page below this component (the demo Event, #624); provided above the Event page, so the page's own composables see it too. */
export function provideEventWrites(sink: EventWriteSink) {
  provide(eventWritesKey, sink)
}

/** A refusal as `$fetch` throws the server's: `apiFailure` reads its code, so the shared error copy shows. */
export function eventWriteRefusal(code: string, statusCode = 409) {
  return Object.assign(new Error(code), { statusCode, data: { statusMessage: code } })
}

/** The function that sends one write of the page: to the provided sink, else to the server. Called in `setup`, where the sink can be injected. */
export function useEventWrite(slug: MaybeRefOrGetter<string>) {
  const sink = inject(eventWritesKey, null)
  return <Answer>(write: EventWrite): Promise<Answer> => {
    if (sink) return sink(write) as Promise<Answer>
    const url = write.path === '' ? `/api/e/${toValue(slug)}` : `/api/e/${toValue(slug)}/${write.path}`
    return $fetch<Answer>(url, { method: write.method, body: write.body }) as Promise<Answer>
  }
}
