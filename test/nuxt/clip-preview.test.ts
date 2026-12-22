import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import ClipPreview from '~/components/library/ClipPreview.vue'
import type { YouTubePlayerOptions } from '~/utils/common/youtube'
import { VOLUME_DEFAULTS, VOLUME_KEYS } from '~/utils/sound/volume'
import { setLevel } from './cue-harness'

// The clip preview of the game form (#141) drives a YouTube player of its own, so it plays at the Clip's level of the Volume too (#1024):
// general × Clip once the player is ready, and a changed level while it plays. It has no duck. The player is a stub that records its volumes.

let volumes: number[] = []
let options: YouTubePlayerOptions | undefined

function clearLevels() {
  for (const key of Object.values(VOLUME_KEYS)) localStorage.removeItem(key)
  useState('sound-volumes').value = { ...VOLUME_DEFAULTS }
  useState('sound-volumes-loaded').value = false
}

async function mountReady() {
  const preview = await mountSuspended(ClipPreview, { props: { videoId: 'abcdefghijk', start: 10, length: 30 }, attachTo: document.body })
  await flushPromises()
  options!.events.onReady?.()
  await flushPromises()
  return preview
}

describe('the clip preview\'s volume (#1024)', () => {
  beforeEach(() => {
    clearLevels()
    volumes = []
    options = undefined
    class Player {
      constructor(_element: HTMLElement, given: YouTubePlayerOptions) {
        options = given
      }

      setVolume = (volume: number) => void volumes.push(volume)
      getDuration = () => 120
      cueVideoById = () => {}
      stopVideo = () => {}
      destroy = () => {}
    }
    window.YT = { Player } as unknown as typeof window.YT
  })

  afterEach(() => {
    delete window.YT
    clearLevels()
    document.body.innerHTML = ''
  })

  it('lies on a ground that is dark in both looks, not on the ink, which is cream in Dunkel', async () => {
    const preview = await mountReady()
    const ground = preview.get('[role="group"]')
    expect(ground.classes()).toContain('bg-edge')
    expect(ground.classes()).not.toContain('bg-ink')
    preview.unmount()
  })

  it('plays at 100 at the defaults, as before', async () => {
    const preview = await mountReady()
    expect(volumes).toEqual([100])
    preview.unmount()
  })

  it('plays at general × Clip once the player is ready', async () => {
    localStorage.setItem('compies-volume-general', '50')
    localStorage.setItem('compies-volume-clip', '60')

    const preview = await mountReady()

    expect(volumes.at(-1)).toBe(30)
    preview.unmount()
  })

  it('follows a level that changes while it plays', async () => {
    const preview = await mountReady()

    await setLevel('clip', 40)
    expect(volumes.at(-1)).toBe(40)

    await setLevel('general', 50)
    expect(volumes.at(-1)).toBe(20)
    preview.unmount()
  })

  it('gives a player that is not ready yet no volume', async () => {
    const preview = await mountSuspended(ClipPreview, { props: { videoId: 'abcdefghijk', start: 10, length: 30 }, attachTo: document.body })
    await flushPromises()

    await setLevel('clip', 40)

    expect(volumes).toEqual([])
    preview.unmount()
  })
})
