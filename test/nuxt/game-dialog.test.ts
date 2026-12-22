import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import type { Ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GameDialog from '~/components/library/GameDialog.vue'
import RichNotesEditor from '~/components/notes/RichNotesEditor.vue'
import { EVENT_NOTES_MAX, type EventNotesChange } from '~~/shared/event'
import { GAME_NOTES_MAX, TAG_MAX, TAGS_PER_GAME_MAX, type HostGameFacts, type PoolGameFace } from '~~/shared/game'
import { notesFromLines, type NotesDoc } from '~~/shared/notes-doc'
import { kitty, signInAs } from './auth'
import type { EventNotesContext } from '~/composables/notes/useEventNotes'
import { eventNotesContext } from './helpers/event-notes-context'
import { editorOf, ensureGeometry } from './helpers/notes-editor'

// The game dialog (#443, #444): the Host edits the notes in it (#464, #835);
// a Member's audience gets picture, name, players, Suitabilities and Price, never Tags, Notes or the link, whatever the caller hands it. The sheet is teleported, so the tests read the document.

const PRICE = { cents: 1999, source: 'steam' as const, checkedAt: '2026-11-03T10:00:00.000Z' }
const FULL: PoolGameFace = {
  id: '00000000-0000-4000-8000-0000000000a1',
  name: 'Mario Kart',
  imageUrl: '/api/images/kart.webp',
  youtubeId: 'dQw4w9WgXcQ',
  playersMin: 2,
  playersMax: 6,
  suitabilities: ['teams', 'one_v_one'],
  price: PRICE,
  storeUrl: null,
}
const longTag = (n: number) => `${String.fromCharCode(65 + n)}`.repeat(TAG_MAX)
const EIGHT_TAGS = Array.from({ length: TAGS_PER_GAME_MAX }, (_, n) => ({ key: longTag(n).toLowerCase(), label: longTag(n) }))
const NOTES = 'Erste Zeile\nZweite Zeile\n\nDritte Zeile nach Leerzeile'
// The first line is bold, so the Member tests prove that formatted notes stay out of a Member's read (#728). No list in it: pills() counts the dialog's lists.
const FACTS: HostGameFacts = {
  tags: EIGHT_TAGS,
  notes: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Erste Zeile', marks: [{ type: 'bold' }] }] },
      ...notesFromLines(NOTES.split('\n').slice(1))!.content,
    ],
  },
}

let wrapper: VueWrapper | undefined

type Save = (gameId: string, change: EventNotesChange) => Promise<boolean>
// The Event notes of the game, its Event's name, whether it is finished and the page's save are the Event page's context's (#821), not props: `event` is the one the page holds,
// so a test refetches or finishes the Event by changing it.
let event: Ref<EventNotesContext | null>
async function open({ eventNotes = null, eventName, eventFinished = false, saveEventNotes = null, game = FULL, ...props }: { game?: PoolGameFace, open?: boolean, edit?: 'event' | 'game' | null, audience?: 'host' | 'member', facts?: HostGameFacts | null, eventNotes?: NotesDoc | null, eventName?: string, eventFinished?: boolean, saveEventNotes?: Save | null } = {}) {
  const { context, global } = eventNotesContext({ notes: eventNotes ? { [game.id]: eventNotes } : null, finished: eventFinished, save: saveEventNotes, ...(eventName === undefined ? {} : { eventName }) })
  event = context
  wrapper = await mountSuspended(GameDialog, { props: { open: true, game, audience: 'host', facts: FACTS, ...props }, global })
  await flushPromises()
  return wrapper
}

const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement
const text = () => dialog().textContent ?? ''
const pills = () => [...dialog().querySelectorAll('ul:not([aria-label="Tags"]) > li')].map(item => item.textContent?.trim())
const link = () => dialog().querySelector('a[href^="/bibliothek/"]')

beforeEach(() => {
  document.body.innerHTML = ''
  signInAs({ ...kitty, canHost: true })
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
})

