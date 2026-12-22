import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GameBoard from '~/components/board/GameBoard.vue'
import type { Place } from '~~/shared/board'
import type { BoardTeam, MemberView } from '~~/shared/event'
import { defaultSettings, type EventSettings } from '~~/shared/settings'
import { kitty } from './auth'
import { LARSI, memberView, shownToasts } from './event-page'

// Team names on the Game board (#161, 02-components § TeamNameBuilder, App Lobby 09 „Teamwahl offen + Teamwort“): the
// Player's own field in their team's header area, and what happens to a draft.
const settings: EventSettings = { ...defaultSettings(), teamCount: 2, teamSize: 3 }
const team = (n: number): Place => ({ zone: 'team', team: n })

function member(id: string, name: string, place: Place, teamWord: string | null = null, isHost = false): MemberView {
  return memberView({ id, name, isHost, zone: place.zone, team: place.zone === 'team' ? place.team : null, teamWord })
}

const teamsNamed = (first: string | null, second: string | null = null): BoardTeam[] => [
  { position: 1, name: first },
  { position: 2, name: second },
]

const noRoom = { on: () => () => undefined }
let testNumber = 0

interface Options {
  members: MemberView[]
  teams?: BoardTeam[]
  /** The first Session has started (#164). */
  started?: boolean
  viewerId?: string
  isHost?: boolean
  /** The server refuses every word with this code. */
  refuseWord?: string
  /** The server refuses every reset with this code. */
  refuseReset?: string
}

/** A board for one test, with endpoints that record the Team words and the resets posted. */
async function mountBoard(options: Options) {
  testNumber += 1
  const slug = `names-${testNumber}`
  const words: unknown[] = []
  const resets: number[] = []
  registerEndpoint(`/api/e/${slug}/team-word`, {
    method: 'POST',
    handler: async (event) => {
      if (options.refuseWord) throw createError({ statusCode: 409, statusMessage: options.refuseWord })
      const { word } = await readBody(event) as { word: string }
      words.push(word)
      return { team: 1, word: word === '' ? null : word }
    },
  })
  for (const position of [1, 2]) {
    registerEndpoint(`/api/e/${slug}/teams/${position}/reset-name`, {
      method: 'POST',
      handler: () => {
        if (options.refuseReset) throw createError({ statusCode: 400, statusMessage: options.refuseReset })
        resets.push(position)
        return { team: position }
      },
    })
  }
  const page = await mountSuspended(GameBoard, {
    props: {
      slug,
      members: options.members,
      teams: options.teams ?? teamsNamed(null),
      settings,
      teamChoiceOpen: !options.started,
      pageKind: options.started ? 'running' : 'teams',
      viewerId: options.viewerId ?? kitty.id,
      isHost: options.isHost ?? false,
      room: noRoom,
    },
    attachTo: document.body,
  })
  return { page, words, resets }
}

type Board = Awaited<ReturnType<typeof mountBoard>>['page']

const settle = () => new Promise(resolve => setTimeout(resolve))
const zone = (page: Board, label: string) => page.get(`[role="group"][aria-label^="${label}"]`)
const field = (page: Board, label: string) => zone(page, label).find<HTMLInputElement>('input')
const type = async (input: { setValue: (value: string) => Promise<void> }, value: string) => input.setValue(value)
const pencil = (page: Board, label: string) => zone(page, label).find('button[aria-label="Teamwort ändern"]')
/** Opens the field with the pencil of a named team, and lets the focus move into it (#439). */
async function openWord(page: Board, label: string) {
  await pencil(page, label).trigger('click')
  await settle()
}

