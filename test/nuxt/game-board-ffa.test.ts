import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GameBoard from '~/components/board/GameBoard.vue'
import type { EventPageState } from '~/utils/event/event-page'
import type { Place } from '~~/shared/board'
import type { BoardTeam, MemberView } from '~~/shared/event'
import { defaultSettings, type EventSettings } from '~~/shared/settings'
import { pairingPlanKey } from '~/composables/pairings/usePairings'
import { kitty } from './auth'
import type { bracketRead } from './bracket-view'
import { LARSI, memberView, SANNE } from './event-page'

// The Game board in free-for-all (#1056, spec #1053 stories 14 to 21, hand-off 23 § A): the Host's swap of two Players and what it says first.
const ffaOf = (n: number): EventSettings => ({ ...defaultSettings(), format: 'ffa', teamCount: n, teamSize: 1, vetoAllowance: 1 })
const teamsOf = (n: number): BoardTeam[] => Array.from({ length: n }, (_, at) => ({ position: at + 1, name: null }))
const STANDS: Place = { zone: 'stands' }
const seat = (n: number): Place => ({ zone: 'team', team: n })

function member(id: string, name: string, place: Place = STANDS, isHost = false): MemberView {
  return memberView({ id, name, isHost, zone: place.zone, team: place.zone === 'team' ? place.team : null })
}
const kittyAt = (place: Place = STANDS) => member(kitty.id, 'Kitty', place)
const larsiAt = (place: Place = STANDS) => member(LARSI, 'Larsi', place)
const sanneAt = (place: Place = STANDS) => member(SANNE, 'Sanne', place, true)

const room = { on: () => () => undefined }
let testNumber = 0

interface Options {
  players?: number
  members?: MemberView[]
  teamChoiceOpen?: boolean
  started?: boolean
  pageKind?: EventPageState['kind']
  viewerId?: string
  isHost?: boolean
  answer?: (body: { userId: string, to: Place }) => unknown
  /** The Pairing plan the page hands down (#693). */
  plan?: ReturnType<typeof bracketRead>['pairingPlan']
  /** In the document, where an element can have the focus. */
  attach?: boolean
}

async function mountBoard(options: Options = {}) {
  testNumber += 1
  const slug = `ffa-board-${testNumber}`
  const posted: { userId: string, to: Place }[] = []
  registerEndpoint(`/api/e/${slug}/move`, {
    method: 'POST',
    handler: async (event) => {
      const body = await readBody(event) as { userId: string, to: Place }
      posted.push(body)
      return options.answer ? await options.answer(body) : body
    },
  })
  const n = options.players ?? 3
  const page = await mountSuspended(GameBoard, {
    ...(options.attach && { attachTo: document.body }),
    ...(options.plan && { global: { provide: { [pairingPlanKey as symbol]: () => options.plan } } }),
    props: {
      slug,
      members: options.members ?? [kittyAt(), larsiAt(seat(2)), sanneAt()],
      teams: teamsOf(n),
      settings: ffaOf(n),
      teamChoiceOpen: options.started ? false : (options.teamChoiceOpen ?? true),
      pageKind: options.pageKind ?? (options.started ? 'running' : 'teams'),
      viewerId: options.viewerId ?? kitty.id,
      isHost: options.isHost ?? false,
      room,
    },
  })
  return { page, posted }
}

type Board = Awaited<ReturnType<typeof mountBoard>>['page']
const seatAt = (page: Board, n: number) => page.get(`[data-seat="${n}"]`)
const menu = () => document.querySelector<HTMLElement>('[role="menu"]')
const menuItems = () => [...(menu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
const menuItem = (label: string) => menuItems().find(item => item.textContent?.includes(label))!

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('GameBoard in free-for-all', () => {
  // #1120: the Host puts somebody onto a taken Seat. From another Seat the two change places, from the Tribüne the Seat's Player goes there.
  describe('the Host swaps two Players', () => {
    const asHost = (options: Options = {}) => mountBoard({ isHost: true, viewerId: SANNE, members: [kittyAt(seat(1)), larsiAt(seat(2)), sanneAt()], ...options })
    const status = (page: Board) => page.get('.sr-only[role="status"]').text()

    /** The Seats stand side by side and the Tribüne right of them; the pointer holds Kitty over Slot Orange. */
    async function holdOverOrange(page: Board, pointerType: 'mouse' | 'touch' = 'mouse') {
      const at: Record<string, number> = { 'team-1': 0, 'team-2': 200, 'team-3': 400, 'stands': 600 }
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const key = this.getAttribute('data-drop-zone') ?? this.closest('[data-drop-zone]')?.getAttribute('data-drop-zone') ?? ''
        const left = at[key] ?? -1000
        return { left, top: 0, right: left + 150, bottom: 150, x: left, y: 0, width: 150, height: 150, toJSON: () => ({}) }
      })
      await page.get(`[data-user-id="${kitty.id}"]`).trigger('pointerdown', { button: 0, pointerId: 1, pointerType, clientX: 20, clientY: 20 })
      if (pointerType === 'touch') await new Promise(resolve => setTimeout(resolve, 450))
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType, clientX: 250, clientY: 50, bubbles: true }))
      await nextTick()
    }
    const letGo = () => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 250, clientY: 50, bubbles: true }))

    // A Party's points stay with its Seat (ADR 0021), so somebody from the Tribüne takes them over: the Host reads it before letting go, and after.
    it('says once the Event has started that somebody from the Tribüne takes over the points, in the menu and after the move', async () => {
      const { page } = await asHost({ started: true, members: [kittyAt(), larsiAt(seat(2)), sanneAt()] })

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      expect(menuItem('Auf Slot Orange').textContent).toContain('Schickt Larsi auf die Tribüne und übernimmt die Punkte')
      menuItem('Auf Slot Orange').click()

      await vi.waitFor(() => expect(status(page)).toBe('Kitty sitzt jetzt auf Slot Orange und übernimmt die Punkte. Larsi ist auf der Tribüne.'))
    })

    it('says the same of a free Seat, and that somebody from another Seat leaves their own points behind', async () => {
      const { page } = await asHost({ started: true, members: [kittyAt(), larsiAt(seat(2)), sanneAt()] })

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      expect(menuItem('Auf Slot Rot').textContent).toContain('Übernimmt die Punkte von diesem Slot')
      expect(menuItem('Auf Slot Rot').textContent).not.toContain('lässt die eigenen zurück')
      menuItem('Auf Slot Rot').click()
      await vi.waitFor(() => expect(status(page)).toBe('Kitty sitzt jetzt auf Slot Rot und übernimmt die Punkte.'))

      await page.get(`[data-user-id="${LARSI}"]`).trigger('click')
      expect(menuItems().some(item => item.textContent?.includes('Übernimmt die Punkte von diesem Slot und lässt die eigenen zurück'))).toBe(true)
    })

    it('says nothing of points on a free Seat before the Event has started', async () => {
      const { page } = await asHost({ members: [kittyAt(), larsiAt(seat(2)), sanneAt()] })

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      expect(menuItem('Auf Slot Rot').textContent).not.toContain('Punkte')
    })

    it('stays the Host\'s: over a taken Seat a Player\'s drag does nothing', async () => {
      const { page, posted } = await mountBoard({ members: [kittyAt(seat(1)), larsiAt(seat(2)), sanneAt()] })
      await holdOverOrange(page)

      expect(seatAt(page, 2).classes()).not.toContain('bg-primary')
      letGo()
      await nextTick()

      expect(posted).toEqual([])
    })
  })
})
