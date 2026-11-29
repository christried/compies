import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PageBreadcrumb from '~/components/common/PageBreadcrumb.vue'

// The breadcrumb (#815, 22-breadcrumbs § PageBreadcrumb): the page gives the trail, its parents' labels and addresses and its own label. From md up
// it is the trail in a navigation „Du bist hier“; below md one link back to the parent in a navigation „Zurück“. Only the name crumb may be cut,
// and a cut name shows in full in the app's tooltip (AppTooltip `cut`, #873), never in a native `title`.

interface Crumb { label: string, to?: string, name?: boolean }

const EDIT: Crumb[] = [
  { label: 'Bibliothek', to: '/bibliothek' },
  { label: 'Mario Kart', to: '/bibliothek/g1', name: true },
  { label: 'Bearbeiten' },
]

const mount = (crumbs: Crumb[]) => mountSuspended(PageBreadcrumb, { props: { crumbs }, attachTo: document.body })
const trail = () => document.querySelector<HTMLElement>('nav[aria-label="Du bist hier"]')!
const back = () => document.querySelector<HTMLElement>('nav[aria-label="Zurück"]')!

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('the trail (from md)', () => {
  it('is a named navigation with an ordered list, shown from md only', async () => {
    await mount(EDIT)

    expect(trail()).not.toBeNull()
    expect([...trail().classList]).toEqual(expect.arrayContaining(['hidden', 'md:flex']))
    expect(trail().querySelectorAll('ol > li')).toHaveLength(3)
  })

  it('links every crumb but the last to its address', async () => {
    await mount(EDIT)

    const links = [...trail().querySelectorAll('a')]
    expect(links.map(link => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['Bibliothek', '/bibliothek'],
      ['Mario Kart', '/bibliothek/g1'],
    ])
  })

  it('marks the last crumb as the current page: no link, not focusable', async () => {
    await mount(EDIT)

    const current = trail().querySelectorAll('[aria-current="page"]')
    expect(current).toHaveLength(1)
    expect(current[0]!.textContent?.trim()).toBe('Bearbeiten')
    expect(current[0]!.tagName).toBe('SPAN')
    expect(current[0]!.closest('a')).toBeNull()
    expect(current[0]!.hasAttribute('tabindex')).toBe(false)
  })

  it('puts a hidden chevron before every crumb but the first, and no „›“ in the text', async () => {
    await mount(EDIT)

    const items = [...trail().querySelectorAll('ol > li')]
    expect(items.map(item => item.querySelector(':scope > [aria-hidden="true"] svg') !== null)).toEqual([false, true, true])
    expect(trail().textContent).not.toContain('›')
  })

  it('has no Home crumb', async () => {
    await mount(EDIT)

    expect(trail().querySelector('a[href="/"]')).toBeNull()
  })

  it('lets only the name crumb give way, capped at 320 px', async () => {
    await mount(EDIT)

    const [library, name, edit] = [...trail().querySelectorAll<HTMLElement>('ol > li')]
    expect(name!.className).toContain('min-w-0')
    expect(name!.querySelector('a')!.className).toContain('max-w-[320px]')
    expect(library!.querySelector('a')!.className).not.toContain('max-w-[320px]')
    expect(library!.className).toContain('flex-none')
    expect(edit!.className).toContain('flex-none')
    expect(name!.querySelector('.truncate')?.textContent?.trim()).toBe('Mario Kart')
  })

  it('carries no native title anywhere', async () => {
    await mount(EDIT)

    expect(document.querySelector('[title]')).toBeNull()
  })
})

describe('the back link (below md)', () => {
  it('is a navigation „Zurück“ with one link to the parent, shown below md only, and no list', async () => {
    await mount(EDIT)

    expect([...back().classList]).toEqual(expect.arrayContaining(['md:hidden']))
    expect(back().querySelector('ol')).toBeNull()
    const links = back().querySelectorAll('a')
    expect(links).toHaveLength(1)
    expect(links[0]!.getAttribute('href')).toBe('/bibliothek/g1')
    expect(links[0]!.textContent?.trim()).toBe('Mario Kart')
    expect(links[0]!.querySelector('[aria-hidden="true"] svg')).not.toBeNull()
  })

  it('does not repeat the current page', async () => {
    await mount(EDIT)

    expect(back().textContent).not.toContain('Bearbeiten')
  })

  it('goes to the last linked crumb when the trail has no current page yet', async () => {
    await mount([{ label: 'Bibliothek', to: '/bibliothek' }])

    expect(back().querySelector('a')!.getAttribute('href')).toBe('/bibliothek')
    expect(trail().querySelector('[aria-current]')).toBeNull()
  })
})

describe('a cut name', () => {
  const LONG = 'Ein sehr langer Spielname, der niemals in die Brotkrumen passt'
  const crumbs = [{ label: 'Bibliothek', to: '/bibliothek' }, { label: LONG, name: true }]
  const tooltip = () => document.querySelector<HTMLElement>('[data-tooltip]')
  const hover = async (target: Element) => {
    target.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    await flushPromises()
    vi.advanceTimersByTime(500)
    await flushPromises()
  }
  const measure = (scroll: number, client: number) => {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scroll)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(client)
  }

  it('shows in full in the tooltip while it is cut, and keeps its full accessible name', async () => {
    await mount(crumbs)
    await flushPromises()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    measure(500, 320)

    const label = trail().querySelector('[aria-current="page"] .truncate')!
    expect(label.textContent?.trim()).toBe(LONG)
    await hover(label)

    expect(tooltip()?.textContent?.trim()).toBe(LONG)
  })

  it('shows no tooltip for a name that fits', async () => {
    await mount(crumbs)
    await flushPromises()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    measure(200, 200)

    await hover(trail().querySelector('[aria-current="page"] .truncate')!)

    expect(tooltip()).toBeNull()
  })

  it('gives a fixed word no tooltip', async () => {
    await mount(crumbs)
    await flushPromises()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    measure(500, 100)

    await hover(trail().querySelector('a .truncate')!)

    expect(tooltip()).toBeNull()
  })

  it('cuts the back link\'s name the same way, with its tooltip', async () => {
    await mount([{ label: 'Bibliothek', to: '/bibliothek' }, { label: LONG, to: '/bibliothek/g1', name: true }, { label: 'Bearbeiten' }])
    await flushPromises()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    measure(500, 320)

    await hover(back().querySelector('a .truncate')!)

    expect(tooltip()?.textContent?.trim()).toBe(LONG)
  })
})
