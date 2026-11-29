import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ClipPreview from '~/components/library/ClipPreview.vue'
import GameForm from '~/components/library/GameForm.vue'
import RichNotesEditor from '~/components/notes/RichNotesEditor.vue'
import { FINE_POINTER_QUERY } from '~/composables/common/useMediaQuery'
import { STORE_URL_MAX, type GameTag, type GameView } from '~~/shared/game'
import { parseNotes, notesFromLines } from '~~/shared/notes-doc'
import { teamVar } from '~/utils/common/team-style'
import { colorTags } from '~~/shared/tag-colors'
import { kitty, signInAs } from './auth'
import { FORMATTED_NOTES } from './helpers/formatted-notes'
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
let patchPrice: GameView['price'] = null
// The reason the PATCH refuses a Price confirm, when a test sets one (#361: the form shows it in its banner).
let patchRefusedWith: string | null = null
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

const LINK = 'https://youtu.be/dQw4w9WgXcQ'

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

  it('has the clip length at 30 seconds from the start', async () => {
    const page = await mountSuspended(GameForm)

    expect((field(page, 'Länge').element as HTMLInputElement).value).toBe('30')
  })

  it('names a link that is no YouTube link, marks the field, blocks the CTA with its reason and sends nothing', async () => {
    const page = await mountSuspended(GameForm)
    await field(page, 'Titel').setValue('Mario Kart')

    await field(page, 'YouTube-Link').setValue('https://vimeo.com/123456789')

    expect(page.text()).toContain('Der Link funktioniert so nicht.')
    expect(field(page, 'YouTube-Link').attributes('aria-invalid')).toBe('true')
    // The preview box repeats nothing (#812, review S4): the field's line is the one place that names the problem.
    expect(page.text()).not.toContain('Link ungültig.')
    expect(page.text()).not.toContain('Kein Clip.')
    expect(page.find('[aria-label="Ausschnitt im Video"]').exists()).toBe(false)
    expect(cta(page).attributes('aria-disabled')).toBe('true')
    // The reason beside the button waits for a try (#797): the disabled button says enough until then.
    expect(page.find('#game-blocker').exists()).toBe(false)

    await page.get('form').trigger('submit')

    expect(posted).not.toHaveBeenCalled()
    expect(page.get(`[id="${cta(page).attributes('aria-describedby')}"]`).text()).toBe('Erst einen gültigen YouTube-Link eintragen.')
  })

  // A gone or private video is no problem of the User's typing, so its line does not wait for a touch or a try (#812).
  it('names a stored video the player reports as gone at once, before the field was touched', async () => {
    const page = await mountSuspended(GameForm, { props: { game: saved } })

    page.findComponent(ClipPreview).vm.$emit('error')
    await flushPromises()

    expect(page.text()).toContain('Dieses Video gibt’s nicht oder es ist privat. Prüf den Link.')
    expect(field(page, 'YouTube-Link').attributes('aria-invalid')).toBe('true')
    expect(page.text()).not.toContain('Kein Clip.')
  })

  it('shows the excerpt for a valid link with the start 1:12', async () => {
    const page = await mountSuspended(GameForm)

    await field(page, 'YouTube-Link').setValue(LINK)
    await field(page, 'Start').setValue('1:12')

    expect(page.text()).toContain('Vorschau des Clips')
    expect(page.find('[aria-label="Ausschnitt im Video"]').exists()).toBe(true)
    expect(page.text()).toContain('Ausschnitt 1:12 – 1:42')
    expect(page.text()).not.toContain('Genau so läuft')
    expect(page.text()).not.toContain('Der Link funktioniert so nicht.')
  })

  // The words in the preview box and under the bar are in the normal font; only the times keep the mono (#804).
  describe('the preview in the normal font (#804)', () => {
    const spanOf = (page: Page, text: string) => page.findAll('span').find(el => el.text() === text)!

    it('says „Kein Clip.“ without a link, not in mono', async () => {
      const page = await mountSuspended(GameForm)

      expect(spanOf(page, 'Kein Clip.').classes()).not.toContain('font-mono')
    })

    it('leaves the box without words for a link that is no YouTube link: the field says it (#812)', async () => {
      const page = await mountSuspended(GameForm)

      await field(page, 'YouTube-Link').setValue('https://vimeo.com/123456789')

      expect(page.findAll('span').filter(el => ['Link ungültig.', 'Kein Clip.'].includes(el.text()))).toEqual([])
    })

    it('sets the excerpt line in the normal font while 0:00 keeps the row’s mono, and no sentence follows the bar', async () => {
      const page = await mountSuspended(GameForm)

      await field(page, 'YouTube-Link').setValue(LINK)
      await field(page, 'Start').setValue('1:12')

      const excerpt = spanOf(page, 'Ausschnitt 1:12 – 1:42')
      expect(excerpt.classes()).toContain('font-sans')
      expect(excerpt.classes()).not.toContain('font-mono')
      expect(excerpt.element.parentElement!.classList.contains('font-mono')).toBe(true)
      expect(spanOf(page, '0:00').classes()).not.toContain('font-sans')
      expect(page.text()).not.toContain('Genau so läuft')
    })

    it('has no Free-to-play hint line under the Tags field', async () => {
      const page = await mountSuspended(GameForm)

      expect(page.findAll('p').map(paragraph => paragraph.text()).filter(text => text.includes('Free-to-play'))).toEqual([])
    })
  })

  it('takes a start as plain seconds and as h:mm:ss', async () => {
    const page = await mountSuspended(GameForm)
    await field(page, 'YouTube-Link').setValue(LINK)

    await field(page, 'Start').setValue('90')
    expect(page.text()).toContain('Ausschnitt 1:30 – 2:00')

    await field(page, 'Start').setValue('1:01:05')
    expect(page.text()).toContain('Ausschnitt 1:01:05 – 1:01:35')
  })

  it('does not accept a start that is no time, and blocks with it', async () => {
    const page = await mountSuspended(GameForm)
    await field(page, 'Titel').setValue('Mario Kart')

    await field(page, 'Start').setValue('bald')

    expect(field(page, 'Start').attributes('aria-invalid')).toBe('true')
    expect(cta(page).attributes('aria-disabled')).toBe('true')
    await page.get('form').trigger('submit')
    expect(posted).not.toHaveBeenCalled()
  })

  it('does not accept a length outside 10 to 120 seconds', async () => {
    const page = await mountSuspended(GameForm)
    await field(page, 'Titel').setValue('Mario Kart')

    await field(page, 'Länge').setValue('9')
    expect(field(page, 'Länge').attributes('aria-invalid')).toBe('true')
    await field(page, 'Länge').setValue('121')
    expect(field(page, 'Länge').attributes('aria-invalid')).toBe('true')
    await field(page, 'Länge').setValue('120')
    expect(field(page, 'Länge').attributes('aria-invalid')).toBeUndefined()

    await page.get('form').trigger('submit')
    await vi.waitFor(() => expect(posted).toHaveBeenCalled())
  })

  it('blocks an empty name with its message once the User tried to save', async () => {
    const page = await mountSuspended(GameForm)

    await page.get('form').trigger('submit')

    expect(page.text()).toContain('Gib dem Spiel einen Namen.')
    expect(cta(page).attributes('aria-disabled')).toBe('true')
    expect(posted).not.toHaveBeenCalled()
  })

  it('drops the hints of the link, the start and the length, and says the length is at most 120 seconds', async () => {
    const page = await mountSuspended(GameForm)

    expect(page.text()).not.toContain('Watch-, youtu.be-, Shorts- oder Embed-Link')
    expect(page.text()).not.toContain('Minuten:Sekunden, zum Beispiel 1:12.')
    expect(page.text()).not.toContain('In Sekunden, 5 bis 60.')
    expect(page.text()).toContain('max. 120 s')
  })

  it('shows the length error instead of the maximum while the length is invalid', async () => {
    const page = await mountSuspended(GameForm)

    await field(page, 'Länge').setValue('121')

    expect(page.text()).toContain('Nur zwischen 10 und 120 Sekunden möglich.')
    expect(page.text()).not.toContain('max. 120 s')
  })

  // Start, Ende and Länge (#508): the two edited last hold, the third follows; only start and length are sent.
  describe('clip fields (#508)', () => {
    const valueOf = (page: Page, label: string) => (field(page, label).element as HTMLInputElement).value
    // The message sits in the group's one line under the three fields (#797); a field points at it while its own message shows.
    const errorOf = (page: Page, label: string) => page.get(`[id="${field(page, label).attributes('aria-describedby')!.split(' ').find(id => id.endsWith('-error'))}"]`).text()
    const invalid = (page: Page, label: string) => field(page, label).attributes('aria-invalid')

    it('opens a new game with 0:00, 0:30 and 30 and the help of Ende and Länge', async () => {
      const page = await mountSuspended(GameForm)

      expect(valueOf(page, 'Start')).toBe('0:00')
      expect(valueOf(page, 'Ende')).toBe('0:30')
      expect(valueOf(page, 'Länge')).toBe('30')
      expect(page.text()).toContain('Zwei Felder reichen')
      expect(page.text()).toContain('max. 120 s')
    })

    it('opens an existing game as stored, with Ende worked out and no error', async () => {
      const page = await mountSuspended(GameForm, { props: { game: saved } })

      expect(valueOf(page, 'Start')).toBe('1:12')
      expect(valueOf(page, 'Ende')).toBe('1:42')
      expect(valueOf(page, 'Länge')).toBe('30')
      for (const label of ['Start', 'Ende', 'Länge']) expect(invalid(page, label)).toBeUndefined()
    })

    it('moves Start when Ende and then Länge are typed, and the preview follows', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'YouTube-Link').setValue(LINK)

      await field(page, 'Ende').setValue('2:00')
      expect(valueOf(page, 'Länge')).toBe('120')
      await field(page, 'Länge').setValue('60')

      expect(valueOf(page, 'Start')).toBe('1:00')
      expect(valueOf(page, 'Ende')).toBe('2:00')
      expect(page.text()).toContain('Ausschnitt 1:00 – 2:00')
      expect(page.text()).not.toContain('Genau so läuft')
    })

    it('sets Länge when Start and then Ende are typed', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'YouTube-Link').setValue(LINK)

      await field(page, 'Start').setValue('1:00')
      await field(page, 'Ende').setValue('1:45')

      expect(valueOf(page, 'Länge')).toBe('45')
      expect(page.text()).toContain('Ausschnitt 1:00 – 1:45')
      expect(page.text()).not.toContain('für alle gleichzeitig')
    })

    describe('the error sits on the field that followed', () => {
      it('Ende before Start: Länge', async () => {
        const page = await mountSuspended(GameForm)

        await field(page, 'Start').setValue('1:00')
        await field(page, 'Ende').setValue('0:30')

        expect(invalid(page, 'Länge')).toBe('true')
        expect(valueOf(page, 'Länge')).toBe('')
        expect(errorOf(page, 'Länge')).toBe('Das Ende liegt vor dem Start.')
        expect(page.text()).not.toContain('max. 120 s')
        expect(invalid(page, 'Start')).toBeUndefined()
        expect(invalid(page, 'Ende')).toBeUndefined()
      })

      it('a length over 120 s: Länge', async () => {
        const page = await mountSuspended(GameForm)

        await field(page, 'Ende').setValue('5:00')

        expect(valueOf(page, 'Länge')).toBe('300')
        expect(errorOf(page, 'Länge')).toBe('Nur zwischen 10 und 120 Sekunden möglich.')
        expect(invalid(page, 'Start')).toBeUndefined()
        expect(invalid(page, 'Ende')).toBeUndefined()
      })

      it('a Start before 0:00: Start', async () => {
        const page = await mountSuspended(GameForm)

        await field(page, 'Ende').setValue('0:20')
        await field(page, 'Länge').setValue('60')

        expect(invalid(page, 'Start')).toBe('true')
        expect(valueOf(page, 'Start')).toBe('')
        expect(errorOf(page, 'Start')).toBe('Der Start läge vor 0:00.')
        expect(invalid(page, 'Ende')).toBeUndefined()
        expect(invalid(page, 'Länge')).toBeUndefined()
      })

      it('a Start that is no time: Start itself, and Ende stays', async () => {
        const page = await mountSuspended(GameForm)

        await field(page, 'Start').setValue('bald')

        expect(errorOf(page, 'Start')).toBe('Das ist keine Zeit. Schreib zum Beispiel 1:12 oder 72.')
        expect(valueOf(page, 'Ende')).toBe('0:30')
        expect(invalid(page, 'Ende')).toBeUndefined()
      })

      it('an emptied Ende: Ende itself, and Länge stays', async () => {
        const page = await mountSuspended(GameForm)

        await field(page, 'Ende').setValue('')

        expect(errorOf(page, 'Ende')).toBe('Das ist keine Zeit. Schreib zum Beispiel 1:12 oder 72.')
        expect(valueOf(page, 'Länge')).toBe('30')
        expect(invalid(page, 'Länge')).toBeUndefined()
      })
    })

    it('takes the error away when the Host fixes it', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Start').setValue('1:00')
      await field(page, 'Ende').setValue('0:30')
      expect(invalid(page, 'Länge')).toBe('true')

      await field(page, 'Ende').setValue('1:45')

      expect(valueOf(page, 'Länge')).toBe('45')
      for (const label of ['Start', 'Ende', 'Länge']) expect(invalid(page, label)).toBeUndefined()
    })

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

    it('sends the length that Start and Ende give', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await field(page, 'Start').setValue('1:00')
      await field(page, 'Ende').setValue('1:45')

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ clipStart: 60, clipLength: 45 })))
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

    it('saves an existing game unchanged, and with the Länge Ende gives', async () => {
      patchedWith.mockClear()
      const page = await mountSuspended(GameForm, { props: { game: saved } })

      await page.get('form').trigger('submit')
      await vi.waitFor(() => expect(patchedWith).toHaveBeenCalledWith(expect.objectContaining({ clipStart: 72, clipLength: 30 })))

      // A saved form takes no second save (#573): the next save needs a form of its own.
      page.unmount()
      patchedWith.mockClear()
      const again = await mountSuspended(GameForm, { props: { game: saved } })
      await field(again, 'Ende').setValue('2:00')
      expect(valueOf(again, 'Länge')).toBe('48')
      await again.get('form').trigger('submit')
      await vi.waitFor(() => expect(patchedWith).toHaveBeenCalledWith(expect.objectContaining({ clipStart: 72, clipLength: 48 })))
    })

    it('opens an old 5 s row blocked but with no red line, and shows the line and the reason after a try (#797)', async () => {
      const page = await mountSuspended(GameForm, { props: { game: { ...saved, clipLength: 5 } } })

      expect(valueOf(page, 'Ende')).toBe('1:17')
      expect(cta(page).attributes('aria-disabled')).toBe('true')
      expect(invalid(page, 'Länge')).toBeUndefined()
      expect(page.text()).not.toContain('Nur zwischen 10 und 120 Sekunden möglich.')
      expect(page.find('#game-blocker').exists()).toBe(false)
      // The hints stay: a hidden error hides no hint.
      expect(page.text()).toContain('Zwei Felder reichen')
      expect(page.text()).toContain('max. 120 s')

      await page.get('form').trigger('submit')

      expect(invalid(page, 'Länge')).toBe('true')
      expect(errorOf(page, 'Länge')).toBe('Nur zwischen 10 und 120 Sekunden möglich.')
      expect(page.get('#game-blocker').text()).toBe('Nur zwischen 10 und 120 Sekunden möglich.')
    })
  })

  it('says why the game cannot be saved in the error colour', async () => {
    const page = await mountSuspended(GameForm)

    await page.get('form').trigger('submit')

    const blocker = page.get('#game-blocker')
    expect(blocker.text()).toBe('Gib dem Spiel einen Namen.')
    expect(blocker.classes()).toContain('text-error-fg')
    expect(blocker.classes()).not.toContain('text-ink-2')
  })

  it('posts the game and says it is saved', async () => {
    const page = await mountSuspended(GameForm)
    await field(page, 'Titel').setValue('  Mario Kart ')
    await field(page, 'YouTube-Link').setValue(LINK)
    await field(page, 'Start').setValue('1:12')

    await page.get('form').trigger('submit')

    await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
    expect(posted).toHaveBeenCalledWith({ name: 'Mario Kart', youtubeUrl: LINK, clipStart: 72, clipLength: 30, playersMin: null, playersMax: null, suitabilities: [], tags: [], notes: null, price: null, storeUrl: '' })
  })

  it('saves a game without a link and without a clip', async () => {
    const page = await mountSuspended(GameForm)
    await field(page, 'Titel').setValue('Brettspiel')

    await page.get('form').trigger('submit')

    await vi.waitFor(() => expect(posted).toHaveBeenCalled())
    expect(posted).toHaveBeenCalledWith({ name: 'Brettspiel', youtubeUrl: '', clipStart: 0, clipLength: 30, playersMin: null, playersMax: null, suitabilities: [], tags: [], notes: null, price: null, storeUrl: '' })
  })

  // The hint for a game the Host's library already has (#689): the name compared by its letters and numbers, never blocking a save.
  describe('the duplicate hint (#689)', () => {
    const counter: GameView = { ...saved, id: '00000000-0000-4000-8000-0000000000b1', name: 'Counter-Strike 2' }
    const archivedCounter: GameView = { ...counter, id: '00000000-0000-4000-8000-0000000000b2', archived: true }

    function hint(page: Page) {
      return page.findAll('[role="status"]').find(element => element.text().includes('vielleicht schon'))
    }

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

    it('shows while a name is typed that the library has, politely, and offers „Das nehmen“ when the host handles it', async () => {
      libraryGames = [counter]
      const page = await typeName('counter strike 2', { offerExisting: true })

      await vi.waitFor(() => expect(hint(page)).toBeDefined())
      expect(hint(page)!.text()).toContain('Gibt’s vielleicht schon: „Counter-Strike 2“.')
      expect(hint(page)!.attributes('role')).toBe('status')
      expect(take(page)).toBeDefined()
      // A hint, never an error.
      expect(field(page, 'Titel').attributes('aria-invalid')).not.toBe('true')
    })

    it('offers no „Das nehmen“ without offerExisting', async () => {
      libraryGames = [counter]
      const page = await typeName('counter strike 2')

      await vi.waitFor(() => expect(hint(page)).toBeDefined())
      expect(take(page)).toBeUndefined()
    })

    it('shows none for a new name and none for an abbreviation', async () => {
      libraryGames = [counter]
      const page = await typeName('CS 2', { offerExisting: true })

      expect(hint(page)).toBeUndefined()
      await field(page, 'Titel').setValue('Brettspiel')
      expect(hint(page)).toBeUndefined()
    })

    it('shows none while the library has not answered', async () => {
      libraryGames = [counter]
      const page = await mountSuspended(GameForm, { props: { offerExisting: true } })
      await field(page, 'Titel').setValue('counter strike 2')

      expect(hint(page)).toBeUndefined()
      expect(page.text()).not.toContain('vielleicht schon')
    })

    it('shows none and no message when the library read fails', async () => {
      libraryGames = [counter]
      libraryFails = true
      const page = await typeName('counter strike 2', { offerExisting: true })

      expect(hint(page)).toBeUndefined()
      expect(page.findAll('[role="alert"]')).toHaveLength(0)
    })

    it('names another game when renaming, and never the game itself', async () => {
      libraryGames = [{ ...saved }, { ...counter }]
      const page = await typeName('Mario Kart', { game: saved })

      expect(hint(page)).toBeUndefined()
      await field(page, 'Titel').setValue('counter strike 2')
      await vi.waitFor(() => expect(hint(page)).toBeDefined())
      expect(hint(page)!.text()).toContain('„Counter-Strike 2“')
      await field(page, 'Titel').setValue('mario-kart')
      expect(hint(page)).toBeUndefined()
    })

    it('says an Archived game is archived and links to its page, without „Das nehmen“', async () => {
      libraryGames = [archivedCounter]
      const page = await typeName('counter strike 2', { offerExisting: true })

      await vi.waitFor(() => expect(hint(page)).toBeDefined())
      expect(hint(page)!.text()).toContain('Gibt’s vielleicht schon, aber archiviert: „Counter-Strike 2“. Du kannst es zurückholen.')
      const link = hint(page)!.findAll('a').find(anchor => anchor.text() === 'Zum Spiel')
      expect(link?.attributes('href')).toBe(`/bibliothek/${archivedCounter.id}`)
      expect(take(page)).toBeUndefined()
    })

    it('names a game that is not archived before an Archived one', async () => {
      libraryGames = [archivedCounter, counter]
      const page = await typeName('counter strike 2', { offerExisting: true })

      await vi.waitFor(() => expect(hint(page)).toBeDefined())
      expect(hint(page)!.text()).toContain('Gibt’s vielleicht schon: „Counter-Strike 2“.')
      expect(hint(page)!.text()).not.toContain('archiviert')
      expect(take(page)).toBeDefined()
    })

    it('does not stop „Spiel anlegen“', async () => {
      libraryGames = [counter]
      const page = await typeName('counter strike 2')
      await vi.waitFor(() => expect(hint(page)).toBeDefined())

      expect(cta(page).attributes('aria-disabled')).toBe('false')
      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
      expect(posted).toHaveBeenCalledWith(expect.objectContaining({ name: 'counter strike 2' }))
    })

    it('does not stop „Speichern und noch eins“', async () => {
      libraryGames = [counter]
      const page = await typeName('counter strike 2', { saveAndNext: true })
      await vi.waitFor(() => expect(hint(page)).toBeDefined())

      await page.findAll('button').find(button => button.text().trim() === 'Speichern und noch eins')!.trigger('click')

      await vi.waitFor(() => expect(page.emitted('savedAndNext')).toEqual([[saved]]))
      expect(posted).toHaveBeenCalledOnce()
    })

    it('hands the existing game to its host on „Das nehmen“ and posts nothing', async () => {
      libraryGames = [counter]
      const page = await typeName('counter strike 2', { offerExisting: true })
      await vi.waitFor(() => expect(take(page)).toBeDefined())

      await take(page)!.trigger('click')

      expect(page.emitted('useExisting')).toEqual([[counter]])
      expect(posted).not.toHaveBeenCalled()
    })
  })

  describe('player count and Suitabilities (#142, #171)', () => {
    it('does not promise pool suggestions from the player count and the Suitabilities (#175)', async () => {
      const page = await mountSuspended(GameForm)

      expect(page.text()).not.toContain('nur für Vorschläge beim Pool-Füllen')
    })

    it('posts the player count and the Suitabilities the User picked', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await field(page, 'von').setValue('2')
      await field(page, 'bis').setValue('10')
      await page.get('button[aria-pressed]').trigger('click')

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalled())
      expect(posted).toHaveBeenCalledWith(expect.objectContaining({ playersMin: 2, playersMax: 10, suitabilities: ['teams'] }))
    })

    it('labels the player count as optional (#458)', async () => {
      const page = await mountSuspended(GameForm)

      expect(page.findAll('legend').map(item => item.text())).toContain('Empfohlene Spielerzahl (optional)')
    })

    it('takes one bound alone and leaves both empty as no count', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await field(page, 'bis').setValue('8')

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalled())
      expect(posted).toHaveBeenCalledWith(expect.objectContaining({ playersMin: null, playersMax: 8 }))
    })

    it('marks a count with min above max and blocks the CTA with the reason, sending nothing', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')

      await field(page, 'von').setValue('8')
      await field(page, 'bis').setValue('4')

      expect(field(page, 'bis').attributes('aria-invalid')).toBe('true')
      expect(cta(page).attributes('aria-disabled')).toBe('true')
      await page.get('form').trigger('submit')
      expect(posted).not.toHaveBeenCalled()
    })

    it('shows „Passt zu“ as three toggles that say whether they are on', async () => {
      const page = await mountSuspended(GameForm)
      const toggle = (label: string) => page.findAll('button').find(button => button.text() === label)!
      expect(page.text()).toContain('Passt zu')

      expect(toggle('Teams').attributes('aria-pressed')).toBe('false')
      await toggle('Teams').trigger('click')
      await toggle('FFA').trigger('click')
      await toggle('1v1').trigger('click')
      await toggle('FFA').trigger('click')

      expect(toggle('Teams').attributes('aria-pressed')).toBe('true')
      expect(toggle('FFA').attributes('aria-pressed')).toBe('false')
      expect(toggle('1v1').attributes('aria-pressed')).toBe('true')
    })

    it('posts a game that is 1v1 with one_v_one', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Street Fighter')
      await page.findAll('button').find(button => button.text() === '1v1')!.trigger('click')

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalled())
      expect(posted).toHaveBeenCalledWith(expect.objectContaining({ suitabilities: ['one_v_one'] }))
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

    it('takes formatted notes from the editor and posts the document, a fixed point of the shared parser', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      const editor = await notesEditor(page)

      editor.commands.setContent(FORMATTED_NOTES as never, { emitUpdate: true })
      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalledTimes(1))
      const body = posted.mock.lastCall![0]
      expect(body.notes).toEqual(FORMATTED_NOTES)
      expect(parseNotes(body.notes, NOTES_MAX)).toEqual(body.notes)
    })

    it('posts no notes as null', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await notesEditor(page)

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ notes: null })))
    })

    it('shows the notes of a game being edited and saves them untouched with PATCH, deep-equal to what is stored', async () => {
      patchedWith.mockClear()
      const page = await mountSuspended(GameForm, { props: { game: { ...saved, notes: FORMATTED_NOTES } } })
      await notesEditor(page)

      expect(page.get('[role="textbox"]').text()).toContain('Regeln')
      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(patchedWith).toHaveBeenCalledTimes(1))
      expect(patchedWith.mock.lastCall![0].notes).toEqual(FORMATTED_NOTES)
    })

    it('puts the editor after „Tags“ and „Preis“, where the field was', async () => {
      const page = await mountSuspended(GameForm)
      await notesEditor(page)

      const box = page.get('[role="textbox"]').element
      expect(field(page, 'Tags').element.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(page.get('label[id$="-label"]').text()).toBe('Notizen')
    })

    it('accepts exactly 2000 characters and saves them', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      const editor = await notesEditor(page)

      editor.commands.setContent(letters(NOTES_MAX) as never, { emitUpdate: true })
      await vi.waitFor(() => expect(page.text()).toContain('noch 0 Zeichen'))

      expect(page.text()).not.toContain('Höchstens 2000 Zeichen.')
      expect(cta(page).attributes('aria-disabled')).not.toBe('true')
      await page.get('form').trigger('submit')
      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ notes: letters(NOTES_MAX) })))
    })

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

    // The notes reason is recognised by what it is, not by its text (#825): with its text equal to another reason's, that other reason still waits for a try.
    it('shows another reason only after a try, though its text equals the notes reason', async () => {
      const LINK_REASON = 'Erst einen gültigen YouTube-Link eintragen.'
      type Messages = Record<string, Record<string, unknown>>
      const i18n = useNuxtApp().$i18n as unknown as { getLocaleMessage: (locale: string) => Messages, setLocaleMessage: (locale: string, messages: Messages) => void }
      const messages = i18n.getLocaleMessage('de')
      i18n.setLocaleMessage('de', { ...messages, notesEditor: { ...messages.notesEditor, saveBlocked: LINK_REASON } })
      try {
        const page = await mountSuspended(GameForm)
        await field(page, 'Titel').setValue('Mario Kart')
        await field(page, 'YouTube-Link').setValue('https://vimeo.com/123456789')
        const editor = await notesEditor(page)

        editor.commands.setContent(letters(NOTES_MAX + 1) as never, { emitUpdate: true })

        await vi.waitFor(() => expect(cta(page).attributes('aria-disabled')).toBe('true'))
        expect(page.find('#game-blocker').exists()).toBe(false)
        await page.get('form').trigger('submit')
        expect(page.get('#game-blocker').text()).toBe(LINK_REASON)
      }
      finally {
        i18n.setLocaleMessage('de', messages)
      }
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

    it('counts an emoji once: 1999 letters and one family emoji are no problem', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      const editor = await notesEditor(page)

      editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: `${'a'.repeat(1999)}\u{1F468}‍\u{1F469}‍\u{1F467}` }] }] } as never, { emitUpdate: true })

      await vi.waitFor(() => expect(page.text()).toContain('noch 0 Zeichen'))
      expect(page.text()).not.toContain('Höchstens 2000 Zeichen.')
      expect(cta(page).attributes('aria-disabled')).not.toBe('true')
    })

    it('holds the editor while the save runs, and frees it when the save fails', async () => {
      let release = () => {}
      holdPost = new Promise<void>((resolve) => {
        release = resolve
      })
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await notesEditor(page)

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(page.get('[role="textbox"]').attributes('contenteditable')).toBe('false'))
      failWith = 'invalid_clip'
      release()
      await vi.waitFor(() => expect(page.get('[role="textbox"]').attributes('contenteditable')).toBe('true'))
      holdPost = null
    })
  })

  describe('Tags (#335)', () => {
    const flag = '\u{1F1E9}\u{1F1EA}'

    function tagsField(page: Page) {
      return field(page, 'Tags')
    }

    /** The chips, by the accessible name of their remove button. */
    function chips(page: Page) {
      return page.findAll('button')
        .map(button => /^Tag „(.*)“ entfernen$/.exec(button.attributes('aria-label') ?? '')?.[1])
        .filter((label): label is string => label !== undefined)
    }

    function removeButton(page: Page, label: string) {
      return page.get(`button[aria-label="Tag „${label}“ entfernen"]`)
    }

    function options(page: Page) {
      return page.findAll('[role="listbox"] [role="option"]').map(option => option.text())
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

    /** The suggestions come from `/api/games/tags`, which loads after the form mounts. */
    async function withSuggestions(page: Page, text: string) {
      await type(page, text)
      await vi.waitFor(() => expect(page.find('[role="listbox"]').exists()).toBe(true))
    }

    it('puts the field „Tags“ after „Passt zu“ and before „Notizen“', async () => {
      const page = await mountSuspended(GameForm)

      const teams = page.findAll('button').find(button => button.text() === 'Teams')!.element
      const tags = tagsField(page).element
      await vi.waitFor(() => expect(page.find('[role="textbox"]').exists()).toBe(true))
      const notes = page.get('[role="textbox"]').element
      expect(teams.compareDocumentPosition(tags) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(tags.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(page.text()).toContain('Enter oder Komma fügt einen Tag hinzu.')
    })

    it('adds a chip with Enter and empties the field, and Enter does not save the game', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await type(page, 'Party')

      const keydown = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      tagsField(page).element.dispatchEvent(keydown)
      await nextTick()

      expect(keydown.defaultPrevented).toBe(true)
      expect(chips(page)).toEqual(['Party'])
      expect((tagsField(page).element as HTMLInputElement).value).toBe('')
      expect(posted).not.toHaveBeenCalled()
    })

    it('does not treat Enter during an IME composition as a confirmation', async () => {
      const page = await mountSuspended(GameForm)
      await type(page, 'Party')

      await tagsField(page).trigger('keydown', { key: 'Enter', isComposing: true })

      expect(chips(page)).toEqual([])
    })

    it('adds a chip at a comma, and keeps the text after the last comma', async () => {
      const page = await mountSuspended(GameForm)

      await type(page, 'Party,')
      expect(chips(page)).toEqual(['Party'])
      expect((tagsField(page).element as HTMLInputElement).value).toBe('')

      await type(page, 'a, b,c')
      expect(chips(page)).toEqual(['Party', 'a', 'b'])
      expect((tagsField(page).element as HTMLInputElement).value).toBe('c')
    })

    it('removes the last chip with Backspace on an empty field, and only edits the text otherwise', async () => {
      const page = await mountSuspended(GameForm)
      await addTag(page, 'Party')
      await addTag(page, 'Retro')

      await type(page, 'Co')
      await tagsField(page).trigger('keydown', { key: 'Backspace' })
      expect(chips(page)).toEqual(['Party', 'Retro'])

      await type(page, '')
      await tagsField(page).trigger('keydown', { key: 'Backspace' })
      expect(chips(page)).toEqual(['Party'])
    })

    it('removes the chip whose button is named for it', async () => {
      const page = await mountSuspended(GameForm)
      await addTag(page, 'Party')
      await addTag(page, 'Retro')

      await removeButton(page, 'Party').trigger('click')

      expect(chips(page)).toEqual(['Retro'])
    })

    it('adds nothing for whitespace, and no second chip for another spelling of a chip', async () => {
      const page = await mountSuspended(GameForm)

      await addTag(page, '   ')
      expect(chips(page)).toEqual([])
      expect(page.text()).not.toContain('Höchstens')

      await addTag(page, 'Party')
      await addTag(page, 'party')
      expect(chips(page)).toEqual(['Party'])
      expect((tagsField(page).element as HTMLInputElement).value).toBe('')
    })

    describe('suggestions', () => {
      it('lists the Tags in use that contain the text, in a listbox, and not the others', async () => {
        const page = await mountSuspended(GameForm)

        await withSuggestions(page, 'co')

        expect(options(page)).toEqual(['Co-op', 'Coop-Klassiker'])
        expect(page.get('[role="listbox"]').attributes('aria-label')).toBe('Vorschläge')
        expect(tagsField(page).attributes('role')).toBe('combobox')
      })

      it('puts prefix matches before the others', async () => {
        const page = await mountSuspended(GameForm)

        await withSuggestions(page, 'op')

        expect(options(page)).toEqual(['Co-op', 'Coop-Klassiker'])
        // „r“ starts Retro and sits inside Coop-Klassiker: the prefix match comes first although it is last in the list.
        await type(page, 'r')
        expect(options(page)).toEqual(['Retro', 'Coop-Klassiker'])
      })

      it('moves through them with the arrow keys and adds the active one with Enter', async () => {
        const page = await mountSuspended(GameForm)
        await withSuggestions(page, 'co')

        await tagsField(page).trigger('keydown', { key: 'ArrowDown' })
        await tagsField(page).trigger('keydown', { key: 'ArrowDown' })
        expect(page.findAll('[role="option"]')[1]!.attributes('aria-selected')).toBe('true')
        await enter(page)

        expect(chips(page)).toEqual(['Coop-Klassiker'])
        expect((tagsField(page).element as HTMLInputElement).value).toBe('')
      })

      it('wraps around at both ends', async () => {
        const page = await mountSuspended(GameForm)
        await withSuggestions(page, 'co')

        await tagsField(page).trigger('keydown', { key: 'ArrowUp' })
        expect(page.findAll('[role="option"]')[1]!.attributes('aria-selected')).toBe('true')
        await tagsField(page).trigger('keydown', { key: 'ArrowDown' })
        expect(page.findAll('[role="option"]')[0]!.attributes('aria-selected')).toBe('true')
      })

      it('adds the option that is clicked', async () => {
        const page = await mountSuspended(GameForm)
        await withSuggestions(page, 'co')

        await page.findAll('[role="option"]')[0]!.trigger('click')

        expect(chips(page)).toEqual(['Co-op'])
      })

      it('closes with Escape and keeps the text', async () => {
        const page = await mountSuspended(GameForm)
        await withSuggestions(page, 'co')

        await tagsField(page).trigger('keydown', { key: 'Escape' })

        expect(page.find('[role="listbox"]').exists()).toBe(false)
        expect((tagsField(page).element as HTMLInputElement).value).toBe('co')
      })

      it('does not offer a Tag that is already a chip', async () => {
        const page = await mountSuspended(GameForm)
        await withSuggestions(page, 'co')
        await page.findAll('[role="option"]')[0]!.trigger('click')

        await type(page, 'co')

        expect(options(page)).toEqual(['Coop-Klassiker'])
      })

      it('shows a Tag typed in capitals under the spelling in use', async () => {
        const page = await mountSuspended(GameForm)
        await withSuggestions(page, 'CO-OP')

        await enter(page)

        expect(chips(page)).toEqual(['Co-op'])
      })

      it('shows no list for text that matches nothing', async () => {
        const page = await mountSuspended(GameForm)
        await withSuggestions(page, 'co')

        await type(page, 'zzz')

        expect(page.find('[role="listbox"]').exists()).toBe(false)
      })

      it('gets its suggestions from the Tags in use (#365)', async () => {
        const page = await mountSuspended(GameForm)

        await withSuggestions(page, 'co')

        expect(options(page)).toEqual(['Co-op', 'Coop-Klassiker'])
        expect(tagsRequested).toHaveBeenCalled()
      })

      it('offers no list and no error while no Tag is in use yet (#365)', async () => {
        tagsInUse = []
        const page = await mountSuspended(GameForm)
        await vi.waitFor(() => expect(tagsRequested).toHaveBeenCalled())
        await flushPromises()

        await type(page, 'co')

        expect(page.find('[role="listbox"]').exists()).toBe(false)
        expect(tagsField(page).attributes('aria-invalid')).toBeUndefined()
      })

      it('offers the one Tag in use as the only option (#365)', async () => {
        tagsInUse = [{ key: 'co-op', label: 'Co-op' }]
        const page = await mountSuspended(GameForm)

        await withSuggestions(page, 'co')

        expect(options(page)).toEqual(['Co-op'])
      })
    })

    // „Alle Tags“ (#615): every Tag in use as a chip under the field. Its chips are buttons with `aria-pressed`, named by their
    // label, so `chips()` (remove buttons) and `options()` (the listbox) do not see them.
    describe('„Alle Tags“ (#615)', () => {
      const allTagsButton = (page: Page) => page.findAll('button').find(button => button.text() === 'Alle Tags')
      // The chips are the `aria-pressed` buttons in the panel the disclosure button names; other buttons of the form have `aria-pressed` too.
      const listChips = (page: Page) => {
        const panelId = allTagsButton(page)?.attributes('aria-controls')
        return panelId ? page.findAll(`[id="${panelId}"] button[aria-pressed]`) : []
      }
      const listLabels = (page: Page) => listChips(page).map(chip => chip.text())
      const chip = (page: Page, label: string) => listChips(page).find(candidate => candidate.text() === label)!

      /** Mounts with the Tags in use answered, and opens the list. */
      async function mountOpen(tags: GameTag[] = suggestedTags, attachTo?: HTMLElement) {
        tagsInUse = tags
        const page = await mountSuspended(GameForm, { attachTo })
        await vi.waitFor(() => expect(allTagsButton(page)).toBeDefined())
        await allTagsButton(page)!.trigger('click')
        return page
      }

      it('shows no „Alle Tags“ while no Tag is in use', async () => {
        tagsInUse = []
        const page = await mountSuspended(GameForm)
        await vi.waitFor(() => expect(tagsRequested).toHaveBeenCalled())
        await flushPromises()

        expect(allTagsButton(page)).toBeUndefined()
      })

      it('is closed by default, with no chip in the page', async () => {
        const page = await mountSuspended(GameForm)
        await vi.waitFor(() => expect(allTagsButton(page)).toBeDefined())

        expect(allTagsButton(page)!.attributes('aria-expanded')).toBe('false')
        expect(listChips(page)).toHaveLength(0)
      })

      it.each([
        [[{ key: 'retro', label: 'Retro' }], ['Retro']],
        [[{ key: 'retro', label: 'Retro' }, { key: 'co-op', label: 'Co-op' }], ['Co-op', 'Retro']],
      ])('shows one chip for each of %j Tags in use once opened', async (tags, labels) => {
        const page = await mountOpen(tags)

        expect(allTagsButton(page)!.attributes('aria-expanded')).toBe('true')
        expect(listLabels(page)).toEqual(labels)
      })

      it('lists the Tags alphabetically in German collation', async () => {
        const page = await mountOpen([{ key: 'zeit', label: 'Zeit' }, { key: 'ärger', label: 'Ärger' }, { key: 'bo1', label: 'Bo1' }])

        expect(listLabels(page)).toEqual(['Ärger', 'Bo1', 'Zeit'])
      })

      it('shows a Tag of 20 characters in full', async () => {
        const long = 'Zwanzig Zeichen lang'
        expect(long).toHaveLength(20)
        const page = await mountOpen([{ key: long.toLocaleLowerCase('de'), label: long }])

        expect(listLabels(page)).toEqual([long])
      })

      it('colours each chip with its own Tag colour', async () => {
        const page = await mountOpen()

        for (const tag of suggestedTags) {
          const expected = teamVar(colorTags([tag])[0]!.color)
          expect((chip(page, tag.label).element as HTMLElement).querySelector<HTMLElement>('[style]')!.style.backgroundColor).toBe(expected)
        }
      })

      it('adds the Tag on a click, and keeps the typed text and the focus on the chip', async () => {
        // Attached, so `focus()` works as a click does in a browser.
        const page = await mountOpen(suggestedTags, document.body)
        try {
          await type(page, 'Pa')
          const retro = chip(page, 'Retro')
          const retroButton = retro.element as HTMLElement
          retroButton.focus()

          await retro.trigger('click')

          expect(chips(page)).toEqual(['Retro'])
          expect(chip(page, 'Retro').attributes('aria-pressed')).toBe('true')
          expect((tagsField(page).element as HTMLInputElement).value).toBe('Pa')
          expect(document.activeElement).toBe(chip(page, 'Retro').element)
        }
        finally {
          page.unmount()
        }
      })

      it('takes the Tag away again on a second click', async () => {
        const page = await mountOpen()
        await chip(page, 'Retro').trigger('click')

        await chip(page, 'Retro').trigger('click')

        expect(chips(page)).toEqual([])
        expect(chip(page, 'Retro').attributes('aria-pressed')).toBe('false')
      })

      it('disables the chips that are not on the game at 8 Tags, and frees them when one is removed', async () => {
        const many = Array.from({ length: 10 }, (_, index) => ({ key: `tag${index}`, label: `Tag${index}` }))
        const page = await mountOpen(many)
        for (const tag of many.slice(0, 8)) await chip(page, tag.label).trigger('click')

        const disabled = () => listChips(page).filter(candidate => candidate.attributes('disabled') !== undefined).map(candidate => candidate.text())
        expect(disabled()).toEqual(['Tag8', 'Tag9'])

        await chip(page, 'Tag3').trigger('click')

        expect(disabled()).toEqual([])
      })
    })

    describe('limits', () => {
      it('shows „Höchstens 20 Zeichen“ at once for 21 characters and adds nothing, and takes 20 flags', async () => {
        const page = await mountSuspended(GameForm)

        await type(page, 'x'.repeat(21))
        expect(page.text()).toContain('Höchstens 20 Zeichen')
        expect(tagsField(page).attributes('aria-invalid')).toBe('true')
        await enter(page)
        expect(chips(page)).toEqual([])

        await type(page, flag.repeat(20))
        expect(page.text()).not.toContain('Höchstens 20 Zeichen')
        await enter(page)
        expect(chips(page)).toEqual([flag.repeat(20)])
      })

      it('refuses a ninth Tag with „Höchstens 8 Tags“ and clears the message when a chip is removed', async () => {
        const page = await mountSuspended(GameForm)
        for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) await addTag(page, name)

        await addTag(page, 'i')

        expect(chips(page)).toHaveLength(8)
        expect(page.text()).toContain('Höchstens 8 Tags')
        expect((tagsField(page).element as HTMLInputElement).value).toBe('i')

        await removeButton(page, 'a').trigger('click')

        expect(page.text()).not.toContain('Höchstens 8 Tags')
        expect(chips(page)).toHaveLength(7)
      })
    })

    describe('saving', () => {
      it('posts the Tags as labels in chip order', async () => {
        const page = await mountSuspended(GameForm)
        await field(page, 'Titel').setValue('Mario Kart')
        await addTag(page, 'Retro')
        await addTag(page, 'Co-op')

        await page.get('form').trigger('submit')

        await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ tags: ['Retro', 'Co-op'] })))
      })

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

      it('prefills the chips of the game when editing, and PATCHes them', async () => {
        patchedWith.mockClear()
        const existing: GameView = { ...saved, tags: [{ key: 'co-op', label: 'Co-op' }, { key: 'retro', label: 'Retro' }] }
        const page = await mountSuspended(GameForm, { props: { game: existing } })
        expect(chips(page)).toEqual(['Co-op', 'Retro'])

        await removeButton(page, 'Co-op').trigger('click')
        await page.get('form').trigger('submit')

        await vi.waitFor(() => expect(patchedWith).toHaveBeenCalledWith(expect.objectContaining({ tags: ['Retro'] })))
      })
    })

    // Each chip wears a Team colour by its key (#427); `tag-colors.test.ts` pins „retro“ and „indie“ at 7 of their own.
    describe('chip colours (#427)', () => {
      const chipStyle = (page: Page, label: string) => removeButton(page, label).element.parentElement!.getAttribute('style') ?? ''

      it('colours each chip as it is added, the next free colour for a Tag whose own an earlier chip wears', async () => {
        const page = await mountSuspended(GameForm)
        await addTag(page, 'Retro')
        expect(chipStyle(page, 'Retro')).toContain('var(--cp-team-7)')
        expect(chipStyle(page, 'Retro')).toContain('var(--cp-team-7-ink)')

        await addTag(page, 'Indie')
        expect(chipStyle(page, 'Indie')).toContain('var(--cp-team-8)')
      })

      it('recolours the chips when one is removed', async () => {
        const existing: GameView = { ...saved, tags: [{ key: 'retro', label: 'Retro' }, { key: 'indie', label: 'Indie' }] }
        const page = await mountSuspended(GameForm, { props: { game: existing } })
        expect(chipStyle(page, 'Indie')).toContain('var(--cp-team-8)')

        await removeButton(page, 'Retro').trigger('click')

        expect(chipStyle(page, 'Indie')).toContain('var(--cp-team-7)')
      })
    })
  })

  describe('edit mode (#142)', () => {
    const existing: GameView = {
      ...saved,
      name: 'Counter-Strike 2',
      playersMin: 2,
      playersMax: 10,
      suitabilities: ['teams'],
    }

    it('prefills every field from the game and saves with PATCH to that game', async () => {
      patchedWith.mockClear()
      const page = await mountSuspended(GameForm, { props: { game: existing } })

      expect((field(page, 'Titel').element as HTMLInputElement).value).toBe('Counter-Strike 2')
      expect((field(page, 'von').element as HTMLInputElement).value).toBe('2')
      expect((field(page, 'bis').element as HTMLInputElement).value).toBe('10')
      expect(page.findAll('button').find(button => button.text() === 'Teams')!.attributes('aria-pressed')).toBe('true')
      expect(cta(page).text()).toContain('Speichern')

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[{ ...existing, name: 'Counter-Strike 2' }]]))
      expect(patchedWith).toHaveBeenCalledWith(expect.objectContaining({ name: 'Counter-Strike 2', playersMin: 2, playersMax: 10, suitabilities: ['teams'] }))
      expect(posted).not.toHaveBeenCalled()
    })
  })

  describe('Price (#337)', () => {
    const checkedAt = '2026-11-03T10:00:00.000Z'
    const stored: GameView = { ...saved, price: { cents: 1999, source: 'steam', checkedAt } }

    beforeEach(() => {
      patchPrice = null
      patchRefusedWith = null
      patchedWith.mockClear()
    })

    function priceGroup(page: Page) {
      const group = page.findAll('fieldset').find(set => set.find('legend').exists() && set.find('legend').text() === 'Preis')
      if (!group) throw new Error('no group „Preis“')
      return group
    }

    function amount(page: Page) {
      return field(page, 'Betrag in €')
    }

    function source(page: Page) {
      return field(page, 'Woher?')
    }

    function confirmButton(page: Page) {
      return page.findAll('button').find(button => button.text() === 'Preis stimmt noch')
    }

    function removeButton(page: Page) {
      return page.findAll('button').find(button => button.text() === 'Preis entfernen')
    }

    const RANGE = 'Zwischen 0,01 € und 999,99 €'

    it('puts the group „Preis“ after the „Tags“ field and before „Notizen“', async () => {
      const page = await mountSuspended(GameForm)

      const group = priceGroup(page).element
      const tags = field(page, 'Tags').element
      await vi.waitFor(() => expect(page.find('[role="textbox"]').exists()).toBe(true))
      const notes = page.get('[role="textbox"]').element
      expect(tags.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(group.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('posts an amount with its source in cents', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await amount(page).setValue('19,99')
      await source(page).setValue('steam')

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ price: { cents: 1999, source: 'steam' } })))
    })

    it('posts no Price when neither the amount nor the source is filled', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ price: null })))
    })

    it('refuses an amount without a source, sends nothing, and clears the message once a source is chosen', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await amount(page).setValue('19,99')

      await page.get('form').trigger('submit')

      expect(page.text()).toContain('Bitte eine Quelle wählen')
      expect(posted).not.toHaveBeenCalled()

      await source(page).setValue('steam')

      expect(page.text()).not.toContain('Bitte eine Quelle wählen')
    })

    it.each(['0', '1000', 'abc'])('shows the range at once for the amount „%s“ and posts nothing', async (text) => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await source(page).setValue('steam')

      await amount(page).setValue(text)

      expect(page.text()).toContain(RANGE)
      expect(amount(page).attributes('aria-invalid')).toBe('true')
      expect(cta(page).attributes('aria-disabled')).toBe('true')
      await page.get('form').trigger('submit')
      expect(posted).not.toHaveBeenCalled()
    })

    it('asks for the amount of a paid source only after a save attempt', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await source(page).setValue('epic')
      expect(page.text()).not.toContain(RANGE)

      await page.get('form').trigger('submit')

      expect(page.text()).toContain(RANGE)
      expect(posted).not.toHaveBeenCalled()
    })

    it('disables and empties the amount for Free-to-play and posts the source without an amount', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await amount(page).setValue('19,99')

      await source(page).setValue('free_to_play')

      expect((amount(page).element as HTMLInputElement).disabled).toBe(true)
      expect((amount(page).element as HTMLInputElement).value).toBe('')
      await page.get('form').trigger('submit')
      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ price: { cents: null, source: 'free_to_play' } })))
    })

    it('disables and empties the amount for Abo and posts the source without an amount', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await amount(page).setValue('5')

      await source(page).setValue('subscription')

      expect((amount(page).element as HTMLInputElement).disabled).toBe(true)
      expect((amount(page).element as HTMLInputElement).value).toBe('')
      await page.get('form').trigger('submit')
      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ price: { cents: null, source: 'subscription' } })))
    })

    it('prefills the amount and the source of a game with a Price, and saves them with PATCH', async () => {
      const page = await mountSuspended(GameForm, { props: { game: stored } })

      expect((amount(page).element as HTMLInputElement).value).toBe('19,99')
      expect((source(page).element as HTMLSelectElement).value).toBe('steam')
      expect(page.text()).toContain('Stand: 3. November 2026')
      expect(confirmButton(page)).toBeDefined()

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(patchedWith).toHaveBeenCalledWith(expect.objectContaining({ price: { cents: 1999, source: 'steam' } })))
    })

    it('„Preis stimmt noch“ sends only the flag, and moves the day without saving', async () => {
      patchPrice = { cents: 1999, source: 'steam', checkedAt: '2026-11-09T08:00:00.000Z' }
      const page = await mountSuspended(GameForm, { props: { game: stored } })
      await field(page, 'Titel').setValue('Umbenannt')

      await confirmButton(page)!.trigger('click')

      await vi.waitFor(() => expect(page.text()).toContain('Stand: 9. November 2026'))
      expect(patchedWith).toHaveBeenCalledTimes(1)
      expect(patchedWith.mock.lastCall![0]).toEqual({ priceChecked: true })
      expect(page.emitted('saved')).toBeUndefined()
      expect(useState<{ text: string }[]>('toasts').value.map(item => item.text)).toContain('Preis bestätigt')
    })

    it('„Preis stimmt noch“ sends exactly the flag for a game with no link and every other field set', async () => {
      patchPrice = { cents: 1999, source: 'steam', checkedAt: '2026-11-09T08:00:00.000Z' }
      const full: GameView = { ...stored, youtubeId: null, playersMin: 2, playersMax: 8, suitabilities: ['teams'], notes: notesFromLines(['Notiz']) }
      const page = await mountSuspended(GameForm, { props: { game: full } })

      await confirmButton(page)!.trigger('click')

      await vi.waitFor(() => expect(page.text()).toContain('Stand: 9. November 2026'))
      expect(patchedWith).toHaveBeenCalledTimes(1)
      expect(patchedWith.mock.lastCall![0]).toEqual({ priceChecked: true })
    })

    it('removes the Price on a click: both fields empty, and the next save sends null in edit mode', async () => {
      const page = await mountSuspended(GameForm, { props: { game: stored } })

      await removeButton(page)!.trigger('click')

      expect((amount(page).element as HTMLInputElement).value).toBe('')
      expect((source(page).element as HTMLSelectElement).value).toBe('')
      await page.get('form').trigger('submit')
      await vi.waitFor(() => expect(patchedWith).toHaveBeenCalledWith(expect.objectContaining({ price: null })))
    })

    it('shows the reason a refused „Preis stimmt noch“ in the banner, and keeps the line', async () => {
      patchRefusedWith = 'invalid_price'
      const page = await mountSuspended(GameForm, { props: { game: stored } })

      await confirmButton(page)!.trigger('click')

      await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toBe('Der Preis braucht eine Quelle und einen Betrag von 0,01 € bis 999,99 €. Bei Free-to-play und Abo gibt es keinen Betrag.'))
      expect(page.text()).toContain('Stand: 3. November 2026')
    })
  })

  // The Store link (#1025): an optional field in the Price group, with or without a Price; the shared rule refuses all but https.
  describe('Store link (#1025)', () => {
    const HADES = 'https://store.steampowered.com/app/1145360/Hades/'
    const linked: GameView = { ...saved, price: { cents: 2499, source: 'steam', checkedAt: '2026-11-03T10:00:00.000Z' }, storeUrl: HADES }

    beforeEach(() => {
      patchPrice = null
      patchRefusedWith = null
      patchedWith.mockClear()
    })

    function storeField(page: Page) {
      return field(page, 'Link zum Shop')
    }

    it('sits in the group „Preis“', async () => {
      const page = await mountSuspended(GameForm)
      const group = page.findAll('fieldset').find(set => set.find('legend').exists() && set.find('legend').text() === 'Preis')!
      expect(group.find(`[id="${storeField(page).attributes('id')}"]`).exists()).toBe(true)
      expect(storeField(page).attributes('type')).toBe('url')
    })

    it('posts a Store link without a Price', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Hades')
      await storeField(page).setValue(`  ${HADES} `)

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ price: null, storeUrl: HADES })))
    })

    it('posts a Store link with Free-to-play', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Fortnite')
      await field(page, 'Woher?').setValue('free_to_play')
      await storeField(page).setValue('https://www.fortnite.com/')

      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ price: { cents: null, source: 'free_to_play' }, storeUrl: 'https://www.fortnite.com/' })))
    })

    it.each([
      ['http://store.steampowered.com/app/1145360/Hades/', 'Nur Links mit https:// gehen.'],
      ['Hades bei Steam', 'Nur Links mit https:// gehen.'],
      [`https://shop.example/${'a'.repeat(480)}`, 'Höchstens 500 Zeichen'],
    ])('refuses %j at the field with its message and posts nothing', async (text, message) => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Hades')

      await storeField(page).setValue(text)

      expect(page.text()).toContain(message)
      expect(storeField(page).attributes('aria-invalid')).toBe('true')
      expect(cta(page).attributes('aria-disabled')).toBe('true')
      await page.get('form').trigger('submit')
      expect(posted).not.toHaveBeenCalled()
    })

    it('prefills the stored Store link and keeps it when the Price is removed', async () => {
      const page = await mountSuspended(GameForm, { props: { game: linked } })
      expect((storeField(page).element as HTMLInputElement).value).toBe(HADES)

      await page.findAll('button').find(button => button.text() === 'Preis entfernen')!.trigger('click')

      expect((storeField(page).element as HTMLInputElement).value).toBe(HADES)
      await page.get('form').trigger('submit')
      await vi.waitFor(() => expect(patchedWith).toHaveBeenCalledWith(expect.objectContaining({ price: null, storeUrl: HADES })))
    })

    it('clears the Store link with an emptied field', async () => {
      const page = await mountSuspended(GameForm, { props: { game: linked } })

      await storeField(page).setValue('')

      await page.get('form').trigger('submit')
      await vi.waitFor(() => expect(patchedWith).toHaveBeenCalledWith(expect.objectContaining({ storeUrl: '' })))
    })
  })

  it('shows what the server refused with', async () => {
    failWith = 'invalid_clip'
    const page = await mountSuspended(GameForm)
    await field(page, 'Titel').setValue('Mario Kart')

    await page.get('form').trigger('submit')

    await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toBe('Der Clip passt nicht: Die Länge liegt zwischen 10 und 120 Sekunden.'))
    expect(page.emitted('saved')).toBeUndefined()
  })

  it('names the Store link\'s limit, STORE_URL_MAX, when the server refuses the link (#1025)', async () => {
    failWith = 'invalid_store_url'
    const page = await mountSuspended(GameForm)
    await field(page, 'Titel').setValue('Hades')

    await page.get('form').trigger('submit')

    await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toBe(`Der Link zum Shop braucht https:// und höchstens ${STORE_URL_MAX} Zeichen.`))
  })

  describe('Speichern und noch eins (#456)', () => {
    beforeEach(() => {
      holdPost = null
    })

    function saveAndNextButton(page: Page) {
      return page.findAll('button').find(button => button.text().trim() === 'Speichern und noch eins')
    }

    it('shows „Speichern und noch eins“ after the create button, as a button that does not submit', async () => {
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true } })

      const buttons = page.findAll('button')
      const next = buttons.findIndex(button => button.text().trim() === 'Speichern und noch eins')
      const primary = buttons.findIndex(button => button.attributes('type') === 'submit')
      expect(buttons[next]!.attributes('type')).toBe('button')
      expect(next).toBe(primary + 1)
    })

    it('is absent on edit, even when the form is asked for it', async () => {
      const page = await mountSuspended(GameForm, { props: { game: saved, saveAndNext: true } })

      expect(saveAndNextButton(page)).toBeUndefined()
    })

    it('is absent where the form is not asked for it, as in the stepper\'s sheet', async () => {
      const page = await mountSuspended(GameForm)

      expect(saveAndNextButton(page)).toBeUndefined()
    })

    it('saves with it and emits savedAndNext with the game, never saved', async () => {
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true } })
      await field(page, 'Titel').setValue('Mario Kart')

      await saveAndNextButton(page)!.trigger('click')

      await vi.waitFor(() => expect(page.emitted('savedAndNext')).toEqual([[saved]]))
      expect(page.emitted('saved')).toBeUndefined()
      expect(posted).toHaveBeenCalledTimes(1)
      expect(posted).toHaveBeenCalledWith(expect.objectContaining({ name: 'Mario Kart' }))
    })

    it('emits saved with the game for „Spiel anlegen“, never savedAndNext', async () => {
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true } })
      await field(page, 'Titel').setValue('Mario Kart')

      expect(cta(page).text()).toContain('Spiel anlegen')
      // „Spiel anlegen“ is the form's submit button; the form is submitted as the other form tests do.
      await page.get('form').trigger('submit')

      await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
      expect(page.emitted('savedAndNext')).toBeUndefined()
    })

    it('keeps every field and shows the server\'s reason when the save fails', async () => {
      failWith = 'invalid_clip'
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true } })
      await field(page, 'Titel').setValue('Mario Kart')
      await field(page, 'YouTube-Link').setValue(LINK)

      await saveAndNextButton(page)!.trigger('click')

      await vi.waitFor(() => expect(page.get('[role="alert"]').text()).toBe('Der Clip passt nicht: Die Länge liegt zwischen 10 und 120 Sekunden.'))
      expect((field(page, 'Titel').element as HTMLInputElement).value).toBe('Mario Kart')
      expect((field(page, 'YouTube-Link').element as HTMLInputElement).value).toBe(LINK)
      expect(page.emitted('savedAndNext')).toBeUndefined()
    })

    it('blocks with the name message and sends nothing while the name is empty, both buttons aria-disabled', async () => {
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true } })

      await saveAndNextButton(page)!.trigger('click')

      expect(posted).not.toHaveBeenCalled()
      expect(page.text()).toContain('Gib dem Spiel einen Namen.')
      expect(saveAndNextButton(page)!.attributes('aria-disabled')).toBe('true')
      expect(cta(page).attributes('aria-disabled')).toBe('true')
    })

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

    it('takes the focus on the name when it mounts with focusName', async () => {
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true, focusName: true }, attachTo: document.body })

      expect(document.activeElement).toBe(field(page, 'Titel').element)
      page.unmount()
    })

    it('does not take the focus on the name without focusName', async () => {
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true }, attachTo: document.body })

      expect(document.activeElement).not.toBe(field(page, 'Titel').element)
      page.unmount()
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

    it('saves from the name with Ctrl + Enter', async () => {
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true } })
      await field(page, 'Titel').setValue('Mario Kart')

      enter(field(page, 'Titel').element)

      await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
      expect(posted).toHaveBeenCalledWith(expect.objectContaining({ name: 'Mario Kart' }))
      expect(page.emitted('savedAndNext')).toBeUndefined()
    })

    it('saves from the name with Meta + Enter', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')

      enter(field(page, 'Titel').element, { metaKey: true })

      await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
    })

    describe('from inside the notes editor (#454)', () => {
      async function content(page: Page) {
        await vi.waitFor(() => expect(page.find('[role="textbox"]').exists()).toBe(true))
        return page.get('[role="textbox"]').element
      }

      it('saves with Ctrl + Enter, types no line break, and the document stays as it was', async () => {
        const page = await mountSuspended(GameForm)
        await field(page, 'Titel').setValue('Mario Kart')
        const box = await content(page)
        const editor = editorOf(page.findComponent(RichNotesEditor))
        const before = editor.getJSON()

        expect(enter(box).defaultPrevented).toBe(true)

        await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
        expect(posted).toHaveBeenCalledTimes(1)
        expect(editor.getJSON()).toEqual(before)
      })

      it('saves with Meta + Enter too', async () => {
        const page = await mountSuspended(GameForm)
        await field(page, 'Titel').setValue('Mario Kart')

        expect(enter(await content(page), { metaKey: true }).defaultPrevented).toBe(true)

        await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
        expect(posted).toHaveBeenCalledTimes(1)
      })

      it('leaves a bare Enter to the editor, which starts a paragraph and saves nothing', async () => {
        const page = await mountSuspended(GameForm)
        await field(page, 'Titel').setValue('Mario Kart')
        const box = await content(page)
        const editor = editorOf(page.findComponent(RichNotesEditor))
        editor.commands.insertContent('eins')

        enter(box, {})
        await flushPromises()

        expect(editor.state.doc.childCount).toBe(2)
        expect(posted).not.toHaveBeenCalled()
      })

      it.each([
        ['Shift + Ctrl + Enter', { ctrlKey: true, shiftKey: true }],
        ['Alt + Ctrl + Enter', { ctrlKey: true, altKey: true }],
        ['a composing Enter', { ctrlKey: true, isComposing: true }],
      ])('leaves %s alone', async (_name, init) => {
        const page = await mountSuspended(GameForm)
        await field(page, 'Titel').setValue('Mario Kart')

        enter(await content(page), init)
        await flushPromises()

        expect(posted).not.toHaveBeenCalled()
      })
    })

    it('saves from the number field „von“ with Meta + Enter too', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await field(page, 'von').setValue('2')

      enter(field(page, 'von').element, { metaKey: true })

      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ playersMin: 2 })))
    })

    it('saves from the number field „von“', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await field(page, 'von').setValue('2')

      enter(field(page, 'von').element)

      await vi.waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ playersMin: 2 })))
    })

    it('saves from the Tag field with a typed Tag, once', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      await field(page, 'Tags').setValue('Party')

      const event = enter(field(page, 'Tags').element)

      expect(event.defaultPrevented).toBe(true)
      await vi.waitFor(() => expect(posted).toHaveBeenCalledTimes(1))
      expect(posted).toHaveBeenCalledWith(expect.objectContaining({ tags: ['Party'] }))
    })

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

    it('takes no second save after „Speichern und noch eins“ either, by click or by Strg + Enter', async () => {
      const page = await mountSuspended(GameForm, { props: { saveAndNext: true } })
      await field(page, 'Titel').setValue('Mario Kart')
      const next = () => page.findAll('button').find(button => button.text().trim() === 'Speichern und noch eins')!

      await next().trigger('click')
      await vi.waitFor(() => expect(page.emitted('savedAndNext')).toEqual([[saved]]))
      await next().trigger('click')
      enter(field(page, 'Titel').element)
      await flushPromises()

      expect(posted).toHaveBeenCalledTimes(1)
      expect(next().attributes('aria-disabled')).toBe('true')
      expect(cta(page).attributes('aria-disabled')).toBe('true')
      expect(page.emitted('saved')).toBeUndefined()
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

    it('a held key saves nothing, and is swallowed like the first press', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')

      expect(enter(field(page, 'Titel').element, { ctrlKey: true, repeat: true }).defaultPrevented).toBe(true)
      await flushPromises()
      expect(posted).not.toHaveBeenCalled()

      enter(field(page, 'Titel').element)
      await vi.waitFor(() => expect(page.emitted('saved')).toEqual([[saved]]))
      expect(posted).toHaveBeenCalledTimes(1)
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

    it('leaves Shift + Ctrl + Enter, Alt + Ctrl + Enter and an IME composition alone', async () => {
      const page = await mountSuspended(GameForm)
      await field(page, 'Titel').setValue('Mario Kart')
      const name = field(page, 'Titel').element

      const events = [
        enter(name, { ctrlKey: true, shiftKey: true }),
        enter(name, { ctrlKey: true, altKey: true }),
        enter(name, { ctrlKey: true, isComposing: true }),
      ]

      expect(events.map(event => event.defaultPrevented)).toEqual([false, false, false])
      await flushPromises()
      expect(posted).not.toHaveBeenCalled()
    })

    describe('the hint (#465)', () => {
      const PC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36'
      const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'

      function userAgent(ua: string) {
        Object.defineProperty(window.navigator, 'userAgent', { configurable: true, get: () => ua })
      }

      /** A fine pointer (a mouse) or none (a phone): what the page's media query answers. */
      function finePointer(isFine: boolean) {
        vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
          matches: isFine && query === FINE_POINTER_QUERY,
          media: query,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList)
      }

      function hintButton(page: Page) {
        return page.findAll('button').find(button => button.attributes('aria-label') === 'Hinweis anzeigen')
      }

      afterEach(() => {
        vi.restoreAllMocks()
        delete (window.navigator as unknown as Record<string, unknown>).userAgent
      })

      it('shows the hint with a fine pointer, and it says „Strg + Enter speichert“ on a PC', async () => {
        userAgent(PC_UA)
        finePointer(true)
        const page = await mountSuspended(GameForm)
        await flushPromises()

        await hintButton(page)!.trigger('click')

        expect(document.querySelector('[role="note"]')?.textContent).toContain('Strg + Enter speichert')
        expect(posted).not.toHaveBeenCalled()
        page.unmount()
      })

      it('says „⌘ + Enter speichert“ on a Mac', async () => {
        userAgent(MAC_UA)
        finePointer(true)
        const page = await mountSuspended(GameForm)
        await flushPromises()

        await hintButton(page)!.trigger('click')

        expect(document.querySelector('[role="note"]')?.textContent).toContain('⌘ + Enter speichert')
        page.unmount()
      })

      it('shows no hint without a fine pointer', async () => {
        userAgent(PC_UA)
        finePointer(false)
        const page = await mountSuspended(GameForm)
        await flushPromises()

        expect(hintButton(page)).toBeUndefined()
        page.unmount()
      })
    })
  })
})

