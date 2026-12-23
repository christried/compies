import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ClipOverlay from '~/components/rounds/ClipOverlay.vue'
import { clipDuckKey } from '~/composables/sound/useClipDuck'
import { CLIP_VOLUME, DUCK_DOWN_MS, DUCK_STEP_MS, DUCK_UP_MS, DUCK_VOLUME, createClipDuck, type ClipDuck } from '~/utils/sound/clip-duck'
import { CUE_LENGTHS } from '~/utils/sound/cue-lengths'
import type { ClipView } from '~~/shared/stage'
import type { RoundGame } from '~~/shared/game'
import { restoreScreen, stubScreen } from './event-page'

// The synced clip (#230, 04-motion § Clip overlay and § Synchronised moments): the YouTube player started at the second every device
// is at, the sound rules of a desktop and a phone, what stays on this device (mute, close), the Host's skip, and the game's card when
// the game has no video. The IFrame API is a stub that records what the overlay asks of it; the server's clock is a variable.

const START = Date.UTC(2090, 10, 7, 20, 0, 0)
const iso = (ms: number) => new Date(ms).toISOString()

const halo: RoundGame = { id: 'g-halo', name: 'Halo', imageUrl: null, youtubeId: 'aaaaaaaaaaa', clipStart: 90, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }
const kart: RoundGame = { ...halo, id: 'g-kart', name: 'Kart', youtubeId: null }
const clipOf = (game: RoundGame = halo): ClipView => ({ drawId: 'd1', startAt: iso(START), endsAt: iso(START + game.clipLength * 1000), game })

interface PlayerStub {
  options: { videoId: string, playerVars: Record<string, number>, events: { onReady?: () => void, onStateChange?: (event: { data: number }) => void, onAutoplayBlocked?: () => void, onError?: () => void } }
  loadVideoById: ReturnType<typeof vi.fn>
  seekTo: ReturnType<typeof vi.fn>
  mute: ReturnType<typeof vi.fn>
  unMute: ReturnType<typeof vi.fn>
  setVolume: ReturnType<typeof vi.fn>
  playVideo: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
  getCurrentTime: ReturnType<typeof vi.fn>
  getPlayerState: ReturnType<typeof vi.fn>
  /** The iframe the API put in place of the host element, as in production. */
  iframe: HTMLIFrameElement
}
let players: PlayerStub[]
let serverMs: number
let page: Awaited<ReturnType<typeof mountSuspended>> | undefined
let skip: ReturnType<typeof vi.fn<() => Promise<boolean>>>
let fetched: unknown[]

function stubYouTube() {
  class Player {
    options: PlayerStub['options']
    loadVideoById = vi.fn()
    seekTo = vi.fn()
    mute = vi.fn()
    unMute = vi.fn()
    setVolume = vi.fn()
    playVideo = vi.fn()
    destroy = vi.fn()
    getCurrentTime = vi.fn(() => 0)
    getPlayerState = vi.fn(() => 2)
    iframe: HTMLIFrameElement
    constructor(element: HTMLElement, options: PlayerStub['options']) {
      this.options = options
      // The API replaces the element it is given by an iframe.
      this.iframe = document.createElement('iframe')
      element.replaceWith(this.iframe)
      players.push(this as unknown as PlayerStub)
    }
  }
  window.YT = { Player, PlayerState: { PLAYING: 1, PAUSED: 2 } } as unknown as typeof window.YT
}

/** `stubChildren`: the child components keep the tag and classes the overlay writes on them and drop their own output (#546).
 * `vetoBarShown`: a Veto bar shows beside the Clip (#584); the default is the case the sideways layout was made for (#550). */
async function mount(clip: ClipView, { isHost = false, desktop = true, stubChildren = false, vetoBarShown = true, duck, emotes = false }: { isHost?: boolean, desktop?: boolean, stubChildren?: boolean, vetoBarShown?: boolean, duck?: ClipDuck, emotes?: boolean } = {}) {
  stubScreen(desktop)
  // `duck`: the Event page's one duck (#670), provided as the page does; without it the overlay has the no-op one.
  const global = {
    ...(stubChildren ? { stubs: { AppButton: true, IconButton: true, SoundButton: true, GameCard: true, EmoteBar: true } } : {}),
    ...(duck ? { provide: { [clipDuckKey as symbol]: duck } } : {}),
  }
  // The page keeps the closed state, keyed by the draw (#956): here the wrapper stands in for it, closing on `close`.
  page = await mountSuspended(ClipOverlay, { props: { clip, isHost, serverNow: () => serverMs, skip, vetoBarShown, closed: false, emotes, onClose: () => void page!.setProps({ closed: true }) }, global })
  await flushPromises()
  return page
}

