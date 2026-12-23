import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NotesDoc } from '~~/shared/notes-doc'
import { editorOf, mountEditor, toolbarButton, type, type MountedEditor } from './helpers/notes-editor'

// The link control of the notes editor (#454, 18-notizen § NoteLinkControl). It sits in the game form: Enter must not submit it and Esc must not close the sheet.

const text = (value: string, marks?: unknown[]) => ({ type: 'text', text: value, ...(marks ? { marks } : {}) })
const doc = (...content: unknown[]) => ({ type: 'doc', content }) as NotesDoc
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content })

const addressInput = (page: MountedEditor) => page.get('input[type="url"]')

async function openOn(content: unknown, select: [number, number] | number) {
  const page = await mountEditor({ modelValue: content as NotesDoc })
  const range = typeof select === 'number' ? { from: select, to: select } : { from: select[0], to: select[1] }
  editorOf(page).commands.setTextSelection(range)
  await toolbarButton(page, 'Link').trigger('click')
  await vi.waitFor(() => expect(page.find('input[type="url"]').exists()).toBe(true))
  return page
}

async function enter(page: MountedEditor, address: string) {
  await addressInput(page).setValue(address)
  await addressInput(page).trigger('keydown', { key: 'Enter' })
}

const firstMarks = (page: MountedEditor) => editorOf(page).getJSON().content?.[0]?.content?.map(node => node.marks)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the link control', () => {
  it('refuses javascript: with the message, marks the field and keeps the control open', async () => {
    const page = await openOn(doc(paragraph(text('Regeln'))), [1, 7])

    await enter(page, 'javascript:alert(1)')

    const alert = page.get('[role="alert"]')
    expect(alert.text()).toBe('Nur Adressen mit http oder https.')
    expect(addressInput(page).attributes('aria-invalid')).toBe('true')
    expect(addressInput(page).attributes('aria-describedby')).toBe(alert.attributes('id'))
    expect(firstMarks(page)).toEqual([undefined])

    await addressInput(page).setValue('a.de')
    expect(page.find('[role="alert"]').exists()).toBe(false)
  })

  it('refuses an empty address with the message too', async () => {
    const page = await openOn(doc(paragraph(text('Regeln'))), [1, 7])

    await enter(page, '  ')

    expect(page.get('[role="alert"]').text()).toBe('Nur Adressen mit http oder https.')
  })

  it('refuses a link on paste even when the control is not used', async () => {
    const page = await mountEditor()
    type(page, '<p><a href="javascript:alert(1)">x</a></p>')

    expect(page.values.at(-1)).toEqual(doc(paragraph(text('x'))))
  })
})
