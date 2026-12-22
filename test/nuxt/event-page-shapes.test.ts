import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError } from 'h3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import AppShell from '~/components/shell/AppShell.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import { CALM_SHAPES, STAGE_SHAPES } from '~/utils/shell/memphis-shapes'
import { kitty, signInAs } from './auth'
import { stubScreen } from './event-page'
import { FIRST, mount, mountedPage, serveState, SESSION, STARTED, unmountPage } from './event-page-states'

// Which shapes a page shows behind it (#1138, #1112, note 29-memphis-formen): the Event page's stage the lively set, every other view and page of the shell
// the calm one, always one layer between the paper and the page. jsdom applies no CSS, so the order of the layers is asserted on the classes that set it, as
// the header's widths are (app-header.test.ts).

const SHAPES = '[data-layer="shapes"]'
const RUNNING = [SESSION(1, FIRST, { startedAt: STARTED })]

type Page = { findAll: (selector: string) => unknown[] }
/** The one layer of the page holds as many shapes as the set it should show. */
function expectShapes(page: Page, set: readonly unknown[]) {
  expect(page.findAll(SHAPES)).toHaveLength(1)
  expect(page.findAll(`${SHAPES} > svg`)).toHaveLength(set.length)
}

describe('the shapes on the Event page', () => {
  beforeEach(() => signInAs(kitty))
  afterEach(unmountPage)

  for (const host of [true, false]) {
    it(`is on the stage, outside <main>, once, for ${host ? 'the Host' : 'a Member'}`, async () => {
      stubScreen(true)
      const { slug } = serveState({ sessions: RUNNING, missing: 0, host, phase: 'running', running: 0 })

      const page = await mount(slug)

      expectShapes(page, STAGE_SHAPES)
      expect(page.get('main').find(SHAPES).exists()).toBe(false)
    })
  }

  it('lies over the shell\'s paper and under the page: the shell keeps its ground, the column and the banner take the content layer', async () => {
    stubScreen(true)
    const { slug } = serveState({ sessions: RUNNING, missing: 0, phase: 'running', running: 0 })

    const page = await mount(slug)

    expect(page.element.classList).toContain('tex-paper')
    const column = page.get('main').element.parentElement!
    expect(column.classList).toContain('relative')
    expect(column.classList).toContain('layer-content')
    expect(page.get('[class*="empty:hidden"]').classes()).toEqual(expect.arrayContaining(['relative', 'layer-content']))
  })

  describe('on a phone', () => {
    const view = async (name: string) => {
      const page = mountedPage()!
      const tab = page.findAll('nav[aria-label="Event"] button').find((button: { attributes: (name: string) => string | undefined, text: () => string }) => (button.attributes('aria-label') ?? button.text()).startsWith(name))
      await tab!.trigger('click')
    }

    beforeEach(() => stubScreen(false))

    it('is on the Event view', async () => {
      const { slug } = serveState({ sessions: RUNNING, missing: 0, phase: 'running', running: 0 })

      const page = await mount(slug)

      expectShapes(page, STAGE_SHAPES)
    })

    for (const name of ['Tabelle', 'Chat', 'Aktivität']) {
      it(`gives way to the calm shapes on the view „${name}“ and is back on the Event view`, async () => {
        const { slug } = serveState({ sessions: RUNNING, missing: 0, phase: 'running', running: 0 })
        const page = await mount(slug)

        await view(name)
        expectShapes(page, CALM_SHAPES)

        await view('Event')
        expectShapes(page, STAGE_SHAPES)
      })
    }
  })

  it('is the calm set on the load and error states', async () => {
    stubScreen(true)
    registerEndpoint('/api/e/gone-675', { method: 'GET', handler: () => {
      throw createError({ statusCode: 404 })
    },
    })

    const page = await mountSuspended(EventPage, { route: '/e/gone-675' })

    expect(page.find('h1').exists()).toBe(true)
    expectShapes(page, CALM_SHAPES)
    page.unmount()
  })
})

describe('the shapes on every other page', () => {
  for (const signedIn of [true, false]) {
    it(`are the calm set, before the column that paints over them, ${signedIn ? 'signed in' : 'signed out'}`, async () => {
      if (signedIn) signInAs(kitty)
      else signInAs(null)
      const page = await mountSuspended(AppShell, { props: { kind: signedIn ? 'hub' : 'bare' }, slots: { default: '<p>Inhalt</p>' } })

      expectShapes(page, CALM_SHAPES)
      expect(page.element.classList).toContain('tex-paper')
      const column = page.get('main').element.parentElement!
      expect(column.previousElementSibling).toBe(page.get(SHAPES).element)
      // Positioned without a z-index: a dialog or a bar inside the page keeps its own layer over the header and the tab bar.
      expect(column.classList).toContain('relative')
      expect(column.classList).not.toContain('layer-content')
    })
  }

  it('give way to what the page puts into the decor slot', async () => {
    signInAs(kitty)
    const page = await mountSuspended(AppShell, { props: { kind: 'event' }, slots: { default: '<p>Inhalt</p>', decor: '<i data-decor="x"></i>' } })

    expect(page.findAll('[data-decor="x"]')).toHaveLength(1)
    expect(page.findAll(SHAPES)).toHaveLength(0)
    expect(page.get('main').find('[data-decor="x"]').exists()).toBe(false)
    expect(page.get('main').element.parentElement!.classList).toContain('layer-content')
  })
})