/** „Zum Video“ (#956): the page opens the Clip again on this device. */
async function reopen() {
  await page!.setProps({ closed: false })
  await flushPromises()
}

/** The player is ready: the overlay now loads the video. */
async function ready(player = players[0]!) {
  player.options.events.onReady?.()
  await flushPromises()
}

/** Moves the server's clock and lets the overlay's tick see it. */
async function passTime(ms: number) {
  serverMs += ms
  vi.advanceTimersByTime(ms)
  await flushPromises()
}

/** The overlay's buttons: the name a User hears (the icon buttons' aria-label, else the text). */
const buttons = () => [...(page?.element.querySelectorAll('button') ?? [])].map(element => ({ element, name: element.getAttribute('aria-label') ?? element.textContent?.replace(/\s+/g, ' ').trim() ?? '' }))
const labels = () => buttons().map(button => button.name)
/** Clicks the button with this name. The timers are fake here, so not event-page.ts's clickIconButton. */
async function press(label: string) {
  const button = buttons().find(candidate => candidate.name === label)
  expect(button, label).toBeDefined()
  button!.element.click()
  await flushPromises()
}
/** The Sound panel the bar's button opened (#1110): a popover in the body. */
const soundPanel = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Ton"]')
/** Opens the panel by the button of this name, flips „Ton“ and closes the panel again. */
async function flipSound(name: 'Ton an' | 'Ton aus') {
  await press(name)
  soundPanel()!.querySelector<HTMLElement>('[role="switch"]')!.click()
  await flushPromises()
  soundPanel()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await flushPromises()
}
function resetSound() {
  useState('sound-enabled').value = true
  useState('sound-volumes').value = { general: 100, emotes: 100, clip: 100 }
}
const text = () => page!.text().replace(/\s+/g, ' ')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  players = []
  serverMs = START
  skip = vi.fn(() => Promise.resolve(true))
  fetched = []
  stubYouTube()
  // Nothing may be sent by a device-only action: any request is recorded.
  vi.stubGlobal('$fetch', (...args: unknown[]) => {
    fetched.push(args)
    return Promise.resolve({})
  })
  try {
    localStorage.removeItem('compies-sound')
  }
  catch {
    // Storage blocked: the default (sound on) stands.
  }
  resetSound()
})

afterEach(() => {
  page?.unmount()
  page = undefined
  restoreScreen()
  delete window.YT
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the video', () => {
  it('starts at the clip\'s start second at the start, and stops at the clip\'s last second', async () => {
    await mount(clipOf())
    await ready()

    expect(players).toHaveLength(1)
    expect(players[0]!.options.videoId).toBe('aaaaaaaaaaa')
    expect(players[0]!.loadVideoById).toHaveBeenCalledWith({ videoId: 'aaaaaaaaaaa', startSeconds: 90, endSeconds: 120 })
  })

  it('lands a late joiner on the second everybody else is at', async () => {
    serverMs = START + 12_500
    await mount(clipOf())
    await ready()

    expect(players[0]!.loadVideoById).toHaveBeenCalledWith({ videoId: 'aaaaaaaaaaa', startSeconds: 102.5, endSeconds: 120 })
  })

  // #959: the read carries a spin's Clip from the stop on, 1.5 s before its start; every device opens it at the start by the server clock.
  it('shows nothing before its start, and opens at the start instant against the server clock, playing from the start second', async () => {
    serverMs = START - 1500
    await mount(clipOf())

    expect(page!.find('section').exists()).toBe(false)
    expect(players).toHaveLength(0)
    expect(page!.emitted('shown')).toEqual([[false]])

    await passTime(1499)
    expect(page!.find('section').exists()).toBe(false)
    expect(players).toHaveLength(0)

    await passTime(1)
    expect(page!.find('section').exists()).toBe(true)
    expect(page!.emitted('shown')).toEqual([[false], [true]])
    await ready()
    expect(players).toHaveLength(1)
    expect(players[0]!.loadVideoById).toHaveBeenCalledWith({ videoId: 'aaaaaaaaaaa', startSeconds: 90, endSeconds: 120 })
  })

  it('opens a game without a video at its start too: its card, and nothing before it', async () => {
    serverMs = START - 1500
    await mount(clipOf(kart))
    expect(text()).not.toContain('Kart')

    await passTime(1500)

    expect(page!.find('section').exists()).toBe(true)
    expect(text()).toContain('Kart')
  })

  it('seeks once when the player is more than a second off after 3 s of playback', async () => {
    await mount(clipOf())
    await ready()
    const player = players[0]!
    player.options.events.onStateChange?.({ data: 1 })
    player.getCurrentTime.mockReturnValue(90)

    await passTime(3000)
    expect(player.seekTo).toHaveBeenCalledWith(93, true)

    // Only once: more states and more time seek no more.
    player.options.events.onStateChange?.({ data: 1 })
    await passTime(5000)
    expect(player.seekTo).toHaveBeenCalledTimes(1)
  })

  it('leaves a player that is within a second alone', async () => {
    await mount(clipOf())
    await ready()
    const player = players[0]!
    player.options.events.onStateChange?.({ data: 1 })
    player.getCurrentTime.mockReturnValue(92.4)

    await passTime(3000)

    expect(player.seekTo).not.toHaveBeenCalled()
  })

  it('closes by itself at the end instant, without a refetch, and lets the player go', async () => {
    await mount(clipOf())
    await ready()
    expect(page!.find('section').exists()).toBe(true)

    await passTime(29_900)
    expect(page!.find('section').exists()).toBe(true)
    await passTime(100)

    expect(page!.find('section').exists()).toBe(false)
    expect(players[0]!.destroy).toHaveBeenCalled()
  })

  it('does not open a clip that has run out already', async () => {
    serverMs = START + 31_000
    await mount(clipOf())

    expect(page!.find('section').exists()).toBe(false)
    expect(players).toHaveLength(0)
  })
})