describe('Team names on the Game board', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('puts the saved word back and says why when the server refuses the new one', async () => {
    const { page } = await mountBoard({ members: [member(kitty.id, 'Kitty', team(1), 'Wilde')], teams: teamsNamed('Wilde'), refuseWord: 'teams_locked' })
    await openWord(page, 'Wilde')
    const input = field(page, 'Wilde')

    await type(input, 'Gurken')
    await input.trigger('keydown', { key: 'Enter' })
    await settle()
    await openWord(page, 'Wilde')

    expect(field(page, 'Wilde').element.value).toBe('Wilde')
    expect(shownToasts().at(-1)).toMatchObject({ tone: 'error' })
  })

  it('posts the word on blur when it changed, and not when it did not', async () => {
    const { page, words } = await mountBoard({ members: [member(kitty.id, 'Kitty', team(1), 'Wilde')], teams: teamsNamed('Wilde') })
    await openWord(page, 'Wilde')
    expect(field(page, 'Wilde').element.value).toBe('Wilde')

    await field(page, 'Wilde').trigger('blur')
    await settle()
    expect(words).toEqual([])
    expect(field(page, 'Wilde').exists()).toBe(false)

    await openWord(page, 'Wilde')
    await type(field(page, 'Wilde'), 'Gurken')
    await field(page, 'Wilde').trigger('blur')
    await settle()
    expect(words).toEqual(['Gurken'])
    expect(field(page, 'Wilde').exists()).toBe(false)
  })
})

// The folded name (#439, 02-components § TeamNameBuilder deviation 0.12, 04-motion): once the team has a word the band shows the name with a
// pencil that opens the viewer's own field; Enter and Escape fold it again. A Host seated in the team has the pencil too (#948); a Host on the
// Stands and everyone else see the name, never a field.
describe('the folded team name (#439)', () => {
  let realAnimate: typeof Element.prototype.animate

  beforeEach(() => {
    realAnimate = Element.prototype.animate
  })

  afterEach(() => {
    Element.prototype.animate = realAnimate
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  const wilde = [member(kitty.id, 'Kitty', team(1), 'Wilde'), member(LARSI, 'Larsi', team(1), 'Gurken')]

  it('discards the draft on Escape: no request, folds again, focus on the pencil', async () => {
    const { page, words } = await mountBoard({ members: wilde, teams: teamsNamed('Wilde Gurken') })
    await openWord(page, 'Wilde Gurken')

    await type(field(page, 'Wilde Gurken'), 'Gurken')
    await field(page, 'Wilde Gurken').trigger('keydown', { key: 'Escape' })
    await settle()

    expect(words).toEqual([])
    expect(field(page, 'Wilde Gurken').exists()).toBe(false)
    expect(document.activeElement).toBe(pencil(page, 'Wilde Gurken').element)

    await openWord(page, 'Wilde Gurken')
    expect(field(page, 'Wilde Gurken').element.value).toBe('Wilde')
  })

  it('keeps the field, the draft and the focus when another Player\'s word names the team meanwhile (#488)', async () => {
    const { page, words } = await mountBoard({ members: [member(kitty.id, 'Kitty', team(1)), member(LARSI, 'Larsi', team(1))] })
    field(page, 'Team Rot').element.focus()
    await type(field(page, 'Team Rot'), 'Wil')

    await page.setProps({ teams: teamsNamed('Gurken'), members: [member(kitty.id, 'Kitty', team(1)), member(LARSI, 'Larsi', team(1), 'Gurken')] })
    await settle()

    expect(field(page, 'Gurken').exists()).toBe(true)
    expect(field(page, 'Gurken').element.value).toBe('Wil')
    expect(document.activeElement).toBe(field(page, 'Gurken').element)
    expect(pencil(page, 'Gurken').exists()).toBe(false)
    expect(words).toEqual([])

    await field(page, 'Gurken').trigger('keydown', { key: 'Enter' })
    await settle()

    expect(words).toEqual(['Wil'])
    expect(field(page, 'Gurken').exists()).toBe(false)
    expect(document.activeElement).toBe(pencil(page, 'Gurken').element)
  })

  it('folds a field that is not in use when another Player\'s word names the team (#488)', async () => {
    const { page } = await mountBoard({ members: [member(kitty.id, 'Kitty', team(1)), member(LARSI, 'Larsi', team(1))] })

    await page.setProps({ teams: teamsNamed('Gurken'), members: [member(kitty.id, 'Kitty', team(1)), member(LARSI, 'Larsi', team(1), 'Gurken')] })
    await settle()

    expect(field(page, 'Gurken').exists()).toBe(false)
    expect(pencil(page, 'Gurken').exists()).toBe(true)
  })
})
