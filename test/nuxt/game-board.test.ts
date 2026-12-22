import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import GameBoard from '~/components/board/GameBoard.vue'
import type { EventPageState } from '~/utils/event/event-page'
import type { Place } from '~~/shared/board'
import type { BoardTeam, MemberView } from '~~/shared/event'
import { envelope, type RoomMessage } from '~~/shared/realtime'
import { defaultSettings, type EventSettings } from '~~/shared/settings'
import { pairingPlanKey } from '~/composables/pairings/usePairings'
import { kitty, signInAs } from './auth'
import type { bracketRead } from './bracket-view'
import { LARSI, memberView, SANNE, shownToasts } from './event-page'

// The Game board (#160, spec #153 § Game board): the three phases, moving by drag and by keyboard, the MoveToMenu with
// the reasons, the own move that shows at once and comes back with a toast, the Host's uneven notice, and the glide of
// somebody else's move. The room is a fake the test plays messages on; the move endpoint records what is posted.
const settings: EventSettings = { ...defaultSettings(), teamCount: 2, teamSize: 2 }
const teams: BoardTeam[] = [{ position: 1, name: null }, { position: 2, name: null }]
const STANDS: Place = { zone: 'stands' }
const team = (n: number): Place => ({ zone: 'team', team: n })

function member(id: string, name: string, place: Place = STANDS, isHost = false): MemberView {
  return memberView({ id, name, isHost, zone: place.zone, team: place.zone === 'team' ? place.team : null })
}

const kittyAt = (place: Place = STANDS) => member(kitty.id, 'Kitty', place)
const larsiAt = (place: Place = STANDS) => member(LARSI, 'Larsi', place)
const sanneAt = (place: Place = STANDS) => member(SANNE, 'Sanne', place, true)

function fakeRoom() {
  const handlers = new Map<string, ((message: unknown) => void)[]>()
  return {
    room: {
      on: (type: string, handler: (message: never) => void) => {
        handlers.set(type, [...(handlers.get(type) ?? []), handler as (message: unknown) => void])
        return () => undefined
      },
    },
    send(message: RoomMessage) {
      for (const handler of handlers.get(message.type) ?? []) handler(envelope(message, Date.now()))
    },
  }
}

let testNumber = 0

interface Options {
  members?: MemberView[]
  settings?: EventSettings | null
  teams?: BoardTeam[]
  /** The Pairing plan the page hands down (#693). */
  plan?: ReturnType<typeof bracketRead>['pairingPlan']
  teamChoiceOpen?: boolean
  /** The first Session has started (#164): the board is locked; the Team names stay open (#438). */
  started?: boolean
  viewerId?: string
  isHost?: boolean
  /** The page's say on the uneven and the locked notice (#166); without it the board decides itself. */
  pageKind?: EventPageState['kind']
  /** What the move endpoint answers; it may wait and throw. */
  answer?: (body: { userId: string, to: Place }) => Promise<unknown> | unknown
  /** What the remove-member endpoint answers (#896); it may throw. */
  removeAnswer?: (body: { userId: string, rotateInvite: boolean }) => Promise<unknown> | unknown
  /** Mounts into the document, for a test that reads the focus. */
  attach?: boolean
}

/** A board for one test, with a move endpoint that records every body posted to it. */
async function mountBoard(options: Options = {}) {
  testNumber += 1
  const slug = `board-${testNumber}`
  const posted: { userId: string, to: Place }[] = []
  registerEndpoint(`/api/e/${slug}/move`, {
    method: 'POST',
    handler: async (event) => {
      const body = await readBody(event) as { userId: string, to: Place }
      posted.push(body)
      return options.answer ? await options.answer(body) : { userId: body.userId, to: body.to }
    },
  })
  const removed: { userId: string, rotateInvite: boolean }[] = []
  registerEndpoint(`/api/e/${slug}/remove-member`, {
    method: 'POST',
    handler: async (event) => {
      const body = await readBody(event) as { userId: string, rotateInvite: boolean }
      removed.push(body)
      return options.removeAnswer ? await options.removeAnswer(body) : { userId: body.userId, inviteUrl: null }
    },
  })
  const live = fakeRoom()
  const resolvedSettings = options.settings === undefined ? settings : options.settings
  const page = await mountSuspended(GameBoard, {
    props: {
      slug,
      members: options.members ?? [kittyAt(), larsiAt(), sanneAt()],
      teams: options.teams ?? (resolvedSettings ? teams : []),
      settings: resolvedSettings,
      teamChoiceOpen: options.started ? false : (options.teamChoiceOpen ?? true),
      pageKind: options.pageKind ?? (options.started ? 'running' : 'teams'),
      viewerId: options.viewerId ?? kitty.id,
      isHost: options.isHost ?? false,
      room: live.room,
    },
    global: options.plan ? { provide: { [pairingPlanKey as symbol]: () => options.plan } } : undefined,
    attachTo: options.attach ? document.body : undefined,
  })
  return { page, posted, removed, ...live }
}

