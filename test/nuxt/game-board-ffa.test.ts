import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GameBoard from '~/components/board/GameBoard.vue'
import type { EventPageState } from '~/utils/event/event-page'
import type { Place } from '~~/shared/board'
import type { BoardTeam, MemberView } from '~~/shared/event'
import { DISPLAY_NAME_MAX } from '~~/shared/auth'
import { defaultSettings, type EventSettings } from '~~/shared/settings'
import { pairingPlanKey } from '~/composables/pairings/usePairings'
import { kitty } from './auth'
import { bracketRead } from './bracket-view'
import { LARSI, memberView, SANNE, shownToasts } from './event-page'

// The Game board in free-for-all (#1056, spec #1053 stories 14 to 21, hand-off 23 § A): the Seats as one zone beside the Stands, a free Seat
// named by its colour, a Seat taken and given up during Team choice (Slotwahl), the lock after the first start, the Host's moves, and no Team word.
const ffaOf = (n: number): EventSettings => ({ ...defaultSettings(), format: 'ffa', teamCount: n, teamSize: 1, vetoAllowance: 1 })
const teamsOf = (n: number): BoardTeam[] => Array.from({ length: n }, (_, at) => ({ position: at + 1, name: null }))
const STANDS: Place = { zone: 'stands' }
const seat = (n: number): Place => ({ zone: 'team', team: n })
const LONG_NAME = 'Maximiliane Sonnenschein-Kuckuck'.padEnd(DISPLAY_NAME_MAX, '!')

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
const seats = (page: Board) => page.findAll('[data-seat]')
const seatAt = (page: Board, n: number) => page.get(`[data-seat="${n}"]`)
const menu = () => document.querySelector<HTMLElement>('[role="menu"]')
const menuItems = () => [...(menu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
const menuItem = (label: string) => menuItems().find(item => item.textContent?.includes(label))!

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('GameBoard in free-for-all', () => {
  describe('the Seats', () => {
    it('draws every Seat in one zone named „Slots“ with how many are taken, beside the Tribüne, and no team zone', async () => {
      const { page } = await mountBoard({ players: 3 })

      const zone = page.get('[role="group"][aria-label="Slots, 1 von 3 besetzt"]')
      expect(zone.text()).toContain('Slots')
      expect(zone.text()).toContain('1 von 3 besetzt')
      expect(zone.findAll('[data-seat]')).toHaveLength(3)
      expect(page.find('[role="group"][aria-label="Tribüne"]').exists()).toBe(true)
      expect(page.findAll('header h3').map(heading => heading.text())).not.toContain('Team Rot')
      expect(page.text()).not.toContain('Team')
    })

    it.each([2, 8])('draws %i Seats in position order, each with its colour name', async (n) => {
      const { page } = await mountBoard({ players: n, members: [kittyAt()] })

      const colours = ['Rot', 'Orange', 'Gelb', 'Himmel', 'Grün', 'Blau', 'Pink', 'Nacht'].slice(0, n)
      expect(seats(page).map(found => found.attributes('data-seat'))).toEqual(colours.map((_, at) => String(at + 1)))
      expect(seats(page).map(found => found.text())).toEqual(colours.map(colour => expect.stringContaining(colour)))
    })

    it('shows a free Seat as „Frei“ with its colour name, and names it so for assistive technology', async () => {
      const { page } = await mountBoard()

      expect(seatAt(page, 1).text()).toContain('Frei')
      expect(seatAt(page, 1).text()).toContain('Rot')
      expect(seatAt(page, 1).attributes('aria-label')).toBe('Slot Rot, frei')
    })

    it('shows a taken Seat with its Player\'s picture and Display name, and its colour name', async () => {
      const { page } = await mountBoard()

      const taken = seatAt(page, 2)
      expect(taken.attributes('aria-label')).toBe('Slot Orange: Larsi')
      expect(taken.find(`[data-user-id="${LARSI}"]`).exists()).toBe(true)
      expect(taken.find('img').attributes('src')).toContain('Larsi')
      expect(taken.text()).toContain('Larsi')
      expect(taken.text()).toContain('Orange')
    })

    it('shows the own Seat as „Du“, and keeps a long Display name whole in its accessible name', async () => {
      const { page } = await mountBoard({ members: [kittyAt(seat(1)), member(LARSI, LONG_NAME, seat(2))] })

      expect(seatAt(page, 1).text()).toContain('Du')
      expect(seatAt(page, 2).attributes('aria-label')).toBe(`Slot Orange: ${LONG_NAME}`)
    })
  })

  describe('Slotwahl: a Player takes a Seat and gives it up', () => {
    it('lists every Seat by its colour in the MoveToMenu, a taken one disabled with who sits there, then the Tribüne', async () => {
      const { page } = await mountBoard()

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')

      expect(menuItems().map(item => item.textContent?.trim())).toEqual(['Auf Slot Rot', 'Slot OrangeBesetzt: Larsi', 'Auf Slot Gelb', 'Auf die TribüneIst schon hier.'])
      expect(menuItem('Slot Orange').getAttribute('aria-disabled')).toBe('true')
      expect(menuItem('Auf Slot Rot').getAttribute('aria-disabled')).toBeNull()
    })

    it('takes a free Seat through the menu', async () => {
      const { page, posted } = await mountBoard()

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      menuItem('Auf Slot Gelb').click()

      await vi.waitFor(() => expect(posted).toEqual([{ userId: kitty.id, to: seat(3) }]))
      await vi.waitFor(() => expect(page.get('.sr-only[role="status"]').text()).toBe('Kitty sitzt jetzt auf Slot Gelb.'))
    })

    // Hand-off 23 § A, „Herkunft (dragging)“: the Seat a held Player comes from turns dashed `ink-3` on `paper-2` until the drop.
    it('shows the Seat a held Player comes from as their origin while they are dragged', async () => {
      const at: Record<string, number> = { 'team-1': 0, 'team-2': 200, 'team-3': 400, 'stands': 600 }
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const key = this.getAttribute('data-drop-zone') ?? this.closest('[data-drop-zone]')?.getAttribute('data-drop-zone') ?? ''
        const left = at[key] ?? -1000
        return { left, top: 0, right: left + 150, bottom: 150, x: left, y: 0, width: 150, height: 150, toJSON: () => ({}) }
      })
      const { page } = await mountBoard({ members: [kittyAt(seat(1)), larsiAt(seat(2))] })
      const origin = (n: number) => ['border-dashed', 'border-ink-3', 'bg-paper-2'].every(name => seatAt(page, n).classes().includes(name))
      expect(origin(1)).toBe(false)

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 20 })
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 450, clientY: 50, bubbles: true }))
      await nextTick()

      expect(origin(1)).toBe(true)
      expect(origin(2)).toBe(false)
      window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true }))
      await nextTick()
      expect(origin(1)).toBe(false)
    })

    it('gives the own Seat up to the Tribüne through the menu', async () => {
      const { page, posted } = await mountBoard({ members: [kittyAt(seat(1)), larsiAt(seat(2))] })

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      menuItem('Auf die Tribüne').click()

      await vi.waitFor(() => expect(posted).toEqual([{ userId: kitty.id, to: STANDS }]))
    })

    it('takes a free Seat by dragging, and lights it up as „Hier rein“ on the way', async () => {
      const at: Record<string, number> = { 'team-1': 0, 'team-2': 200, 'team-3': 400, 'stands': 600 }
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const key = this.getAttribute('data-drop-zone') ?? this.closest('[data-drop-zone]')?.getAttribute('data-drop-zone') ?? ''
        const left = at[key] ?? -1000
        return { left, top: 0, right: left + 150, bottom: 150, x: left, y: 0, width: 150, height: 150, toJSON: () => ({}) }
      })
      const { page, posted } = await mountBoard()

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 620, clientY: 20 })
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 450, clientY: 50, bubbles: true }))
      await nextTick()

      expect(seatAt(page, 3).text()).toContain('Hier rein')
      expect(page.get('.sr-only[role="status"]').text()).toBe('Slot Gelb, frei')
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 450, clientY: 50, bubbles: true }))

      await vi.waitFor(() => expect(posted).toEqual([{ userId: kitty.id, to: seat(3) }]))
    })

    it('names who was faster when the Seat went to somebody else first', async () => {
      const { page } = await mountBoard({
        members: [kittyAt(), larsiAt()],
        answer: () => {
          throw createError({ statusCode: 409, statusMessage: 'team_full', data: { winnerId: LARSI } })
        },
      })

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      menuItem('Auf Slot Rot').click()

      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Larsi war schneller. Slot Rot ist weg.'))
    })

    // A refusal the board did not foresee (a Seat the Host just removed) speaks of Slots too (spec #1053 story 28).
    it('says a refusal the board did not foresee in the free-for-all words', async () => {
      const { page } = await mountBoard({
        members: [kittyAt(), larsiAt()],
        answer: () => {
          throw createError({ statusCode: 409, statusMessage: 'no_such_team' })
        },
      })

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      menuItem('Auf Slot Rot').click()

      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Diesen Slot gibt es nicht mehr.'))
    })

    it('shows every free Seat as „Zu“ with the reason while no Session has a Date, and says when the Slotwahl opens', async () => {
      const { page } = await mountBoard({ teamChoiceOpen: false, pageKind: 'poll' })

      expect(seatAt(page, 1).text()).toContain('Zu')
      expect(seatAt(page, 1).get('[role="img"]').attributes('aria-label')).toBe('Zu. Die Slotwahl öffnet, sobald der Termin steht.')
      expect(page.text()).toContain('Die Slotwahl öffnet, sobald der Termin steht. Bis dahin sitzt du auf der Tribüne.')
      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      expect(menuItem('Auf Slot Rot').textContent).toContain('Die Slotwahl öffnet, sobald der Termin steht.')
    })

    it('has no Team word and no place to enter one, and no word „Team“ anywhere on the board', async () => {
      const { page } = await mountBoard({ members: [kittyAt(seat(1)), larsiAt(seat(2)), sanneAt()] })

      expect(page.find('input').exists()).toBe(false)
      expect(page.text()).not.toMatch(/Team/)
    })
  })

  describe('after the first Session started', () => {
    it('locks a Player\'s Seat and the free Seats for them, and says so', async () => {
      const { page } = await mountBoard({ started: true, members: [kittyAt(seat(1)), larsiAt(seat(2))] })

      expect(page.text()).toContain('Die Slots stehen seit dem Start und bleiben fürs ganze Event. Nur der Host kann noch umsetzen.')
      expect(seatAt(page, 3).get('[role="img"]').attributes('aria-label')).toBe('Gesperrt. Die Slots sind gesperrt, das Event läuft.')
      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      expect(menuItem('Auf die Tribüne').textContent).toContain('Die Slots sind gesperrt, das Event läuft.')
      expect(menuItem('Auf Slot Gelb').getAttribute('aria-disabled')).toBe('true')
    })

    it('tells a Member on the Tribüne that only the Host puts them on a Slot', async () => {
      const { page } = await mountBoard({ started: true })

      expect(page.text()).toContain('Das Event läuft. Die Slots sind gesperrt, nur der Host setzt dich noch auf einen Slot.')
    })

    it('says how many play under the title, and no Team size', async () => {
      const { page } = await mountBoard({ started: true })

      expect(page.text()).toContain('Alle gegen alle mit 3 Spielenden · gesperrt')
      expect(page.text()).not.toContain('à')
    })
  })

  describe('the Host', () => {
    it('moves a Member onto a free Seat while the Event runs', async () => {
      const { page, posted } = await mountBoard({ started: true, isHost: true, viewerId: SANNE, members: [kittyAt(), larsiAt(seat(2)), sanneAt()] })

      expect(seatAt(page, 1).text()).toContain('Frei')
      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      menuItem('Auf Slot Rot').click()

      await vi.waitFor(() => expect(posted).toEqual([{ userId: kitty.id, to: seat(1) }]))
    })

    it('moves a Player off their Seat, and to another free one', async () => {
      const { page, posted } = await mountBoard({ started: true, isHost: true, viewerId: SANNE, members: [kittyAt(seat(1)), larsiAt(seat(2)), sanneAt()] })

      await page.get(`[data-user-id="${LARSI}"]`).trigger('click')
      menuItem('Auf die Tribüne').click()
      await vi.waitFor(() => expect(posted).toEqual([{ userId: LARSI, to: STANDS }]))

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      menuItem('Auf Slot Gelb').click()
      await vi.waitFor(() => expect(posted).toContainEqual({ userId: kitty.id, to: seat(3) }))
    })

    it('tells the Host how many Seats are free while some are taken: the start waits for them', async () => {
      const { page } = await mountBoard({ isHost: true, viewerId: SANNE })

      expect(page.text()).toContain('2 Slots sind frei')
      expect(page.text()).toContain('Die Session startet erst, wenn auf jedem Slot jemand sitzt.')
      expect(page.text()).not.toContain('ungleich')
    })

    it('leaves out the Seat of a Party that is out of a Tournament bracket, between two Sessions (#693)', async () => {
      // Pairing 1 (2 against 3) is decided for Slot 2: Slot 3 is out, and the final is 1 against 2.
      const plan = bracketRead({ names: [null, null, null], rounds: [[1, 2]] }).pairingPlan
      const asHost = { isHost: true, viewerId: SANNE, pageKind: 'between', teamChoiceOpen: false, plan } as const
      const ready = await mountBoard({ ...asHost, members: [kittyAt(seat(1)), larsiAt(seat(2)), sanneAt()] })
      expect(ready.page.text()).not.toContain('frei. Die Session')
      expect(ready.page.text()).not.toContain('Slot ist frei')
      const missing = await mountBoard({ ...asHost, members: [kittyAt(seat(1)), larsiAt(), sanneAt()] })
      expect(missing.page.text()).toContain('1 Slot ist frei')
    })

    it('tells a Member which Seat is free while the Slotwahl is open', async () => {
      const { page } = await mountBoard({ members: [kittyAt(), larsiAt(seat(1)), member('m-3', 'Mo', seat(2))] })

      expect(page.text()).toContain('Slot Gelb ist noch frei. Für dich vielleicht?')
    })
  })

  // #1120: the Host puts somebody onto a taken Seat. From another Seat the two change places, from the Tribüne the Seat's Player goes there.
  describe('the Host swaps two Players', () => {
    const asHost = (options: Options = {}) => mountBoard({ isHost: true, viewerId: SANNE, members: [kittyAt(seat(1)), larsiAt(seat(2)), sanneAt()], ...options })
    const status = (page: Board) => page.get('.sr-only[role="status"]').text()
    const seatedOn = (page: Board, n: number) => seatAt(page, n).find('[data-user-id]').attributes('data-user-id')
    const swapOf = (from: Place) => ({ userId: kitty.id, to: seat(2), from, swapWith: LARSI })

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

    it.each([
      ['before the start', false, 'Tauscht mit Larsi', 'Kitty sitzt jetzt auf Slot Orange, Larsi auf Slot Rot.'],
      ['in a running Event, where both keep their points', true, 'Tauscht mit Larsi, beide behalten ihre Punkte', 'Kitty sitzt jetzt auf Slot Orange, Larsi auf Slot Rot. Beide behalten ihre Punkte.'],
    ])('swaps through the menu, %s: the entry says with whom, and the board says where both sit', async (_name, started, note, said) => {
      const { page, posted } = await asHost({ started })

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      expect(menuItems().map(item => item.textContent?.trim())).toEqual(['Slot RotIst schon hier.', `Auf Slot Orange${note}`, 'Auf Slot Gelb', 'Auf die Tribüne', 'Aus dem Event entfernen'])
      expect(menuItem('Auf Slot Orange').getAttribute('aria-disabled')).toBeNull()
      menuItem('Auf Slot Orange').click()

      await vi.waitFor(() => expect(posted).toEqual([swapOf(seat(1))]))
      await vi.waitFor(() => expect(status(page)).toBe(said))
    })

    it('sends the Seat\'s Player to the Tribüne when the other comes from there', async () => {
      const { page, posted } = await asHost({ members: [kittyAt(), larsiAt(seat(2)), sanneAt()] })

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      expect(menuItem('Auf Slot Orange').textContent).toContain('Larsi geht auf die Tribüne')
      menuItem('Auf Slot Orange').click()

      await vi.waitFor(() => expect(posted).toEqual([swapOf(STANDS)]))
      await vi.waitFor(() => expect(status(page)).toBe('Kitty sitzt jetzt auf Slot Orange, Larsi auf der Tribüne.'))
    })

    // A Party's points stay with its Seat (ADR 0021), so somebody from the Tribüne takes them over: the Host reads it before letting go, and after.
    it('says once the Event has started that somebody from the Tribüne takes over the points, in the menu and after the move', async () => {
      const { page } = await asHost({ started: true, members: [kittyAt(), larsiAt(seat(2)), sanneAt()] })

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      expect(menuItem('Auf Slot Orange').textContent).toContain('Schickt Larsi auf die Tribüne und übernimmt die Punkte')
      menuItem('Auf Slot Orange').click()

      await vi.waitFor(() => expect(status(page)).toBe('Kitty sitzt jetzt auf Slot Orange und übernimmt die Punkte. Larsi ist auf der Tribüne.'))
    })

    it('says so on the Seat too while somebody is held over it, and of a swap that both keep theirs', async () => {
      const takeover = await asHost({ started: true, members: [kittyAt(), larsiAt(seat(2)), sanneAt()] })
      await holdOverOrange(takeover.page)
      expect(seatAt(takeover.page, 2).text()).toContain('Auswechseln')
      expect(seatAt(takeover.page, 2).text()).toContain('übernimmt die Punkte')
      expect(status(takeover.page)).toBe('Slot Orange: Schickt Larsi auf die Tribüne und übernimmt die Punkte')
      letGo()
      vi.restoreAllMocks()

      const swap = await asHost({ started: true })
      await holdOverOrange(swap.page)
      expect(seatAt(swap.page, 2).text()).toContain('Tauschen')
      expect(seatAt(swap.page, 2).text()).toContain('beide behalten ihre Punkte')
      expect(status(swap.page)).toBe('Slot Orange: Tauscht mit Larsi, beide behalten ihre Punkte')
      letGo()
    })

    it('speaks of games won in a Tournament bracket, which has no points (#693)', async () => {
      const plan = bracketRead({ names: [null, null, null] }).pairingPlan
      const swap = await asHost({ started: true, plan })
      await swap.page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      expect(menuItem('Auf Slot Orange').textContent).toContain('Tauscht mit Larsi, beide behalten ihre Siege')
      menuItem('Auf Slot Orange').click()
      await vi.waitFor(() => expect(status(swap.page)).toBe('Kitty sitzt jetzt auf Slot Orange, Larsi auf Slot Rot. Beide behalten ihre Siege.'))
      swap.page.unmount()

      const takeover = await asHost({ started: true, plan, members: [kittyAt(), larsiAt(seat(2)), sanneAt()] })
      await holdOverOrange(takeover.page)
      expect(seatAt(takeover.page, 2).text()).toContain('übernimmt den Platz')
      expect(status(takeover.page)).toBe('Slot Orange: Schickt Larsi auf die Tribüne und übernimmt den Platz im Turnierbaum')
      letGo()
      await vi.waitFor(() => expect(status(takeover.page)).toBe('Kitty sitzt jetzt auf Slot Orange und übernimmt den Platz im Turnierbaum. Larsi ist auf der Tribüne.'))
    })

    it('says nothing of points before the start', async () => {
      const { page } = await asHost({ members: [kittyAt(), larsiAt(seat(2)), sanneAt()] })
      await holdOverOrange(page)

      expect(seatAt(page, 2).text()).not.toContain('Punkte')
      letGo()
    })

    // The person's button is drawn anew in the other zone, and with it the focus was gone.
    describe('from the keyboard', () => {
      const focused = () => document.activeElement?.getAttribute('data-user-id')

      it.each([
        ['a swap', [kittyAt(seat(1)), larsiAt(seat(2)), sanneAt()], 'Auf Slot Orange'],
        ['a takeover from the Tribüne', [kittyAt(), larsiAt(seat(2)), sanneAt()], 'Auf Slot Orange'],
        ['a move onto a free Seat', [kittyAt(), larsiAt(seat(2)), sanneAt()], 'Auf Slot Gelb'],
        ['a move to the Tribüne', [kittyAt(seat(1)), larsiAt(seat(2)), sanneAt()], 'Auf die Tribüne'],
      ])('keeps the focus on who was moved after %s', async (_name, members, entry) => {
        const { page, posted } = await asHost({ members, attach: true })
        await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
        menuItem(entry).focus()
        menuItem(entry).click()

        await vi.waitFor(() => expect(posted).toHaveLength(1))
        await vi.waitFor(() => expect(focused()).toBe(kitty.id))
      })

      it('puts it on them again when the move was refused and they went back', async () => {
        const { page } = await asHost({
          attach: true,
          answer: () => {
            throw createError({ statusCode: 409, statusMessage: 'seat_changed' })
          },
        })
        await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
        menuItem('Auf Slot Orange').focus()
        menuItem('Auf Slot Orange').click()

        await vi.waitFor(() => expect(shownToasts()).not.toHaveLength(0))
        await vi.waitFor(() => expect(seatedOn(page, 1)).toBe(kitty.id))
        await vi.waitFor(() => expect(focused()).toBe(kitty.id))
      })
    })

    it.each(['mouse', 'touch'] as const)('swaps by dragging with %s: the taken Seat lights up, keeps its Player in sight and says what letting go does', async (pointerType) => {
      const { page, posted } = await asHost()
      await holdOverOrange(page, pointerType)

      expect(seatAt(page, 2).classes()).toContain('bg-primary')
      expect(seatAt(page, 2).text()).toContain('Larsi')
      expect(seatAt(page, 2).text()).toContain('Tauschen')
      expect(status(page)).toBe('Slot Orange: Tauscht mit Larsi')
      letGo()

      await vi.waitFor(() => expect(posted).toEqual([swapOf(seat(1))]))
    })

    it('says „Auswechseln“ on the Seat while somebody from the Tribüne is held over it', async () => {
      const { page, posted } = await asHost({ members: [kittyAt(), larsiAt(seat(2)), sanneAt()] })
      await holdOverOrange(page)

      expect(seatAt(page, 2).text()).toContain('Auswechseln')
      expect(status(page)).toBe('Slot Orange: Larsi geht auf die Tribüne')
      letGo()

      await vi.waitFor(() => expect(posted).toEqual([swapOf(STANDS)]))
    })

    it('draws both in their new places before the server answered, and both back when the board had changed', async () => {
      let answer!: () => void
      const { page } = await asHost({
        answer: async () => {
          await new Promise<void>((resolve) => {
            answer = resolve
          })
          throw createError({ statusCode: 409, statusMessage: 'seat_changed' })
        },
      })

      await page.get(`[data-user-id="${kitty.id}"]`).trigger('click')
      menuItem('Auf Slot Orange').click()
      await vi.waitFor(() => expect([seatedOn(page, 1), seatedOn(page, 2)]).toEqual([LARSI, kitty.id]))
      await vi.waitFor(() => expect(answer).toBeDefined())
      answer()

      await vi.waitFor(() => expect([seatedOn(page, 1), seatedOn(page, 2)]).toEqual([kitty.id, LARSI]))
      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Auf dem Spielbrett hat sich gerade etwas geändert. Schau es dir nochmal an.'))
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
