import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsCard from '~/components/profile/SettingsCard.vue'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { RoomSocketOptions } from '~/utils/event/room-socket'
import { envelope, type RoomMessage } from '~~/shared/realtime'
import { defaultSettings } from '~~/shared/settings'
import { FakeAudioContext } from '../fake-audio'
import { context, filesReady, quiet, requests, serveCueFiles, setUpCuePage, started, startedOf, tearDownCuePage } from './cue-harness'
import { restoreScreen, stubScreen, viewWithSessions } from './event-page'
import { FIRST, members, SESSION, team } from './event-page-states'

// The Volume's samples (#1032, spec #1029 § Volume, 21-spieleabend § SoundPanel): on release, „Allgemein“ plays one UI tick and „Emotes“ one Emote
// clap, each at the level just set; „Clip“ plays none, and nothing plays with Ton off. Off the Event page (the Profil card, the header on any other
// page) the sample has a player of its own; on the Event page it is the page's player, so the page keeps its one audio context. What is checked is
// what the fake audio context started (test/fake-audio.ts) and at which gain, never which function was called.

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

serveCueFiles()

const TICK = 'drag-snap'
const CLAP = 'emo-clap'

const ranges = (root: ParentNode = document) => [...root.querySelectorAll<HTMLInputElement>('input[type="range"]')]
const sliderNamed = (name: string, root: ParentNode = document) => ranges(root).find(input => document.querySelector(`label[for="${input.id}"]`)?.textContent?.trim() === name)!

/** Moves a slider to `value` and lets go of it, as a drag that ends there does: `input` while it moves, `change` on release. */
async function release(input: HTMLInputElement, value: number) {
  input.value = String(value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await flushPromises()
}

/** The bus of the context: the first gain the player made, every cue's gain runs into it. */
const bus = (audio: FakeAudioContext | undefined = context()) => audio!.gains[0]!.gain.value

let mounted: VueWrapper | undefined

beforeEach(() => {
  setUpCuePage()
  sockets.length = 0
})

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  tearDownCuePage()
  useState('sound-enabled').value = true
})

describe('the samples off the Event page (the Profil card)', () => {
  async function mountCard() {
    mounted = await mountSuspended(SettingsCard, { route: '/profil', attachTo: document.body })
    await vi.waitFor(() => expect(context()).toBeDefined())
    return mounted
  }

  /** The card's player asked for both samples' files, and only those; the fake decodes them a promise tick later. */
  async function samplesReady() {
    await vi.waitFor(() => expect([requests[TICK], requests[CLAP]]).toEqual([1, 1]))
    await quiet()
  }

  it('plays one UI tick on the release of „Allgemein“, at the new general level', async () => {
    await mountCard()
    await samplesReady()

    await release(sliderNamed('Allgemein'), 40)

    await vi.waitFor(() => expect(startedOf(TICK)).toHaveLength(1))
    expect(bus()).toBeCloseTo(0.4)
    expect(started().map(source => source.id)).toEqual([TICK])
  })

  it('plays one Emote clap on the release of „Emotes“, at the new Emote level', async () => {
    await mountCard()
    await samplesReady()

    await release(sliderNamed('Emotes'), 100)
    await vi.waitFor(() => expect(startedOf(CLAP)).toHaveLength(1))
    await release(sliderNamed('Emotes'), 50)
    await vi.waitFor(() => expect(startedOf(CLAP)).toHaveLength(2))

    const [full, half] = startedOf(CLAP)
    expect(half!.gain! / full!.gain!).toBeCloseTo(0.5)
    expect(bus()).toBeCloseTo(1)
  })

  it('plays one UI tick per key step of „Allgemein“', async () => {
    await mountCard()
    await samplesReady()

    const general = sliderNamed('Allgemein')
    for (const key of ['ArrowLeft', 'PageDown', 'Home']) {
      general.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await flushPromises()
    }

    await vi.waitFor(() => expect(startedOf(TICK)).toHaveLength(3))
    await quiet()
    expect(startedOf(TICK)).toHaveLength(3)
  })

  it('plays nothing on the release of „Clip“', async () => {
    await mountCard()
    await samplesReady()

    await release(sliderNamed('Clip'), 30)
    await quiet()

    expect(started()).toEqual([])
  })

  it('plays nothing with Ton off, and makes no audio context for it', async () => {
    localStorage.setItem('compies-sound', 'off')
    mounted = await mountSuspended(SettingsCard, { route: '/profil', attachTo: document.body })
    await flushPromises()

    await release(sliderNamed('Allgemein'), 40)
    await release(sliderNamed('Emotes'), 40)
    await quiet()

    expect(FakeAudioContext.instances).toEqual([])
    expect(localStorage.getItem('compies-volume-general')).toBe('40')
  })
})

