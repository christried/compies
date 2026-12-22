import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GameImageField from '~/components/library/GameImageField.vue'
import { ImageConversionError } from '~/utils/common/image-resize'

// Moving the picture inside the tile (#457): drag with a mouse or a finger, arrow keys, and what the field hands the form.
// The canvas is mocked (it needs a browser); every WebP the field asks for shows up as a call of toCardWebp with the crop.
const toCardWebp = vi.hoisted(() => vi.fn())
vi.mock('~/utils/common/image-resize', async importOriginal => ({ ...await importOriginal<object>(), toCardWebp }))

const WIDE = { width: 2000, height: 1000 }
type Picture = typeof WIDE

const blobOf = (size: number) => new Blob([new Uint8Array(size)], { type: 'image/webp' })
const pickBlob = blobOf(100)
const file = new File(['x'], 'cover.png', { type: 'image/png' })

let page: VueWrapper
let held: Blob | null

/** Mounts the field like the form does: v-model keeps what the field emits. */
async function mount(props: { imageUrl?: string | null, uploading?: boolean } = {}) {
  held = null
  page = await mountSuspended(GameImageField, {
    props: {
      'modelValue': null,
      ...props,
      'onUpdate:modelValue': (blob: Blob | null) => {
        held = blob
        void page.setProps({ modelValue: blob })
      },
    },
  })
  return page
}

async function pick(chosen: File = file) {
  const input = page.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [chosen], configurable: true })
  await input.trigger('change')
  await flushPromises()
}

const tile = () => page.get('[data-crop-x]').element as HTMLElement
const cropOf = () => ({ x: Number(tile().dataset.cropX), y: Number(tile().dataset.cropY) })
const calls = () => toCardWebp.mock.calls
const lastCrop = () => calls().at(-1)![1]

/** The fixed size of the tile: happy-dom has no layout. */
function stubSize(element: HTMLElement, width = 120, height = 75) {
  Object.defineProperty(element, 'clientWidth', { value: width, configurable: true })
  Object.defineProperty(element, 'clientHeight', { value: height, configurable: true })
}

/** Mounts, picks a picture of the given shape and stubs the tile's size. */
async function picked(picture: Picture = WIDE, props: { imageUrl?: string | null, uploading?: boolean } = {}) {
  toCardWebp.mockReset()
  toCardWebp.mockResolvedValue({ blob: pickBlob, ...picture })
  await mount(props)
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

async function drag(dx: number, dy = 0, init: { id?: number, pointerType?: string } = {}) {
  await pointer('pointerdown', { x: 50, y: 40, ...init })
  await pointer('pointermove', { x: 50 + dx, y: 40 + dy, ...init })
  await pointer('pointerup', { x: 50 + dx, y: 40 + dy, ...init })
  await flushPromises()
}

async function key(name: string, init: KeyboardEventInit = {}, target: HTMLElement = tile()) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  await nextTick()
  return event
}

beforeEach(() => {
  toCardWebp.mockReset()
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/original')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
})

