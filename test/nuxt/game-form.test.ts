import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GameForm from '~/components/library/GameForm.vue'
import RichNotesEditor from '~/components/notes/RichNotesEditor.vue'
import type { GameTag, GameView } from '~~/shared/game'
import { kitty, signInAs } from './auth'
import { editorOf } from './helpers/notes-editor'

const saved: GameView = {
  id: '00000000-0000-4000-8000-0000000000a1',
  name: 'Mario Kart',
  imageUrl: null,
  youtubeId: 'dQw4w9WgXcQ',
  clipStart: 72,
  clipLength: 30,
  playersMin: null,
  playersMax: null,
  suitabilities: [],
  updatedAt: '2026-10-28T10:00:00.000Z',
  notes: null,
  tags: [],
  archived: false,
  price: null,
  storeUrl: null,
}

// The Tags in use feed the suggestions of the Tag field (#335). The form asks `/api/games/tags` for them (#365), not the library.
const suggestedTags: GameTag[] = [{ key: 'co-op', label: 'Co-op' }, { key: 'coop-klassiker', label: 'Coop-Klassiker' }, { key: 'retro', label: 'Retro' }]
let tagsInUse: GameTag[] = suggestedTags
const tagsRequested = vi.fn()
registerEndpoint('/api/games/tags', {
  method: 'GET',
  handler: () => {
    tagsRequested()
    return tagsInUse
  },
})
// The whole library: the form loads it for the duplicate hint (#689), not for its Tag suggestions (#365). A test sets the
// games the Host has and whether the read fails.
let libraryGames: GameView[] = []
let libraryFails = false
const libraryRequested = vi.fn()
registerEndpoint('/api/games', {
  method: 'GET',
  handler: () => {
    libraryRequested()
    if (libraryFails) throw createError({ statusCode: 500, statusMessage: 'internal' })
    return { games: libraryGames, tagsInUse: suggestedTags }
  },
})

// One endpoint for the file; each test sets whether it fails and sees what was posted.
const posted = vi.fn()
const patchedWith = vi.fn()
let failWith: string | null = null
// A test that holds a save (#456) sets this: the POST waits for it before it answers.
let holdPost: Promise<void> | null = null
registerEndpoint('/api/games', {
  method: 'POST',
  handler: async (event) => {
    posted(await readBody(event))
    if (holdPost) await holdPost
    if (failWith) throw createError({ statusCode: 400, statusMessage: failWith })
    return saved
  },
})
// Edit mode (#142): the game answers with what was sent, as the server would store it.
// The Price the PATCH answers with (#337): a test sets it to what the server would stamp.
const patchPrice: GameView['price'] = null
// The reason the PATCH refuses a Price confirm, when a test sets one (#361: the form shows it in its banner).
const patchRefusedWith: string | null = null
registerEndpoint(`/api/games/${saved.id}`, {
  method: 'PATCH',
  handler: async (event) => {
    const body = await readBody(event)
    patchedWith(body)
    if (patchRefusedWith) throw createError({ statusCode: 400, statusMessage: patchRefusedWith })
    return { ...saved, name: body.name, playersMin: body.playersMin, playersMax: body.playersMax, suitabilities: body.suitabilities, tags: body.tags, price: patchPrice, storeUrl: body.storeUrl || null }
  },
})

type Page = VueWrapper

function field(page: Page, label: string) {
  const labelEl = page.findAll('label').find(el => el.text() === label)
  if (!labelEl) throw new Error(`no field "${label}"`)
  return page.get(`[id="${labelEl.attributes('for')}"]`)
}

function cta(page: Page) {
  return page.get('button[type="submit"]')
}

