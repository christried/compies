import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SharePage from '~/pages/bibliothek/teilen/[token].vue'
import { GAME_NAME_MAX, type GameView, type PoolGameFace } from '~~/shared/game'
import type { GameShareView } from '~~/shared/game-share'
import { signInAs } from './auth'
import { game, host } from './helpers/library'

// The Game share's page for a Host (#1044, spec #1042 stories 26 to 34): the owner's name and picture, the offered games as cards with ticks, a game the
// receiver has by name marked and left unticked, and the count on the button that adds the ticked ones.

const TOKEN = 'AbCdEfGhIjKlMnOp'
const ROUTE = `/bibliothek/teilen/${TOKEN}`
const LONG = 'W'.repeat(GAME_NAME_MAX)

function face(id: string, name: string): PoolGameFace {
  return { id, name, imageUrl: `/api/images/${id}.webp?share=${TOKEN}`, youtubeId: null, price: null, storeUrl: null, playersMin: 2, playersMax: 4, suitabilities: ['teams'] }
}
const marioKart = face('00000000-0000-4000-8000-0000000000b1', 'Mario Kart')
const tetris = face('00000000-0000-4000-8000-0000000000b2', 'Tetris')
const long = face('00000000-0000-4000-8000-0000000000b3', LONG)

let shareView: GameShareView = { owner: { name: 'Hostess', image: 'https://example.com/Hostess.png' }, games: [] }
let library: GameView[] = []
let refuse = false
const added = vi.fn()

registerEndpoint(`/api/game-shares/${TOKEN}`, { method: 'GET', handler: () => shareView })
registerEndpoint('/api/games', { method: 'GET', handler: () => ({ games: library, tagsInUse: [], eventCounts: {}, lastPlayed: {} }) })
registerEndpoint('/api/games/tags', { method: 'GET', handler: () => [] })
registerEndpoint(`/api/game-shares/${TOKEN}/add`, {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    added(body)
    if (refuse) throw createError({ statusCode: 409, statusMessage: 'share_games_gone' })
    return { added: body.gameIds.length }
  },
})

async function mount(games: PoolGameFace[], own: GameView[] = []) {
  shareView = { owner: { name: 'Hostess', image: 'https://example.com/Hostess.png' }, games }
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
    refuse = false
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
    refuse = true
    const page = await mount([marioKart])

    await addButton(page).trigger('click')

    await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toContain('Ein Spiel davon wird nicht mehr angeboten.'))
    expect(useRouter().currentRoute.value.path).toBe(ROUTE)
  })
})