describe('dragging the picture (#457)', () => {
  it('captures the pointer and lets go of it when the drag ends, however it ends', async () => {
    await picked()

    for (const ending of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      await pointer('pointerdown', { x: 50, y: 40 })
      expect(tile().hasPointerCapture(1)).toBe(true)
      await pointer('pointermove', { x: 53, y: 40 })
      await pointer(ending, { x: 53, y: 40 })
      expect(tile().hasPointerCapture(1)).toBe(false)
      await flushPromises()
    }

    // The browser fires lostpointercapture after our own release: it must not make a WebP a second time.
    const before = calls().length
    await pointer('lostpointercapture')
    await flushPromises()
    expect(calls()).toHaveLength(before)
  })

  it('keeps the position reached when the browser cancels the pointer, and moves no further', async () => {
    await picked()

    await pointer('pointerdown', { x: 50, y: 40 })
    await pointer('pointermove', { x: 56, y: 40 })
    await pointer('pointercancel', { x: 56, y: 40 })
    await flushPromises()

    expect(cropOf().x).toBeCloseTo(0.4, 6)
    expect(tile().hasPointerCapture(1)).toBe(false)
    expect(calls()).toHaveLength(2)
    expect(lastCrop().x).toBeCloseTo(0.4, 6)

    await pointer('pointermove', { x: 70, y: 40 })
    expect(cropOf().x).toBeCloseTo(0.4, 6)
  })

  it('ignores a second pointer while one drags', async () => {
    await picked()

    await pointer('pointerdown', { x: 50, y: 40 })
    await pointer('pointerdown', { x: 10, y: 10, id: 2, pointerType: 'touch' })
    expect(tile().hasPointerCapture(2)).toBe(false)
    await pointer('pointermove', { x: 90, y: 10, id: 2, pointerType: 'touch' })
    expect(cropOf().x).toBe(0)
    await pointer('pointerup', { x: 90, y: 10, id: 2, pointerType: 'touch' })
    expect(tile().hasPointerCapture(1)).toBe(true)
    await pointer('pointermove', { x: 56, y: 40 })
    expect(tile().dataset.cropX).toBe('0.400')
    await pointer('pointerup', { x: 56, y: 40 })
    await flushPromises()

    expect(calls()).toHaveLength(2)
  })

  // Holds the buttons of a mouse: a browser reports `buttons` 1 on every move while one is pressed.
  const held1 = { buttons: 1 }

  it('ends a drag without capture at the first move with no button held, so a release outside the tile cannot leave it stuck', async () => {
    await picked()
    vi.spyOn(tile(), 'setPointerCapture').mockImplementation(() => {
      throw new DOMException('not active', 'InvalidStateError')
    })

    await pointer('pointerdown', { x: 50, y: 40, ...held1 })
    await pointer('pointermove', { x: 56, y: 40, ...held1 })
    // The button was released outside the tile: no pointerup reaches it, the next move has no button.
    await pointer('pointermove', { x: 62, y: 40 })
    await flushPromises()

    expect(tile().dataset.cropX).toBe('0.400')
    expect(tile().className).not.toContain('cursor-grabbing')
    expect(calls()).toHaveLength(2)

    await pointer('pointermove', { x: 70, y: 40 })
    expect(tile().dataset.cropX).toBe('0.400')
  })
})

describe('moving the picture with the arrow keys (#457)', () => {
  it('makes the WebP 300 ms after the last key, each key restarting the wait', async () => {
    await picked()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    await key('ArrowRight')
    await vi.advanceTimersByTimeAsync(100)
    await key('ArrowRight')
    await vi.advanceTimersByTimeAsync(100)
    await key('ArrowRight')
    await vi.advanceTimersByTimeAsync(299)
    expect(calls()).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(1)
    expect(calls()).toHaveLength(2)
    expect(lastCrop().x).toBeCloseTo(0.3, 6)
  })
})

describe('the tile before and after a picked file (#457)', () => {
  it('starts a second file at the centre, and keeps the first when the second cannot be converted', async () => {
    await picked()
    await drag(6)
    expect(cropOf().x).toBeCloseTo(0.4, 6)
    const second = new File(['y'], 'second.png', { type: 'image/png' })

    toCardWebp.mockResolvedValue({ blob: blobOf(200), ...WIDE })
    await pick(second)
    expect(tile().dataset.cropX).toBe('0.000')
    expect(calls().at(-1)).toEqual([second])
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)

    await drag(6)
    const held = calls().length
    toCardWebp.mockRejectedValue(new ImageConversionError())
    await pick(file)
    expect(page.text()).toContain('Dein Browser kann das Bild nicht umwandeln')
    expect(cropOf().x).toBeCloseTo(0.4, 6)
    expect(calls()).toHaveLength(held + 1)
  })
})

describe('the WebP follows the crop (#457)', () => {
  it('drops a result that a newer make outran', async () => {
    await picked()
    const resolvers: ((value: { blob: Blob, width: number, height: number }) => void)[] = []
    toCardWebp.mockImplementation(() => new Promise((resolve) => {
      resolvers.push(resolve)
    }))

    await drag(6)
    await drag(9)
    expect(resolvers).toHaveLength(2)
    const newer = blobOf(333)
    resolvers[1]!({ blob: newer, ...WIDE })
    await flushPromises()
    resolvers[0]!({ blob: blobOf(222), ...WIDE })
    await flushPromises()

    expect(held).toBe(newer)
    expect(page.emitted('update:modelValue')).toHaveLength(2)
  })

  it('puts the tile back to the crop of the held WebP when a new one cannot be made', async () => {
    await picked()
    toCardWebp.mockRejectedValue(new ImageConversionError())

    await drag(6)

    expect(tile().dataset.cropX).toBe('0.000')
    expect(page.text()).toContain('Dein Browser kann das Bild nicht umwandeln')
    expect(page.emitted('update:modelValue')).toHaveLength(1)
    expect(held).toBe(pickBlob)
  })

  it('makes nothing after it is gone', async () => {
    await picked()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    await key('ArrowRight')
    page.unmount()
    await vi.advanceTimersByTimeAsync(1000)

    expect(calls()).toHaveLength(1)
    expect(held).toBe(pickBlob)
  })
})