describe('the game form', () => {
  beforeEach(() => {
    signInAs({ ...kitty, canHost: true })
    posted.mockClear()
    failWith = null
    tagsInUse = suggestedTags
    tagsRequested.mockClear()
    libraryRequested.mockClear()
    libraryGames = []
    libraryFails = false
    // The library list is kept in state and in the fetch cache between mounts: every test starts without an answer.
    clearNuxtState('game-library')
    clearNuxtData('games')
  })

  // Start, Ende and Länge (#508): the two edited last hold, the third follows; only start and length are sent.
  describe('clip fields (#508)', () => {
    it('sends the start and the length only, never Ende', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await field(page, 'Ende').setValue('2:00')
      await field(page, 'Länge').setValue('60')

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith({
        name: 'Mario Kart', youtubeUrl: '', clipStart: 60, clipLength: 60, playersMin: null, playersMax: null, suitabilities: [], tags: [], notes: null, price: null, storeUrl: '',
      }))
    })

    it('sends nothing while a field shows an error', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await field(page, 'Start').setValue('1:00')
      await field(page, 'Ende').setValue('0:30')

      await page.get('form').trigger('submit')

      expect(posted).not.toHaveBeenCalled()
      expect(cta(page).attributes('aria-disabled')).toBe('true')
      expect(page.get('#game-blocker').text()).toBe('Das Ende liegt vor dem Start.')
    })
  })

  // The hint for a game the Host's library already has (#689): the name compared by its letters and numbers, never blocking a save.
  describe('the duplicate hint (#689)', () => {
    const counter: GameView = { ...saved, id: '00000000-0000-4000-8000-0000000000b1', name: 'Counter-Strike 2' }

    function take(page: Page) {
      return page.findAll('button').find(button => button.text().trim() === 'Das nehmen')
    }

    /** Mounts the form, waits until the library has answered, and types the name. */
    async function typeName(name: string, props: Record<string, unknown> = {}) {
      const page = await mountSuspended(GameForm, { props })
      await vi.waitFor(() => expect(libraryRequested).toHaveBeenCalled())
      await flushPromises()
      await field(page, 'Titel').setValue(name)
      return page
    }

    it('hands the existing game to its host on „Das nehmen“ and posts nothing', async () => {
      libraryGames = [counter]
      const page = await typeName('counter strike 2', { offerExisting: true })
      await vi.waitFor(() => expect(take(page)).toBeDefined())

      await take(page)!.trigger('click')

      expect(page.emitted('useExisting')).toEqual([[counter]])
      expect(posted).not.toHaveBeenCalled()
    })
  })

  describe('game notes (#223, #454)', () => {
    const NOTES_MAX = 2000

    /** The editor mounts after its chunk has loaded: the content element is what a User types in. */
    async function notesEditor(page: Page) {
      await vi.waitFor(() => expect(page.find('[role="textbox"]').exists()).toBe(true))
      return editorOf(page.findComponent(RichNotesEditor))
    }

    const letters = (n: number) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(n) }] }] })

    it('blocks saving at 2001 characters with the reason beside the CTA, and sends nothing', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      const editor = await notesEditor(page)

      editor.commands.setContent(letters(NOTES_MAX + 1) as never, { emitUpdate: true })

      await vi.waitFor(() => expect(cta(page).attributes('aria-disabled')).toBe('true'))
      expect(page.text()).toContain('Höchstens 2000 Zeichen.')
      expect(page.get('[role="textbox"]').attributes('aria-invalid')).toBe('true')
      expect(page.get(`[id="${cta(page).attributes('aria-describedby')}"]`).text()).toBe('Erst die Notizen kürzen.')

      await page.get('form').trigger('submit')
      expect(posted).not.toHaveBeenCalled()

      editor.commands.setContent(letters(NOTES_MAX) as never, { emitUpdate: true })
      await vi.waitFor(() => expect(cta(page).attributes('aria-disabled')).not.toBe('true'))
    })

    it('blocks saving for a paste too big for the parser, though the form never got that document', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      const editor = await notesEditor(page)

      editor.commands.insertContent('a'.repeat(300_000))

      await vi.waitFor(() => expect(cta(page).attributes('aria-disabled')).toBe('true'))
      await page.get('form').trigger('submit')
      expect(posted).not.toHaveBeenCalled()
    })
  })

  describe('Tags (#335)', () => {
    function tagsField(page: Page) {
      return field(page, 'Tags')
    }

    /** The chips, by the accessible name of their remove button. */
    function chips(page: Page) {
      return page.findAll('button')
        .map(button => /^Tag „(.*)“ entfernen$/.exec(button.attributes('aria-label') ?? '')?.[1])
        .filter((label): label is string => label !== undefined)
    }

    async function type(page: Page, text: string) {
      await tagsField(page).setValue(text)
    }

    async function enter(page: Page) {
      await tagsField(page).trigger('keydown', { key: 'Enter' })
    }

    async function addTag(page: Page, text: string) {
      await type(page, text)
      await enter(page)
    }

    it('does not treat Enter during an IME composition as a confirmation', async () => {
      const page = await mountSuspended(GameForm)
      await type(page, 'Party')

      await tagsField(page).trigger('keydown', { key: 'Enter', isComposing: true })

      expect(chips(page)).toEqual([])
    })

    describe('saving', () => {
      it('sends a Tag that was typed and not confirmed', async () => {
        const page = await mountSuspended(GameForm)
        await field(page, 'Titel').setValue('Mario Kart')
        await addTag(page, 'Retro')
        await type(page, 'Party')

        await page.get('form').trigger('submit')

        await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ tags: ['Retro', 'Party'] })))
      })

      it('does not save while the typed Tag is too long', async () => {
        const page = await mountSuspended(GameForm)
        await field(page, 'Titel').setValue('Mario Kart')
        await type(page, 'x'.repeat(21))

        await page.get('form').trigger('submit')

        expect(posted).not.toHaveBeenCalled()
        expect(page.text()).toContain('Höchstens 20 Zeichen')
      })
    })
  })

  describe('Speichern und noch eins (#456)', () => {
    beforeEach(() => {
      holdPost = null
    })

    function saveAndNextButton(page: Page) {
      return page.findAll('button').find(button => button.text().trim() === 'Speichern und noch eins')
    }

    it('does not send twice while a save runs, and shows both buttons as disabled meanwhile', async () => {
      let release = () => {}
      holdPost = new Promise<void>((resolve) => {
        release = resolve
      })
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true } })
      await field(page, 'Titel').setValue('Mario Kart')

      await saveAndNextButton(page)!.trigger('click')
      await saveAndNextButton(page)!.trigger('click')

      await vi.waitFor(() => expect(posted).toHaveBeenCalledTimes(1))
      expect(saveAndNextButton(page)!.attributes('aria-disabled')).toBe('true')
      expect(cta(page).attributes('aria-disabled')).toBe('true')
      expect(cta(page).text()).toContain('Speichert …')

      release()
      await vi.waitFor(() => expect(page.emitted('savedAndNext')).toEqual([[saved]]))
      expect(posted).toHaveBeenCalledTimes(1)
    })
  })

  describe('Strg + Enter (#465)', () => {
    afterEach(() => {
      holdPost = null
    })

    /** A keydown Enter with the given modifiers on the element; the event tells whether the form prevented it. */
    function enter(el: Element, init: KeyboardEventInit = { ctrlKey: true }) {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init })
      el.dispatchEvent(event)
      return event
    }

    it('saves nothing while blocked: shows the name error and posts nothing', async () => {
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true } })

      enter(field(page, 'Titel').element)

      await vi.waitFor(() => expect(page.text()).toContain('Gib dem Spiel einen Namen.'))
      expect(posted).not.toHaveBeenCalled()
      expect(page.emitted('saved')).toBeUndefined()
    })

    it('saves nothing while a save runs: two presses, one POST', async () => {
      let release = () => {}
      holdPost = new Promise<void>((resolve) => {
        release = resolve
      })
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')

      enter(field(page, 'Titel').element)
      enter(field(page, 'Titel').element)

      await vi.waitFor(() => expect(posted).toHaveBeenCalledTimes(1))
      release()
      await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
      expect(posted).toHaveBeenCalledTimes(1)
    })

    // #573: the form has told the page that the game is saved, the page is still busy (a reload, a route change) and nothing has
    // replaced the form: it must not post the same game again. A test that saves twice on one mounted form mounts again.
    it('takes no second save after a success', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')

      enter(field(page, 'Titel').element)
      await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
      enter(field(page, 'Titel').element)
      await page.get('form').trigger('submit')
      await flushPromises()

      expect(posted).toHaveBeenCalledTimes(1)
      expect(cta(page).text()).toContain('Speichert …')
      expect(cta(page).attributes('aria-disabled')).toBe('true')
    })

    // Guard: passes before the fix; it pins that a failure frees the form.
    it('a failed save frees the form', async () => {
      failWith = 'invalid_clip'
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')

      enter(field(page, 'Titel').element)
      await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toBe('Der Clip passt nicht: Die Länge liegt zwischen 10 und 120 Sekunden.'))
      failWith = null
      enter(field(page, 'Titel').element)

      await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
      expect(posted).toHaveBeenCalledTimes(2)
    })

    it('a held key after a failed save posts nothing more: the repeat rule stops it, not a lock', async () => {
      failWith = 'invalid_clip'
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')

      enter(field(page, 'Titel').element)
      await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toContain('Der Clip passt nicht'))
      for (let press = 0; press < 3; press++) enter(field(page, 'Titel').element, { ctrlKey: true, repeat: true })
      await flushPromises()

      expect(posted).toHaveBeenCalledTimes(1)
    })
  })
})
