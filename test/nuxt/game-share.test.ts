import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GameShareList from '~/components/library/GameShareList.vue'
import { useToast } from '~/composables/shell/useToast'
import type { GameView } from '~~/shared/game'
import type { GameShareSummary } from '~~/shared/game-share'
import { signInAs } from './auth'
import { host } from './helpers/library'

// The owner's side of a Game share (#715, spec #1042 stories 14 to 19): the picker with „Alle auswählen“, the sheet with the link and its copy button, and the list of
// running shares with their counts and „Beenden“ behind a confirmation. Sheets and dialogs are teleported, so the sheet and the list tests query the document.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const share = (n: number, count: number): GameShareSummary => ({
  id: id(100 + n),
  token: `Token${String(n).padStart(11, '0')}`,
  url: `http://localhost/bibliothek/teilen/Token${String(n).padStart(11, '0')}`,
  count,
  createdAt: '2026-11-20T18:00:00.000Z',
})

// One endpoint per path for the file; each test sets what it answers.
let library: GameView[] = []
let shares: GameShareSummary[] = []
let refuse = false
const posted = vi.fn()
const ended = vi.fn()

registerEndpoint('/api/games', { method: 'GET', handler: () => ({ games: library, tagsInUse: [{ key: 'party', label: 'Party' }], eventCounts: {}, lastPlayed: {} }) })
registerEndpoint('/api/game-shares', { method: 'GET', handler: () => shares })
registerEndpoint('/api/game-shares', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event) as { gameIds: string[] }
    posted(body)
    if (refuse) throw createError({ statusCode: 400, statusMessage: 'invalid_share_games' })
    const made = { ...share(9, body.gameIds.length) }
    shares = [...shares, made]
    return made
  },
})
// One DELETE endpoint per token the list tests show (a pattern route is not matched).
for (const n of [1, 2]) {
  const { token } = share(n, 0)
  registerEndpoint(`/api/game-shares/${token}`, {
    method: 'DELETE',
    handler: () => {
      ended(token)
      shares = shares.filter(each => each.token !== token)
      return null
    },
  })
}

const buttonNamed = (root: ParentNode, name: string) =>
  [...root.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === name) as HTMLButtonElement | undefined

beforeEach(async () => {
  document.body.innerHTML = ''
  signInAs(host)
  library = []
  shares = []
  refuse = false
  posted.mockReset()
  ended.mockReset()
  useState('toasts').value = []
  await refreshGameLibrary()
})

describe('the list (GameShareList)', () => {
  async function list() {
    const page = await mountSuspended(GameShareList)
    await flushPromises()
    return page
  }
  const confirmDialog = () => document.querySelector('[role="dialog"]')

  it('ends a share only after the confirmation, and the list loses it', async () => {
    shares = [share(1, 1), share(2, 2)]
    const page = await list()

    await page.get('button[aria-label="Link mit 2 Spielen beenden"]').trigger('click')
    await flushPromises()
    expect(ended).not.toHaveBeenCalled()
    expect(confirmDialog()?.textContent).toContain('Link beenden?')

    buttonNamed(confirmDialog()!, 'Beenden')!.click()
    await vi.waitFor(() => expect(page.findAll('li')).toHaveLength(1))

    expect(ended).toHaveBeenCalledWith(share(2, 2).token)
    expect(useToast().toasts.value.at(-1)?.text).toBe('Beendet.')
  })

  it('keeps the share when the confirmation is cancelled', async () => {
    shares = [share(1, 1)]
    const page = await list()

    await page.get('button[aria-label="Link mit 1 Spiel beenden"]').trigger('click')
    await flushPromises()
    buttonNamed(confirmDialog()!, 'Abbrechen')!.click()
    await flushPromises()

    expect(confirmDialog()).toBeNull()
    expect(ended).not.toHaveBeenCalled()
    expect(page.findAll('li')).toHaveLength(1)
  })
})
