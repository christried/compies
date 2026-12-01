import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'

// The calm wait the Tour and the notice „Du darfst jetzt hosten“ share (#461, #462, review 0.35): `calmFor` is 0 until the condition has held for
// the whole wait without a break, and any break starts the wait again.

const WAIT = 1000
const calm = ref(false)
let calmFor: Readonly<Ref<number>> | undefined

const Part = defineComponent({
  setup() {
    calmFor = useCalmFor(() => calm.value, WAIT)
    return () => h('p')
  },
})

const mounted: { unmount: () => void }[] = []

describe('useCalmFor', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    calm.value = false
    mounted.push(await mountSuspended(Part))
  })

  afterEach(() => {
    for (const page of mounted.splice(0)) page.unmount()
    vi.useRealTimers()
  })

  it('stays at 0 while the page is not calm', async () => {
    await vi.advanceTimersByTimeAsync(WAIT * 2)

    expect(calmFor!.value).toBe(0)
  })

  it('reaches the wait once the page has been calm for all of it', async () => {
    calm.value = true
    await nextTick()

    await vi.advanceTimersByTimeAsync(WAIT - 1)
    expect(calmFor!.value).toBe(0)

    await vi.advanceTimersByTimeAsync(1)
    expect(calmFor!.value).toBe(WAIT)
  })

  it('starts the wait again on a break, and drops back to 0 when the calm ends', async () => {
    calm.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(WAIT - 100)
    calm.value = false
    await nextTick()
    calm.value = true
    await nextTick()

    await vi.advanceTimersByTimeAsync(WAIT - 100)
    expect(calmFor!.value).toBe(0)
    await vi.advanceTimersByTimeAsync(100)
    expect(calmFor!.value).toBe(WAIT)

    calm.value = false
    await nextTick()
    expect(calmFor!.value).toBe(0)
  })
})
