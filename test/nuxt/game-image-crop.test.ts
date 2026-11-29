import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GameImageField from '~/components/library/GameImageField.vue'
import { ImageConversionError } from '~/utils/common/image-resize'
import { CENTRE_CROP, coverCrop } from '~~/shared/image'

// Moving the picture inside the tile (#457): drag with a mouse or a finger, arrow keys, and what the field hands the form.
// The canvas is mocked (it needs a browser); every WebP the field asks for shows up as a call of toCardWebp with the crop.
const toCardWebp = vi.hoisted(() => vi.fn())
vi.mock('~/utils/common/image-resize', async importOriginal => ({ ...await importOriginal<object>(), toCardWebp }))

const WIDE = { width: 2000, height: 1000 }
const TALL = { width: 800, height: 1600 }
const EXACT = { width: 1600, height: 1000 }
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
const tileOrPlaceholder = () => page.get('[class*="aspect-"]').element as HTMLElement
const cropOf = () => ({ x: Number(tile().dataset.cropX), y: Number(tile().dataset.cropY) })
const img = () => page.get('img').element as HTMLImageElement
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

/** The rectangle of the picture the tile shows, in source pixels, from the img's percentages. */
function shownRect(picture: Picture) {
  const percent = (value: string) => Number.parseFloat(value)
  const { left, top, width, height } = img().style
  return {
    x: -percent(left) / percent(width) * picture.width,
    y: -percent(top) / percent(height) * picture.height,
    width: 100 / percent(width) * picture.width,
    height: 100 / percent(height) * picture.height,
  }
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
  it('moves the picture with a mouse and makes the WebP once, when the pointer is released', async () => {
    await picked()

    await pointer('pointerdown', { x: 50, y: 40 })
    await pointer('pointermove', { x: 56, y: 40 })
    await flushPromises()

    expect(tile().dataset.cropX).toBe('0.400')
    expect(img().style.left).toBe('-7.5%')
    expect(calls()).toHaveLength(1)

    await pointer('pointerup', { x: 56, y: 40 })
    await flushPromises()

    expect(calls()).toHaveLength(2)
    expect(calls()[1]![0]).toBe(file)
    expect(lastCrop().x).toBeCloseTo(0.4, 6)
    expect(lastCrop().y).toBe(0)
    expect(page.emitted('update:modelValue')).toHaveLength(2)
  })

  it('moves the picture with a finger the same way, and leaves the page to scroll along the axis without room', async () => {
    await picked()
    await drag(6, 0, { pointerType: 'touch' })
    expect(tile().dataset.cropX).toBe('0.400')
    expect(tile().className).toContain('touch-pan-y')

    await picked(TALL)
    expect(tile().className).toContain('touch-pan-x')

    await picked(EXACT)
    expect(tile().className).toContain('touch-auto')
  })

  it('keeps following a drag that leaves the tile, and ends it outside', async () => {
    await picked()

    await pointer('pointerdown', { x: 50, y: 40 })
    await pointer('pointermove', { x: 400, y: 300 })
    await pointer('pointerleave', { x: 400, y: 300 })
    await pointer('pointerout', { x: 400, y: 300 })
    await pointer('pointermove', { x: 420, y: 320 })
    expect(cropOf()).toEqual({ x: 1, y: 0 })
    expect(tile().dataset.cropY).toBe('0.000')

    await pointer('pointerup', { x: 420, y: 320 })
    await flushPromises()
    expect(calls()).toHaveLength(2)
    expect(lastCrop()).toEqual({ x: 1, y: 0 })
  })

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

  it('makes nothing when the browser takes the gesture for scrolling before the picture moved', async () => {
    await picked()

    await pointer('pointerdown', { x: 50, y: 40 })
    await pointer('pointercancel', { x: 50, y: 40 })
    await flushPromises()

    expect(calls()).toHaveLength(1)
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

  it('starts nothing with another button, in a tile without size, or while the image is being sent', async () => {
    await picked()
    await pointer('pointerdown', { x: 50, y: 40, button: 2 })
    await pointer('pointermove', { x: 56, y: 40, button: 2 })
    expect(cropOf().x).toBe(0)
    await pointer('pointerup', { x: 56, y: 40, button: 2 })

    stubSize(tile(), 0, 0)
    await pointer('pointerdown', { x: 50, y: 40 })
    await pointer('pointermove', { x: 56, y: 40 })
    expect(cropOf().x).toBe(0)
    expect(tile().hasPointerCapture(1)).toBe(false)

    stubSize(tile())
    await page.setProps({ uploading: true })
    await drag(6)
    await key('ArrowRight')
    expect(cropOf().x).toBe(0)
    await flushPromises()
    expect(calls()).toHaveLength(1)
  })

  it('starts nothing while the form saves, whatever the field was doing', async () => {
    await picked()

    await page.setProps({ locked: true })
    await drag(6)
    await key('ArrowRight')
    const slider = page.get('input[type="range"]')
    expect(slider.attributes('disabled')).toBeDefined()
    ;(slider.element as HTMLInputElement).value = '2'
    await slider.trigger('input')
    await slider.trigger('change')
    await flushPromises()

    expect(tile().dataset.cropX).toBe('0.000')
    expect(tile().dataset.cropZoom).toBe('1.000')
    expect(calls()).toHaveLength(1)
  })

  // Holds the buttons of a mouse: a browser reports `buttons` 1 on every move while one is pressed.
  const held1 = { buttons: 1 }

  it('still drags when the browser refuses to capture the pointer', async () => {
    await picked()
    vi.spyOn(tile(), 'setPointerCapture').mockImplementation(() => {
      throw new DOMException('not active', 'InvalidStateError')
    })

    await pointer('pointerdown', { x: 50, y: 40, ...held1 })
    await pointer('pointermove', { x: 56, y: 40, ...held1 })
    await pointer('pointerup', { x: 56, y: 40 })
    await flushPromises()

    expect(tile().dataset.cropX).toBe('0.400')
    expect(calls()).toHaveLength(2)
  })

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

  it('shows the rectangle of the picture that the canvas draws, after a drag and after keys', async () => {
    await picked()

    await drag(6)
    expect(shownRect(WIDE).x).toBeCloseTo(coverCrop(2000, 1000, lastCrop()).x, 2)
    expect(shownRect(WIDE).width).toBeCloseTo(coverCrop(2000, 1000, lastCrop()).width, 2)
    expect(shownRect(WIDE).height).toBeCloseTo(1000, 2)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await key('ArrowLeft')
    await key('ArrowLeft')
    await vi.advanceTimersByTimeAsync(300)
    const rect = coverCrop(2000, 1000, lastCrop())
    expect(shownRect(WIDE)).toEqual({ x: expect.closeTo(rect.x, 2), y: expect.closeTo(rect.y, 2), width: expect.closeTo(rect.width, 2), height: expect.closeTo(rect.height, 2) })
  })

  it('stops at each of the four edges, and each axis alone', async () => {
    await picked(WIDE)
    await drag(100)
    expect(cropOf()).toEqual({ x: 1, y: 0 })
    await drag(-300)
    expect(cropOf()).toEqual({ x: -1, y: 0 })
    await drag(100, 100)
    expect(cropOf()).toEqual({ x: 1, y: 0 })

    await picked(TALL)
    await drag(0, 1000)
    expect(cropOf()).toEqual({ x: 0, y: 1 })
    await drag(0, -3000)
    expect(cropOf()).toEqual({ x: 0, y: -1 })
  })

  it('has nothing to move on a 16:10 picture, and moves a wide one on x only, a tall one on y only', async () => {
    await picked(EXACT)
    await drag(30, 30)
    await key('ArrowRight')
    await key('ArrowDown')
    await flushPromises()
    expect(cropOf()).toEqual({ x: 0, y: 0 })
    expect(calls()).toHaveLength(1)
    expect(tile().className).not.toContain('cursor-grab')
    expect(tile().getAttribute('tabindex')).toBe('0')

    await picked(WIDE)
    expect(tile().className).toContain('cursor-grab')
    await drag(0, 30)
    expect(cropOf()).toEqual({ x: 0, y: 0 })
    expect(calls()).toHaveLength(1)

    await picked(TALL)
    await drag(30, 0)
    expect(cropOf()).toEqual({ x: 0, y: 0 })
    expect(calls()).toHaveLength(1)
  })
})

describe('moving the picture with the arrow keys (#457)', () => {
  it('moves the picture the way the key points and keeps the page from scrolling, also on a key that moves nothing', async () => {
    await picked(WIDE)
    expect((await key('ArrowRight')).defaultPrevented).toBe(true)
    expect(cropOf().x).toBeCloseTo(0.1, 6)
    expect((await key('ArrowLeft')).defaultPrevented).toBe(true)
    expect((await key('ArrowLeft')).defaultPrevented).toBe(true)
    expect(cropOf().x).toBeCloseTo(-0.1, 6)
    expect((await key('ArrowUp')).defaultPrevented).toBe(true)
    expect(cropOf().y).toBe(0)

    await picked(TALL)
    await key('ArrowDown')
    expect(cropOf().y).toBeCloseTo(0.1, 6)
    await key('ArrowUp')
    await key('ArrowUp')
    expect(cropOf().y).toBeCloseTo(-0.1, 6)
  })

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

  it('stops at the clamp: the eleventh key changes nothing and makes nothing', async () => {
    await picked()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    for (let press = 0; press < 10; press++) await key('ArrowRight')
    expect(tile().dataset.cropX).toBe('1.000')
    await vi.advanceTimersByTimeAsync(300)
    expect(calls()).toHaveLength(2)

    await key('ArrowRight')
    await vi.advanceTimersByTimeAsync(1000)
    expect(tile().dataset.cropX).toBe('1.000')
    expect(calls()).toHaveLength(2)
  })

  it('leaves Ctrl, Meta and Alt combinations and other keys to the page, and treats Shift like no modifier', async () => {
    await picked()
    const parent = vi.fn()
    tile().parentElement!.addEventListener('keydown', parent)

    for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect((await key('ArrowRight', init)).defaultPrevented).toBe(false)
    }
    expect(cropOf().x).toBe(0)

    const enter = await key('Enter', { ctrlKey: true })
    expect(enter.defaultPrevented).toBe(false)
    expect(parent).toHaveBeenCalledTimes(4)

    await key('ArrowRight', { shiftKey: true })
    expect(cropOf().x).toBeCloseTo(0.1, 6)
  })

  it('can be reached with Tab and says what it is and how to use it', async () => {
    await picked()
    const target = tile()

    expect(target.getAttribute('tabindex')).toBe('0')
    expect(target.className).toContain('focus-visible:focus-ring')
    expect(target.getAttribute('aria-label')).toBe('Bildausschnitt wählen')
    expect(page.find(`#${target.getAttribute('aria-describedby')}`).text()).toBe('Zieh das Bild, um den Ausschnitt zu wählen, oder verschieb es mit den Pfeiltasten.')
    const dragstart = new Event('dragstart', { bubbles: true, cancelable: true })
    target.dispatchEvent(dragstart)
    expect(dragstart.defaultPrevented).toBe(true)
    expect(img().getAttribute('draggable')).toBe('false')
    expect(img().className).toContain('max-w-none')
  })
})

