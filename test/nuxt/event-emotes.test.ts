import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { RoomSocketOptions } from '~/utils/event/room-socket'
import { EMOTE_COOLDOWN_MS, EMOTE_PAGE_WAIT_MS } from '~~/shared/emote'
import { envelope, type RoomMessage } from '~~/shared/realtime'
import { defaultSettings } from '~~/shared/settings'
import { kitty, signInAs } from './auth'
import { restoreScreen, stubScreen, viewWithSessions } from './event-page'
import { ENDED, FIRST, members, SESSION, STARTED, team } from './event-page-states'
import type { RoundGame } from '~~/shared/game'
import type { ClipView } from '~~/shared/stage'

// Emotes on the Event page (#668, spec #719 § C; #1027, spec #1029 § Flying Emotes): the four buttons, the two-second wait, and the flight of an `emote.sent` across the page
// with its sender's Profile picture. The room is a fake socket the test opens and sends messages on, as event-presence.test.ts has it; jsdom has no layout and no Web
// Animations, so `Element.animate` is a stub.

const { sockets, createRoomSocket } = vi.hoisted(() => {
  const sockets: { options: RoomSocketOptions, close: ReturnType<typeof vi.fn>, reconnect: ReturnType<typeof vi.fn>, send: ReturnType<typeof vi.fn> }[] = []
  return {
    sockets,
    createRoomSocket: vi.fn((options: RoomSocketOptions) => {
      const socket = { options, close: vi.fn(), reconnect: vi.fn(), send: vi.fn() }
      sockets.push(socket)
      return socket
    }),
  }
})
mockNuxtImport('createRoomSocket', () => createRoomSocket)

let testNumber = 0
const served = { event: 0, activity: 0, room: 0 }

interface Setup { host?: boolean, finished?: boolean, clip?: ClipView, running?: boolean, skipAnimateClear?: boolean }

/** What the Event read carries now: a test that sets `reading.clip` after the mount and says `event.changed` has the Clip arrive with the refetch. */
const reading: { clip?: ClipView } = {}

/** An Event with a board (Larsi in team 1, Kitty and Sanne on the Tribüne), or a finished one, with a live room and every endpoint counted. */
async function mountLive({ host = false, finished = false, clip, running = !!clip, skipAnimateClear = false }: Setup = {}) {
  testNumber += 1
  const slug = `emotes-${testNumber}`
  reading.clip = clip
  // A Clip is up in a running Event (#769): the Event read carries it.
  const sessions = finished ? [SESSION(1, FIRST, { startedAt: STARTED, endedAt: ENDED })] : running ? [SESSION(1, FIRST, { startedAt: STARTED })] : [SESSION(1, FIRST)]
  registerEndpoint(`/api/e/${slug}`, {
    method: 'GET',
    handler: () => {
      served.event += 1
      return viewWithSessions(slug, sessions, 0, {
        event: { phase: finished ? 'finished' : running ? 'running' : 'poll', isHost: host },
        settings: defaultSettings(),
        teams: [team(1), team(2)],
        members: members({ larsi: { zone: 'team', team: 1 } }),
        ...(running ? { runningSessionId: `session-${slug}-0` } : {}),
        ...(reading.clip ? { clip: reading.clip } : {}),
      })
    },
  })
  // The Chat's read (#765): a phone's Chat view reads it on opening.
  registerEndpoint(`/api/e/${slug}/messages`, { method: 'GET', handler: () => ({ messages: [], next: null }) })
  registerEndpoint(`/api/e/${slug}/activity`, {
    method: 'GET',
    handler: () => {
      served.activity += 1
      return { entries: [], next: null }
    },
  })
  registerEndpoint(`/api/e/${slug}/room`, {
    method: 'POST',
    handler: () => {
      served.room += 1
      return { url: 'https://rt.test', room: `event-id-${slug}`, token: 'token' }
    },
  })
  const page = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body })
  await vi.waitFor(() => expect(sockets.length).toBeGreaterThan(0))
  await settle()
  // What the page animated while it mounted (the avatars pop) is not what these tests ask about.
  if (!skipAnimateClear) vi.mocked(Element.prototype.animate).mockClear()
  return page
}

type Page = Awaited<ReturnType<typeof mountLive>>
const lastSocket = () => sockets[sockets.length - 1]!
const open = () => lastSocket().options.onOpen()
const say = (message: RoomMessage) => lastSocket().options.onMessage(JSON.stringify(envelope(message, Date.now())))
const settle = () => new Promise(resolve => setTimeout(resolve))
const sent = () => lastSocket().send.mock.calls.map(([text]) => String(text)).filter(text => text.includes('emote.send'))

const bar = (page: Page) => page.find('[role="toolbar"][aria-label="Emotes"]')
const buttons = (page: Page) => bar(page).findAll('button')

