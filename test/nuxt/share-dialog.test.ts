import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, getQuery } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ShareDialog from '~/components/event/ShareDialog.vue'
import type { EventView } from '~~/shared/event'
import { signInAs } from './auth'
import { dialog, restoreScreen, shownToasts, view } from './event-page'

// „Bild teilen“ (#313): the sheet shows the route's real PNG of the chosen format and version (#686), with its download and, where the browser
// can share files, „Teilen“. The route is a registered endpoint that answers per format and version, can be held back (per format), and can
// fail; URL.createObjectURL is not in happy-dom, so it is a counting stub. What is asserted is what the Member sees and the requests the page
// makes: each request as `format:look`.

let testNumber = 0

/** What the registered route has been asked, and what it does next. */
const route = {
  /** `format:look` of each request. */
  asked: [] as string[],
  /** Format -> a promise the answer waits for. */
  held: new Map<string, Promise<void>>(),
  failing: new Set<string>(),
}

/** An Event link of its own, whose share-image route answers `route`. */
function serveImages() {
  testNumber += 1
  const slug = `freitags-share-${testNumber}`
  registerEndpoint(`/api/e/${slug}/share-image`, {
    method: 'GET',
    handler: async (event) => {
      const format = String(getQuery(event).format)
      const look = String(getQuery(event).look)
      route.asked.push(`${format}:${look}`)
      await route.held.get(format)
      if (route.failing.has(format)) throw createError({ statusCode: 500, statusMessage: 'boom' })
      return new Blob([`png-${format}-${look}`], { type: 'image/png' })
    },
  })
  return slug
}

/** A finished Event of two Parties: Wilde Gurken win with 9, Nacht Eulen have 3. */
function finished(slug: string): EventView {
  return view(slug, [], {
    event: { phase: 'finished' },
    standings: [{ team: 1, rank: 1, points: 9 }, { team: 2, rank: 2, points: 3 }],
    teams: [{ position: 1, name: 'Wilde Gurken' }, { position: 2, name: 'Nacht Eulen' }],
  }) as unknown as EventView
}

/** Holds the route's answer for the format until the returned function is called. */
function holdRoute(format: string): () => void {
  const gate = Promise.withResolvers<undefined>()
  route.held.set(format, gate.promise.then(() => {}))
  return () => gate.resolve(undefined)
}

function rejectWith(message: string, name: string) {
  return async () => {
    throw new DOMException(message, name)
  }
}

const created: string[] = []
const revoked: string[] = []
let counter = 0

beforeEach(() => {
  document.body.innerHTML = ''
  route.asked = []
  route.held.clear()
  route.failing.clear()
  created.length = 0
  revoked.length = 0
  counter = 0
  URL.createObjectURL = vi.fn(() => {
    counter += 1
    created.push(`blob:share-${counter}`)
    return `blob:share-${counter}`
  })
  URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url))
  useState('toasts').value = []
})

afterEach(() => {
  restoreScreen()
  signInAs(null)
  Reflect.deleteProperty(navigator, 'canShare')
  Reflect.deleteProperty(navigator, 'share')
})

/** What a press of „Bild herunterladen“ hands the browser: the address and the file name of the link the click makes. */
async function download() {
  const handed: { href: string, download: string }[] = []
  const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    handed.push({ href: this.getAttribute('href')!, download: this.download })
  })
  buttonNamed('Bild herunterladen')!.click()
  await flush()
  spy.mockRestore()
  return handed
}

const flush = async () => {
  await new Promise(resolve => setTimeout(resolve))
  await flushPromises()
}
const picture = () => dialog()?.querySelector<HTMLImageElement>('img') ?? null
const radio = (label: string) => [...(dialog()?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])].find(node => node.textContent?.trim() === label)!
const buttonNamed = (label: string) => [...(dialog()?.querySelectorAll<HTMLElement>('button, a') ?? [])].find(node => node.textContent?.trim() === label) ?? null

/** Lets the browser claim it can share files (or not) before the sheet mounts. */
function browserCanShare(answer: boolean, share = vi.fn(async () => {})) {
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: vi.fn(() => answer) })
  Object.defineProperty(navigator, 'share', { configurable: true, value: share })
  return share
}

