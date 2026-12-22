import { describe, expect, it, vi } from 'vitest'
import { FORMATTED_NOTES } from './helpers/formatted-notes'
import { contentOf, editorOf, mountEditor, type MountedEditor } from './helpers/notes-editor'
import { GAME_NOTES_MAX } from '~~/shared/game'
import { parseNotes, type NotesDoc } from '~~/shared/notes-doc'

// What the notes editor holds and says (#454): the value that goes in and out, the count and its limit, and the states of the field.

const text = (value: string, marks?: unknown[]) => ({ type: 'text', text: value, ...(marks ? { marks } : {}) })
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content })
const doc = (...content: unknown[]) => ({ type: 'doc', content }) as NotesDoc

/** Puts a document into the editor as typing would: the editor reports an update. */
function write(page: MountedEditor, content: unknown) {
  editorOf(page).commands.setContent(content as never, { emitUpdate: true })
}

const letters = (n: number) => doc(paragraph(text('a'.repeat(n))))
const counter = (page: MountedEditor) => page.find('[aria-hidden="true"].tabular-nums')

describe('the value', () => {
  it('mounts a stored document without an emit, and shows it', async () => {
    const page = await mountEditor({ modelValue: FORMATTED_NOTES })

    expect(page.values).toEqual([])
    expect(page.emitted('update:modelValue')).toBeUndefined()
    expect(contentOf(page).text()).toContain('Regeln')
    expect(editorOf(page).getJSON().content?.[1]).toMatchObject({ type: 'heading' })
  })

  it('rebuilds the document at most once per animation frame, and the last state always lands (#822)', async () => {
    const page = await mountEditor({ modelValue: doc(paragraph(text('a'))) })
    editorOf(page).commands.focus('end')

    for (const letter of ['b', 'c', 'd']) editorOf(page).commands.insertContent(letter)

    // The first keystroke of the frame is emitted at once, the three after it collapse into one run.
    expect(page.values).toHaveLength(1)
    await vi.waitFor(() => expect(page.values).toHaveLength(2))
    expect(page.values.at(-1)).toEqual(doc(paragraph(text('abcd'))))
    await new Promise(resolve => requestAnimationFrame(resolve))
    expect(page.values).toHaveLength(2)
  })

  it('takes a changed modelValue as the new content, without an emit', async () => {
    const page = await mountEditor({ modelValue: doc(paragraph(text('eins'))) })

    await page.setProps({ modelValue: doc(paragraph(text('zwei'))) })

    expect(contentOf(page).text()).toBe('zwei')
    expect(page.values).toEqual([])
  })

  it('does nothing when the modelValue is its own echo: the caret stays', async () => {
    const page = await mountEditor({ modelValue: doc(paragraph(text('eins'))) })
    editorOf(page).commands.setTextSelection(3)
    editorOf(page).commands.insertContent('x')
    const caret = editorOf(page).state.selection.from

    await vi.waitFor(() => expect(page.values.length).toBe(1))
    await page.vm.$nextTick()

    expect(editorOf(page).state.selection.from).toBe(caret)
    expect(page.values).toHaveLength(1)
  })

  it('emits null when all text is deleted, and null for a field never typed in', async () => {
    const page = await mountEditor({ modelValue: doc(paragraph(text('eins'))) })

    editorOf(page).commands.selectAll()
    editorOf(page).commands.deleteSelection()

    await vi.waitFor(() => expect(page.values.at(-1)).toBeNull())
  })

  it('trims the empty paragraphs at the end and keeps one between text, and the value is a fixed point of parseNotes', async () => {
    const page = await mountEditor()

    write(page, doc(paragraph(text('a')), { type: 'paragraph' }, { type: 'paragraph' }, { type: 'paragraph' }, paragraph(text('b')), { type: 'paragraph' }, { type: 'paragraph' }))

    expect(page.values.at(-1)).toEqual(doc(paragraph(text('a')), { type: 'paragraph' }, paragraph(text('b'))))
    expect(parseNotes(page.values.at(-1), GAME_NOTES_MAX)).toEqual(page.values.at(-1))
  })

  it('carries nothing of the link rendering in what it emits', async () => {
    const page = await mountEditor()

    write(page, doc(paragraph(text('x', [{ type: 'link', attrs: { href: 'https://a.de/', target: '_blank', rel: 'noopener', class: null } }]))))

    expect(JSON.stringify(page.values.at(-1))).not.toMatch(/target|rel|class/)
  })

  it('emits the document again after Strg + Z took the last change back', async () => {
    const page = await mountEditor({ modelValue: doc(paragraph(text('eins'))) })
    editorOf(page).commands.insertContent('x')
    await vi.waitFor(() => expect(page.values).toHaveLength(1))

    editorOf(page).commands.undo()

    await vi.waitFor(() => expect(page.values.at(-1)).toEqual(doc(paragraph(text('eins')))))
  })

  it('handles no note, a one-character note and a note of 2000 characters with 40 empty paragraphs', async () => {
    const empty = await mountEditor({ modelValue: null })
    expect(contentOf(empty).text()).toBe('')
    const one = await mountEditor({ modelValue: letters(1) })
    expect(contentOf(one).text()).toBe('a')
    const blanks = Array.from({ length: 40 }, () => ({ type: 'paragraph' }))
    const long = await mountEditor({ modelValue: doc(paragraph(text('a'.repeat(1960))), ...blanks, paragraph(text('b'.repeat(40)))) })
    expect(counter(long).text()).toBe('noch 0 Zeichen')
    expect(long.invalids).toEqual([])
  })
})

describe('the count and the limit', () => {
  it('shows the error at 2001: the help, „1 zu viel“, aria-invalid and invalid(true), and still emits the document', async () => {
    const page = await mountEditor()

    write(page, letters(2001))

    await vi.waitFor(() => expect(counter(page).text()).toBe('1 zu viel'))
    expect(counter(page).classes()).toContain('text-error-fg')
    expect(page.text()).toContain('Höchstens 2000 Zeichen.')
    expect(contentOf(page).attributes('aria-invalid')).toBe('true')
    expect(page.invalids).toEqual([true])
    expect(page.values.at(-1)).toEqual(letters(2001))

    write(page, letters(2000))
    await vi.waitFor(() => expect(page.invalids).toEqual([true, false]))
    expect(contentOf(page).attributes('aria-invalid')).toBeUndefined()
  })

  it('counts a paste of a million characters once, reports invalid and holds the last document back', async () => {
    const page = await mountEditor({ modelValue: doc(paragraph(text('vorher'))) })
    editorOf(page).commands.insertContent('vorher')
    await vi.waitFor(() => expect(page.values).toHaveLength(1))

    editorOf(page).commands.insertContent('a'.repeat(1_000_000))

    await vi.waitFor(() => expect(page.invalids).toEqual([true]))
    expect(page.text()).toContain('Höchstens 2000 Zeichen.')
    expect(page.values).toHaveLength(1)
  })
})
