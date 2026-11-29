import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PageBreadcrumb from '~/components/common/PageBreadcrumb.vue'
import { EVENT_NAME_MAX } from '~~/shared/event'
import { GAME_NAME_MAX } from '~~/shared/game'
import { tooltipOf } from './tooltip'

// The breadcrumb (#815, 22-breadcrumbs § PageBreadcrumb): the page gives the trail, its parents' labels and addresses and its own label. From md up
// it is the trail in a navigation „Du bist hier“; below md one link back to the parent in a navigation „Zurück“. Only the name crumb may be cut,
// and a cut name shows in full in the app's tooltip (AppTooltip `cut`, #873), never in a native `title`.

interface Crumb { label: string, to?: string, cuttable?: boolean }

const EDIT: Crumb[] = [
  { label: 'Bibliothek', to: '/bibliothek' },
  { label: 'Mario Kart', to: '/bibliothek/g1', cuttable: true },
  { label: 'Bearbeiten' },
]

const mount = (crumbs: Crumb[]) => mountSuspended(PageBreadcrumb, { props: { crumbs }, attachTo: document.body })
const trail = () => document.querySelector<HTMLElement>('nav[aria-label="Du bist hier"]')!
const back = () => document.querySelector<HTMLElement>('nav[aria-label="Zurück"]')!

/** What the tooltip says when a keyboard focuses a crumb link whose label is cut (or whole): the label is measured, the link is focused. */
async function tooltipOfLink(link: HTMLElement, cut: boolean) {
  const label = link.querySelector<HTMLElement>('.truncate')!
  Object.defineProperty(label, 'scrollWidth', { value: cut ? 500 : 200, configurable: true })
  Object.defineProperty(label, 'clientWidth', { value: 200, configurable: true })
  return tooltipOf(link)
}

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
  const crumbs = [{ label: 'Bibliothek', to: '/bibliothek' }, { label: LONG, cuttable: true }]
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

    await hover(trail().querySelector('a')!)

    expect(tooltip()).toBeNull()
  })

  it('cuts the back link\'s name the same way, with its tooltip on the link\'s hover', async () => {
    await mount([{ label: 'Bibliothek', to: '/bibliothek' }, { label: LONG, to: '/bibliothek/g1', cuttable: true }, { label: 'Bearbeiten' }])
    await flushPromises()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    measure(500, 320)

    await hover(back().querySelector('a')!)

    expect(tooltip()?.textContent?.trim()).toBe(LONG)
  })
})

// #873: the tooltip „shows at once on keyboard focus“ (spec #1037 story 23). The crumb a keyboard reaches is the link; what is cut is its label.
describe('a cut name crumb under the keyboard', () => {
  const LONG = 'Ein sehr langer Spielname, der niemals in die Brotkrumen passt'
  const linked = [{ label: 'Bibliothek', to: '/bibliothek' }, { label: LONG, to: '/bibliothek/g1', cuttable: true }, { label: 'Bearbeiten' }]

  it.each([['trail', trail], ['back link', back]])('shows the name in the tooltip when the %s\'s link is focused and the name is cut', async (_, nav) => {
    await mount(linked)
    await flushPromises()
    const link = [...nav().querySelectorAll('a')].find(a => a.textContent?.trim() === LONG)!

    expect(await tooltipOfLink(link, true)).toBe(LONG)
  })

  it.each([['trail', trail], ['back link', back]])('shows no tooltip when the %s\'s link is focused and the name fits', async (_, nav) => {
    await mount(linked)
    await flushPromises()
    const link = [...nav().querySelectorAll('a')].find(a => a.textContent?.trim() === LONG)!

    expect(await tooltipOfLink(link, false)).toBeNull()
  })
})

// § Tests: a name crumb with the longest name allowed.
describe('the longest names', () => {
  it('carries a game name of GAME_NAME_MAX characters whole in its crumb, cut by CSS only, with its tooltip on focus', async () => {
    const longest = 'M'.repeat(GAME_NAME_MAX)
    await mount([{ label: 'Bibliothek', to: '/bibliothek' }, { label: longest, to: '/bibliothek/g1', cuttable: true }, { label: 'Bearbeiten' }])
    await flushPromises()

    const link = trail().querySelectorAll('a')[1]!
    expect(link.textContent?.trim()).toBe(longest)
    expect(link.className).toContain('max-w-[320px]')
    expect(link.querySelector('.truncate')).not.toBeNull()
    expect(await tooltipOfLink(link, true)).toBe(longest)
  })

  it('carries an Event name of EVENT_NAME_MAX characters whole in its crumb and in the back link', async () => {
    const longest = 'W'.repeat(EVENT_NAME_MAX)
    await mount([{ label: longest, to: '/e/freitag', cuttable: true }, { label: 'Einstellungen' }])
    await flushPromises()

    expect(trail().querySelector('a')!.textContent?.trim()).toBe(longest)
    expect(back().querySelector('a')!.textContent?.trim()).toBe(longest)
    expect(await tooltipOfLink(back().querySelector('a')!, true)).toBe(longest)
  })
})