describe('the game dialog for a Member (#443, #444)', () => {
  it('shows picture, name, players, Suitabilities and the Price, and never Tags, Notes or the link, even when handed the facts', async () => {
    await open({ audience: 'member', facts: FACTS, eventNotes: notesFromLines(['Heute nur Bo1']) })

    expect(dialog().querySelector('h2')?.textContent).toBe('Mario Kart')
    expect(text()).not.toContain('Notizen für dieses Event')
    expect(text()).not.toContain('Heute nur Bo1')
    expect(dialog().querySelector('img')?.getAttribute('src')).toBe('/api/images/kart.webp')
    expect(pills()).toHaveLength(3)
    expect(pills()[2]).toContain('19,99 €')
    expect(dialog().querySelector('ul[aria-label="Tags"]')).toBeNull()
    for (const tag of EIGHT_TAGS) expect(text()).not.toContain(tag.label)
    expect(text()).not.toContain('Notizen')
    expect(text()).not.toContain('Erste Zeile')
    expect(dialog().querySelector('strong')).toBeNull()
    expect(link()).toBeNull()
    expect(dialog().querySelector('footer')).toBeNull()
  })
})

describe('the Host writes the notes in the dialog (#464, #835)', () => {
  const EVENT_DOC = notesFromLines(['Heute nur Bo1'])!
  const OTHER_DOC = notesFromLines(['Ganz anders'])!
  const GAME_DOC = notesFromLines(['Immer Mirror aus'])!
  const letters = (n: number): NotesDoc => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(n) }] }] })
  const EDIT = 'Notizen für dieses Event bearbeiten'
  const EDIT_GAME = 'Notizen bearbeiten'
  const ADD = 'Notizen für dieses Event hinzufügen'
  const ADD_BOTH = 'Notizen hinzufügen'
  // The facts of a game with Game notes, and of one without.
  const WITH_GAME: HostGameFacts = { tags: [], notes: GAME_DOC }

  // What the dialog asked its page to save, and what the page answers: by default the server took it.
  let saved: { gameId: string, change: EventNotesChange }[]
  let answer: () => Promise<boolean>
  const saveEventNotes: Save = (gameId, change) => {
    saved.push({ gameId, change })
    return answer()
  }

  beforeEach(() => {
    ensureGeometry()
    saved = []
    answer = () => Promise.resolve(true)
  })

  const buttonLabelled = (label: string) => dialog().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  const buttonTexted = (label: string) => [...dialog().querySelectorAll('button')].find(button => button.textContent?.trim() === label) ?? null
  const pencil = () => buttonLabelled(EDIT)
  const gamePencil = () => buttonLabelled(EDIT_GAME)
  const addButton = () => buttonTexted(ADD)
  const addBothButton = () => buttonTexted(ADD_BOTH)
  const footerButton = (label: string) => [...dialog().querySelectorAll<HTMLButtonElement>('footer button')].find(button => button.textContent?.trim() === label)
  const textboxes = () => [...dialog().querySelectorAll<HTMLElement>('[role="textbox"]')]
  const textbox = () => textboxes()[0] ?? null
  const editors = () => wrapper!.findAllComponents(RichNotesEditor)
  /** The Event editor is the first of the two, the Game editor the second. */
  const editorWrapper = (field: 'event' | 'game' = 'event') => editors()[field === 'event' ? 0 : 1]!
  const editor = (field: 'event' | 'game' = 'event') => editorOf(editorWrapper(field))
  const entries = () => ({
    pencil: pencil() !== null,
    gamePencil: gamePencil() !== null,
    add: addButton() !== null,
    addBoth: addBothButton() !== null,
  })

  /** Waits for both lazy editors. */
  async function editorsLoaded() {
    await vi.waitFor(() => expect(textboxes()).toHaveLength(2))
    await flushPromises()
  }
  /** Presses the entry, by default the Event pencil or one of the add buttons, and waits for the lazy editors. */
  async function startEditing(entry: HTMLButtonElement | null = pencil() ?? addButton() ?? addBothButton()) {
    expect(entry, 'the entry to edit').not.toBeNull()
    entry!.click()
    await editorsLoaded()
  }
  async function press(label: string) {
    const button = footerButton(label)
    expect(button, label).toBeDefined()
    button!.click()
    await flushPromises()
  }
  /** Replaces one field's content as a typing User would leave it: the editor emits it to the dialog. */
  function fill(field: 'event' | 'game', doc: NotesDoc) {
    editor(field).commands.setContent(doc as never, { emitUpdate: true })
  }
  /** The page's answer to a save: the Event is refetched before the dialog hears whether it was taken, as `send` does; both notes arrive with it. */
  function takes({ notes, gameNotes }: { notes?: NotesDoc | null, gameNotes?: NotesDoc | null }) {
    answer = async () => {
      if (notes !== undefined) event.value!.notes = notes ? { [FULL.id]: notes } : null
      if (gameNotes !== undefined) await wrapper!.setProps({ facts: { tags: [], notes: gameNotes } })
      await flushPromises()
      return true
    }
  }

  describe('saving', () => {
    it('sends the typed Event notes alone with the game\'s id, then shows the saved text and puts the focus on the pencil', async () => {
      await open({ eventNotes: EVENT_DOC, facts: WITH_GAME, saveEventNotes })
      await startEditing()
      const typed = notesFromLines(['Heute nur Bo1 und Mirror aus'])!
      fill('event', typed)
      takes({ notes: typed })

      await press('Speichern')

      await vi.waitFor(() => expect(textbox()).toBeNull())
      expect(saved).toEqual([{ gameId: FULL.id, change: { notes: typed } }])
      expect(text()).toContain('Heute nur Bo1 und Mirror aus')
      expect(footerButton('Speichern')).toBeUndefined()
      expect(link()).not.toBeNull()
      expect(document.activeElement).toBe(pencil())
    })

    it('sends the typed Game notes alone, and the new text shows in the Game block without a reload', async () => {
      await open({ eventNotes: EVENT_DOC, facts: WITH_GAME, saveEventNotes })
      await startEditing(gamePencil())
      const typed = notesFromLines(['Immer Mirror an'])!
      fill('game', typed)
      takes({ gameNotes: typed })

      await press('Speichern')

      await vi.waitFor(() => expect(textbox()).toBeNull())
      expect(saved).toEqual([{ gameId: FULL.id, change: { gameNotes: typed } }])
      expect(text()).toContain('Immer Mirror an')
      expect(text()).not.toContain('Immer Mirror aus')
      expect(document.activeElement).toBe(gamePencil())
    })

    it('sends both in one request when both were typed, and nothing but what changed otherwise', async () => {
      await open({ eventNotes: EVENT_DOC, facts: WITH_GAME, saveEventNotes })
      await startEditing()
      fill('event', OTHER_DOC)
      fill('game', letters(5))
      takes({ notes: OTHER_DOC, gameNotes: letters(5) })

      await press('Speichern')

      await vi.waitFor(() => expect(textbox()).toBeNull())
      expect(saved).toEqual([{ gameId: FULL.id, change: { notes: OTHER_DOC, gameNotes: letters(5) } }])
    })

    it('keeps the editors and both drafts when the server refused, and moves no focus', async () => {
      await open({ eventNotes: EVENT_DOC, facts: WITH_GAME, saveEventNotes })
      await startEditing()
      fill('event', OTHER_DOC)
      fill('game', letters(5))
      answer = () => Promise.resolve(false)
      const focused = document.activeElement

      await press('Speichern')

      expect(saved).toHaveLength(1)
      expect(textboxes()).toHaveLength(2)
      expect(editor('event').getJSON()).toEqual(OTHER_DOC)
      expect(editor('game').getJSON()).toEqual(letters(5))
      expect(textbox()!.getAttribute('aria-disabled')).toBeNull()
      expect(document.activeElement).toBe(focused)
      expect(footerButton('Speichern')).toBeDefined()
    })

    it('locks both editors with „Wird gespeichert …“ while the save runs, and a second press saves nothing more', async () => {
      await open({ eventNotes: EVENT_DOC, facts: WITH_GAME, saveEventNotes })
      await startEditing()
      fill('game', letters(3))
      let release!: (taken: boolean) => void
      answer = () => new Promise(resolve => (release = resolve))

      await press('Speichern')
      expect(textboxes().map(box => box.getAttribute('aria-disabled'))).toEqual(['true', 'true'])
      expect(text()).toContain('Wird gespeichert …')
      await press('Speichern')

      release(true)
      await flushPromises()
      expect(saved.map(save => save.change)).toEqual([{ gameNotes: letters(3) }])
    })
  })

  describe('the limit', () => {
    it('stays blocked while either field is over, and unblocks only when both are fine', async () => {
      await open({ eventNotes: EVENT_DOC, facts: WITH_GAME, saveEventNotes })
      await startEditing()

      fill('event', letters(EVENT_NOTES_MAX + 1))
      fill('game', letters(GAME_NOTES_MAX + 1))
      await vi.waitFor(() => expect(footerButton('Speichern')!.getAttribute('aria-disabled')).toBe('true'))
      fill('event', letters(10))
      await flushPromises()
      expect(footerButton('Speichern')!.getAttribute('aria-disabled')).toBe('true')

      fill('game', letters(10))
      await vi.waitFor(() => expect(footerButton('Speichern')!.getAttribute('aria-disabled')).not.toBe('true'))
    })
  })

  describe('while the Event changes under the edit', () => {
    it('ends the edit when the Host\'s function goes (no save any more): no editor, no entry', async () => {
      await open({ eventNotes: EVENT_DOC, facts: WITH_GAME, saveEventNotes })
      await startEditing()

      event.value!.save = null
      await flushPromises()

      expect(textbox()).toBeNull()
      expect(entries()).toEqual({ pencil: false, gamePencil: false, add: false, addBoth: false })
    })

    it('keeps the edit when the Event finishes, with the Game draft: the Event editor gives way to the frozen block and only the Game notes are sent (#857)', async () => {
      await open({ eventNotes: EVENT_DOC, facts: WITH_GAME, saveEventNotes })
      await startEditing()
      fill('event', letters(3))
      fill('game', letters(4))

      event.value!.finished = true
      await flushPromises()

      expect(textboxes()).toHaveLength(1)
      expect(editors()).toHaveLength(1)
      expect(editorOf(editors()[0]!).getJSON()).toEqual(letters(4))
      expect(text()).toContain('Event beendet')
      expect(text()).toContain('Heute nur Bo1')

      await press('Speichern')
      expect(saved.map(save => save.change)).toEqual([{ gameNotes: letters(4) }])
    })

    it('keeps the typed text when a refetch brings other notes', async () => {
      await open({ eventNotes: EVENT_DOC, facts: WITH_GAME, saveEventNotes })
      await startEditing()
      fill('event', letters(3))
      fill('game', letters(4))

      event.value!.notes = { [FULL.id]: OTHER_DOC }
      await wrapper!.setProps({ facts: { tags: [], notes: notesFromLines(['Von woanders'])! } })
      await flushPromises()

      expect(editor('event').getJSON()).toEqual(letters(3))
      expect(editor('game').getJSON()).toEqual(letters(4))
      expect(text()).not.toContain('Ganz anders')
      expect(text()).not.toContain('Von woanders')
    })
  })

  // A finished Event (#857, spec #856 stories 14 to 16): the Game notes are the game's own and stay editable, the Event notes stay a frozen block, and the request carries no Event notes.
  describe('in a finished Event', () => {
    /** Waits for the one lazy editor, the Game notes'. */
    async function gameEditorLoaded() {
      await vi.waitFor(() => expect(textboxes()).toHaveLength(1))
      await flushPromises()
    }
    const gameEditor = () => editorOf(editors()[0]!)
    const fillGame = (doc: NotesDoc) => gameEditor().commands.setContent(doc as never, { emitUpdate: true })
    async function startEditingGame(entry: HTMLButtonElement | null) {
      expect(entry, 'the entry to edit').not.toBeNull()
      entry!.click()
      await gameEditorLoaded()
    }

    it('sends the changed Game notes without any Event notes, though the game has some, and clears with null', async () => {
      await open({ eventNotes: EVENT_DOC, facts: WITH_GAME, saveEventNotes, eventFinished: true })
      await startEditingGame(gamePencil())
      fillGame(OTHER_DOC)

      await press('Speichern')
      expect(saved.map(save => save.change)).toEqual([{ gameNotes: OTHER_DOC }])
      expect(saved[0]!.change).not.toHaveProperty('notes')

      await startEditingGame(gamePencil())
      gameEditor().commands.clearContent(true)
      await press('Speichern')
      expect(saved.map(save => save.change)).toEqual([{ gameNotes: OTHER_DOC }, { gameNotes: null }])
    })
  })
})