const kart: RoundGame = { id: 'g-kart', name: 'Kart', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }
/** A Clip that is running now by the page's own clock: started a second ago, 30 s long. */
function runningClip(): ClipView {
  const now = Date.now()
  return { drawId: 'd1', startAt: new Date(now - 1000).toISOString(), endsAt: new Date(now + 29_000).toISOString(), game: kart }
}
const clipSection = () => document.querySelector('section[aria-label^="Clip"]')

// The phone's button (#768) sits outside the row; the sheet it opens is teleported to the body, so it is found in the document.
const phoneButton = (page: Page) => page.find('button[aria-label="Emotes"][aria-haspopup="dialog"]')
const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]')
const sheetButtons = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] [role="group"] button')]

describe.each([{ host: false }, { host: true }])('Emotes on the Game board, Host $host', ({ host }) => {
  const realAnimate = Element.prototype.animate

  beforeEach(() => {
    signInAs(kitty)
    stubScreen(true)
    sockets.length = 0
    served.event = served.activity = served.room = 0
    useRuntimeConfig().public.realtimeUrl = 'https://rt.test'
    // An animation that does not end by itself: the flight stays in the document for the test to look at.
    Element.prototype.animate = vi.fn(() => ({ finished: new Promise<void>(() => {}), cancel() {} })) as unknown as typeof Element.prototype.animate
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    Element.prototype.animate = realAnimate
    useRuntimeConfig().public.realtimeUrl = ''
    restoreScreen()
    document.body.innerHTML = ''
  })

  it('sends one emote.send for a tap', async () => {
    const page = await mountLive({ host })
    open()

    await buttons(page)[0]!.trigger('click')

    expect(sent()).toEqual([JSON.stringify({ type: 'emote.send', emote: 'clap' })])
  })

  it('sends nothing while the socket is not open, with no error, and the wait shows all the same', async () => {
    const page = await mountLive({ host })
    const error = vi.spyOn(console, 'error')

    await buttons(page)[0]!.trigger('click')

    expect(sent()).toEqual([])
    expect(error).not.toHaveBeenCalled()
    expect(buttons(page)[0]!.attributes('aria-disabled')).toBe('true')
  })

  it('waits EMOTE_PAGE_WAIT_MS after a tap (the room\'s two seconds and a margin): the buttons are aria-disabled and described by „Kurz warten“, the tapped one carries the ring and the others are dimmed', async () => {
    const page = await mountLive({ host })
    open()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    await buttons(page)[1]!.trigger('click')

    for (const [index, button] of buttons(page).entries()) {
      expect(button.attributes('aria-disabled')).toBe('true')
      const reason = document.getElementById(button.attributes('aria-describedby') ?? '')
      expect(reason?.textContent?.trim()).toBe('Kurz warten')
      expect(button.find('circle').exists()).toBe(index === 1)
      expect(button.classes().includes('opacity-60')).toBe(index !== 1)
    }

    // A tap on any button inside the wait sends nothing.
    await buttons(page)[1]!.trigger('click')
    await buttons(page)[3]!.trigger('click')
    expect(sent()).toHaveLength(1)

    // The room's two seconds are over, the page's wait (the room's and a margin, #848) is not: a tap now could arrive early and be dropped by the room.
    vi.advanceTimersByTime(EMOTE_COOLDOWN_MS)
    await settle2()
    expect(buttons(page)[0]!.attributes('aria-disabled')).toBe('true')
    await buttons(page)[3]!.trigger('click')
    expect(sent()).toHaveLength(1)

    vi.advanceTimersByTime(EMOTE_PAGE_WAIT_MS - EMOTE_COOLDOWN_MS - 1)
    await settle2()
    expect(buttons(page)[0]!.attributes('aria-disabled')).toBe('true')

    vi.advanceTimersByTime(1)
    await settle2()
    for (const button of buttons(page)) {
      expect(button.attributes('aria-disabled')).toBeUndefined()
      expect(button.attributes('aria-describedby')).toBeUndefined()
      expect(button.find('circle').exists()).toBe(false)
      expect(button.classes()).not.toContain('opacity-60')
    }
    expect(page.text()).not.toContain('Kurz warten')
    await buttons(page)[3]!.trigger('click')
    expect(sent()).toHaveLength(2)
  })

  describe('on a phone', () => {
    beforeEach(() => stubScreen(false))

    it('during the wait a tap on the phone button opens nothing and sends nothing; after the cooldown it opens again', async () => {
      const page = await mountLive({ host })
      open()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

      await phoneButton(page).trigger('click')
      sheetButtons()[1]!.click()
      await settle2()
      const exit = 300 // the sheet's exit: its fallback timer runs 270 ms (#348), and the wait started with the pick
      vi.advanceTimersByTime(exit)
      await settle2()
      expect(sheet()).toBeNull()
      expect(sent()).toHaveLength(1)

      await phoneButton(page).trigger('click')
      await settle2()
      expect(sheet()).toBeNull()
      expect(sent()).toHaveLength(1)

      vi.advanceTimersByTime(EMOTE_PAGE_WAIT_MS - exit - 1)
      await settle2()
      expect(phoneButton(page).attributes('aria-disabled')).toBe('true')
      vi.advanceTimersByTime(1)
      await settle2()
      expect(phoneButton(page).attributes('aria-disabled')).toBeUndefined()

      await phoneButton(page).trigger('click')
      await settle2()
      expect(sheet()).not.toBeNull()
    })
  })
})

