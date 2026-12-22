import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { RoomSocketOptions } from '~/utils/event/room-socket'
import { EMOTE_COOLDOWN_MS, EMOTE_IDS, EMOTE_PAGE_WAIT_MS, type EmoteId } from '~~/shared/emote'
import { envelope, type RoomMessage } from '~~/shared/realtime'
import { defaultSettings } from '~~/shared/settings'
import { kitty, signInAs } from './auth'
import { LARSI, restoreScreen, SANNE, stubScreen, viewWithSessions } from './event-page'
import { motion } from './motion'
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

const NAMES: Record<EmoteId, string> = { clap: 'Klatschen', tears: 'Freudentränen', angry: 'Wütend', roar: 'Brüller' }
const PICTURES: Record<EmoteId, string> = { clap: '/emotes/emote-klatschen.svg', tears: '/emotes/emote-freudentraenen.svg', angry: '/emotes/emote-wuetend.svg', roar: '/emotes/emote-bruellen.svg' }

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
  // A Clip is up in a running Event (#769): the Event read carries it, as event-clip.test.ts serves one.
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
const emoteSent = (userId: string, emote: EmoteId = 'clap') => say({ type: 'emote.sent', userId, emote, sound: true })
const settle = () => new Promise(resolve => setTimeout(resolve))
const sent = () => lastSocket().send.mock.calls.map(([text]) => String(text)).filter(text => text.includes('emote.send'))

const bar = (page: Page) => page.find('[role="toolbar"][aria-label="Emotes"]')
const buttons = (page: Page) => bar(page).findAll('button')
/** The layer the Emotes fly in, and the Emotes in it: the flights, and under Reduced motion the ones in the corner. */
const sky = () => document.querySelector<HTMLElement>('.layer-emote')!
const flights = () => [...sky().querySelectorAll<HTMLElement>('[data-emote]')]
const flownFor = () => flights().map(flight => flight.getAttribute('data-emote-for')).sort()
/** The picture a test Member comes with (`memberView`). */
const pictureOf = (name: string) => `https://example.com/${name}.png`
/** The calls of the stubbed `animate` that are a flight's path, and the ones on a board avatar's picture. */
const animated = () => vi.mocked(Element.prototype.animate).mock
const pathsFlown = () => animated().calls.filter(([keyframes]) => String((keyframes as Keyframe[])[0]?.transform).startsWith('translateY'))

