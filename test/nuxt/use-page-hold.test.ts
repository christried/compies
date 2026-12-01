import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'

// What holds the page (#461, `usePageHold`): a count of the parts that are up, so the page is held while any of them is, tested at 0, 1 and 2 holds
// and with a part removed while it holds (CODING_STANDARDS § Tests).

const up = [ref(false), ref(false)]
const present = [ref(true), ref(true)]

const Part = defineComponent({
  props: { index: { type: Number, required: true } },
  setup(props) {
    usePageHold().hold(() => up[props.index]!.value)
    return () => null
  },
})

const Page = defineComponent({
  setup() {
    const { held } = usePageHold()
    return () => [
      h('p', { 'data-held': String(held.value) }),
      ...present.map((shown, index) => (shown.value ? h(Part, { index, key: index }) : null)),
    ]
  },
})

const mounted: { unmount: () => void }[] = []
async function mountPage() {
  const page = await mountSuspended(Page)
  mounted.push(page)
  return page
}
const held = () => usePageHold().held.value

describe('usePageHold', () => {
  afterEach(async () => {
    for (const page of mounted.splice(0)) page.unmount()
    for (const flag of up) flag.value = false
    for (const flag of present) flag.value = true
    await nextTick()
  })

  it('does not hold the page while no part is up', async () => {
    const page = await mountPage()

    expect(held()).toBe(false)
    expect(page.get('p').attributes('data-held')).toBe('false')
  })

  it('holds the page while one part is up, and lets it go with it', async () => {
    await mountPage()

    up[0]!.value = true
    await nextTick()
    expect(held()).toBe(true)

    up[0]!.value = false
    await nextTick()
    expect(held()).toBe(false)
  })

  it('keeps the page held while a second part is still up after the first lets go', async () => {
    await mountPage()
    up[0]!.value = true
    up[1]!.value = true
    await nextTick()

    up[0]!.value = false
    await nextTick()
    expect(held()).toBe(true)

    up[1]!.value = false
    await nextTick()
    expect(held()).toBe(false)
  })

  it('lets the page go when a part is removed while it holds, and only that part', async () => {
    await mountPage()
    up[0]!.value = true
    up[1]!.value = true
    await nextTick()

    present[0]!.value = false
    await nextTick()
    expect(held()).toBe(true)

    present[1]!.value = false
    await nextTick()
    expect(held()).toBe(false)
  })
})
