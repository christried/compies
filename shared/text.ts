// How long a text is for the name rules (#76): in characters as the User sees them (grapheme clusters), so 👍🏽,
// 🇩🇪 and 👨‍👩‍👧 each count as one. Shared by the server's rules and the form fields, so both agree at the limit.
// One such character can carry any number of combining marks, so a limit in characters alone bounds nothing: every text with one also has a size limit (#1171).

/** The most UTF-16 units a text may have per character it is allowed. The longest emoji a person can pick has 15, so no text typed in earnest meets it. */
const UNITS_PER_CHARACTER = 20

const graphemes = new Intl.Segmenter('de', { granularity: 'grapheme' })

/** `text` as the characters a User sees, one string each (#546: the one segmenter, the Share image breaks names with it too). */
export function graphemesOf(text: string): string[] {
  return [...graphemes.segment(text)].map(part => part.segment)
}

/** The number of characters a User sees in `text`. */
export function characterCount(text: string): number {
  return graphemesOf(text).length
}

/**
 * Whether `text` keeps a limit of `max` characters: the size limit first, so a text over it is never counted, then the characters. The one rule of the
 * parsers and the fields (#1171): Display name, Event name, Countdown title, Team word, Chat Message, Note, Game name, Tag and Score.
 */
export function fitsCharacters(text: string, max: number): boolean {
  return text.length <= max * UNITS_PER_CHARACTER && characterCount(text) <= max
}

/** `text` cut to what `fitsCharacters` takes: whole characters from the start, at most `max` of them and never over the size limit. */
export function cutToCharacters(text: string, max: number): string {
  const units = max * UNITS_PER_CHARACTER
  let cut = ''
  let count = 0
  // A bit more than the size limit is enough to see where the last character that fits ends, so a huge paste is not walked through.
  for (const { segment } of graphemes.segment(text.slice(0, units + 2))) {
    if (count === max || cut.length + segment.length > units) break
    cut += segment
    count++
  }
  return cut
}

/** What is wrong with a name: empty after trimming, or longer than `max` characters (`fitsCharacters`). Null when fine. */
export function nameProblem(raw: string, max: number): 'empty' | 'too_long' | null {
  const name = raw.trim()
  if (name === '') return 'empty'
  return fitsCharacters(name, max) ? null : 'too_long'
}