describe('the sound', () => {
  it('plays muted and shows „Ton aktivieren“ when the browser blocks the start with sound', async () => {
    await mount(clipOf())
    await ready()
    serverMs += 400

    players[0]!.options.events.onAutoplayBlocked?.()
    await flushPromises()

    expect(players[0]!.mute).toHaveBeenCalled()
    expect(players[0]!.loadVideoById).toHaveBeenLastCalledWith({ videoId: 'aaaaaaaaaaa', startSeconds: 90.4, endSeconds: 120 })
    expect(text()).toContain('Ton aktivieren')
    expect(text()).toContain('Dein Browser hat den Ton blockiert')
  })

  it('does the same when the player is not PLAYING after about a second', async () => {
    await mount(clipOf())
    await ready()

    await passTime(1000)

    expect(players[0]!.mute).toHaveBeenCalled()
    expect(text()).toContain('Ton aktivieren')
  })

  it('does not fall back when the player started in time', async () => {
    await mount(clipOf())
    await ready()
    players[0]!.options.events.onStateChange?.({ data: 1 })

    await passTime(1500)

    expect(players[0]!.mute).not.toHaveBeenCalled()
    expect(text()).not.toContain('Ton aktivieren')
  })

  // The page's first gesture (#533, useSoundUnlock) also counts for the Clip: `sound-gestured` is the page's flag.
  describe('after the page\'s first gesture', () => {
    afterEach(() => {
      clearNuxtState('sound-gestured')
    })

    it('starts a phone\'s Clip with sound, with no button', async () => {
      useState('sound-gestured').value = true
      await mount(clipOf(), { desktop: false })
      await ready()

      expect(players[0]!.unMute).toHaveBeenCalled()
      expect(players[0]!.mute).not.toHaveBeenCalled()
      expect(labels()).not.toContain('Ton aktivieren')
    })

    it('still falls back to muted with „Ton aktivieren“ when the phone\'s browser blocks that start', async () => {
      useState('sound-gestured').value = true
      await mount(clipOf(), { desktop: false })
      await ready()

      players[0]!.options.events.onAutoplayBlocked?.()
      await flushPromises()

      expect(players[0]!.mute).toHaveBeenCalled()
      expect(labels()).toContain('Ton aktivieren')
    })

    it('unmutes a phone\'s open Clip that offers „Ton aktivieren“, with no press', async () => {
      await mount(clipOf(), { desktop: false })
      await ready()
      expect(labels()).toContain('Ton aktivieren')
      expect(players[0]!.unMute).not.toHaveBeenCalled()

      useState('sound-gestured').value = true
      await flushPromises()

      expect(players[0]!.unMute).toHaveBeenCalled()
      expect(labels()).not.toContain('Ton aktivieren')
    })

    it('leaves a desktop\'s blocked Clip as it is: its own button only', async () => {
      await mount(clipOf())
      await ready()
      players[0]!.options.events.onAutoplayBlocked?.()
      await flushPromises()
      expect(labels()).toContain('Ton aktivieren')
      players[0]!.unMute.mockClear()

      useState('sound-gestured').value = true
      await flushPromises()

      expect(players[0]!.unMute).not.toHaveBeenCalled()
      expect(labels()).toContain('Ton aktivieren')
    })
  })
})

