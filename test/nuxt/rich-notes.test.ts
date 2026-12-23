import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import RichNotes from '~/components/notes/RichNotes.vue'
import type { NotesDoc } from '~~/shared/notes-doc'

// The renderer of the notes document (#728, ADR 0019): the document's nodes become the app's own elements, never HTML. What the page shows is
// pinned here; the places that use it (library page, dialog, pickers, Round) pin their own wiring in their tests.

const text = (value: string, marks?: unknown[]) => ({ type: 'text', text: value, ...(marks ? { marks } : {}) })
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content })
const doc = (...content: unknown[]) => ({ type: 'doc', content }) as unknown as NotesDoc

async function render(notes: NotesDoc, props: { headingLevel?: 'h3' | 'h4', size?: 'sm' | 'md' | 'lg' } = {}) {
  return mountSuspended(RichNotes, { props: { doc: notes, ...props } })
}

describe('RichNotes (#728)', () => {
  it('shows markup in a text node as characters, never as an element', async () => {
    const page = await render(doc(paragraph(text('<script>alert(1)</script>')), paragraph(text('<b>x</b>'))))

    expect(page.find('script').exists()).toBe(false)
    expect(page.find('b').exists()).toBe(false)
    expect(page.findAll('p').map(p => p.text())).toEqual(['<script>alert(1)</script>', '<b>x</b>'])
  })

  it('shows only the text of a link with a javascript: address, or with none', async () => {
    const page = await render(doc(paragraph(
      text('böse', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]),
      text(' leer', [{ type: 'link' }]),
    )))

    expect(page.find('a').exists()).toBe(false)
    expect(page.get('p').text()).toBe('böse leer')
  })

  it('shows the text of an unknown mark plain', async () => {
    const page = await render(doc(paragraph(text('x', [{ type: 'code' }]))))

    expect(page.get('p').text()).toBe('x')
    expect(page.find('code').exists()).toBe(false)
  })

  it('shows an unknown block as a p with the text of its descendants', async () => {
    const page = await render(doc({ type: 'blockquote', content: [paragraph(text('Zitat'))] }))

    expect(page.find('blockquote').exists()).toBe(false)
    expect(page.findAll('p').map(p => p.text())).toEqual(['Zitat'])
  })
})
