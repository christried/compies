import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'

// The Volume's read and write (#1024, spec #1029 § Volume): `useSound().volumes` and `setVolume`, which the Sound panel and the Profil card
// (0.25-5) both use. The rules of the storage are tested in test/unit/volume.test.ts; here the composable: its stored read, a write that every
// reader sees at once and that the storage keeps, and blocked storage.

const KEYS = ['compies-volume-general', 'compies-volume-emotes', 'compies-volume-clip']

/** A component that reads the levels and hands back the composable. */
async function mountReader() {
  let sound!: ReturnType<typeof useSound>
  const Reader = defineComponent({
    setup() {
      sound = useSound()
      return () => h('p', `${sound.volumes.value.general}/${sound.volumes.value.emotes}/${sound.volumes.value.clip}`)
    },
  })
  const wrapper = await mountSuspended(Reader)
  await flushPromises()
  return { wrapper, sound: () => sound }
}

function clearStorage() {
  for (const key of KEYS) localStorage.removeItem(key)
}

describe('useSound().volumes', () => {
  beforeEach(() => {
    clearStorage()
    // A fresh app state, as after a reload.
    useState('sound-volumes').value = { general: 100, emotes: 100, clip: 100 }
  })
  afterEach(() => {
    vi.restoreAllMocks()
    clearStorage()
  })

  it('starts at 100 / 100 / 100 with nothing stored', async () => {
    const { wrapper } = await mountReader()
    expect(wrapper.text()).toBe('100/100/100')
  })

  it('reads the levels this browser stored, and 100 for one that is no level', async () => {
    localStorage.setItem('compies-volume-general', '40')
    localStorage.setItem('compies-volume-emotes', '250')
    localStorage.setItem('compies-volume-clip', '0')

    const { wrapper } = await mountReader()

    expect(wrapper.text()).toBe('40/100/0')
  })

  it('changes a level for every reader at once and keeps it in the storage', async () => {
    const first = await mountReader()
    const second = await mountReader()

    first.sound().setVolume('clip', 35)
    await flushPromises()

    expect(second.wrapper.text()).toBe('100/100/35')
    expect(localStorage.getItem('compies-volume-clip')).toBe('35')
  })

  it('keeps a written level whole and within 0 to 100', async () => {
    const { sound } = await mountReader()

    sound().setVolume('general', 140)
    sound().setVolume('emotes', -3)
    sound().setVolume('clip', 33.4)

    expect(sound().volumes.value).toEqual({ general: 100, emotes: 0, clip: 33 })
  })

  it('keeps a change until the reload when the storage is blocked, without an error', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    const { wrapper, sound } = await mountReader()
    expect(wrapper.text()).toBe('100/100/100')

    expect(() => sound().setVolume('general', 20)).not.toThrow()
    await flushPromises()

    expect(wrapper.text()).toBe('20/100/100')
    const another = await mountReader()
    expect(another.wrapper.text()).toBe('20/100/100')
  })

  it('keeps the levels while Sound is off', async () => {
    const { sound } = await mountReader()
    sound().setVolume('emotes', 60)

    sound().toggle()

    expect(sound().enabled.value).toBe(false)
    expect(sound().volumes.value.emotes).toBe(60)
    sound().toggle()
  })
})