describe('what stays on this device', () => {
  it('closes the clip for this device only: nothing is sent, and the player is let go', async () => {
    await mount(clipOf(), { isHost: true })
    await ready()

    await press('Für mich schließen')

    expect(page!.find('section').exists()).toBe(false)
    expect(players[0]!.destroy).toHaveBeenCalled()
    expect(fetched).toEqual([])
    expect(skip).not.toHaveBeenCalled()
  })
})

describe('the Host\'s skip', () => {
  it('is offered to the Host, who sends it for everyone', async () => {
    await mount(clipOf(), { isHost: true })

    expect(labels()).toContain('Clip überspringen')
    await press('Clip überspringen')

    expect(skip).toHaveBeenCalledTimes(1)
  })

  it('is not offered to anyone else', async () => {
    await mount(clipOf(), { isHost: false })

    expect(text()).not.toContain('Clip überspringen')
  })
})

describe('a paused player is resumed (#509)', () => {
  /** A player that has played, as after the start, and that is where the server says it should be. */
  async function playing() {
    await mount(clipOf())
    await ready()
    players[0]!.getCurrentTime.mockImplementation(() => 90 + (serverMs - START) / 1000)
    players[0]!.options.events.onStateChange?.({ data: 1 })
    return players[0]!
  }
  const pause = (player: PlayerStub) => player.options.events.onStateChange?.({ data: 2 })

  it('plays again at the synced second, and sends nothing', async () => {
    const player = await playing()
    serverMs = START + 10_000

    pause(player)

    expect(player.playVideo).toHaveBeenCalledTimes(1)
    expect(player.seekTo).toHaveBeenCalledTimes(1)
    expect(player.seekTo).toHaveBeenCalledWith(100, true)
    expect(player.playVideo.mock.invocationCallOrder[0]).toBeLessThan(player.seekTo.mock.invocationCallOrder[0]!)
    expect(fetched).toEqual([])
    expect(skip).not.toHaveBeenCalled()
  })

  it('leaves the start to the autoplay fallback: a pause before the first PLAYING is not resumed', async () => {
    await mount(clipOf())
    await ready()

    pause(players[0]!)

    expect(players[0]!.playVideo).not.toHaveBeenCalled()
    expect(players[0]!.seekTo).not.toHaveBeenCalled()
  })

  it.each([[3, 'buffering'], [0, 'ended'], [5, 'cued']])('does nothing for state %i (%s)', async (data) => {
    const player = await playing()
    serverMs = START + 10_000

    player.options.events.onStateChange?.({ data })

    expect(player.playVideo).not.toHaveBeenCalled()
    expect(player.seekTo).not.toHaveBeenCalled()
  })

  it('resumes at most once a second: a player that pauses again at once is asked again after the gap, only if it is still paused', async () => {
    const player = await playing()
    pause(player)
    expect(player.playVideo).toHaveBeenCalledTimes(1)

    await passTime(200)
    pause(player)
    expect(player.playVideo).toHaveBeenCalledTimes(1)

    await passTime(800)
    expect(player.playVideo).toHaveBeenCalledTimes(2)
    expect(player.seekTo).toHaveBeenLastCalledWith(91, true)

    // Paused again, but by the time the gap is over it plays: no second ask.
    pause(player)
    player.getPlayerState.mockReturnValue(1)
    await passTime(1000)
    expect(player.playVideo).toHaveBeenCalledTimes(2)

    // After the gap a fresh pause resumes at once.
    player.getPlayerState.mockReturnValue(2)
    pause(player)
    expect(player.playVideo).toHaveBeenCalledTimes(3)
  })

  it('does not resume in the clip\'s last second', async () => {
    const player = await playing()
    serverMs = START + 29_500

    pause(player)

    expect(player.playVideo).not.toHaveBeenCalled()
  })

  it('does not resume once this device closed the clip', async () => {
    const player = await playing()

    await press('Für mich schließen')
    pause(player)

    expect(player.playVideo).not.toHaveBeenCalled()
  })

  it('does not resume after the clip ended by itself', async () => {
    const player = await playing()

    await passTime(30_000)
    pause(player)

    expect(player.playVideo).not.toHaveBeenCalled()
    expect(player.seekTo).not.toHaveBeenCalled()
  })

  it('does not check the drift again after a resume: the check stays one-shot', async () => {
    const player = await playing()
    serverMs = START + 1000
    pause(player)
    expect(player.seekTo).toHaveBeenCalledTimes(1)

    // A PLAYING after the resume arms nothing; the first PLAYING's check finds the player in place.
    player.options.events.onStateChange?.({ data: 1 })
    await passTime(10_000)

    expect(player.seekTo).toHaveBeenCalledTimes(1)
  })
})