// Form messages (#797): red, and only once a field was touched or a submit was tried; fields that belong together share one line.
describe('the game form: messages (#797)', () => {
  const PLAYERS = 'Die Spielerzahl passt nicht: von 1 bis 99, und „von“ nicht größer als „bis“.'
  const START_BAD = 'Das ist keine Zeit. Schreib zum Beispiel 1:12 oder 72.'
  const NAME = 'Gib dem Spiel einen Namen.'

  beforeEach(() => {
    signInAs({ ...kitty, canHost: true })
    posted.mockClear()
    failWith = null
    tagsInUse = suggestedTags
  })

  /** The elements whose own text is exactly the message: how many lines the page draws for it. */
  const linesOf = (page: Page, message: string) => page.findAll('span').filter(el => el.text() === message && el.element.children.length <= 1)

  it('opens a new form with nothing red and no reason beside the button', async () => {
    const page = await mountSuspended(GameForm)

    expect(page.findAll('[aria-invalid="true"]')).toHaveLength(0)
    expect(page.find('#game-blocker').exists()).toBe(false)
    expect(cta(page).attributes('aria-describedby')).toBeUndefined()
    expect(page.text()).not.toContain(NAME)
  })

  it('shows the empty name red after it was left, and after a try', async () => {
    const page = await mountSuspended(GameForm)

    await field(page, 'Titel').trigger('blur')

    expect(page.text()).toContain(NAME)
    expect(field(page, 'Titel').attributes('aria-invalid')).toBe('true')
    expect(field(page, 'Titel').classes()).toContain('border-error-fg')
  })

  it('shows the empty name and the reason beside the button, both red, after a try', async () => {
    const page = await mountSuspended(GameForm)

    await page.get('form').trigger('submit')

    expect(linesOf(page, NAME).length).toBeGreaterThanOrEqual(2)
    expect(page.get('#game-blocker').classes()).toContain('text-error-fg')
    expect(cta(page).attributes('aria-describedby')).toBe('game-blocker')
    expect(field(page, 'Titel').attributes('aria-invalid')).toBe('true')
  })

  it('shows one line for Spielerzahl 8 to 4, under both fields and in neither of them', async () => {
    const page = await mountSuspended(GameForm)

    await field(page, 'von').setValue('8')
    await field(page, 'bis').setValue('4')

    const lines = linesOf(page, PLAYERS)
    expect(lines).toHaveLength(1)
    const grid = field(page, 'von').element.closest('.grid')!
    expect(grid.contains(field(page, 'bis').element)).toBe(true)
    expect(grid.contains(lines[0]!.element)).toBe(false)
    expect(grid.parentElement!.contains(lines[0]!.element)).toBe(true)
    expect(lines[0]!.classes()).toContain('text-error-fg')
    expect(field(page, 'bis').attributes('aria-describedby')).toBe(lines[0]!.attributes('id'))
  })

  it('shows a wrong clip once, in one line under Start, Ende and Länge, and gives the hints way to it', async () => {
    const page = await mountSuspended(GameForm)
    expect(page.text()).toContain('Zwei Felder reichen')
    expect(page.text()).toContain('max. 120 s')

    await field(page, 'Start').setValue('bald')

    const lines = linesOf(page, START_BAD)
    expect(lines).toHaveLength(1)
    const grid = field(page, 'Start').element.closest('.grid')!
    expect(grid.contains(field(page, 'Länge').element)).toBe(true)
    expect(grid.contains(lines[0]!.element)).toBe(false)
    expect(grid.parentElement!.contains(lines[0]!.element)).toBe(true)
    expect(page.text()).not.toContain('Zwei Felder reichen')
    expect(page.text()).not.toContain('max. 120 s')

    await field(page, 'Start').setValue('0:00')

    expect(linesOf(page, START_BAD)).toHaveLength(0)
    expect(page.text()).toContain('Zwei Felder reichen')
    expect(page.text()).toContain('max. 120 s')
  })

  it('shows no line for an old game with a clip problem until a try, and keeps both hints meanwhile', async () => {
    const page = await mountSuspended(GameForm, { props: { game: { ...saved, clipLength: 5 } } })

    expect(page.findAll('[aria-invalid="true"]')).toHaveLength(0)
    expect(page.text()).toContain('Zwei Felder reichen')
    expect(page.text()).toContain('max. 120 s')

    await page.get('form').trigger('submit')

    expect(linesOf(page, 'Nur zwischen 10 und 120 Sekunden möglich.').length).toBeGreaterThanOrEqual(1)
    expect(page.text()).not.toContain('Zwei Felder reichen')
    expect(page.text()).not.toContain('max. 120 s')
  })
})
