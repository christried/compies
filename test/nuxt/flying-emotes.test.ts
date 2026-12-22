import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useFlyingEmotes, type EmoteSender } from '~/composables/emote/useFlyingEmotes'
import { memberView } from './event-page'

// Which arriving Emotes the page draws and where (#1027, spec #1029 § Flying Emotes with the operator's decisions): decided on arrival, dropped when not drawn, never queued.

const KITTY: EmoteSender = memberView({ id: 'u-kitty', name: 'Kitty' })
const LARSI: EmoteSender = memberView({ id: 'u-larsi', name: 'Larsi' })
const KNOWN: Record<string, EmoteSender> = { [KITTY.id]: KITTY, [LARSI.id]: LARSI }

interface World { tour: boolean, wide: boolean, calm: boolean, random: number }
let world: World

function emotes() {
  return useFlyingEmotes({
    tour: () => world.tour,
    sender: id => KNOWN[id],
    wide: () => world.wide,
    calm: () => world.calm,
    random: () => world.random,
  })
}

function setWidth(width: number, height = 900) {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('innerHeight', height)
}

beforeEach(() => {
  world = { tour: false, wide: true, calm: false, random: 0.5 }
  setWidth(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('an Emote that arrives', () => {
  it('flies with its sender as the page\'s read has them', () => {
    const { flights, fly } = emotes()

    expect(fly(KITTY.id, 'roar')).toBe(true)
    expect(fly(LARSI.id, 'clap')).toBe(true)

    expect(flights.value.map(({ emote, user }) => ({ emote, user }))).toEqual([{ emote: 'roar', user: KITTY }, { emote: 'clap', user: LARSI }])
    expect(new Set(flights.value.map(flight => flight.key)).size).toBe(2)
  })

  it('is dropped for a sender the read does not know', () => {
    const { flights, fly } = emotes()

    expect(fly('u-nobody', 'clap')).toBe(false)

    expect(flights.value).toEqual([])
  })

  it('is dropped while the tab is hidden and is not drawn when the tab comes back: only the next one flies', () => {
    const { flights, fly } = emotes()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')

    expect(fly(KITTY.id, 'clap')).toBe(false)
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(flights.value).toEqual([])

    expect(fly(LARSI.id, 'tears')).toBe(true)
    expect(flights.value.map(flight => flight.user.id)).toEqual([LARSI.id])
  })

  it('is dropped while the own Tour is up and is not drawn when the Tour ends', () => {
    const { flights, fly } = emotes()
    world.tour = true

    expect(fly(KITTY.id, 'clap')).toBe(false)
    world.tour = false
    expect(flights.value).toEqual([])

    expect(fly(KITTY.id, 'clap')).toBe(true)
    expect(flights.value).toHaveLength(1)
  })

  it('is gone from the list when its flight is done', () => {
    const { flights, fly, done } = emotes()
    fly(KITTY.id, 'clap')
    fly(LARSI.id, 'clap')

    done(flights.value[0]!.key)

    expect(flights.value.map(flight => flight.user.id)).toEqual([LARSI.id])
  })
})

describe('the cap', () => {
  it('lets 12 fly from md up and drops the thirteenth, which does not fly when one lands', () => {
    const { flights, fly, done } = emotes()

    for (let count = 0; count < 12; count += 1) expect(fly(KITTY.id, 'clap')).toBe(true)
    expect(fly(LARSI.id, 'roar')).toBe(false)
    expect(flights.value).toHaveLength(12)

    done(flights.value[0]!.key)
    expect(flights.value).toHaveLength(11)
    expect(flights.value.some(flight => flight.user.id === LARSI.id)).toBe(false)

    expect(fly(LARSI.id, 'roar')).toBe(true)
    expect(flights.value).toHaveLength(12)
  })

  it('lets 8 fly below md and drops the ninth', () => {
    world.wide = false
    setWidth(390, 844)
    const { flights, fly } = emotes()

    for (let count = 0; count < 8; count += 1) expect(fly(KITTY.id, 'clap')).toBe(true)
    expect(fly(KITTY.id, 'clap')).toBe(false)
    expect(flights.value).toHaveLength(8)
  })
})

describe('the lane', () => {
  it('is a random one of the 14 at 1440, at its centre with up to 12 px of jitter', () => {
    const { flights, fly } = emotes()

    world.random = 0
    fly(KITTY.id, 'clap')
    world.random = 0.999
    fly(KITTY.id, 'clap')

    // Lane 0 with the jitter at its left end, lane 13 at its right end (lane 0 was just used: the free ones are 1 to 13).
    expect(flights.value[0]!.x).toBeCloseTo(24 + 48 - 12, 0)
    expect(flights.value[1]!.x).toBeCloseTo(24 + 96 * 13.5 + 12, 0)
    expect(flights.value.every(flight => flight.wide && !flight.calm)).toBe(true)
  })

  it('is not one of the lanes the last seven flights took', () => {
    const { flights, fly } = emotes()
    world.random = 0

    for (let count = 0; count < 9; count += 1) fly(KITTY.id, 'clap')

    // The lowest free lane each time: 0 to 7, and then lane 0 again, which seven later flights have freed.
    const lanes = flights.value.map(flight => Math.round((flight.x + 12 - 24 - 48) / 96))
    expect(lanes).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0])
  })

  it('starts the sway on either side', () => {
    const { flights, fly } = emotes()

    world.random = 0.2
    fly(KITTY.id, 'clap')
    world.random = 0.8
    fly(KITTY.id, 'clap')

    expect(flights.value.map(flight => flight.startRight)).toEqual([false, true])
  })
})

describe('under Reduced motion', () => {
  beforeEach(() => (world.calm = true))

  it('an Emote is calm: it gets no lane', () => {
    const { flights, fly } = emotes()

    expect(fly(KITTY.id, 'clap')).toBe(true)

    expect(flights.value).toMatchObject([{ emote: 'clap', user: KITTY, calm: true }])
  })

  it('keeps the last three: a fourth takes the oldest away at once', () => {
    const { flights, fly } = emotes()

    fly(KITTY.id, 'clap')
    fly(KITTY.id, 'tears')
    fly(LARSI.id, 'angry')
    fly(LARSI.id, 'roar')

    expect(flights.value.map(flight => flight.emote)).toEqual(['tears', 'angry', 'roar'])
  })

  it('still drops an Emote with the tab hidden, with the Tour up and of an unknown sender', () => {
    const { flights, fly } = emotes()

    world.tour = true
    expect(fly(KITTY.id, 'clap')).toBe(false)
    world.tour = false
    expect(fly('u-nobody', 'clap')).toBe(false)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    expect(fly(KITTY.id, 'clap')).toBe(false)

    expect(flights.value).toEqual([])
  })
})

describe('what the flights fly around', () => {
  const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect
  function place(markup: string, rects: Record<string, DOMRect>) {
    document.body.innerHTML = markup
    for (const [id, box] of Object.entries(rects)) vi.spyOn(document.getElementById(id)!, 'getBoundingClientRect').mockReturnValue(box)
  }

  it('has no player and the corner 24 px up on a page with no Clip and no bar', () => {
    const { ground, measure } = emotes()

    measure()

    expect(ground.value).toEqual({ player: null, cornerBottom: 24 })
  })

  it('finds the YouTube player\'s box', () => {
    place('<div id="player" data-emote-player></div>', { player: rect(360, 100, 720, 405) })
    const { ground, measure } = emotes()

    measure()

    expect(ground.value.player).toEqual({ left: 360, top: 100, right: 1080, bottom: 505 })
  })

  it('puts the corner 12 px above the highest bar fixed at the bottom, and passes over a bar that is not shown or not at the bottom', () => {
    place('<div id="tabs" data-emote-floor></div><div id="veto" data-emote-floor></div><div id="dock" data-emote-floor></div><div id="side" data-emote-floor></div>', {
      tabs: rect(0, 836, 390, 64),
      veto: rect(0, 760, 390, 76),
      dock: rect(0, 0, 0, 0),
      // A Veto bar that is a column on the right of a phone held sideways.
      side: rect(1200, 80, 200, 700),
    })
    const { ground, measure } = emotes()

    measure()

    expect(ground.value.cornerBottom).toBe(900 - 760 + 12)
  })
})

// The second look of `measureTwice` runs on a timer. A page that is gone by then, as at the end of a test file, has no document to measure.
describe('the second measurement after a Clip shows or goes', () => {
  const SELECTOR = '[data-emote-player]'
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('measures now and again after the wait, and a new call starts the wait again', () => {
    const { measureTwice } = emotes()
    const query = vi.spyOn(document, 'querySelector')
    const looks = () => query.mock.calls.filter(([selector]) => selector === SELECTOR).length

    measureTwice(400)
    expect(looks()).toBe(1)
    vi.advanceTimersByTime(399)
    measureTwice(400)
    expect(looks()).toBe(2)
    vi.advanceTimersByTime(399)
    expect(looks()).toBe(2)
    vi.advanceTimersByTime(1)
    expect(looks()).toBe(3)
  })

  it('drops the second one when its page goes', () => {
    const scope = effectScope()
    const { measureTwice } = scope.run(emotes)!
    const query = vi.spyOn(document, 'querySelector')
    measureTwice(400)
    scope.stop()
    query.mockClear()

    vi.advanceTimersByTime(1000)

    expect(query).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})
