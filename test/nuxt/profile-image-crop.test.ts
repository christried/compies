import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError, getHeader, readRawBody } from 'h3'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ProfilePage from '~/pages/profil.vue'
import { kitty, signInAs } from './auth'

// The crop of the Profile picture on the card „Profil“ (#910): a square tile with a round preview, drag, arrow keys and the zoom slider, the WebP made
// again at rest, and „Speichern“ sending the crop the User sees. Prior art: game-image-crop.test.ts (the cover field's crop); the canvas is mocked.
const toCardWebp = vi.hoisted(() => vi.fn())
vi.mock('~/utils/common/image-resize', async importOriginal => ({ ...await importOriginal<object>(), toCardWebp }))

const WIDE = { width: 2000, height: 1000 }
type Picture = typeof WIDE

const withPicture = { ...kitty, image: 'https://example.com/kitty_tv.png' }
const uploaded = '/api/images/profile-abcdefghijklmnop.webp'
const file = new File(['x'], 'me.png', { type: 'image/png' })

/** Every make answers a blob of its own: the first byte counts the calls, so a test can tell which crop was sent. */
let made = 0
const makeBlob = () => new Blob([new Uint8Array([++made])], { type: 'image/webp' })

const uploads = vi.fn()
let holdUpload: Promise<void> | null = null
let uploadFailsWith: { statusCode: number, statusMessage: string } | null = null
registerEndpoint('/api/me/image', {
  method: 'PUT',
  handler: async (event) => {
    uploads({ type: getHeader(event, 'content-type'), bytes: Array.from(await readRawBody(event, false) ?? []) })
    if (holdUpload) await holdUpload
    if (uploadFailsWith) throw createError(uploadFailsWith)
    return { image: uploaded }
  },
})

let page: VueWrapper
const mount = async () => {
  page = await mountSuspended(ProfilePage, { route: '/profil', attachTo: document.body })
  return page
}
const card = () => page.get('section[aria-labelledby="profile-card-title"]')
const cardPicture = () => page.find('section[aria-labelledby="profile-card-title"] img')
const buttonOf = (name: string, root: { findAll: VueWrapper['findAll'] } = page) => root.findAll('button').find(button => button.text() === name)!
const uploadButton = () => buttonOf('Hochladen')
const cropGroup = () => card().get('[role="group"][aria-labelledby]')
const saveImage = () => buttonOf('Speichern', cropGroup())
const cancelImage = () => buttonOf('Abbrechen', cropGroup())
const tile = () => page.get('[data-crop-x]').element as HTMLElement
const calls = () => toCardWebp.mock.calls

/** The fixed size of the tile: happy-dom has no layout. */
function stubSize(element: HTMLElement, width = 160, height = 160) {
  Object.defineProperty(element, 'clientWidth', { value: width, configurable: true })
  Object.defineProperty(element, 'clientHeight', { value: height, configurable: true })
}

async function pick(chosen: File | null = file) {
  const input = page.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: chosen ? [chosen] : [], configurable: true })
  await input.trigger('change')
  await flushPromises()
}

/** Mounts the Profil page and picks a picture of the given shape: the crop is open, the tile has its size. */
async function picked(picture: Picture = WIDE) {
  toCardWebp.mockReset()
  made = 0
  toCardWebp.mockImplementation(async () => ({ blob: makeBlob(), ...picture }))
  await mount()
  await pick()
  stubSize(tile())
  return tile()
}

async function pointer(type: string, init: { x?: number, y?: number, id?: number, pointerType?: string, button?: number, buttons?: number } = {}, target: HTMLElement = tile()) {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: init.id ?? 1,
    pointerType: init.pointerType ?? 'mouse',
    button: init.button ?? 0,
    buttons: init.buttons ?? 0,
    clientX: init.x ?? 0,
    clientY: init.y ?? 0,
  })
  target.dispatchEvent(event)
  await nextTick()
  return event
}

async function drag(dx: number, dy = 0) {
  await pointer('pointerdown', { x: 50, y: 40 })
  await pointer('pointermove', { x: 50 + dx, y: 40 + dy })
  await pointer('pointerup', { x: 50 + dx, y: 40 + dy })
  await flushPromises()
}

beforeEach(() => {
  signInAs(withPicture)
  uploads.mockClear()
  holdUpload = null
  uploadFailsWith = null
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/original')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  page?.unmount()
})

describe('„Speichern“ and „Abbrechen“ (#910)', () => {
  it('sends the WebP of the crop and no other, waiting for a make in flight, then shows the answered picture', async () => {
    await picked(WIDE)
    let finish!: () => void
    toCardWebp.mockImplementation(() => new Promise((resolve) => {
      finish = () => resolve({ blob: makeBlob(), ...WIDE })
    }))

    await drag(16)
    expect(calls()).toHaveLength(2)
    await saveImage().trigger('click')
    await flushPromises()
    expect(uploads).not.toHaveBeenCalled()

    finish()
    await vi.waitFor(() => expect(uploads).toHaveBeenCalledTimes(1))

    // The first make was the pick (byte 1), the second the drag (byte 2): the PUT carries the second.
    expect(uploads).toHaveBeenCalledWith({ type: 'image/webp', bytes: [2] })
    await vi.waitFor(() => expect(cardPicture().attributes('src')).toBe(uploaded))
    expect(page.find('[data-crop-x]').exists()).toBe(false)
    expect(useAuthUser().value?.image).toBe(uploaded)
    expect(useAuthUser().value?.hasOwnImage).toBe(true)
  })

  it('sends nothing on „Abbrechen“, shows the old picture and the row again', async () => {
    await picked(WIDE)
    await drag(16)

    await cancelImage().trigger('click')
    await flushPromises()

    expect(uploads).not.toHaveBeenCalled()
    expect(page.find('[data-crop-x]').exists()).toBe(false)
    expect(cardPicture().attributes('src')).toBe(withPicture.image)
    expect(uploadButton()).toBeDefined()
    expect(useAuthUser().value?.image).toBe(withPicture.image)
  })

  it('ignores a second pick while the crop is open', async () => {
    await picked(WIDE)

    await pick(new File(['y'], 'other.png', { type: 'image/png' }))

    expect(calls()).toHaveLength(1)
    expect(calls()[0]![0]).toBe(file)
  })
})