async function open(slug: string, props: { open?: boolean } = {}) {
  const sheet = await mountSuspended(ShareDialog, { props: { open: true, view: finished(slug), ...props } })
  await flush()
  return sheet
}

describe('the share sheet', () => {
  describe('the format', () => {
    it('asks nothing when the Member switches back to a picture it has', async () => {
      const slug = serveImages()
      await open(slug)
      radio('Quadrat').click()
      await flush()

      radio('Querformat').click()
      await flush()

      expect(route.asked).toEqual(['wide:light', 'square:light'])
      expect(picture()!.getAttribute('src')).toBe('blob:share-1')
    })

    it('ignores the answer of the format it left, when it comes late', async () => {
      const slug = serveImages()
      const releaseWide = holdRoute('wide')
      await open(slug)

      radio('Quadrat').click()
      await flush()
      expect(picture()!.getAttribute('src')).toBe('blob:share-1')
      releaseWide()
      await flush()

      // The wide answer was dropped: no object URL was made for it, and the square one is still shown.
      expect(created).toEqual(['blob:share-1'])
      expect(picture()!.getAttribute('src')).toBe('blob:share-1')
      expect(await download()).toEqual([{ href: 'blob:share-1', download: `${slug}-quadrat.png` }])
    })
  })

  describe('„Teilen“', () => {
    it('is there when it can, and hands the loaded picture over as a PNG file under the file name', async () => {
      const share = browserCanShare(true)
      const slug = serveImages()
      await open(slug)

      buttonNamed('Teilen')!.click()
      await flush()

      expect(share).toHaveBeenCalledTimes(1)
      const [{ files: [file] }] = share.mock.calls[0] as unknown as [{ files: File[] }]
      expect(file!.name).toBe(`${slug}-querformat.png`)
      expect(file!.type).toBe('image/png')
      expect(await file!.text()).toBe('png-wide-light')
      expect(route.asked).toEqual(['wide:light'])
    })

    it('stays silent when the Member dismisses the share sheet', async () => {
      browserCanShare(true, vi.fn(rejectWith('dismissed', 'AbortError')))
      await open(serveImages())

      buttonNamed('Teilen')!.click()
      await flush()

      expect(shownToasts()).toEqual([])
    })

    it('says so when sharing fails for another reason', async () => {
      browserCanShare(true, vi.fn(rejectWith('no', 'NotAllowedError')))
      await open(serveImages())

      buttonNamed('Teilen')!.click()
      await flush()

      expect(shownToasts()).toEqual([expect.objectContaining({ tone: 'error', text: 'Teilen hat nicht geklappt.' })])
    })
  })

  describe('when the picture cannot be made', () => {
    it('says so and offers „Erneut versuchen“, which asks again', async () => {
      const slug = serveImages()
      route.failing.add('wide')
      await open(slug)

      expect(dialog()!.textContent).toContain('Das Bild konnte nicht erstellt werden.')
      expect(picture()).toBeNull()
      expect(buttonNamed('Bild herunterladen')!.getAttribute('aria-disabled')).toBe('true')

      route.failing.clear()
      buttonNamed('Erneut versuchen')!.click()
      await flush()

      expect(route.asked).toEqual(['wide:light', 'wide:light'])
      expect(picture()!.getAttribute('src')).toBe('blob:share-1')
    })
  })

  describe('closing', () => {
    it('revokes every object URL it made', async () => {
      const slug = serveImages()
      const sheet = await open(slug)
      radio('Quadrat').click()
      await flush()
      expect(created).toEqual(['blob:share-1', 'blob:share-2'])

      await sheet.setProps({ open: false })
      await flush()

      expect(revoked.sort()).toEqual(['blob:share-1', 'blob:share-2'])
      expect(dialog()).toBeNull()
    })

    it('stops a picture that is still being made: no object URL for its late answer', async () => {
      const slug = serveImages()
      const release = holdRoute('wide')
      const sheet = await open(slug)

      await sheet.setProps({ open: false })
      release()
      await flush()

      expect(created).toEqual([])
    })
  })
})
