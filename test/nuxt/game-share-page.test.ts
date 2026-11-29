import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SharePage from '~/pages/bibliothek/teilen/[token].vue'
import { GAME_NAME_MAX, type GameView, type PoolGameFace } from '~~/shared/game'
import type { GameShareView } from '~~/shared/game-share'
import { kitty, signInAs } from './auth'
import { game, host } from './helpers/library'

// The Game share's page for a Host (#1044, spec #1042 stories 26 to 34): the owner's name and picture, the offered games as cards with ticks, a game the
// receiver has by name marked and left unticked, and the count on the button that adds the ticked ones. Its other states (#1045): a User without the Host
// permission, the owner's own link, an ended or unknown link and a read that failed otherwise.

const TOKEN = 'AbCdEfGhIjKlMnOp'
const ROUTE = `/bibliothek/teilen/${TOKEN}`
const LONG = 'W'.repeat(GAME_NAME_MAX)

function face(id: string, name: string): PoolGameFace {
  return { id, name, imageUrl: `/api/images/${id}.webp?share=${TOKEN}`, youtubeId: null, price: null, storeUrl: null, playersMin: 2, playersMax: 4, suitabilities: ['teams'] }
}
const marioKart = face('00000000-0000-4000-8000-0000000000b1', 'Mario Kart')
const tetris = face('00000000-0000-4000-8000-0000000000b2', 'Tetris')
const long = face('00000000-0000-4000-8000-0000000000b3', LONG)

const OWNER = { name: 'Hostess', image: 'https://example.com/Hostess.png' }
let shareView: GameShareView = { kind: 'receiver', owner: OWNER, games: [] }
let readStatus: number | null = null
let library: GameView[] = []
/** The add's refusal, its status and code; null adds. */
let refuse: [number, string] | null = null
const added = vi.fn()

registerEndpoint(`/api/game-shares/${TOKEN}`, {
  method: 'GET',
  handler: () => {
    if (readStatus) throw createError({ statusCode: readStatus, statusMessage: readStatus === 404 ? 'library_not_found' : 'boom' })
    return shareView
  },
})
registerEndpoint('/api/games', { method: 'GET', handler: () => ({ games: library, tagsInUse: [], eventCounts: {}, lastPlayed: {} }) })
registerEndpoint('/api/games/tags', { method: 'GET', handler: () => [] })
registerEndpoint(`/api/game-shares/${TOKEN}/add`, {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    added(body)
    if (refuse) throw createError({ statusCode: refuse[0], statusMessage: refuse[1] })
    return { added: body.gameIds.length }
  },
})

async function mount(games: PoolGameFace[], own: GameView[] = []) {
  shareView = { kind: 'receiver', owner: OWNER, games }
  library = own
  const page = await mountSuspended(SharePage, { route: ROUTE })
  await vi.waitFor(() => expect(page.findAll('li')).toHaveLength(games.length))
  return page
}

const ticked = (page: Awaited<ReturnType<typeof mount>>) => page.findAll('button[aria-label$="abwählen"]').map(button => button.attributes('aria-label'))
const addButton = (page: Awaited<ReturnType<typeof mount>>) => page.findAll('button').find(button => button.text().startsWith('Zu meiner Bibliothek hinzufügen'))!

describe('the Game share\'s page (#1044)', () => {
  beforeEach(async () => {
    signInAs(host)
    refuse = null
    readStatus = null
    added.mockClear()
    await clearNuxtData()
    useState('game-library').value = null
  })

  it('shows the owner\'s Display name and Profile picture', async () => {
    const page = await mount([marioKart])

    expect(page.get('h1').text()).toBe('Spiele von Hostess')
    expect(page.get('header img').attributes('src')).toBe('https://example.com/Hostess.png')
  })

  it('shows the offered games as cards, with their pictures, the longest name too', async () => {
    const page = await mount([marioKart, tetris, long])

    expect(page.findAll('li').map(item => item.text())).toEqual([expect.stringContaining('Mario Kart'), expect.stringContaining('Tetris'), expect.stringContaining(LONG)])
    expect(page.find('li img').attributes('src')).toBe(marioKart.imageUrl)
  })

  it('ticks every game the receiver does not have yet', async () => {
    const page = await mount([marioKart, tetris])

    expect(ticked(page)).toEqual(['Mario Kart abwählen', 'Tetris abwählen'])
    expect(page.text()).not.toContain('Hast du schon')
  })

  it('marks a game the receiver has by name, an Archived one included, and leaves it unticked', async () => {
    const page = await mount([marioKart, tetris], [game({ id: '00000000-0000-4000-8000-0000000000c1', name: 'mario-kart', archived: true })])

    expect(ticked(page)).toEqual(['Tetris abwählen'])
    const [first, second] = page.findAll('li')
    expect(first!.text()).toContain('Hast du schon')
    expect(second!.text()).not.toContain('Hast du schon')
  })

  it('lets a marked game be ticked anyway', async () => {
    const page = await mount([marioKart], [game({ id: '00000000-0000-4000-8000-0000000000c1', name: 'Mario Kart' })])

    await page.get('button[aria-label="Mario Kart auswählen"]').trigger('click')

    expect(ticked(page)).toEqual(['Mario Kart abwählen'])
  })

  it('counts the ticked games on the button, and waits with none', async () => {
    const page = await mount([marioKart, tetris])

    expect(addButton(page).text()).toBe('Zu meiner Bibliothek hinzufügen (2)')
    await page.get('button[aria-label="Tetris abwählen"]').trigger('click')
    expect(addButton(page).text()).toBe('Zu meiner Bibliothek hinzufügen (1)')
    await page.get('button[aria-label="Mario Kart abwählen"]').trigger('click')
    expect(addButton(page).text()).toBe('Zu meiner Bibliothek hinzufügen (0)')
    expect(addButton(page).attributes('disabled')).toBeDefined()
  })

  it('sends the ticked games and opens the library', async () => {
    const page = await mount([marioKart, tetris], [game({ id: '00000000-0000-4000-8000-0000000000c1', name: 'Tetris' })])

    await addButton(page).trigger('click')

    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe('/bibliothek'))
    expect(added).toHaveBeenCalledWith({ gameIds: [marioKart.id] })
  })

  it('shows a refusal above the cards and stays', async () => {
    refuse = [409, 'share_games_gone']
    const page = await mount([marioKart])

    await addButton(page).trigger('click')

    await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toContain('Ein Spiel davon wird nicht mehr angeboten.'))
    expect(useRouter().currentRoute.value.path).toBe(ROUTE)
  })

  it('words a malformed pick as the receiver\'s own, not as a game of their library', async () => {
    refuse = [400, 'invalid_share_games']
    const page = await mount([marioKart])

    await addButton(page).trigger('click')

    await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toBe('Deine Auswahl ist nicht richtig angekommen. Lade die Seite neu und wähl noch mal.'))
    expect(page.text()).not.toContain('nicht mehr in der Bibliothek')
  })
})

