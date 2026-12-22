// Loads notesPlainText from shared/notes-doc.ts for the Tag review's script (#730), so the export turns a note document into text with the app's own function and no copy of it.
import '../../../scripts/ts-imports.mjs'

/** @returns {Promise<(doc: any) => string>} */
export async function loadNotesPlainText() {
  const module = await import(new URL('../../../shared/notes-doc.ts', import.meta.url).href)
  return module.notesPlainText
}
