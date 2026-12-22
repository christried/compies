import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseNote } from '../../server/domain/poll'
import { parseEventName } from '../../server/domain/event'
import { DISPLAY_NAME_MAX, parseDisplayName } from '../../shared/auth'
import { COUNTDOWN_TITLE_MAX, countdownTitle } from '../../shared/countdown'
import { EVENT_NAME_MAX } from '../../shared/event'
import { GAME_NAME_MAX, TAG_MAX, gameNameProblem, parseGameName, parseTags, tagProblem } from '../../shared/game'
import { MESSAGE_MAX, parseMessageText } from '../../shared/message-text'
import { NOTE_MAX } from '../../shared/poll'
import { SCORE_MAX, scoreValid } from '../../shared/results'
import { TEAM_WORD_MAX, parseTeamWord } from '../../shared/team-word'
import { characterCount, cutToCharacters, fitsCharacters, graphemesOf } from '../../shared/text'

describe('characterCount', () => {
  it('counts what the User sees: one per emoji, flag, family and skin tone', () => {
    expect(characterCount('')).toBe(0)
    expect(characterCount('abc')).toBe(3)
    expect(characterCount('🎲')).toBe(1)
    expect(characterCount('👍🏽')).toBe(1)
    expect(characterCount('🇩🇪')).toBe(1)
    expect(characterCount('👨‍👩‍👧')).toBe(1)
    expect(characterCount('👍🏽'.repeat(32))).toBe(32)
    expect(characterCount('Ä')).toBe(1)
  })
})

describe('graphemesOf (#546)', () => {
  it('splits text into the characters a User sees', () => {
    expect(graphemesOf('a👍🏽Ä')).toEqual(['a', '👍🏽', 'Ä'])
    expect(graphemesOf('')).toEqual([])
  })

  it('has as many parts as characterCount counts', () => {
    for (const text of ['', 'abc', '🇩🇪', '👨‍👩‍👧', 'Ä']) expect(graphemesOf(text)).toHaveLength(characterCount(text))
  })
})

describe('cutToCharacters', () => {
  it('cuts by characters, never through an emoji', () => {
    expect(cutToCharacters('👍🏽'.repeat(40), 32)).toBe('👍🏽'.repeat(32))
    expect(cutToCharacters('abc', 5)).toBe('abc')
    expect(cutToCharacters('👨‍👩‍👧x', 1)).toBe('👨‍👩‍👧')
  })

  // A character can carry any number of combining marks, so the cut holds the size limit too (#1171): what is left always passes `fitsCharacters`.
  it('cuts by size too, at a whole character', () => {
    const stacked = `a${'\u0301'.repeat(30)}`
    expect(cutToCharacters(`xy${stacked}z`, 5)).toBe(`xy${stacked}z`)
    expect(cutToCharacters(stacked.repeat(5), 5)).toBe(stacked.repeat(3))
    expect(cutToCharacters(stacked, 1)).toBe('')
    for (const text of [stacked.repeat(40), 'a'.repeat(5000), '👨‍👩‍👧‍👦'.repeat(500), `ab${'\u0301'.repeat(5000)}`, '🏴󠁧󠁢󠁥󠁮󠁧󠁿'.repeat(60)]) {
      for (const max of [1, 7, 12, 40]) expect(fitsCharacters(cutToCharacters(text, max), max)).toBe(true)
    }
  })
})

// The longest emoji a person can pick: a couple with a skin tone each (15 UTF-16 units) and a family of four (11), beside a flag of tags (14).
const LONG_CHARACTERS = ['👩🏽‍❤️‍💋‍👨🏾', '👨‍👩‍👧‍👦', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '🇩🇪', '👍🏽']

describe('fitsCharacters (#1171)', () => {
  it('takes a text up to its characters, whatever emoji they are, and refuses one more', () => {
    for (const character of ['a', ...LONG_CHARACTERS]) {
      expect(fitsCharacters(character.repeat(12), 12)).toBe(true)
      expect(fitsCharacters(character.repeat(13), 12)).toBe(false)
    }
  })

  it('takes at most 20 UTF-16 units per allowed character', () => {
    expect(fitsCharacters(`a${'\u0301'.repeat(39)}`, 2)).toBe(true)
    expect(fitsCharacters(`a${'\u0301'.repeat(40)}`, 2)).toBe(false)
  })
})

describe('the texts with a limit (#1171)', () => {
  // Each with its limit and whether its parser takes a text; the fields ask the same functions.
  const texts: [name: string, max: number, takes: (text: string) => boolean][] = [
    ['Display name', DISPLAY_NAME_MAX, text => parseDisplayName(text) !== null],
    ['Event name', EVENT_NAME_MAX, text => parseEventName(text) !== null],
    ['Countdown title', COUNTDOWN_TITLE_MAX, text => countdownTitle(text).ok],
    ['Team word', TEAM_WORD_MAX, text => parseTeamWord(text).ok],
    ['Chat Message', MESSAGE_MAX, text => parseMessageText(text).ok],
    ['Note', NOTE_MAX, text => parseNote(text).ok],
    ['Game name', GAME_NAME_MAX, text => parseGameName(text) !== null],
    ['Tag', TAG_MAX, text => parseTags([text]) !== undefined],
    ['Score', SCORE_MAX, scoreValid],
  ]
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each(texts)('%s: takes a full-length text of families, flags and skin tones', (_name, max, takes) => {
    for (const character of LONG_CHARACTERS) {
      expect(takes(character.repeat(max))).toBe(true)
      expect(takes(character.repeat(max + 1))).toBe(false)
    }
  })

  // Nor composing them: `normalize` takes time that grows with the square of a run of marks.
  it.each(texts)('%s: refuses few characters of too many units, without counting or composing them', (_name, max, takes) => {
    const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment')
    const normalize = vi.spyOn(String.prototype, 'normalize')

    expect(takes(`e${'\u0323'.repeat(max * 20 + 1)}`)).toBe(false)

    expect(segment).not.toHaveBeenCalled()
    expect(normalize).not.toHaveBeenCalled()
  })

  it('answers such a text as one with too many characters', () => {
    const huge = `e${'\u0323'.repeat(20_000)}`
    expect(parseNote(huge)).toEqual({ ok: false, error: 'note_too_long' })
    expect(parseMessageText(huge)).toEqual({ ok: false, error: 'invalid_message' })
    expect(parseTeamWord(huge)).toEqual({ ok: false, error: 'invalid_team_word' })
    expect(gameNameProblem(huge)).toBe('too_long')
    expect(tagProblem(huge)).toBe('too_long')
  })
})