const kart: RoundGame = { id: 'g-kart', name: 'Kart', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: 2, playersMax: 4, suitabilities: [], price: null, storeUrl: null }
/** A Clip that is running now by the page's own clock, as event-clip.test.ts has it: started a second ago, 30 s long. */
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

  it('has one toolbar of four buttons, one per Emote, and none of them in the Host\'s dock', async () => {
    const page = await mountLive({ host })

    expect(page.findAll('[role="toolbar"][aria-label="Emotes"]')).toHaveLength(1)
    expect(buttons(page).map(button => button.attributes('aria-label'))).toEqual(EMOTE_IDS.map(id => `Emote senden: ${NAMES[id]}`))
    const dockSelector = '[role="toolbar"][aria-label="Host-Steuerung"]'
    const dock = document.querySelector(dockSelector)
    if (host) expect([...dock!.querySelectorAll('button')].filter(button => /emote/i.test(button.getAttribute('aria-label') ?? button.textContent ?? ''))).toHaveLength(0)
    else expect(dock).toBeNull()
  })

  it('shows each button as its picture, which a screen reader skips', async () => {
    const page = await mountLive({ host })

    expect(buttons(page).map(button => button.get('img').attributes('src'))).toEqual(EMOTE_IDS.map(id => PICTURES[id]))
    for (const button of buttons(page)) expect(button.get('img').attributes('alt')).toBe('')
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

  it('sends the tapped Emote: each of the four buttons names its own', async () => {
    const page = await mountLive({ host })
    open()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    for (const [index, id] of EMOTE_IDS.entries()) {
      await buttons(page)[index]!.trigger('click')
      vi.advanceTimersByTime(EMOTE_PAGE_WAIT_MS)
      await settle2()
      expect(sent().at(-1), id).toBe(JSON.stringify({ type: 'emote.send', emote: id }))
    }
    expect(sent()).toHaveLength(EMOTE_IDS.length)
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

  it('flies the Emote of a Member in a team and of one on the Tribüne with the sender\'s Profile picture, for a sender whoever it is', async () => {
    await mountLive({ host })
    open()

    emoteSent(LARSI, 'tears')
    emoteSent(kitty.id, 'roar')
    emoteSent(SANNE, 'angry')
    await settle()

    expect(flights()).toHaveLength(3)
    for (const [id, emote, name] of [[LARSI, 'tears', 'Larsi'], [kitty.id, 'roar', 'Kitty'], [SANNE, 'angry', 'Sanne']] as const) {
      const flight = sky().querySelector<HTMLElement>(`[data-emote-for="${id}"]`)!
      expect(flight.getAttribute('data-emote')).toBe(emote)
      expect([...flight.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual([PICTURES[emote], pictureOf(name)])
    }
    // From 8 px under the window to above it, each on a lane inside the window.
    expect(pathsFlown()).toHaveLength(3)
    for (const [keyframes] of pathsFlown()) expect((keyframes as Keyframe[])[0]!.transform).toBe(`translateY(${window.innerHeight + 8}px)`)
    for (const flight of flights()) {
      const left = Number.parseFloat(flight.style.left)
      expect(left).toBeGreaterThanOrEqual(0)
      expect(left + 64).toBeLessThanOrEqual(window.innerWidth)
    }
  })

  it('flies in a layer over the page that takes no pointer events and that a screen reader skips, and no live region gains text', async () => {
    const page = await mountLive({ host })
    open()
    const live = () => page.findAll('[aria-live], [role="status"]').map(region => region.text())
    const before = live()

    emoteSent(LARSI)
    await settle()

    expect(flights()).toHaveLength(1)
    expect(sky().getAttribute('aria-hidden')).toBe('true')
    expect(sky().classList).toContain('pointer-events-none')
    expect(sky().classList).toContain('fixed')
    expect(sky().closest('[inert]')).toBeNull()
    expect([...sky().querySelectorAll('img')].every(img => img.getAttribute('alt') === '')).toBe(true)
    expect(live()).toEqual(before)
  })

  it('pops the sender\'s avatar on the Game board, and nothing rises above it', async () => {
    const page = await mountLive({ host })
    open()

    emoteSent(LARSI)
    await settle()

    const person = page.find(`[data-user-id="${LARSI}"]`).element
    const pops = animated().calls.filter((_, index) => animated().contexts[index] === person.firstElementChild)
    expect(pops).toHaveLength(1)
    expect(pops[0]![0]).toEqual([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }])
    expect(pops[0]![1]).toMatchObject({ duration: 220, easing: 'cubic-bezier(.34,1.56,.64,1)' })
    // The one Emote is the one in the sky: the board holds none.
    expect(document.querySelectorAll('[data-emote]')).toHaveLength(1)
    expect(page.find('main [data-emote]').exists()).toBe(false)
  })

  it('leaves no element behind once the flight is over', async () => {
    await mountLive({ host })
    open()
    Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} })) as unknown as typeof Element.prototype.animate

    emoteSent(LARSI)
    await settle()

    expect(pathsFlown()).toHaveLength(1)
    await vi.waitFor(() => expect(flights()).toHaveLength(0))
  })

  it('removes the flight 50 ms after its length even where the animation never reports its end', async () => {
    await mountLive({ host })
    open()
    Element.prototype.animate = vi.fn(() => undefined) as unknown as typeof Element.prototype.animate
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    emoteSent(LARSI)
    await settle2()
    expect(flights()).toHaveLength(1)

    vi.advanceTimersByTime(3600 + 50)
    await settle2()
    expect(flights()).toHaveLength(0)
  })

  it('flies every Emote of several at once, and each goes at its own end', async () => {
    await mountLive({ host })
    open()
    let finish: (() => void)[] = []
    Element.prototype.animate = vi.fn((keyframes: Keyframe[]) => {
      let end: () => void = () => {}
      const finished = new Promise<void>(resolve => (end = resolve))
      // The path's end is the flight's: the pop, the sway and the avatar's pop end nothing.
      if (String(keyframes[0]?.transform).startsWith('translateY')) finish.push(end)
      return { finished, cancel() {} }
    }) as unknown as typeof Element.prototype.animate

    emoteSent(LARSI, 'clap')
    emoteSent(LARSI, 'tears')
    emoteSent(kitty.id, 'roar')
    await settle()

    expect(flights()).toHaveLength(3)
    expect(sky().querySelectorAll(`[data-emote-for="${LARSI}"]`)).toHaveLength(2)

    finish[0]!()
    await settle()
    expect(flights().map(flight => flight.getAttribute('data-emote'))).toEqual(['tears', 'roar'])

    finish.forEach(end => end())
    finish = []
    await settle()
    expect(flights()).toHaveLength(0)
  })

  it('lets twelve fly and drops the thirteenth, which does not fly when one has landed', async () => {
    await mountLive({ host })
    open()
    const finish: (() => void)[] = []
    Element.prototype.animate = vi.fn((keyframes: Keyframe[]) => {
      let end: () => void = () => {}
      const finished = new Promise<void>(resolve => (end = resolve))
      if (String(keyframes[0]?.transform).startsWith('translateY')) finish.push(end)
      return { finished, cancel() {} }
    }) as unknown as typeof Element.prototype.animate

    for (let count = 0; count < 12; count += 1) emoteSent(LARSI, 'clap')
    emoteSent(SANNE, 'roar')
    await settle()
    expect(flights()).toHaveLength(12)
    expect(flownFor()).not.toContain(SANNE)

    finish[0]!()
    await settle()
    expect(flights()).toHaveLength(11)
    expect(flownFor()).not.toContain(SANNE)
  })

  it('draws nothing, animates nothing and logs no error for a sender the page\'s read does not know', async () => {
    await mountLive({ host })
    open()
    const error = vi.spyOn(console, 'error')

    emoteSent('00000000-0000-4000-8000-0000000000ff')
    await settle()

    expect(flights()).toHaveLength(0)
    expect(Element.prototype.animate).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('writes no Activity entry and shows nowhere in the feed, and makes no request', async () => {
    const page = await mountLive({ host })
    open()
    // The panel's first log is the Chat's now (#761): the feed's is the one named „Aktivität“.
    await vi.waitFor(() => expect(page.find('[role="log"][aria-label="Aktivität"]').exists()).toBe(true))
    const feed = () => page.get('[role="log"][aria-label="Aktivität"]').text()
    const before = { text: feed(), ...served }

    await buttons(page)[0]!.trigger('click')
    emoteSent(LARSI)
    emoteSent(kitty.id)
    await settle()

    expect(feed()).toBe(before.text)
    expect(served).toEqual({ event: before.event, activity: before.activity, room: before.room })
  })

  it('does not move Compibert for another Member\'s Emote: every figure of him keeps its markup (the own Emote moves the header\'s, #673)', async () => {
    const page = await mountLive({ host })
    open()
    // The page has no animated rig outside the Tour, the wheel and the ceremony: the header's Compibert is the figure on it, and his markup is his state.
    const states = () => page.findAll('.compibert, .compibert-rig').map(figure => figure.html())
    const before = states()
    expect(before.length).toBeGreaterThan(0)

    emoteSent(LARSI)
    await settle()

    expect(states()).toEqual(before)
  })

  it('has no Emote buttons on a finished Event', async () => {
    const page = await mountLive({ host, finished: true })
    open()

    expect(bar(page).exists()).toBe(false)
  })

  // Where an Emote is drawn (#1027, spec #1029 § Flying Emotes): on every view of the page, an open Clip included, unless the tab is hidden or the own Tour is up. It is decided
  // on arrival and never held: what arrives unseen is gone when the tab comes back.
  describe('where an Emote is drawn', () => {
    it('flies while the Clip is up, in a layer above it that stays out of the page\'s inert part', async () => {
      await mountLive({ host, clip: runningClip() })
      open()
      expect(clipSection()).not.toBeNull()
      const error = vi.spyOn(console, 'error')

      emoteSent(LARSI)
      await settle()

      expect(flownFor()).toEqual([LARSI])
      expect(pathsFlown()).toHaveLength(1)
      expect(sky().classList).toContain('layer-emote')
      expect(sky().closest('[inert]')).toBeNull()
      // The last of the fixed layers: it paints over the Clip and the Veto bar, which come before it.
      expect(clipSection()!.compareDocumentPosition(sky()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(error).not.toHaveBeenCalled()
    })

    it('stops under the Clip\'s YouTube player and never enters its box', async () => {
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
      try {
        await mountLive({ host, clip: { ...runningClip(), game: { ...kart, youtubeId: 'aaaaaaaaaaa' } } })
        open()
        const player = document.querySelector<HTMLElement>('[data-emote-player]')!
        expect(player.closest('section')).toBe(clipSection())
        // A player as wide as the window, as on a phone: every lane crosses it.
        const box = { left: 0, top: 80, width: window.innerWidth, height: 300, right: window.innerWidth, bottom: 380, x: 0, y: 80, toJSON() {} } as DOMRect
        vi.spyOn(player, 'getBoundingClientRect').mockReturnValue(box)

        emoteSent(LARSI)
        await settle()

        expect(flownFor()).toEqual([LARSI])
        const [keyframes, options] = pathsFlown()[0]! as [Keyframe[], KeyframeAnimationOptions]
        expect(keyframes.at(-1)!.transform).toBe('translateY(388px)')
        expect(options.duration).toBeLessThan(3600)
      }
      finally {
        delete window.YT
      }
    })

    it('draws nothing while the tab is hidden, holds nothing for when it comes back, and draws the next one', async () => {
      await mountLive({ host })
      open()
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      const error = vi.spyOn(console, 'error')

      emoteSent(LARSI)
      await settle()
      expect(flights()).toHaveLength(0)
      expect(Element.prototype.animate).not.toHaveBeenCalled()

      visibility.mockReturnValue('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      await settle()
      expect(flights()).toHaveLength(0)

      emoteSent(LARSI)
      await settle()
      expect(flownFor()).toEqual([LARSI])
      expect(error).not.toHaveBeenCalled()
    })

    it('under Reduced motion the Emote and its sender\'s picture show in the corner, and nothing moves across the page', async () => {
      await mountLive({ host })
      open()
      motion('reduced')

      emoteSent(LARSI, 'tears')
      await settle()

      const corner = sky().querySelector<HTMLElement>('[data-emote-corner]')!
      expect([...corner.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual([PICTURES.tears, pictureOf('Larsi')])
      expect(flights()).toHaveLength(1)
      // One animation, the corner's fade: no path, no sway, no pop, and the board's avatar stays still.
      expect(animated().calls).toHaveLength(1)
      const [keyframes, options] = animated().calls[0]! as [Keyframe[], KeyframeAnimationOptions]
      expect(options.duration).toBe(1940)
      for (const frame of keyframes) expect(Object.keys(frame).sort()).toEqual(['offset', 'opacity'])
    })
  })

  describe('on a phone', () => {
    beforeEach(() => stubScreen(false))

    it('keeps the row hidden below md, and an arriving Emote flies on the Event view at the phone\'s size', async () => {
      const page = await mountLive({ host })
      open()

      expect(bar(page).classes()).toContain('max-md:hidden')
      emoteSent(LARSI)
      await settle()

      expect(flights()).toHaveLength(1)
      expect(flights()[0]!.querySelector('img')!.getAttribute('width')).toBe('48')
      expect(pathsFlown()[0]![1]).toMatchObject({ duration: 2800 })
    })

    it('has one button named „Emotes“ below md, and the row still hides there', async () => {
      const page = await mountLive({ host })
      const button = phoneButton(page)

      expect(button.exists()).toBe(true)
      expect(button.classes()).toContain('md:hidden')
      expect(button.attributes('aria-haspopup')).toBe('dialog')
      expect(button.attributes('aria-expanded')).toBe('false')
      expect(button.attributes('role')).toBeUndefined()
      expect(bar(page).classes()).toContain('max-md:hidden')
      expect(page.findAll('[role="toolbar"][aria-label="Emotes"]')).toHaveLength(1)
    })

    it('opens the four in a sheet titled „Emotes“, in order, and reports it expanded', async () => {
      const page = await mountLive({ host })

      await phoneButton(page).trigger('click')
      await vi.waitFor(() => expect(sheet()).not.toBeNull())

      expect(sheet()!.querySelector('h2')!.textContent!.trim()).toBe('Emotes')
      expect(sheetButtons().map(button => button.getAttribute('aria-label'))).toEqual(EMOTE_IDS.map(id => `Emote senden: ${NAMES[id]}`))
      expect(phoneButton(page).attributes('aria-expanded')).toBe('true')
    })

    it('sends one emote.send for a pick, closes the sheet, and the phone button shows the wait', async () => {
      const page = await mountLive({ host })
      open()
      await phoneButton(page).trigger('click')
      await vi.waitFor(() => expect(sheet()).not.toBeNull())

      sheetButtons()[1]!.click()
      await settle()

      expect(sent()).toEqual([JSON.stringify({ type: 'emote.send', emote: 'tears' })])
      await vi.waitFor(() => expect(sheet()).toBeNull())
      const button = phoneButton(page)
      expect(button.attributes('aria-disabled')).toBe('true')
      expect(document.getElementById(button.attributes('aria-describedby') ?? '')?.textContent?.trim()).toBe('Kurz warten')
      expect(button.element.querySelectorAll('circle[stroke-dasharray]')).toHaveLength(1)
    })

    it('animates the ring of the phone button as well as the row\'s', async () => {
      const page = await mountLive({ host })
      open()
      await phoneButton(page).trigger('click')
      await vi.waitFor(() => expect(sheet()).not.toBeNull())

      sheetButtons()[0]!.click()
      await settle()

      const ringed = vi.mocked(Element.prototype.animate).mock.contexts.filter(context => context instanceof Element && context.tagName.toLowerCase() === 'circle')
      expect(ringed).toHaveLength(2)
      expect(ringed).toContain(phoneButton(page).element.querySelector('circle[stroke-dasharray]'))
    })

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

    it('closes the sheet on Escape, and focus goes back to the phone button', async () => {
      const page = await mountLive({ host })
      const button = phoneButton(page).element as HTMLElement
      button.focus()
      await phoneButton(page).trigger('click')
      await vi.waitFor(() => expect(sheet()).not.toBeNull())

      sheet()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

      await vi.waitFor(() => expect(sheet()).toBeNull())
      expect(document.activeElement).toBe(button)
    })

    it('with the socket not open, a pick sends nothing, logs no error, closes the sheet and shows the wait', async () => {
      const page = await mountLive({ host })
      const error = vi.spyOn(console, 'error')
      await phoneButton(page).trigger('click')
      await vi.waitFor(() => expect(sheet()).not.toBeNull())

      sheetButtons()[2]!.click()
      await vi.waitFor(() => expect(sheet()).toBeNull())

      expect(sent()).toEqual([])
      expect(error).not.toHaveBeenCalled()
      expect(phoneButton(page).attributes('aria-disabled')).toBe('true')
    })

    it('has no phone button and no sheet on a finished Event', async () => {
      const page = await mountLive({ host, finished: true })

      expect(phoneButton(page).exists()).toBe(false)
      expect(sheet()).toBeNull()
    })

    it('closes the sheet when the window grows to md with it open', async () => {
      const grow = stubScreen(false)
      const page = await mountLive({ host })
      await phoneButton(page).trigger('click')
      await vi.waitFor(() => expect(sheet()).not.toBeNull())

      grow(true)

      await vi.waitFor(() => expect(sheet()).toBeNull())
    })

    it('flies on the Tabelle view, where the board is not mounted', async () => {
      const page = await mountLive({ host })
      open()
      const tabs = page.findAll('nav[aria-label="Event"] button')
      await tabs.find(tab => tab.text() === 'Tabelle')!.trigger('click')
      await settle()
      expect(page.find('[data-user-id]').exists()).toBe(false)
      const error = vi.spyOn(console, 'error')

      emoteSent(LARSI)
      await settle()

      expect(flownFor()).toEqual([LARSI])
      expect(error).not.toHaveBeenCalled()
    })

    it('flies on the Chat view', async () => {
      const page = await mountLive({ host })
      open()
      const tabs = page.findAll('nav[aria-label="Event"] button')
      await tabs.find(tab => tab.text() === 'Chat')!.trigger('click')
      await vi.waitFor(() => expect(page.find('main [role="log"]').exists()).toBe(true))
      const error = vi.spyOn(console, 'error')

      emoteSent(LARSI)
      await settle()

      expect(flownFor()).toEqual([LARSI])
      expect(error).not.toHaveBeenCalled()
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
  /** The Clip's controls in the order Tab reaches them: every button that is shown, the Emote row's included, without the Smile button of a narrow Clip. */
  const tabOrder = () => [...clipSection()!.querySelectorAll<HTMLButtonElement>('button')].filter(button => !button.closest('[inert]') && button.tabIndex >= 0 && button.getAttribute('aria-label') !== 'Emotes').map(button => button.getAttribute('aria-label') ?? button.textContent!.trim())
  const waiting = (buttons: HTMLButtonElement[]) => buttons.map(button => button.getAttribute('aria-disabled'))
  const ringOn = (buttons: HTMLButtonElement[]) => buttons.map(button => button.querySelector('circle[stroke-dasharray]') !== null)

  it.each([
    ['a Clip with a video', withVideo],
    ['the card of a game without a video', runningClip],
  ])('has the four Emote buttons in a toolbar „Emotes“ on %s, named as on the board, each its picture', async (_what, clip) => {
    await mountLive({ host, clip: clip() })

    expect(clipBar()).not.toBeNull()
    expect(clipButtons().map(button => button.getAttribute('aria-label'))).toEqual(EMOTE_IDS.map(id => `Emote senden: ${NAMES[id]}`))
    expect(clipButtons().map(button => button.querySelector('img')!.getAttribute('src'))).toEqual(EMOTE_IDS.map(id => PICTURES[id]))
    for (const button of clipButtons()) expect(button.querySelector('img')!.getAttribute('alt')).toBe('')
  })

  it('reaches them by keyboard inside the Clip, in the order sound, Emotes, „Clip überspringen“, close', async () => {
    await mountLive({ host, clip: withVideo() })

    expect(clipSection()!.closest('[inert]')).toBeNull()
    const emotes = EMOTE_IDS.map(id => `Emote senden: ${NAMES[id]}`)
    const sound = tabOrder()[0]!
    expect(['Ton an', 'Ton aus', 'Ton aktivieren']).toContain(sound)
    expect(tabOrder()).toEqual([sound, ...emotes, ...(host ? ['Clip überspringen'] : []), 'Für mich schließen'])
  })

  it('sends the tapped Emote from the Clip and starts the wait there and on the board\'s bar', async () => {
    const page = await mountLive({ host, clip: withVideo() })
    open()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    clipButtons()[2]!.click()
    await settle2()

    expect(sent()).toEqual([JSON.stringify({ type: 'emote.send', emote: 'angry' })])
    for (const buttons of [clipButtons(), boardButtons(page)]) {
      expect(waiting(buttons)).toEqual(['true', 'true', 'true', 'true'])
      expect(ringOn(buttons)).toEqual([false, false, true, false])
      expect(document.getElementById(buttons[0]!.getAttribute('aria-describedby') ?? '')?.textContent?.trim()).toBe('Kurz warten')
    }
    // The ring drains in both bars.
    const ringed = vi.mocked(Element.prototype.animate).mock.contexts.filter(context => context instanceof Element && context.tagName.toLowerCase() === 'circle')
    expect(ringed).toContain(clipButtons()[2]!.querySelector('circle'))
    expect(ringed).toContain(boardButtons(page)[2]!.querySelector('circle'))

    // A tap on the other bar inside the wait sends nothing.
    boardButtons(page)[0]!.click()
    clipButtons()[1]!.click()
    await settle2()
    expect(sent()).toHaveLength(1)

    vi.advanceTimersByTime(EMOTE_PAGE_WAIT_MS)
    await settle2()
    expect(waiting(clipButtons())).toEqual([null, null, null, null])
    expect(waiting(boardButtons(page))).toEqual([null, null, null, null])
    clipButtons()[3]!.click()
    await settle2()
    expect(sent().at(-1)).toBe(JSON.stringify({ type: 'emote.send', emote: 'roar' }))
  })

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

  it('has no Emote buttons on the Clip of a finished Event', async () => {
    await mountLive({ host, finished: true, clip: withVideo() })

    expect(clipSection()).not.toBeNull()
    expect(clipBar()).toBeNull()
    expect(clipSection()!.querySelector('button[aria-label="Emotes"]')).toBeNull()
  })

  it('opens the Emote sheet from the Clip\'s Smile button above the Clip, and a pick sends, closes it and starts the wait in both bars', async () => {
    const page = await mountLive({ host, clip: withVideo() })
    open()
    const smile = clipSection()!.querySelector<HTMLButtonElement>('button[aria-label="Emotes"][aria-haspopup="dialog"]')!
    smile.focus()

    smile.click()
    await vi.waitFor(() => expect(sheet()).not.toBeNull())
    // The sheet lies on the modal layer, outside the Clip.
    expect(sheet()!.closest('.layer-modal')).not.toBeNull()
    expect(clipSection()!.contains(sheet())).toBe(false)

    sheetButtons()[3]!.click()
    await vi.waitFor(() => expect(sheet()).toBeNull())

    expect(sent()).toEqual([JSON.stringify({ type: 'emote.send', emote: 'roar' })])
    expect(document.activeElement).toBe(smile)
    expect(smile.getAttribute('aria-disabled')).toBe('true')
    expect(waiting(boardButtons(page))).toEqual(['true', 'true', 'true', 'true'])
  })
})

// The viewer's own Tour (#647) is up: no Emote flies over it, and none is held for when it ends (#1027, story 43). The Tour opens after the page's calm second, a real one.
describe('Emotes while the own Tour is up', () => {
  const realAnimate = Element.prototype.animate
  const tourDialog = () => document.querySelector<HTMLElement>('[data-tour-layer] [role="dialog"]')

  beforeEach(() => {
    // Has not seen the Tour, as event-page-tour.test.ts seeds it; without `Element.animate` the Tour's layer changes at once.
    signInAs({ ...kitty, tourSeen: 0 })
    stubScreen(true)
    sockets.length = 0
    useState('open-layers').value = 0
    useRuntimeConfig().public.realtimeUrl = 'https://rt.test'
    Reflect.deleteProperty(Element.prototype, 'animate')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Element.prototype.animate = realAnimate
    useRuntimeConfig().public.realtimeUrl = ''
    restoreScreen()
    document.body.innerHTML = ''
  })

  it('draws nothing', async () => {
    registerEndpoint('/api/me/tour-seen', { method: 'POST', handler: () => ({ tourSeen: 0 }) })
    await mountLive({ skipAnimateClear: true })
    open()
    // Without the Tour this very Emote flies: the page knows Larsi.
    expect(document.querySelector(`[data-user-id="${LARSI}"]`)).not.toBeNull()
    await vi.waitFor(() => expect(tourDialog()).not.toBeNull(), { timeout: 4000, interval: 50 })
    const error = vi.spyOn(console, 'error')

    emoteSent(LARSI)
    await settle()

    expect(flights()).toHaveLength(0)
    expect(error).not.toHaveBeenCalled()
  })
})

/** Lets Vue and the promises of a test with fake timers run: `settle` waits on a timer, which they stop. */
const settle2 = async () => {
  for (let round = 0; round < 3; round += 1) await Promise.resolve()
  await nextTick()
}