type Board = Awaited<ReturnType<typeof mountBoard>>['page']

const settle = () => new Promise(resolve => setTimeout(resolve))
const person = (page: Board, userId: string) => page.get(`[data-user-id="${userId}"]`)
const menu = () => document.querySelector<HTMLElement>('[role="menu"]')
const menuItem = (label: string) => [...(menu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])].find(item => item.textContent?.includes(label))!

/** Where each zone sits on the page, for the drop: team 1 at the left, team 2 in the middle, the Tribüne below. */
const ZONES: Record<string, { left: number, top: number }> = {
  'team-1': { left: 0, top: 0 },
  'team-2': { left: 300, top: 0 },
  'stands': { left: 0, top: 300 },
}

function rectAt(left: number, top: number, size = 200): DOMRect {
  return { left, top, right: left + size, bottom: top + size, x: left, y: top, width: size, height: size, toJSON: () => ({}) }
}

/** Gives every zone a place on the page and every person the place of their zone, as a browser would lay them out. */
function layOutBoard() {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const zone = this.getAttribute('data-drop-zone') ?? this.closest('[data-drop-zone]')?.getAttribute('data-drop-zone')
    const at = zone ? ZONES[zone] : undefined
    if (!at) return rectAt(0, 0, 0)
    return this.hasAttribute('data-user-id') ? rectAt(at.left + 20, at.top + 40, 40) : rectAt(at.left, at.top)
  })
}

function pointer(type: 'pointermove' | 'pointerup', x: number, y: number) {
  window.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true }))
}

/** The elements that popped: the ones an `animate` call ran a landing on (`scale(.6)` first, 04-motion § Avatar). */
const landingsOf = (animate: Mock) => animate.mock.calls.flatMap((call, index) => ((call[0] as { transform?: string }[])[0]?.transform === 'scale(.6)' ? [animate.mock.contexts[index] as Element] : []))