describe('the Game share\'s page in its other states (#1045)', () => {
  beforeEach(async () => {
    readStatus = null
    await clearNuxtData()
    useState('game-library').value = null
  })

  it('tells a User without the Host permission that it is needed, and shows no game and no owner', async () => {
    signInAs(kitty)
    shareView = { kind: 'no_host', owner: null, games: null }

    const page = await mountSuspended(SharePage, { route: ROUTE })

    await vi.waitFor(() => expect(page.get('[role="status"]').text()).toBe('Spiele aus einem geteilten Link holen sich nur Leute, die hosten dürfen. Frag die Plattform-Admin, wenn du auch mal ran willst.'))
    expect(page.findAll('li')).toHaveLength(0)
    expect(page.find('header img').exists()).toBe(false)
    expect(page.text()).not.toContain('Zu meiner Bibliothek hinzufügen')
  })

  it('shows the owner their own link as the receiver sees it, with a line that it is theirs and nothing to tick or add', async () => {
    signInAs(host)
    shareView = { kind: 'owner', owner: OWNER, games: [marioKart, tetris] }
    library = [game({ id: marioKart.id, name: 'Mario Kart' }), game({ id: tetris.id, name: 'Tetris' })]

    const page = await mountSuspended(SharePage, { route: ROUTE })

    await vi.waitFor(() => expect(page.findAll('li')).toHaveLength(2))
    expect(page.get('h1').text()).toBe('Spiele von Hostess')
    expect(page.get('[role="status"]').text()).toContain('Das ist dein eigener Link. So sieht ihn, wer ihn öffnet.')
    expect(page.findAll('li button')).toHaveLength(0)
    expect(page.text()).not.toContain('Hast du schon')
    expect(page.text()).not.toContain('Zu meiner Bibliothek hinzufügen')
  })

  it.each([['receiver', host], ['owner', host]] as const)('shows the %s a short line for a share that offers no game now, and no list or button', async (kind, user) => {
    signInAs(user)
    shareView = { kind, owner: OWNER, games: [] }

    const page = await mountSuspended(SharePage, { route: ROUTE })

    await vi.waitFor(() => expect(page.text()).toContain('Über diesen Link gibt es gerade keine Spiele.'))
    expect(page.get('h1').text()).toBe('Spiele von Hostess')
    expect(page.find('ul').exists()).toBe(false)
    expect(page.text()).not.toContain('Zu meiner Bibliothek hinzufügen')
    expect(page.text()).not.toContain('Du bekommst Kopien')
  })

  it('shows an ended or unknown link as an invalid Invite link does', async () => {
    signInAs(host)
    readStatus = 404

    const page = await mountSuspended(SharePage, { route: ROUTE })

    await vi.waitFor(() => expect(page.get('h1').text()).toBe('Link ungültig'))
    expect(page.find('a[href="/"]').exists()).toBe(true)
  })

  it('shows any other failed read as a failed page with a retry, which reads again', async () => {
    signInAs(host)
    readStatus = 500

    const page = await mountSuspended(SharePage, { route: ROUTE })

    await vi.waitFor(() => expect(page.get('h1').text()).toBe('Da ist was schiefgelaufen.'))
    expect(page.text()).not.toContain('Link ungültig')

    readStatus = null
    shareView = { kind: 'receiver', owner: OWNER, games: [marioKart] }
    await page.findAll('button').find(button => button.text() === 'Nochmal versuchen')!.trigger('click')

    await vi.waitFor(() => expect(page.findAll('li')).toHaveLength(1))
  })
})