// #956: a device that closed the Clip brings it back with „Zum Video“ while it runs. The overlay tells the page when that is
// (`reopenable`); the page opens it again, and it plays from the second everybody is at, with the sound this device chose.
describe('opening it again (#956)', () => {
  const reopenableValues = () => ((page!.emitted('reopenable') ?? []) as boolean[][]).map(args => args[0])

  it('says it can be opened again only once this device closed it, and no more at its end', async () => {
    await mount(clipOf())
    expect(reopenableValues().at(-1)).toBe(false)

    await press('Für mich schließen')
    expect(reopenableValues().at(-1)).toBe(true)

    await passTime(29_900)
    expect(reopenableValues().at(-1)).toBe(true)
    await passTime(100)
    expect(reopenableValues().at(-1)).toBe(false)
  })

  it('does not say so before the Clip\'s start, though closed', async () => {
    serverMs = START - 1500
    await mount(clipOf())
    await page!.setProps({ closed: true })
    await flushPromises()
    expect(reopenableValues().at(-1)).toBe(false)

    await passTime(1500)
    expect(reopenableValues().at(-1)).toBe(true)
  })

  it('opens again at the second everybody is at, with a new player, and says it shows', async () => {
    await mount(clipOf())
    await ready()
    await press('Für mich schließen')
    expect(players[0]!.destroy).toHaveBeenCalled()

    await passTime(10_000)
    await reopen()

    expect(page!.find('section').exists()).toBe(true)
    expect(players).toHaveLength(2)
    await ready(players[1])
    expect(players[1]!.loadVideoById).toHaveBeenCalledWith({ videoId: 'aaaaaaaaaaa', startSeconds: 100, endSeconds: 120 })
    expect(((page!.emitted('shown') ?? []) as boolean[][]).map(args => args[0])).toEqual([true, false, true])
    expect(reopenableValues().at(-1)).toBe(false)
    expect(fetched).toEqual([])
  })

  it('keeps the sound this device chose across the close and the reopen', async () => {
    await mount(clipOf())
    await ready()
    await flipSound('Ton an')
    await press('Für mich schließen')

    await reopen()
    await ready(players[1])

    expect(players[1]!.mute).toHaveBeenCalled()
    expect(players[1]!.unMute).not.toHaveBeenCalled()
    expect(labels()).toContain('Ton aus')
  })

  it('checks the drift again after a reopen, as after a start', async () => {
    await mount(clipOf())
    await ready()
    players[0]!.options.events.onStateChange?.({ data: 1 })
    await press('Für mich schließen')
    await reopen()
    await ready(players[1])
    const player = players[1]!
    player.options.events.onStateChange?.({ data: 1 })
    player.getCurrentTime.mockReturnValue(90)

    await passTime(3000)

    expect(player.seekTo).toHaveBeenCalledWith(93, true)
  })
})