describe('the samples on the Event page (the header’s Sound panel)', () => {
  beforeEach(() => {
    stubScreen(true)
    useRuntimeConfig().public.realtimeUrl = 'https://rt.test'
  })
  afterEach(() => {
    useRuntimeConfig().public.realtimeUrl = ''
    restoreScreen()
  })

  let testNumber = 0
  const settle = () => new Promise(resolve => setTimeout(resolve))
  const lastSocket = () => sockets[sockets.length - 1]!

  /** A set-up Event with a live room whose clock has answered: the page's player exists and has the board's and the Emotes' files. */
  async function mountEvent() {
    testNumber += 1
    const slug = `sound-samples-${testNumber}`
    registerEndpoint(`/api/e/${slug}`, {
      method: 'GET',
      handler: () => viewWithSessions(slug, [SESSION(1, FIRST)], 0, {
        event: { phase: 'poll', isHost: false },
        settings: defaultSettings(),
        teams: [team(1), team(2)],
        members: members({ larsi: { zone: 'team', team: 1 } }),
        standings: [{ team: 1, rank: 1, points: 0 }, { team: 2, rank: 1, points: 0 }],
        end: { played: 0, gameCount: 6, complete: false, tie: null, decided: false, finish: null, lastGame: null },
      }),
    })
    registerEndpoint(`/api/e/${slug}/activity`, { method: 'GET', handler: () => ({ entries: [], next: null }) })
    registerEndpoint(`/api/e/${slug}/room`, { method: 'POST', handler: () => ({ url: 'https://rt.test', room: `event-id-${slug}`, token: 'token' }) })
    mounted = await mountSuspended(EventPage, { route: `/e/${slug}`, attachTo: document.body })
    await vi.waitFor(() => expect(sockets.length).toBeGreaterThan(0))
    await settle()
    lastSocket().options.onOpen()
    await vi.waitFor(() => expect(lastSocket().send.mock.calls.some(([text]) => String(text).includes('clock.ping'))).toBe(true))
    const ping = lastSocket().send.mock.calls.map(([text]) => JSON.parse(String(text)) as { type: string, t0: number }).find(message => message.type === 'clock.ping')!
    lastSocket().options.onMessage(JSON.stringify(envelope({ type: 'clock.pong', t0: ping.t0 } as RoomMessage, Date.now())))
    await settle()
    await filesReady('emote')
    await filesReady('board')
    return mounted
  }

  it('plays the samples through the page’s player: one audio context, the tick at the general level and the clap', async () => {
    const page = await mountEvent()

    await page.get('header button[aria-haspopup="dialog"]').trigger('click')
    await flushPromises()
    const panel = document.querySelector<HTMLElement>('[role="dialog"]')!

    await release(sliderNamed('Allgemein', panel), 60)
    await vi.waitFor(() => expect(startedOf(TICK)).toHaveLength(1))
    await release(sliderNamed('Emotes', panel), 80)
    await vi.waitFor(() => expect(startedOf(CLAP)).toHaveLength(1))
    await release(sliderNamed('Clip', panel), 20)
    await quiet()

    expect(FakeAudioContext.instances).toHaveLength(1)
    expect(bus()).toBeCloseTo(0.6)
    expect(started().map(source => source.id)).toEqual([TICK, CLAP])
  })
})
