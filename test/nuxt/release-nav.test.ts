import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ReleaseNav from '~/components/hub/ReleaseNav.vue'
import { tooltipOf } from './tooltip'

// Four Releases, so the list has a first, a middle and a last entry to scroll to (#705).
const { fixture } = vi.hoisted(() => ({
  fixture: ['1.3.0', '1.2.0', '1.1.0', '1.0.0']
    .map((v, i) => `## [${v}] - 2026-10-0${4 - i} – Release ${v}\n\n### Neu\n\n- Etwas.\n`)
    .join('\n'),
}))

vi.mock('~/utils/hub/changelog', async (importOriginal) => {
  const { parseChangelog } = await import('~~/shared/changelog')
  return { ...await importOriginal<object>(), RELEASES: parseChangelog(`# Changelog\n\n${fixture}`).releases }
})

type Box = { top: number, bottom: number, left: number, right: number }

/** happy-dom lays nothing out: gives the element the box it would have on screen. */
function place(element: Element, box: Box) {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ ...box, x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top, toJSON: () => box })
}

/** The part of a navigation that scrolls, with its scrolling recorded. */
function scroller(nav: Element) {
  const list = nav.querySelector<HTMLElement>('[data-release-scroller]')!
  const scrollBy = vi.fn()
  list.scrollBy = scrollBy as HTMLElement['scrollBy']
  return { list, scrollBy }
}

afterEach(() => vi.restoreAllMocks())

describe('ReleaseNav as the rail', () => {
  it('is no taller than the window below the header and scrolls its entries inside its card', async () => {
    const rail = await mountSuspended(ReleaseNav, { props: { variant: 'rail', current: '1.3.0' } })
    const nav = rail.get('nav')

    expect(nav.classes()).toContain('max-h-[calc(100dvh-112px)]')
    const list = nav.get('[data-release-scroller]')
    expect(list.classes()).toEqual(expect.arrayContaining(['overflow-y-auto', 'min-h-0']))
    expect(list.findAll('a')).toHaveLength(4)
  })

  it('keeps the label „Versionen“ outside the part that scrolls', async () => {
    const rail = await mountSuspended(ReleaseNav, { props: { variant: 'rail', current: '1.3.0' } })
    const nav = rail.get('nav')

    const label = nav.findAll('span').find(span => span.text() === 'Versionen')!
    expect(label.element.parentElement).toBe(nav.element)
    expect(nav.get('[data-release-scroller]').text()).not.toContain('Versionen')
  })

  it('scrolls the version being read into view inside the list, and never the page', async () => {
    const rail = await mountSuspended(ReleaseNav, { props: { variant: 'rail', current: '1.3.0' } })
    const nav = rail.get('nav')
    const { list, scrollBy } = scroller(nav.element)
    const pageScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const pageScrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    // The list shows 100 to 300 on screen; 1.0.0 sits below it, 1.2.0 inside it, 1.3.0 above it.
    place(list, { top: 100, bottom: 300, left: 0, right: 220 })
    place(nav.get('a[href="#1.0.0"]').element, { top: 340, bottom: 398, left: 0, right: 220 })
    place(nav.get('a[href="#1.2.0"]').element, { top: 160, bottom: 218, left: 0, right: 220 })
    place(nav.get('a[href="#1.3.0"]').element, { top: 40, bottom: 98, left: 0, right: 220 })

    await rail.setProps({ current: '1.0.0' })
    // Below: the list scrolls down until the entry's bottom is 8 px inside it.
    expect(scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ top: 106 }))

    await rail.setProps({ current: '1.2.0' })
    // Already in view: nothing moves.
    expect(scrollBy).toHaveBeenCalledTimes(1)

    await rail.setProps({ current: '1.3.0' })
    // Above: the list scrolls up until the entry's top is 8 px inside it.
    expect(scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ top: -68 }))

    expect(pageScroll).not.toHaveBeenCalled()
    expect(pageScrollBy).not.toHaveBeenCalled()
  })

  it('shows a Release name cut with „…“ in full in the tooltip, and a whole one in none (#1039)', async () => {
    const rail = await mountSuspended(ReleaseNav, { props: { variant: 'rail', current: '1.3.0' } })
    const name = rail.get('[data-release-name]')

    expect(name.text()).toBe('Release 1.3.0')
    expect(name.classes()).toContain('truncate')
    expect(await tooltipOf(name, { cut: true })).toBe('Release 1.3.0')
    expect(await tooltipOf(name)).toBeNull()
  })
})

describe('ReleaseNav as the pill row', () => {
  it('scrolls sideways where the pills do not fit', async () => {
    const strip = await mountSuspended(ReleaseNav, { props: { variant: 'strip' } })
    const row = strip.get('nav [data-release-scroller]')

    expect(row.classes()).toContain('overflow-x-auto')
    expect(row.findAll('a').map(a => a.text())).toEqual(['1.3.0', '1.2.0', '1.1.0', '1.0.0'])
    for (const pill of row.findAll('a')) expect(pill.classes()).toContain('flex-none')
  })

  it('scrolls a chosen pill into view in its row and jumps to its Release', async () => {
    const strip = await mountSuspended(ReleaseNav, { props: { variant: 'strip' } })
    const nav = strip.get('nav')
    const { list, scrollBy } = scroller(nav.element)
    // The row shows 0 to 390; 1.0.0 is cut at the right edge, 1.3.0 sits in it.
    place(list, { top: 0, bottom: 54, left: 0, right: 390 })
    place(nav.get('a[href="#1.0.0"]').element, { top: 2, bottom: 46, left: 360, right: 432 })
    place(nav.get('a[href="#1.3.0"]').element, { top: 2, bottom: 46, left: 16, right: 98 })

    await nav.get('a[href="#1.3.0"]').trigger('click')
    expect(scrollBy).not.toHaveBeenCalled()

    await nav.get('a[href="#1.0.0"]').trigger('click')
    // The pill's right edge ends 16 px inside the row, where the row's own padding ends.
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: 58 }))
    expect(strip.emitted('jump')).toEqual([['1.3.0'], ['1.0.0']])
  })
})