// The Clip gets quieter under a cue (#670, spec #927): the Event page's duck sets the player's volume and nothing else. The duck runs on a clock
// of its own here (the overlay's timers are faked without `performance`), moved in steps of the duck's own pace.
describe('the Clip under a cue (#670)', () => {
  let duckNow: number
  let duck: ClipDuck

  beforeEach(() => {
    duckNow = 0
    duck = createClipDuck({ now: () => duckNow })
  })
  afterEach(() => {
    duck.dispose()
  })

  /** Time passes for the duck's timer, one step at a time. */
  async function duckTime(ms: number) {
    for (let passed = 0; passed < ms; passed += DUCK_STEP_MS) {
      duckNow += DUCK_STEP_MS
      vi.advanceTimersByTime(DUCK_STEP_MS)
    }
    await flushPromises()
  }
  /** What a Member hears of the Clip: the last volume the player was given. */
  const volume = () => players[0]!.setVolume.mock.calls.at(-1)?.[0] as number | undefined
  const settle = (id: 'emo-clap' | 'emo-roar' | 'veto-seal') => CUE_LENGTHS[id].ms + DUCK_UP_MS + 2 * DUCK_STEP_MS

  it.each([['a Member', false], ['the Host', true]])('lowers the volume while a cue sounds and brings it back after: %s', async (_who, isHost) => {
    await mount(clipOf(), { isHost, duck })
    await ready()
    expect(volume()).toBe(CLIP_VOLUME)

    duck.note({ id: 'emo-clap', delayMs: 0 })
    await duckTime(DUCK_DOWN_MS + DUCK_STEP_MS)
    expect(volume()).toBe(DUCK_VOLUME)

    await duckTime(settle('emo-clap'))
    expect(volume()).toBe(CLIP_VOLUME)
  })

  it('starts at the normal volume when nothing sounds', async () => {
    await mount(clipOf(), { duck })
    await ready()

    expect(players[0]!.setVolume.mock.calls).toEqual([[CLIP_VOLUME]])
  })

  it('never mutes or unmutes the player: the sound this device chose stays', async () => {
    await mount(clipOf(), { duck })
    await ready()
    const unmuted = players[0]!.unMute.mock.calls.length

    duck.note({ id: 'veto-seal', delayMs: 0 })
    await duckTime(settle('veto-seal'))

    expect(players[0]!.mute).not.toHaveBeenCalled()
    expect(players[0]!.unMute).toHaveBeenCalledTimes(unmuted)
  })

  it('lowers the volume of a muted Clip too, and leaves it muted', async () => {
    await mount(clipOf(), { duck })
    await ready()
    await flipSound('Ton an')
    const muted = players[0]!.mute.mock.calls.length
    const unmuted = players[0]!.unMute.mock.calls.length

    duck.note({ id: 'emo-haha', delayMs: 0 })
    await duckTime(DUCK_DOWN_MS + DUCK_STEP_MS)

    expect(volume()).toBe(DUCK_VOLUME)
    expect(players[0]!.mute).toHaveBeenCalledTimes(muted)
    expect(players[0]!.unMute).toHaveBeenCalledTimes(unmuted)
  })

  it('lets a phone\'s „Ton aktivieren“ during a duck come in lowered, and the rise goes on', async () => {
    await mount(clipOf(), { desktop: false, duck })
    await ready()
    duck.note({ id: 'emo-roar', delayMs: 0 })
    await duckTime(DUCK_DOWN_MS + DUCK_STEP_MS)
    expect(players[0]!.unMute).not.toHaveBeenCalled()

    await press('Ton aktivieren')

    expect(players[0]!.unMute).toHaveBeenCalled()
    expect(volume()).toBe(DUCK_VOLUME)

    await duckTime(settle('emo-roar'))
    expect(volume()).toBe(CLIP_VOLUME)
  })

  it('gives a player made during a duck the lowered volume as soon as it is ready', async () => {
    duck.note({ id: 'emo-grr', delayMs: 0 })
    await duckTime(DUCK_DOWN_MS + DUCK_STEP_MS)

    await mount(clipOf(), { duck })
    await ready()

    expect(players[0]!.setVolume.mock.calls).toEqual([[DUCK_VOLUME]])
  })

  it('gives a player the Clip closed on this device no more volumes', async () => {
    await mount(clipOf(), { duck })
    await ready()
    duck.note({ id: 'veto-seal', delayMs: 0 })
    await duckTime(DUCK_STEP_MS)

    await press('Für mich schließen')
    const before = players[0]!.setVolume.mock.calls.length
    expect(players[0]!.destroy).toHaveBeenCalled()
    await duckTime(settle('veto-seal'))

    expect(players[0]!.setVolume).toHaveBeenCalledTimes(before)
  })

  it('moves a Clip that is not mounted without calling anything', async () => {
    duck.note({ id: 'veto-seal', delayMs: 0 })
    await duckTime(DUCK_DOWN_MS + DUCK_STEP_MS)

    expect(duck.level).toBe(DUCK_VOLUME)
    expect(players).toEqual([])
  })

  it('mounts without a duck provided: the volume is never set', async () => {
    await mount(clipOf())
    await ready()

    expect(players[0]!.setVolume).not.toHaveBeenCalled()
  })
})
