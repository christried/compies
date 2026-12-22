import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import GameBoard from '~/components/board/GameBoard.vue'
import type { EventPageState } from '~/utils/event/event-page'
import type { Place } from '~~/shared/board'
import type { BoardTeam, MemberView } from '~~/shared/event'
import { envelope, type RoomMessage } from '~~/shared/realtime'
import { defaultSettings, type EventSettings } from '~~/shared/settings'
import EventPage from '~/pages/e/[slug]/index.vue'
import { pairingPlanKey } from '~/composables/pairings/usePairings'
import { kitty, signInAs } from './auth'
import { bracketRead } from './bracket-view'
import { LARSI, memberView, SANNE, serve, shownToasts, view } from './event-page'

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
const group = (page: Board, label: string) => page.get(`[role="group"][aria-label="${label}"]`)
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

  describe('the phases', () => {
    it('shows only the Tribüne, and says why, for an Event that was never set up', async () => {
      const { page } = await mountBoard({ settings: null, teamChoiceOpen: false, members: [kittyAt(), larsiAt(), sanneAt()] })

      expect(page.text()).toContain('Teams gibt es, sobald das Event eingerichtet ist. Bis dahin bleibst du auf der Tribüne.')
      expect(group(page, 'Tribüne').text()).toContain('Larsi')
      expect(page.findAll('[role="group"]').map(element => element.attributes('aria-label'))).toEqual(['Tribüne'])
    })

    it('draws one zone, the Tribüne, with its name and count and no sub-line, and no Bench and no Zuschauer (#800)', async () => {
      const { page } = await mountBoard()

      expect(page.findAll('[data-drop-zone="stands"]')).toHaveLength(1)
      expect(page.findAll('[data-drop-zone="bench"]')).toHaveLength(0)
      expect(group(page, 'Tribüne').text()).not.toContain('Noch ohne Team, unbegrenzt')
      expect(group(page, 'Tribüne').get('h3').text()).toBe('Tribüne')
      expect(group(page, 'Tribüne').get('header').text()).toMatch(/^Tribüne\s*3$/)
      expect(page.text()).not.toMatch(/Bench|Zuschauer|spielen nicht mit/)
    })

    it('says the Tribüne is empty when everybody sits in a team', async () => {
      const { page } = await mountBoard({ members: [kittyAt(team(1)), larsiAt(team(2)), sanneAt(team(1))] })

      expect(group(page, 'Tribüne').text()).toContain('Die Tribüne ist leer.')
    })

    it('locks the free slots with the reason for a Player while no Session has a Date', async () => {
      const { page } = await mountBoard({ teamChoiceOpen: false })

      expect(page.text()).toContain('Teamwahl öffnet, sobald der Termin steht. Bis dahin bleibst du auf der Tribüne.')
      const locked = page.findAll('[role="img"]')
      expect(locked).toHaveLength(4)
      expect(locked[0]!.attributes('aria-label')).toBe('Zu. Teamwahl öffnet, sobald der Termin steht.')
      expect(locked[0]!.text()).toBe('Zu')
      expect(page.text()).not.toContain('Frei')
    })

    it('leaves the free slots open for the Host in the poll, who may move anyone any time', async () => {
      const { page } = await mountBoard({ teamChoiceOpen: false, viewerId: SANNE, isHost: true })

      expect(page.findAll('[role="img"]')).toHaveLength(0)
      expect(page.text()).toContain('Frei')
    })

    it('shows the free slots up to the Team size when Team choice is open, and names them in the zone', async () => {
      const { page } = await mountBoard({ members: [kittyAt(), larsiAt(team(1)), sanneAt()] })

      expect(group(page, 'Team Rot, 1 von 2 frei').text()).toContain('Larsi')
      expect(group(page, 'Team Rot, 1 von 2 frei').text()).toContain('Frei')
      expect(group(page, 'Team Orange, 2 von 2 frei').text().match(/Frei/g)).toHaveLength(2)
      expect(page.findAll('[role="img"]')).toHaveLength(0)
    })
  })

  describe('what the board says about itself under its title (#166)', () => {
    const meta = (page: Board) => page.get('h2 + span').text()

    it('says who is there in an Event that was never set up, how full the slots are while Team choice is open, and that the teams are locked once the Event runs', async () => {
      expect(meta((await mountBoard({ settings: null, teamChoiceOpen: false })).page)).toBe('3 Leute da')
      expect(meta((await mountBoard({ settings: null, teamChoiceOpen: false, members: [kittyAt()] })).page)).toBe('1 Person da')
      expect(meta((await mountBoard({ members: [kittyAt(team(1)), larsiAt(), sanneAt()] })).page)).toBe('1 von 4 Slots besetzt')
      expect(meta((await mountBoard({ started: true })).page)).toBe('2 Teams à 2 · gesperrt')
    })

    it('says nothing next to the title while the Team choice is still closed, to a Member and to the Host (#800)', async () => {
      const member = (await mountBoard({ teamChoiceOpen: false })).page
      const host = (await mountBoard({ teamChoiceOpen: false, viewerId: SANNE, isHost: true })).page

      expect(member.find('h2 + span').exists()).toBe(false)
      expect(host.find('h2 + span').exists()).toBe(false)
    })

    it('shows the word „gesperrt“ of the running line in the danger colour and the teams part not, to a Member and to the Host (#800)', async () => {
      for (const options of [{}, { viewerId: SANNE, isHost: true }]) {
        const { page } = await mountBoard({ started: true, ...options })

        const word = page.get('h2 + span span')
        expect(word.text()).toBe('gesperrt')
        expect(word.classes()).toContain('text-error-fg')
        expect(page.get('h2 + span').classes()).not.toContain('text-error-fg')
      }
    })

    it('leaves out the locked notice where the page says so, between two Sessions', async () => {
      const { page } = await mountBoard({ started: true, pageKind: 'between' })

      expect(page.text()).not.toContain('Das Event läuft')
      expect(page.text()).not.toContain('Dein Teamwort kannst du weiter ändern')
    })

    it('hints at the long press while Team choice is open, to a Member and to the Host, and in no other phase (#800)', async () => {
      for (const options of [{}, { viewerId: SANNE, isHost: true }]) {
        expect((await mountBoard(options)).page.text()).toContain('Gedrückt halten, dann ziehen')
        expect((await mountBoard({ ...options, settings: null, teamChoiceOpen: false })).page.text()).not.toContain('Gedrückt halten')
        expect((await mountBoard({ ...options, teamChoiceOpen: false })).page.text()).not.toContain('Gedrückt halten')
        expect((await mountBoard({ ...options, started: true })).page.text()).not.toContain('Gedrückt halten')
      }
    })
  })

  describe('after the first Session started (#164)', () => {
    const running = (extra: Options = {}) => mountBoard({ started: true, ...extra })

    it('locks the free slots as „Gesperrt“ with the reason for a Player', async () => {
      const { page } = await running({ members: [kittyAt(), larsiAt(team(1)), sanneAt()] })

      const locked = page.findAll('[role="img"][aria-label^="Gesperrt"]')
      expect(locked).toHaveLength(3)
      expect(locked[0]!.attributes('aria-label')).toBe('Gesperrt. Teams sind gesperrt, das Event läuft.')
      expect(locked[0]!.text()).toBe('Gesperrt')
      expect(page.text()).not.toContain('Frei')
    })

    it('leaves the free slots open for the Host, who moves anyone', async () => {
      const { page } = await running({ viewerId: SANNE, isHost: true })

      expect(page.findAll('[role="img"][aria-label^="Gesperrt"]')).toHaveLength(0)
      expect(page.text()).toContain('Frei')
    })

    it('tells the Host, a Player in a team and everyone else what is locked', async () => {
      const host = await running({ viewerId: SANNE, isHost: true })
      expect(host.page.text()).toContain('Event läuft: nur du kannst noch tauschen.')

      const player = await running({ members: [kittyAt(team(1)), larsiAt(), sanneAt()] })
      expect(player.page.text()).toContain('Teams sind gesperrt. Dein Teamwort kannst du weiter ändern.')

      const other = await running({ members: [kittyAt(), larsiAt(team(1)), sanneAt()] })
      expect(other.page.text()).toContain('Das Event läuft. Die Teams sind gesperrt, nur der Host setzt dich noch in ein Team.')

      expect(host.page.text()).not.toContain('Dein Teamwort')
      expect(other.page.text()).not.toContain('Dein Teamwort')
    })

    it('does not tell the Host about uneven teams any more: the start is over', async () => {
      const { page } = await running({ members: [kittyAt(), larsiAt(team(1)), sanneAt(team(1))], viewerId: SANNE, isHost: true })

      expect(page.text()).not.toContain('Die Session startet erst')
    })

    it('refuses a Player on the Tribüne a team in the MoveToMenu with the reason', async () => {
      const { page } = await running({ members: [kittyAt(), larsiAt(team(1)), sanneAt()] })

      await person(page, kitty.id).trigger('click')

      expect(menuItem('Auf die Tribüne').textContent).toContain('Ist schon hier.')
      expect(menuItem('Nach Team Orange').getAttribute('aria-disabled')).toBe('true')
      expect(menuItem('Nach Team Orange').textContent).toContain('Teams sind gesperrt, das Event läuft.')
    })

    it('refuses a Player in a team the way out, even to the Tribüne, with the same reason', async () => {
      const { page } = await running({ members: [kittyAt(team(1)), larsiAt(), sanneAt()] })

      await person(page, kitty.id).trigger('click')

      expect(menuItem('Auf die Tribüne').getAttribute('aria-disabled')).toBe('true')
      expect(menuItem('Auf die Tribüne').textContent).toContain('Teams sind gesperrt, das Event läuft.')
    })

    it('lets the Host move a Player into a team', async () => {
      const { page, posted } = await running({ members: [kittyAt(), larsiAt(), sanneAt()], viewerId: SANNE, isHost: true })

      await person(page, kitty.id).trigger('click')
      expect(menuItem('Nach Team Orange').getAttribute('aria-disabled')).not.toBe('true')
      menuItem('Nach Team Orange').click()
      await settle()

      expect(posted).toEqual([{ userId: kitty.id, to: team(2) }])
    })

    it('puts no lock in a team\'s count pill: the Team name stays open after the start (#438)', async () => {
      const { page } = await running({ members: [kittyAt(team(1)), larsiAt(), sanneAt()], viewerId: SANNE, isHost: true })

      const pills = page.findAll('[data-drop-zone^="team-"] > header .num-ui')
      expect(pills.map(pill => pill.text())).toEqual(['1/2', '0/2'])
      for (const pill of pills) expect(pill.find('[role="img"]').exists()).toBe(false)
      expect(page.text()).not.toContain('Eingefroren seit dem Start.')
    })

    it('keeps the lock on the free places for a Player, none in the count pill', async () => {
      const { page } = await running({ members: [kittyAt(team(1)), larsiAt(), sanneAt()] })

      expect(page.findAll('[role="img"][aria-label^="Gesperrt"]')).toHaveLength(3)
      expect(page.text()).not.toContain('Eingefroren')
    })
  })

  describe('moving from the keyboard', () => {
    it('opens the MoveToMenu from a person and moves them to the place picked', async () => {
      const { page, posted } = await mountBoard()
      const button = person(page, kitty.id)

      await button.trigger('click')

      expect(button.attributes('aria-expanded')).toBe('true')
      expect(menu()).not.toBeNull()
      expect(menu()!.getAttribute('role')).toBe('menu')
      expect(document.body.textContent).toContain('Wohin, Kitty?')
      expect(document.activeElement?.getAttribute('role')).toBe('menuitem')
      menuItem('Nach Team Orange').click()
      await vi.waitFor(() => expect(posted).toEqual([{ userId: kitty.id, to: team(2) }]))
      await settle()
      expect(menu()).toBeNull()
    })

    it('moves to the Tribüne the same way', async () => {
      const { page, posted } = await mountBoard({ members: [kittyAt(team(1)), larsiAt(), sanneAt()] })

      await person(page, kitty.id).trigger('click')
      menuItem('Auf die Tribüne').click()

      await vi.waitFor(() => expect(posted).toEqual([{ userId: kitty.id, to: { zone: 'stands' } }]))
    })
  })

  describe('the MoveToMenu reasons', () => {
    it('disables a full team, the place the person is in, and says why', async () => {
      const { page, posted } = await mountBoard({ members: [kittyAt(), larsiAt(team(1)), sanneAt(team(1))] })

      await person(page, kitty.id).trigger('click')

      const full = menuItem('Nach Team Rot')
      expect(full.getAttribute('aria-disabled')).toBe('true')
      expect(full.textContent).toContain('Team ist voll.')
      expect(menuItem('Auf die Tribüne').textContent).toContain('Ist schon hier.')
      expect(menuItem('Nach Team Orange').getAttribute('aria-disabled')).toBeNull()
      full.click()
      await settle()
      expect(posted).toEqual([])
    })

    it('disables the teams in the poll with the reason, and the Tribüne where the Player already is', async () => {
      const { page } = await mountBoard({ teamChoiceOpen: false })

      await person(page, kitty.id).trigger('click')

      expect(menuItem('Nach Team Rot').getAttribute('aria-disabled')).toBe('true')
      expect(menuItem('Nach Team Rot').textContent).toContain('Teamwahl öffnet, sobald der Termin steht.')
      expect(menuItem('Auf die Tribüne').textContent).toContain('Ist schon hier.')
    })

    it('offers the teams and "Auf die Tribüne" and nothing else', async () => {
      const { page } = await mountBoard({ members: [kittyAt(team(1)), larsiAt(), sanneAt()] })

      await person(page, kitty.id).trigger('click')

      const items = [...menu()!.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      expect(items.map(item => item.textContent?.trim().split('\n')[0])).toEqual([expect.stringContaining('Team Rot'), expect.stringContaining('Team Orange'), expect.stringContaining('Auf die Tribüne')])
      expect(menu()!.textContent).not.toContain('Bench')
    })

    it('lets a Player see that only the Host moves somebody else', async () => {
      const { page } = await mountBoard()

      await person(page, LARSI).trigger('click')

      expect(document.body.textContent).toContain('Wohin, Larsi?')
      const items = [...menu()!.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      expect(items).toHaveLength(3)
      expect(items.every(item => item.getAttribute('aria-disabled') === 'true')).toBe(true)
      expect(items[0]!.textContent).toContain('Nur der Host kann andere verschieben.')
    })

    it('lets the Host move somebody else into a team', async () => {
      const { page, posted } = await mountBoard({ viewerId: SANNE, isHost: true, teamChoiceOpen: false })

      await person(page, LARSI).trigger('click')
      expect(menuItem('Nach Team Rot').getAttribute('aria-disabled')).toBeNull()
      menuItem('Nach Team Rot').click()

      await vi.waitFor(() => expect(posted).toEqual([{ userId: LARSI, to: team(1) }]))
    })
  })

  describe('removing somebody from the Event (#896)', () => {
    const REMOVE = 'Aus dem Event entfernen'
    const items = () => [...menu()!.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    const entry = () => items().find(item => item.textContent?.includes(REMOVE))
    const removeDialog = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find(node => node.textContent?.includes('aus dem Event entfernen?'))
    const host = { viewerId: SANNE, isHost: true }

    it('ends the Host\'s menu on a Member of the Tribüne with the entry, set apart, in the danger colour and not dimmed', async () => {
      const { page } = await mountBoard({ ...host, members: [kittyAt(team(1)), larsiAt(), sanneAt()] })

      await person(page, LARSI).trigger('click')

      expect(items().map(item => item.textContent?.trim().split('\n')[0])).toEqual([expect.stringContaining('Team Rot'), expect.stringContaining('Team Orange'), expect.stringContaining('Auf die Tribüne'), REMOVE])
      expect(items().at(-1)).toBe(entry())
      expect(entry()!.getAttribute('aria-disabled')).toBeNull()
      expect(entry()!.className).toContain('text-error-fg')
      expect(entry()!.className).not.toContain('text-ink ')
      expect(entry()!.closest('li')!.className).toContain('border-t')
      expect(items()[2]!.closest('li')!.className).not.toContain('border-t')
      expect(items().slice(0, 3).every(item => !item.className.includes('text-error-fg'))).toBe(true)
    })

    it('has it on a Member on a Seat as well, and on the only other Member of the Event', async () => {
      const seated = await mountBoard({ ...host, members: [kittyAt(team(1)), larsiAt(), sanneAt()] })
      await person(seated.page, kitty.id).trigger('click')
      expect(items().at(-1)!.textContent).toContain(REMOVE)
      document.body.innerHTML = ''

      const alone = await mountBoard({ ...host, members: [larsiAt(team(2)), sanneAt()] })
      await person(alone.page, LARSI).trigger('click')
      expect(items().at(-1)!.textContent).toContain(REMOVE)
    })

    it.each<[string, Partial<Options>]>([
      ['an Event that was never set up', { settings: null, teamChoiceOpen: false, pageKind: 'setup' }],
      ['the poll', { teamChoiceOpen: false, pageKind: 'poll' }],
      ['open Team choice', { pageKind: 'teams' }],
      ['a running Session', { started: true, pageKind: 'running' }],
      ['between two Sessions', { started: true, pageKind: 'between' }],
      ['after the last Session', { started: true, pageKind: 'done' }],
    ])('has it in %s', async (_name, options) => {
      const { page } = await mountBoard({ ...host, ...options, members: [kittyAt(), larsiAt(), sanneAt()] })

      await person(page, LARSI).trigger('click')

      expect(items().at(-1)!.textContent).toContain(REMOVE)
    })

    it('has none on the Host\'s own person', async () => {
      const { page } = await mountBoard({ ...host })

      await person(page, SANNE).trigger('click')

      expect(menu()).not.toBeNull()
      expect(menu()!.textContent).not.toContain(REMOVE)
    })

    it('has none in a Member\'s menu, not on anybody and not on their own person', async () => {
      const { page } = await mountBoard()

      await person(page, LARSI).trigger('click')
      expect(menu()!.textContent).not.toContain(REMOVE)
      document.body.innerHTML = ''

      const own = await mountBoard()
      await person(own.page, kitty.id).trigger('click')
      expect(menu()!.textContent).not.toContain(REMOVE)
    })

    it('has none once the Event is finished', async () => {
      const { page } = await mountBoard({ ...host, started: true, pageKind: 'finished' })

      await person(page, LARSI).trigger('click')

      expect(menu()!.textContent).not.toContain(REMOVE)
    })

    it('adds no place to drop on', async () => {
      const { page } = await mountBoard({ ...host })

      await person(page, LARSI).trigger('click')

      expect(page.findAll('[data-drop-zone]').map(zone => zone.attributes('data-drop-zone'))).toEqual(['team-1', 'team-2', 'stands'])
    })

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

    it('puts the focus back on the person when the sheet closes, though the menu row that opened it is gone', async () => {
      const { page } = await mountBoard({ ...host, attach: true })
      await person(page, LARSI).trigger('click')
      entry()!.click()
      await settle()

      removeDialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await settle()

      expect(document.activeElement).toBe(person(page, LARSI).element)
    })

    it('closes the menu quietly when its person leaves the Event', async () => {
      const { page } = await mountBoard({ ...host })
      await person(page, LARSI).trigger('click')

      await page.setProps({ members: [kittyAt(), sanneAt()] })
      await settle()

      expect(menu()).toBeNull()
      expect(shownToasts()).toEqual([])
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

    it('drops the person from a Member\'s board when the Members shrink, with no menu and no sheet', async () => {
      const { page } = await mountBoard()
      expect(page.find(`[data-user-id="${LARSI}"]`).exists()).toBe(true)

      await page.setProps({ members: [kittyAt(), sanneAt()] })

      expect(page.find(`[data-user-id="${LARSI}"]`).exists()).toBe(false)
      expect(removeDialog()).toBeUndefined()
    })
  })

  describe('dragging', () => {
    it('moves a Player who drops their own avatar on a team, and lights the team up on the way', async () => {
      layOutBoard()
      const { page, posted } = await mountBoard()

      await person(page, kitty.id).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 340 })
      pointer('pointermove', 350, 50)
      await nextTick()

      expect(group(page, 'Team Orange, 2 von 2 frei').text()).toContain('Hier rein')
      expect(page.get('[role="status"]').text()).toBe('Team Orange, 2 von 2 frei')
      pointer('pointerup', 350, 50)

      await vi.waitFor(() => expect(posted).toEqual([{ userId: kitty.id, to: team(2) }]))
    })

    it('moves a Player who drops their own avatar from a team on the Tribüne, and lights it up on the way', async () => {
      layOutBoard()
      const { page, posted } = await mountBoard({ members: [kittyAt(team(1)), larsiAt(), sanneAt()] })

      await person(page, kitty.id).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 20 })
      pointer('pointermove', 50, 340)
      await nextTick()

      expect(page.get('[data-drop-zone="stands"]').classes()).toContain('border-focus')
      pointer('pointerup', 50, 340)

      await vi.waitFor(() => expect(posted).toEqual([{ userId: kitty.id, to: STANDS }]))
    })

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

    it('lets a finger that moves before the long press scroll instead of dragging', async () => {
      layOutBoard()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { page, posted } = await mountBoard()

      await person(page, kitty.id).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 340 })
      pointer('pointermove', 20, 300)
      vi.advanceTimersByTime(400)
      pointer('pointermove', 350, 50)
      pointer('pointerup', 350, 50)
      vi.useRealTimers()
      await settle()

      expect(posted).toEqual([])
    })

    it('puts a plate behind a lifted person\'s name', async () => {
      layOutBoard()
      const { page } = await mountBoard({ viewerId: SANNE, isHost: true })

      await person(page, LARSI).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 340 })
      pointer('pointermove', 50, 390)
      await nextTick()

      const plates = person(page, LARSI).findAll('[data-testid="name-plate"]')
      expect(plates).toHaveLength(1)
      expect(page.findAll('[data-testid="name-plate"]')).toHaveLength(1)
      expect(plates[0]!.element.parentElement?.textContent).toContain('Larsi')
      pointer('pointerup', 20, 340)
      await settle()
    })

    it('puts the plate on a finger\'s lift after the long press', async () => {
      layOutBoard()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { page } = await mountBoard()

      await person(page, kitty.id).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 340 })
      await nextTick()
      expect(page.findAll('[data-testid="name-plate"]')).toHaveLength(0)

      vi.advanceTimersByTime(300)
      pointer('pointermove', 50, 390)
      await nextTick()
      vi.useRealTimers()

      expect(person(page, kitty.id).findAll('[data-testid="name-plate"]')).toHaveLength(1)
      pointer('pointerup', 20, 340)
      await settle()
    })

    it('shows no plate behind a resting name', async () => {
      layOutBoard()
      const { page } = await mountBoard()

      expect(page.findAll('[data-testid="name-plate"]')).toHaveLength(0)
    })

    it('puts no plate behind a Player\'s pick of somebody else', async () => {
      layOutBoard()
      const { page } = await mountBoard()

      await person(page, SANNE).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 340 })
      pointer('pointermove', 50, 390)
      await nextTick()

      expect(page.findAll('[data-testid="name-plate"]')).toHaveLength(0)
      pointer('pointerup', 20, 340)
      await settle()
    })

    it('puts the plate behind „Du“ for the viewer\'s own lift', async () => {
      layOutBoard()
      const { page } = await mountBoard()

      await person(page, kitty.id).trigger('pointerdown', { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 340 })
      pointer('pointermove', 50, 390)
      await nextTick()

      const plates = person(page, kitty.id).findAll('[data-testid="name-plate"]')
      expect(plates).toHaveLength(1)
      expect(plates[0]!.element.parentElement?.textContent).toContain('Du')
      pointer('pointerup', 20, 340)
      await settle()
    })
  })

  describe('picking up by the avatar (#207)', () => {
    it('never drags the avatar\'s picture as an image', async () => {
      const { page } = await mountBoard()

      expect(person(page, LARSI).find('img').attributes('draggable')).toBe('false')
      expect(person(page, LARSI).find('img').classes()).toContain('pointer-events-none')
    })

    it('cancels the browser\'s own drag on a person', async () => {
      const { page } = await mountBoard()
      const event = new Event('dragstart', { bubbles: true, cancelable: true })

      person(page, LARSI).find('img').element.dispatchEvent(event)

      expect(event.defaultPrevented).toBe(true)
    })
  })

  describe('an own move', () => {
    it('shows at once, before the server has answered', async () => {
      let release: () => void = () => undefined
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const { page, posted } = await mountBoard({ answer: async (body) => {
        await gate
        return { userId: body.userId, to: body.to }
      } })

      await person(page, kitty.id).trigger('click')
      menuItem('Nach Team Rot').click()
      await vi.waitFor(() => expect(posted).toHaveLength(1))
      await nextTick()

      expect(person(page, kitty.id).attributes('aria-label')).toBe('Kitty, Team Rot')
      expect(group(page, 'Team Rot, 1 von 2 frei').text()).toContain('Du')
      release()
      await settle()
    })

    it('pops the own move once (#208)', async () => {
      const animate = vi.fn()
      Element.prototype.animate = animate
      let release: () => void = () => undefined
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const { page, posted } = await mountBoard({ answer: async (body) => {
        await gate
        return { userId: body.userId, to: body.to }
      } })

      await person(page, kitty.id).trigger('click')
      menuItem('Nach Team Rot').click()
      await vi.waitFor(() => expect(posted).toHaveLength(1))
      await nextTick()

      expect(landingsOf(animate)).toHaveLength(1)
      release()
      await settle()
    })

    it('goes back to where it was with a toast when the server refuses', async () => {
      const { page } = await mountBoard({ answer: () => {
        throw createError({ statusCode: 409, statusMessage: 'team_choice_closed' })
      } })

      await person(page, kitty.id).trigger('click')
      menuItem('Nach Team Rot').click()

      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Teamwahl öffnet, sobald der Termin steht.'))
      expect(person(page, kitty.id).attributes('aria-label')).toBe('Kitty, Tribüne')
    })

    // The race of #421: the Host lowered the team count while this board was open.
    it('says that the team is gone when the server refuses the move with no_such_team', async () => {
      const { page } = await mountBoard({ answer: () => {
        throw createError({ statusCode: 400, statusMessage: 'no_such_team' })
      } })

      await person(page, kitty.id).trigger('click')
      menuItem('Nach Team Rot').click()

      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Dieses Team gibt es nicht mehr.'))
    })

    it('a refused own move pops once on the drop and bounces home without a second pop (#208)', async () => {
      layOutBoard()
      const animate = vi.fn()
      Element.prototype.animate = animate
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? 'full' : '') } as CSSStyleDeclaration)
      const { page } = await mountBoard({ answer: () => {
        throw createError({ statusCode: 409, statusMessage: 'team_choice_closed' })
      } })

      await person(page, kitty.id).trigger('click')
      menuItem('Nach Team Rot').click()

      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Teamwahl öffnet, sobald der Termin steht.'))
      expect(person(page, kitty.id).attributes('aria-label')).toBe('Kitty, Tribüne')
      expect(landingsOf(animate)).toHaveLength(1)
      expect(animate.mock.calls.some(([, options]) => (options as { easing: string }).easing === 'cubic-bezier(.5,1.8,.4,.8)')).toBe(true)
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

    it('says the same to the Host whose move of a Member into the full team was refused (#800)', async () => {
      const { page } = await mountBoard({
        members: [kittyAt(), larsiAt(), sanneAt(team(1))],
        viewerId: SANNE,
        isHost: true,
        answer: () => {
          throw createError({ statusCode: 409, statusMessage: 'team_full', data: { winnerId: LARSI } })
        },
      })

      await person(page, kitty.id).trigger('click')
      menuItem('Nach Team Rot').click()

      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Larsi war schneller. Der letzte Slot in Team Rot ist weg.'))
    })
  })

  describe('somebody else\'s move', () => {
    it('moves their avatar as soon as the room says so', async () => {
      const { page, send } = await mountBoard()
      expect(person(page, LARSI).attributes('aria-label')).toBe('Larsi, Tribüne')

      send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
      await nextTick()

      expect(person(page, LARSI).attributes('aria-label')).toBe('Larsi, Team Orange')
      expect(group(page, 'Team Orange, 1 von 2 frei').text()).toContain('Larsi')
    })

    it('leaves no timer behind when the board goes away', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { page, send } = await mountBoard()
      const before = vi.getTimerCount()

      send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
      expect(vi.getTimerCount()).toBe(before + 1)
      page.unmount()

      expect(vi.getTimerCount()).toBe(before)
    })

    it('glides the avatar from its old slot to the new one when the Host moves somebody (#208)', async () => {
      layOutBoard()
      const animate = vi.fn()
      Element.prototype.animate = animate
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? 'full' : '') } as CSSStyleDeclaration)
      const { page, send } = await mountBoard()

      send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
      await nextTick()
      await nextTick()

      expect(animate).toHaveBeenCalled()
      const [keyframes, options] = animate.mock.calls[0] as [{ transform: string }[], { duration: number, easing: string }]
      expect(keyframes[0]!.transform).toBe('translate(-300px, 300px)')
      expect(options.duration).toBe(360)
      expect(options.easing).toBe('cubic-bezier(.34,1.56,.64,1)')
      expect(person(page, LARSI).attributes('aria-label')).toBe('Larsi, Team Orange')
    })

    it('lands somebody else\'s move with a pop (#208)', async () => {
      layOutBoard()
      const animate = vi.fn()
      Element.prototype.animate = animate
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? 'full' : '') } as CSSStyleDeclaration)
      const { page, send } = await mountBoard()

      send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
      await nextTick()
      await nextTick()

      expect(landingsOf(animate)).toEqual([person(page, LARSI).element.firstElementChild])
    })

    it('somebody already in the team doesn\'t pop when another person joins (#208)', async () => {
      layOutBoard()
      const animate = vi.fn()
      Element.prototype.animate = animate
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? 'full' : '') } as CSSStyleDeclaration)
      const { page, send } = await mountBoard({ members: [kittyAt(team(2)), larsiAt(), sanneAt()] })

      send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
      await nextTick()
      await nextTick()

      expect(landingsOf(animate)).toEqual([person(page, LARSI).element.firstElementChild])
    })

    it('a move between a team and the Tribüne glides and lands (#208)', async () => {
      layOutBoard()
      const animate = vi.fn()
      Element.prototype.animate = animate
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? 'full' : '') } as CSSStyleDeclaration)
      const { page, send } = await mountBoard({ members: [kittyAt(), larsiAt(team(1)), sanneAt()] })

      send({ type: 'member.moved', userId: LARSI, from: team(1), to: STANDS, by: LARSI })
      await nextTick()
      await nextTick()

      const glides = animate.mock.calls.filter(([keyframes]) => (keyframes as { transform: string }[])[0]?.transform.startsWith('translate('))
      expect(glides).toHaveLength(1)
      expect((glides[0]![1] as { easing: string }).easing).toBe('cubic-bezier(.34,1.56,.64,1)')
      expect(landingsOf(animate)).toEqual([person(page, LARSI).element.firstElementChild])
    })

    it('places the avatar with a 0.14 s fade instead of a glide or a pop when motion is reduced (#237)', async () => {
      layOutBoard()
      const animate = vi.fn()
      Element.prototype.animate = animate
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? 'reduced' : name === '--cp-dur-fast' ? '140ms' : '') } as CSSStyleDeclaration)
      const { page, send } = await mountBoard()

      send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
      await nextTick()
      await nextTick()

      expect(animate).toHaveBeenCalledTimes(1)
      expect(animate.mock.contexts[0]).toBe(person(page, LARSI).element)
      const [keyframes, options] = animate.mock.calls[0] as [{ opacity?: number }[], { duration: number }]
      expect(keyframes.map(frame => frame.opacity)).toEqual([0, 1])
      expect(options.duration).toBe(140)
      expect(person(page, LARSI).attributes('aria-label')).toBe('Larsi, Team Orange')
    })

    it('fades only the Member whose place changed, not the ones who shift because of it (#237)', async () => {
      layOutBoard()
      const animate = vi.fn()
      Element.prototype.animate = animate
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? 'reduced' : '') } as CSSStyleDeclaration)
      const { page, send } = await mountBoard({ members: [kittyAt(team(2)), larsiAt(), sanneAt()] })

      send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
      await nextTick()
      await nextTick()

      expect(animate.mock.contexts).toEqual([person(page, LARSI).element])
    })

    it('puts an own move and its bounce-back home with the fade under reduced motion (#237)', async () => {
      layOutBoard()
      const animate = vi.fn()
      Element.prototype.animate = animate
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? 'reduced' : '') } as CSSStyleDeclaration)
      const { page } = await mountBoard({ answer: () => {
        throw createError({ statusCode: 409, statusMessage: 'team_choice_closed' })
      } })

      await person(page, kitty.id).trigger('click')
      menuItem('Nach Team Rot').click()

      await vi.waitFor(() => expect(shownToasts().map(toast => toast.text)).toContain('Teamwahl öffnet, sobald der Termin steht.'))
      await nextTick()
      expect(person(page, kitty.id).attributes('aria-label')).toBe('Kitty, Tribüne')
      // Once for the move that showed at once, once for the way back.
      expect(animate).toHaveBeenCalledTimes(2)
      // Each zone draws its own element, so the first fade ran on the one in the team and the second on the one back on the Tribüne.
      expect((animate.mock.contexts as Element[]).map(element => element.getAttribute('aria-label'))).toEqual(['Kitty, Team Rot', 'Kitty, Tribüne'])
      expect(animate.mock.contexts[1]).toBe(person(page, kitty.id).element)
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

      it('goes back with the fade under reduced motion', async () => {
        layOutBoard()
        const animate = vi.fn()
        Element.prototype.animate = animate
        vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: (name: string) => (name === '--cp-motion' ? 'reduced' : '') } as CSSStyleDeclaration)
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const { page, send } = await mountBoard()

        send({ type: 'member.moved', userId: LARSI, from: STANDS, to: team(2), by: SANNE })
        await nextTick()
        await nextTick()
        animate.mockClear()

        vi.advanceTimersByTime(HEARD_MS)
        await nextTick()
        await nextTick()

        expect(person(page, LARSI).attributes('aria-label')).toBe('Larsi, Tribüne')
        expect(animate).toHaveBeenCalledTimes(1)
        expect(animate.mock.contexts[0]).toBe(person(page, LARSI).element)
        expect((animate.mock.calls[0]![0] as { opacity?: number }[]).map(frame => frame.opacity)).toEqual([0, 1])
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

  describe('on the Event page', () => {
    it('shows the board where the Baustelle was, with the Members from the Event read', async () => {
      signInAs(kitty)
      const { slug } = serve(s => view(s, [], {
        settings,
        teams,
        teamChoiceOpen: true,
        members: [kittyAt(), larsiAt(team(1)), sanneAt()],
      }))

      const page = await mountSuspended(EventPage, { route: `/e/${slug}` })

      expect(page.text()).toContain('Spielbrett')
      expect(page.text()).not.toContain('Spielbrett im Rohbau')
      expect(page.get('[role="group"][aria-label="Team Rot, 1 von 2 frei"]').text()).toContain('Larsi')
      expect(page.get('[role="group"][aria-label="Tribüne"]').text()).toContain('Sanne')
    })
  })

  describe('the uneven notice between two Sessions of a Tournament bracket (#693)', () => {
    const NAMES = ['Rot', 'Orange', 'Gelb', 'Himmel']
    const full = (n: number) => [member(`a-${n}`, `A${n}`, team(n)), member(`b-${n}`, `B${n}`, team(n))]
    /** Pairing 1 (1 against 4) is decided for Team 1, so Team 4 has no Pairing left. */
    const between = (members: MemberView[]) => {
      const read = bracketRead({ names: NAMES, rounds: [[1, 1]] })
      return mountBoard({ members: [...members, sanneAt()], viewerId: SANNE, isHost: true, pageKind: 'between', teams: read.teams, settings: read.settings, plan: read.pairingPlan })
    }

    it('leaves out a Party that is out: the start does not wait for it', async () => {
      const { page } = await between([...full(1), ...full(2), ...full(3)])
      expect(page.text()).not.toContain('Teams sind ungleich')
    })

    it('still names a Party that has a Pairing to play', async () => {
      const { page } = await between([...full(1), ...full(2), member('a-3', 'A3', team(3))])
      expect(page.text()).toContain('Gelb hat 1, andere haben 2. Die Session startet erst, wenn alle Teams, die noch spielen, gleich groß sind.')
    })
  })

  describe('the uneven notice', () => {
    const uneven = [kittyAt(), larsiAt(team(1)), sanneAt(team(1))]

    it('tells the Host which team is short', async () => {
      const { page } = await mountBoard({ members: uneven, viewerId: SANNE, isHost: true })

      expect(page.text()).toContain('Team Orange hat 0, die anderen haben 2. Die Session startet erst, wenn alle Teams gleich groß sind.')
      expect(page.text()).toContain('Nur du siehst das')
      expect(page.get('[role="status"] b').text()).toBe('Teams sind ungleich')
    })

    it('does not tell a Player the start waits, but that the short team looks for somebody while Team choice is open (#166)', async () => {
      const { page } = await mountBoard({ members: uneven })

      expect(page.text()).not.toContain('Die Session startet erst')
      expect(page.text()).toContain('Team Orange sucht noch jemanden. Dich vielleicht?')
      expect(page.text()).not.toContain('Rück rein')
      expect(page.text()).not.toContain('Nur du siehst das')
    })

    it('does not tell a Player once Team choice is closed, and stays quiet where the page says no (#166)', async () => {
      const closed = await mountBoard({ members: uneven, teamChoiceOpen: false })
      expect(closed.page.text()).not.toContain('sucht noch jemanden')

      const host = await mountBoard({ members: uneven, viewerId: SANNE, isHost: true, started: true, pageKind: 'done' })
      expect(host.page.text()).not.toContain('Die Session startet erst')
    })

    it('puts the notice above the board\'s title, like the other notices of the page (#166)', async () => {
      const { page } = await mountBoard({ members: uneven, viewerId: SANNE, isHost: true })

      const notice = page.get('[role="status"]').element
      expect(notice.compareDocumentPosition(page.get('h2').element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('stays away when the teams are the same size, and for an Event without teams', async () => {
      const even = await mountBoard({ members: [kittyAt(team(1)), larsiAt(team(2)), sanneAt()], viewerId: SANNE, isHost: true })
      expect(even.page.text()).not.toContain('Die Session startet erst')

      const none = await mountBoard({ settings: null, teamChoiceOpen: false, viewerId: SANNE, isHost: true })
      expect(none.page.text()).not.toContain('Die Session startet erst')
    })
  })

  // A Deleted User (#915, ADR 0020): a Player of a finished Event stays on the board as „Gelöschtes Konto“ with the neutral picture, in their team.
  describe('a Deleted User', () => {
    const gone = (id: string, place: Place) => memberView({ id, name: '', image: null, deleted: true, zone: place.zone, team: place.zone === 'team' ? place.team : null })
    const finished = (members: MemberView[]) => mountBoard({ members, started: true, pageKind: 'finished' })
    /** The avatar's disc: the round element of a person that carries the Team ring. */
    const disc = (page: Board, userId: string) => person(page, userId).get('.bg-paper-2')

    it('shows a Deleted Player in a team and one on the Tribüne as „Gelöschtes Konto“ with the icon, no picture and no letter', async () => {
      const { page } = await finished([kittyAt(team(1)), larsiAt(team(2)), gone('gone-1', team(1)), gone('gone-2', STANDS)])

      for (const id of ['gone-1', 'gone-2']) {
        expect(person(page, id).text()).toBe('Gelöschtes Konto')
        expect(person(page, id).find('img').exists()).toBe(false)
        expect(disc(page, id).find('svg').exists()).toBe(true)
        expect(disc(page, id).text()).toBe('')
      }
      expect(person(page, 'gone-1').attributes('aria-label')).toBe('Gelöschtes Konto, Team Rot')
      expect(person(page, 'gone-2').attributes('aria-label')).toBe('Gelöschtes Konto, Tribüne')
    })

    it('keeps the Team ring of the Deleted Player in a team, and the Players who are not deleted keep their picture and their name', async () => {
      const { page } = await finished([kittyAt(team(1)), larsiAt(team(2)), gone('gone-1', team(1)), gone('gone-2', STANDS)])

      expect(disc(page, 'gone-1').attributes('style')).toContain('var(--cp-team-1)')
      expect(disc(page, 'gone-2').attributes('style') ?? '').not.toContain('--cp-team')
      expect(page.get('[data-drop-zone="team-1"]').find('[data-user-id="gone-1"]').exists()).toBe(true)
      for (const [id, name] of [[kitty.id, 'Kitty'], [LARSI, 'Larsi']] as const) {
        expect(person(page, id).find('img').attributes('src')).toBe(`https://example.com/${name}.png`)
        expect(person(page, id).text()).toContain(id === kitty.id ? 'Du' : name)
      }
    })

    it('reads the same for two Deleted Players, and as before for none', async () => {
      const two = await finished([kittyAt(team(1)), gone('gone-1', team(1)), gone('gone-2', team(2))])
      expect(person(two.page, 'gone-1').text()).toBe(person(two.page, 'gone-2').text())
      expect(two.page.findAll('[data-user-id] img')).toHaveLength(1)
      expect(two.page.text()).toContain('Gelöschtes Konto')

      const none = await finished([kittyAt(team(1)), larsiAt(team(2))])
      expect(none.page.findAll('[data-user-id] img')).toHaveLength(2)
      expect(none.page.text()).not.toContain('Gelöschtes Konto')
    })
  })
})