describe('the tile before and after a picked file (#457)', () => {
  it('has no control without a picked file, also after a failed pick', async () => {
    toCardWebp.mockRejectedValue(new ImageConversionError())
    await mount()

    const placeholder = tileOrPlaceholder()
    for (const attribute of ['tabindex', 'aria-label', 'aria-describedby']) expect(placeholder.hasAttribute(attribute)).toBe(false)
    expect(page.text()).not.toContain('Zieh das Bild')
    await key('ArrowRight', {}, placeholder)
    await pointer('pointerdown', { x: 50, y: 40 }, placeholder)
    await pointer('pointermove', { x: 60, y: 40 }, placeholder)
    await pointer('pointerup', { x: 60, y: 40 }, placeholder)

    await pick()
    expect(page.text()).toContain('Dein Browser kann das Bild nicht umwandeln')
    expect(page.find('[tabindex="0"]').exists()).toBe(false)
    expect(page.find('[data-crop-x]').exists()).toBe(false)
    expect(calls()).toHaveLength(1)
  })

  it('shows the image the game already has without a control, until a file is picked', async () => {
    toCardWebp.mockResolvedValue({ blob: pickBlob, ...WIDE })
    await mount({ imageUrl: '/api/images/b1-abc.webp' })

    expect(img().getAttribute('src')).toBe('/api/images/b1-abc.webp')
    expect(page.find('[tabindex="0"]').exists()).toBe(false)
    expect(page.text()).not.toContain('Zieh das Bild')
    expect(page.findAll('button').some(button => button.text() === 'Anderes Bild wählen')).toBe(true)

    await pick()
    expect(img().getAttribute('src')).toBe('blob:http://localhost/original')
    expect(page.find('[tabindex="0"]').exists()).toBe(true)
    expect(page.text()).toContain('Zieh das Bild')
  })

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

  it('takes the banner away when a later crop is made without an error (#573)', async () => {
    await picked()
    toCardWebp.mockRejectedValue(new ImageConversionError())
    await drag(6)
    expect(page.text()).toContain('Dein Browser kann das Bild nicht umwandeln')

    toCardWebp.mockResolvedValue({ blob: blobOf(222), ...WIDE })
    await drag(9)

    expect(page.text()).not.toContain('Dein Browser kann das Bild nicht umwandeln')
    expect(held!.size).toBe(222)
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

  it('hands the form the pick as the centre crop', async () => {
    await picked()

    expect(calls()[0]).toEqual([file])
    expect(held).toBe(pickBlob)
    expect(CENTRE_CROP).toEqual({ x: 0, y: 0 })
  })
})

// Zooming the picture with the slider below the tile (#516): the tile moves at once on `input`, the WebP is made after
// the slider's `change` settles, and a drag or an arrow key keeps the zoom.
describe('zooming the picture with the slider (#516)', () => {
  const zoomSlider = () => page.get('input[type="range"]')
  const zoomText = () => zoomSlider().attributes('aria-valuetext')

  /** The slider's native input: the thumb moved (`input`), the way a browser reports it. */
  async function setZoom(zoom: number) {
    const slider = zoomSlider()
    const range = slider.element as HTMLInputElement
    range.value = String(zoom)
    await slider.trigger('input')
  }

  it('has no slider without a picked file, nor for a game that has only its image', async () => {
    await mount()
    expect(page.find('input[type="range"]').exists()).toBe(false)

    await mount({ imageUrl: '/api/images/b1-abc.webp' })
    expect(page.find('input[type="range"]').exists()).toBe(false)
  })

  it('shows a slider named Zoom from 1 to 3 in steps of 0.1, at fits, after the pick', async () => {
    await picked()

    const slider = zoomSlider()
    expect(slider.attributes('min')).toBe('1')
    expect(slider.attributes('max')).toBe('3')
    expect(slider.attributes('step')).toBe('0.1')
    expect((slider.element as HTMLInputElement).value).toBe('1')
    expect(zoomText()).toBe('Passt')
    expect(page.findAll('label').some(el => el.text() === 'Zoom' && el.attributes('for') === slider.attributes('id'))).toBe(true)
    expect(tile().dataset.cropZoom).toBe('1.000')
  })

  it('moves the tile at once on input and makes the WebP only 300 ms after the change', async () => {
    await picked()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    await setZoom(2)
    expect(tile().dataset.cropZoom).toBe('2.000')
    expect(zoomText()).toBe('2,0×')
    expect(calls()).toHaveLength(1)

    await zoomSlider().trigger('change')
    await vi.advanceTimersByTimeAsync(299)
    expect(calls()).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(1)
    expect(calls()).toHaveLength(2)
    expect(lastCrop()).toEqual({ x: 0, y: 0, zoom: 2 })
  })

  it('leaves an arrow key on the slider to the slider: the tile does not move, and the step it makes is made 300 ms later', async () => {
    await picked(WIDE)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    // The slider is a sibling of the tile, so the key never reaches the tile's handler.
    const event = await key('ArrowRight', {}, zoomSlider().element as HTMLElement)
    expect(event.defaultPrevented).toBe(false)
    expect(tile().dataset.cropX).toBe('0.000')

    // What a browser does after the key: the value steps and `input` and `change` follow.
    await setZoom(1.1)
    await zoomSlider().trigger('change')
    await vi.advanceTimersByTimeAsync(300)
    expect(calls()).toHaveLength(2)
    expect(lastCrop()).toEqual({ x: 0, y: 0, zoom: 1.1 })
  })

  it('keeps an offset on an axis that still has room, and zeroes an axis that lost its room when the zoom goes back', async () => {
    await picked(WIDE)
    await setZoom(2)
    for (let press = 0; press < 5; press++) await key('ArrowDown')
    expect(tile().dataset.cropY).toBe('0.500')

    await setZoom(1)
    expect(tile().dataset.cropY).toBe('0.000')
  })

  it('keeps the zoom through a drag and through an arrow key', async () => {
    await picked()
    await setZoom(2)

    await drag(40)
    expect(calls()).toHaveLength(2)
    expect(lastCrop().zoom).toBe(2)
    expect(lastCrop().x).toBeCloseTo(0.444, 2)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await key('ArrowRight')
    await vi.advanceTimersByTimeAsync(300)
    expect(calls()).toHaveLength(3)
    expect(lastCrop().zoom).toBe(2)
    expect(lastCrop().x).toBeCloseTo(0.544, 2)
  })

  it('makes the tile take the touch for both axes above zoom 1, and only the axis with room at zoom 1', async () => {
    await picked(WIDE)
    expect(tile().className).toContain('touch-pan-y')

    await setZoom(2)
    expect(tile().className).toContain('touch-none')
    expect(tile().className).not.toContain('touch-pan-y')
  })

  it('shows the zoomed picture in the tile: 250 % wide, 200 % high, offset to the centre', async () => {
    await picked(WIDE)
    await setZoom(2)

    expect(img().style.width).toBe('250%')
    expect(img().style.height).toBe('200%')
    expect(img().style.left).toBe('-75%')
    expect(img().style.top).toBe('-50%')
    expect(shownRect(WIDE)).toEqual({
      x: expect.closeTo(600, 1),
      y: expect.closeTo(250, 1),
      width: expect.closeTo(800, 1),
      height: expect.closeTo(500, 1),
    })
  })

  it('puts the tile and the slider back to the held zoom when the WebP of a zoom cannot be made', async () => {
    await picked()
    toCardWebp.mockRejectedValue(new ImageConversionError())

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    await setZoom(2)
    await zoomSlider().trigger('change')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()

    expect(tile().dataset.cropZoom).toBe('1.000')
    expect((zoomSlider().element as HTMLInputElement).value).toBe('1')
    expect(zoomText()).toBe('Passt')
    expect(page.text()).toContain('Dein Browser kann das Bild nicht umwandeln')
    expect(page.emitted('update:modelValue')).toHaveLength(1)
  })

  it('starts a second pick at fits, and the drag after it stays at the zoom of 1', async () => {
    await picked()
    await setZoom(2)
    const second = new File(['y'], 'second.png', { type: 'image/png' })

    toCardWebp.mockResolvedValue({ blob: blobOf(200), ...WIDE })
    await pick(second)
    expect(tile().dataset.cropZoom).toBe('1.000')
    expect(zoomText()).toBe('Passt')
    expect(calls().at(-1)).toEqual([second])

    await drag(6)
    // CENTRE_CROP has no zoom key: the crop after a pick is the centre crop at zoom 1.
    expect(lastCrop()).toEqual({ x: expect.closeTo(0.4, 6), y: 0 })
    expect(CENTRE_CROP).not.toHaveProperty('zoom')
  })

  it.each([
    [1, 'Passt'],
    [1.5, '1,5×'],
    [3, '3,0×'],
  ])('says %s as „%s“', async (zoom, text) => {
    await picked()

    await setZoom(zoom)

    expect(zoomText()).toBe(text)
  })
})