describe('GameBoard', () => {
  beforeEach(() => {
    signInAs(kitty)
    useState('toasts').value = []
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  describe('removing somebody from the Event (#896)', () => {
    const REMOVE = 'Aus dem Event entfernen'
    const items = () => [...menu()!.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    const entry = () => items().find(item => item.textContent?.includes(REMOVE))
    const removeDialog = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find(node => node.textContent?.includes('aus dem Event entfernen?'))
    const host = { viewerId: SANNE, isHost: true }

    it('closes the menu and opens the sheet about that person, and sends nothing yet', async () => {
      const { page, posted, removed } = await mountBoard({ ...host })

      await person(page, LARSI).trigger('click')
      entry()!.click()
      await settle()

      expect(menu()).toBeNull()
      expect(removeDialog()?.textContent).toContain('Larsi aus dem Event entfernen?')
      expect(removed).toEqual([])
      expect(posted).toEqual([])
    })

    it('closes the sheet quietly when its person leaves the Event, and keeps it when somebody else does', async () => {
      const { page } = await mountBoard({ ...host })
      await person(page, LARSI).trigger('click')
      entry()!.click()
      await settle()

      await page.setProps({ members: [larsiAt(), sanneAt()] })
      await settle()
      expect(removeDialog()).toBeDefined()

      await page.setProps({ members: [sanneAt()] })
      await settle()
      expect(removeDialog()).toBeUndefined()
      expect(shownToasts()).toEqual([])
    })
  })

  describe('dragging', () => {
    it('does not move anyone who lets go over a place that does not take them', async () => {
      layOutBoard()
      const { page, posted } = await mountBoard({ members: [kittyAt(), larsiAt(team(1)), sanneAt(team(1))] })

      await person(page, kitty.id).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 340 })
      pointer('pointermove', 50, 50)
      pointer('pointerup', 50, 50)
      await settle()

      expect(posted).toEqual([])
      expect(person(page, kitty.id).attributes('aria-label')).toBe('Kitty, Tribüne')
    })

    it('does not let a Player pick somebody else up, but the Host may', async () => {
      layOutBoard()
      const player = await mountBoard()
      await person(player.page, LARSI).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 340 })
      pointer('pointermove', 350, 50)
      pointer('pointerup', 350, 50)
      await settle()
      expect(player.posted).toEqual([])

      const host = await mountBoard({ viewerId: SANNE, isHost: true })
      await person(host.page, LARSI).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 340 })
      pointer('pointermove', 50, 50)
      pointer('pointerup', 50, 50)
      await vi.waitFor(() => expect(host.posted).toEqual([{ userId: LARSI, to: team(1) }]))
    })

    it('picks a finger up only after a long press of 300 ms', async () => {
      layOutBoard()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { page, posted } = await mountBoard()

      await person(page, kitty.id).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 340 })
      vi.advanceTimersByTime(300)
      pointer('pointermove', 350, 50)
      pointer('pointerup', 350, 50)
      vi.useRealTimers()

      await vi.waitFor(() => expect(posted).toEqual([{ userId: kitty.id, to: team(2) }]))
    })
  })

  describe('an own move', () => {
    it('goes back to where it was with a toast when the server refuses', async () => {
      const { page } = await mountBoard({ answer: () => {
        throw createError({ statusCode: 409, statusMessage: 'team_choice_closed' })
      } })

      await person(page, kitty.id).trigger('click')
      menuItem('Nach Team Rot').click()

      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Teamwahl öffnet, sobald der Termin steht.'))
      expect(person(page, kitty.id).attributes('aria-label')).toBe('Kitty, Tribüne')
    })

    it('names the winner when it lost the race for the last slot', async () => {
      let refuse: () => void = () => undefined
      const gate = new Promise<void>((resolve) => {
        refuse = resolve
      })
      const { page } = await mountBoard({
        members: [kittyAt(), larsiAt(), sanneAt(team(1))],
        answer: async () => {
          await gate
          throw createError({ statusCode: 409, statusMessage: 'team_full', data: { winnerId: LARSI } })
        },
      })

      await person(page, kitty.id).trigger('click')
      menuItem('Nach Team Rot').click()
      await vi.waitFor(() => expect(person(page, kitty.id).attributes('aria-label')).toBe('Kitty, Team Rot'))
      refuse()

      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Larsi war schneller. Der letzte Slot in Team Rot ist weg.'))
      expect(person(page, kitty.id).attributes('aria-label')).toBe('Kitty, Tribüne')
    })
  })

  describe('somebody else\'s move', () => {
    it('leaves no timer behind when the board goes away', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { page, send } = await mountBoard()
      const before = vi.getTimerCount()

      send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
      expect(vi.getTimerCount()).toBe(before + 1)
      page.unmount()

      expect(vi.getTimerCount()).toBe(before)
    })

    describe('a move the refetch never confirms (#237)', () => {
      const HEARD_MS = 5000

      it('goes back to the server’s place after 5 s with the glide and the landing pop, not a jump', async () => {
        layOutBoard()
        const animate = vi.fn()
        Element.prototype.animate = animate
        vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? 'full' : '') } as CSSStyleDeclaration)
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const { page, send } = await mountBoard()

        send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
        await nextTick()
        await nextTick()
        expect(person(page, LARSI).attributes('aria-label')).toBe('Larsi, Team Orange')
        animate.mockClear()

        vi.advanceTimersByTime(HEARD_MS - 1)
        await nextTick()
        expect(person(page, LARSI).attributes('aria-label')).toBe('Larsi, Team Orange')
        expect(animate).not.toHaveBeenCalled()

        vi.advanceTimersByTime(1)
        await nextTick()
        await nextTick()

        expect(person(page, LARSI).attributes('aria-label')).toBe('Larsi, Tribüne')
        const glides = animate.mock.calls.filter(([keyframes]) => (keyframes as { transform: string }[])[0]?.transform.startsWith('translate('))
        expect(glides).toHaveLength(1)
        expect((glides[0]![0] as { transform: string }[])[0]!.transform).toBe('translate(300px, -300px)')
        expect(glides[0]![1]).toMatchObject({ duration: 360, easing: 'cubic-bezier(.34,1.56,.64,1)' })
        expect(landingsOf(animate)).toEqual([person(page, LARSI).element.firstElementChild])
      })

      it('keeps a move the refetch confirmed where it is', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const { page, send } = await mountBoard()

        send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
        await nextTick()
        await page.setProps({ members: [kittyAt(), larsiAt(team(2)), sanneAt()] })
        vi.advanceTimersByTime(HEARD_MS * 2)
        await nextTick()

        expect(person(page, LARSI).attributes('aria-label')).toBe('Larsi, Team Orange')
      })
    })
  })
})