// The Clip's Emote buttons (#1034, spec #1029 stories 48 to 50; 21-spieleabend § ClipOverlay): the same four as on the Game board, in the Clip's bar, and on the card a game
// without a playable video shows in its place. One wait for both bars (`useEmoteWait`), in both directions: a tap in either starts it in both.
describe.each([{ host: false }, { host: true }])('Emotes on the Clip, Host $host', ({ host }) => {
  const realAnimate = Element.prototype.animate

  beforeEach(() => {
    signInAs(kitty)
    stubScreen(true)
    sockets.length = 0
    useRuntimeConfig().public.realtimeUrl = 'https://rt.test'
    Element.prototype.animate = vi.fn(() => ({ finished: new Promise<void>(() => {}), cancel() {} })) as unknown as typeof Element.prototype.animate
    // The IFrame API as a stub: a Clip with a video makes its player, which does nothing here.
    class Player {
      setVolume = vi.fn()
      mute = vi.fn()
      unMute = vi.fn()
      loadVideoById = vi.fn()
      seekTo = vi.fn()
      playVideo = vi.fn()
      destroy = vi.fn()
      getCurrentTime = () => 0
      getPlayerState = () => 2
    }
    window.YT = { Player, PlayerState: { PLAYING: 1, PAUSED: 2 } } as unknown as typeof window.YT
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    Element.prototype.animate = realAnimate
    delete window.YT
    useRuntimeConfig().public.realtimeUrl = ''
    restoreScreen()
    document.body.innerHTML = ''
  })

  const withVideo = (): ClipView => ({ ...runningClip(), game: { ...kart, youtubeId: 'aaaaaaaaaaa' } })
  const clipBar = () => clipSection()!.querySelector<HTMLElement>('[role="toolbar"][aria-label="Emotes"]')
  const clipButtons = () => [...clipBar()!.querySelectorAll<HTMLButtonElement>('button')]
  const boardButtons = (page: Page) => page.find('main').findAll('[role="toolbar"][aria-label="Emotes"] button').map(button => button.element as HTMLButtonElement)
  const waiting = (buttons: HTMLButtonElement[]) => buttons.map(button => button.getAttribute('aria-disabled'))
  const ringOn = (buttons: HTMLButtonElement[]) => buttons.map(button => button.querySelector('circle[stroke-dasharray]') !== null)

  it('leaves the board\'s bar waiting when the Clip is closed in the middle of the wait', async () => {
    const page = await mountLive({ host, clip: withVideo() })
    open()

    clipButtons()[0]!.click()
    await settle()
    const close = [...clipSection()!.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === 'Für mich schließen')!
    close.click()
    await vi.waitFor(() => expect(clipSection()).toBeNull())

    expect(waiting(boardButtons(page))).toEqual(['true', 'true', 'true', 'true'])
    expect(ringOn(boardButtons(page))).toEqual([true, false, false, false])
    boardButtons(page)[1]!.click()
    await settle()
    expect(sent()).toHaveLength(1)
  })

  it('opens a Clip in the middle of a wait begun on the board with its buttons waiting, and the ring there starts part-way', async () => {
    const page = await mountLive({ host, running: true })
    open()
    boardButtons(page)[1]!.click()
    await settle()
    expect(clipSection()).toBeNull()

    reading.clip = withVideo()
    say({ type: 'event.changed' })
    await vi.waitFor(() => expect(clipBar()).not.toBeNull())
    await settle()

    expect(waiting(clipButtons())).toEqual(['true', 'true', 'true', 'true'])
    expect(ringOn(clipButtons())).toEqual([false, true, false, false])
    const call = vi.mocked(Element.prototype.animate).mock.calls.at(vi.mocked(Element.prototype.animate).mock.contexts.indexOf(clipButtons()[1]!.querySelector('circle')!))!
    const options = call[1] as KeyframeAnimationOptions
    expect(options.duration).toBe(EMOTE_PAGE_WAIT_MS)
    expect(options.delay).toBeLessThan(0)
    clipButtons()[0]!.click()
    await settle()
    expect(sent()).toHaveLength(1)
  })

  it('sends nothing while the socket is not open, with no error, and the wait shows all the same', async () => {
    await mountLive({ host, clip: withVideo() })
    const error = vi.spyOn(console, 'error')

    clipButtons()[0]!.click()
    await settle()

    expect(sent()).toEqual([])
    expect(error).not.toHaveBeenCalled()
    expect(waiting(clipButtons())).toEqual(['true', 'true', 'true', 'true'])
  })
})

/** Lets Vue and the promises of a test with fake timers run: `settle` waits on a timer, which they stop. */
const settle2 = async () => {
  for (let round = 0; round < 3; round += 1) await Promise.resolve()
  await nextTick()
}
