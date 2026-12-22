import type { NotesDoc } from '~~/shared/notes-doc'

// A formatted notes document for the places that show Game notes (#728): a paragraph, a heading, a bullet list of two, a paragraph with bold and a link.
// Each place's test reads the same elements back, so the wiring of every place is pinned with one fixture.

export const FORMATTED_HREF = 'https://example.com/regeln'

export const FORMATTED_NOTES: NotesDoc = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Vorab' }] },
    { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Regeln' }] },
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Erstens' }] }] },
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Zweitens' }] }] },
      ],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Wichtig', marks: [{ type: 'bold' }] },
        { type: 'text', text: ' und ' },
        { type: 'text', text: 'nachlesen', marks: [{ type: 'link', attrs: { href: FORMATTED_HREF } }] },
      ],
    },
  ],
}
