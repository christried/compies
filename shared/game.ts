import { notesLength, parseNotes, type NotesDoc } from './notes-doc'
import { asRecord, isRecord } from './record'
import type { EventSettings } from './settings'
import { fitsCharacters, nameProblem } from './text'
import { utcToBerlin } from './time'
import { parseYouTubeId } from './youtube'

// The Game library (#141, spec #138): the rules and shapes the server and the screens share. The input rules
// live here too, so the form refuses exactly what the server refuses (#171).

/** Game name: 1 to this many characters after trimming (characterCount, like Event names). */
export const GAME_NAME_MAX = 60
export const CLIP_LENGTH_DEFAULT = 30
export const CLIP_LENGTH_MIN = 10
export const CLIP_LENGTH_MAX = 120
/** Latest clip start: 11:59:59. */
export const CLIP_START_MAX = 43_199
/** Latest clip end: the latest start plus the longest clip, 12:01:59 (#508). */
export const CLIP_END_MAX = CLIP_START_MAX + CLIP_LENGTH_MAX
/** The most players a recommended count can name (#142). */
export const PLAYERS_MAX = 99
/** Game notes (#223, GLOSSARY: Game notes): at most this many visible characters of the document (notesLength, #727; 1000 until 0.15). */
export const GAME_NOTES_MAX = 2000
/** A Tag (#335, GLOSSARY: Tag): at most this many characters after trimming (characterCount, so an emoji counts as one). */
export const TAG_MAX = 20
export const TAGS_PER_GAME_MAX = 8

/** The sources a game's Price is bought from (#337, GLOSSARY: Price), in the order the form lists them. Their German names are `price.source.*` in de.json (app/utils/library/price.ts). */
export const PRICE_SOURCES = ['steam', 'epic', 'gog', 'publisher', 'steam_key', 'free_to_play', 'subscription'] as const
export type PriceSource = (typeof PRICE_SOURCES)[number]
/** The most a Price can be, in cents: 999,99 € (#337). The least is 1 cent. */
export const PRICE_CENTS_MAX = 99_999

/** Suitability (GLOSSARY; UI „Passt zu“): the kinds of play a game works for, any number of them (#171). */
export const SUITABILITIES = ['teams', 'ffa', 'one_v_one'] as const
export type Suitability = (typeof SUITABILITIES)[number]

/**
 * What the „Spiele“ step presets the game browser to for an Event (#690): one against one for two teams of one, else Teams; the players are the
 * team count times the Team size. Free-for-all (#1055) is free-for-all at its number of Players, and with two Players one against one as well
 * (GLOSSARY: Suitability), so its preset is the two together.
 */
export interface EventPreset { suitability: SuitabilityFilter, players: number }
export function eventPreset({ format, teamCount, teamSize }: Pick<EventSettings, 'format' | 'teamCount' | 'teamSize'>): EventPreset {
  const players = teamCount * teamSize
  if (format === 'ffa') return { suitability: teamCount === 2 ? ['ffa', 'one_v_one'] : 'ffa', players }
  return teamCount === 2 && teamSize === 1 ? { suitability: 'one_v_one', players } : { suitability: 'teams', players }
}

/** A clip length in seconds: a whole number from CLIP_LENGTH_MIN to CLIP_LENGTH_MAX (#171). */
export function isClipLength(seconds: unknown): seconds is number {
  return typeof seconds === 'number' && Number.isInteger(seconds) && seconds >= CLIP_LENGTH_MIN && seconds <= CLIP_LENGTH_MAX
}

/** A recommended player count: a whole number from 1 to PLAYERS_MAX (#171: one rule for the form and the server). */
export function isPlayerCount(players: unknown): players is number {
  return typeof players === 'number' && Number.isInteger(players) && players >= 1 && players <= PLAYERS_MAX
}

/** Digits as the User types them, trimmed, then the number when `isValid` takes it. Null for anything else. */
function parseDigits(text: string, isValid: (value: number) => boolean): number | null {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return isValid(value) ? value : null
}

/** A recommended player count as the User types it: digits, then a count from 1 to PLAYERS_MAX. Null for anything else. */
export function parsePlayerCount(text: string): number | null {
  return parseDigits(text, isPlayerCount)
}

/** A clip length as the User types it (`30`): digits, then a length from CLIP_LENGTH_MIN to CLIP_LENGTH_MAX. Null for anything else. */
export function parseClipLength(text: string): number | null {
  return parseDigits(text, isClipLength)
}

/** A game image is one WebP of the card's 16:10 cover, 512 px wide, up to about 200 kB (#143). */
export const GAME_IMAGE_MAX_BYTES = 200_000
export const GAME_IMAGE_WIDTH = 512
export const GAME_IMAGE_HEIGHT = 320

/** Library viewers: the Host permission alone (#455, ADR 0018). The Platform admin holds it through the admin list, so they have a library of their own and no right over another User's. Shared so the server uses the same rule as the navigation. */
export function canSeeLibrary(viewer: { canHost: boolean } | null): boolean {
  return Boolean(viewer?.canHost)
}

/** What GameCard shows of a game: the part of a library game that an Event's pools carry too (#146). */
export interface PoolGame {
  id: string
  name: string
  /** URL of the uploaded image (#143); null until then. */
  imageUrl: string | null
  youtubeId: string | null
  clipStart: number
  clipLength: number
  playersMin: number | null
  playersMax: number | null
  /** The Suitabilities, in SUITABILITIES order; empty when none is set (#171). */
  suitabilities: Suitability[]
  /** Game notes (#223) as a document (#727, ADR 0019); null = none. In a pool only the Host reads them (#224); the Host's `hostGames` carries them for every game a tile shows (#443). */
  notes: NotesDoc | null
  /** The game's Price (#337, #338); null when it has none. It travels with the name: wherever a Member may know the game's name they get it too. */
  price: GamePrice | null
  /** The game's Store link (#1025), as the URL parser wrote it; null when it has none. It travels with the Price, so a Member gets it wherever they get the Price. */
  storeUrl: string | null
  /** Whether the owner archived the game (#467): the library list leaves it out unless the filter „Archiviert“ is on. Only the Host's pool read and the library carry it: a Member's face and a Round's game never do (spec #717 § B, CODING_STANDARDS § Secrecy). */
  archived: boolean
}

/**
 * What a Member who may see a pool gets of its games: picture, name, players, Suitabilities, Price and Store link, nothing else (#224, #338, #444, #1025).
 * The Host's pool game is the whole PoolGame. `youtubeId` is the card's thumbnail for a game without an image of its own.
 */
export type PoolGameFace = Pick<PoolGame, 'id' | 'name' | 'imageUrl' | 'youtubeId' | 'price' | 'storeUrl' | 'playersMin' | 'playersMax' | 'suitabilities'>

/**
 * A set game as its Round shows it to every Member (#228): the face plus the clip, the whole PoolGame but the notes, which only the Host reads
 * (decided 2026-11-01, #217 comment). The clip is there because the Round card and the clip show it.
 */
export type RoundGame = Omit<PoolGame, 'notes' | 'archived'>

/** Whether a pool game came whole, as the Host gets it (the notes are there, even when null), or as the face only. */
export function isFullPoolGame(game: PoolGame | PoolGameFace): game is PoolGame {
  return 'notes' in game
}

/** A Tag (#335): `key` is what makes two spellings one Tag, `label` the spelling shown. */
export interface GameTag {
  key: string
  label: string
}

/** What the Host's game dialog shows of a game beyond what its tile's game carries (#443). Only the Host's read has it. */
export interface HostGameFacts { tags: GameTag[], notes: NotesDoc | null }

/** A game as the library shows it (GET /api/games, GET /api/games/:id, POST answers). Times are UTC ISO strings. */
export interface GameView extends PoolGame {
  /**
   * The game's Tags in the order the editor sent them (#335). Only the library and the Host's `hostGames` (#443) carry them: PoolGame,
   * PoolGameFace and RoundGame do not, so no Member's Event read, feed entry or message can name one.
   */
  tags: GameTag[]
  /** The game's last change, any update of the row (#805). */
  updatedAt: string
}

/** Every game the viewer may see, by name (GET /api/games, #173). The browser filters them (`filterGames`) and knows the length. */
export interface GameList {
  games: GameView[]
  /** Every Tag some game carries, once per key with the label of its earliest row, by key (#335): the form's suggestions and the filter. */
  tagsInUse: GameTag[]
  /**
   * Game id to the number of the viewer's own Events that hold the game in their Game pool and are live: not finished, not deleted (#733, „in 2 Events“
   * on the library card). Only games with a count above 0 have a key; a missing key means 0.
   */
  eventCounts: Record<string, number>
  /**
   * Game id to the instant of the game's latest Result (UTC ISO string, `rounds.result_at`; #900, „zuletzt am“ on the game card). A Correction does not move it. Only played games have a
   * key. Only the Host's library read carries it: no read of an Event does, so a Member never gets the date.
   */
  lastPlayed: Record<string, string>
}

/** What the game browser filters by (#142, #171, #173). Empty, null and false mean no filter. */
export interface GameFilters {
  /** Name search, as typed. */
  q: string
  /** Player count the recommended range must cover. */
  players: number | null
  /** A Suitability the game must have, or several of which it must have one (only the „Spiele“ step's preset sets several, #1055). */
  suitability: SuitabilityFilter | null
  /** A Tag the game must carry, by key (#336): one at a time. */
  tag: string | null
  /** The list the filters cover (#467): false is the normal list, Archived games left out; true is only the Archived games („Archiviert“). */
  archived: boolean
}

/** The „Passt zu“ filter: one Suitability, or a list of which a game must have one. */
export type SuitabilityFilter = Suitability | readonly Suitability[]

/** The Suitabilities a filter accepts, as a list. */
export function suitabilitiesOf(filter: SuitabilityFilter): readonly Suitability[] {
  return typeof filter === 'string' ? [filter] : filter
}

export const NO_FILTERS: GameFilters = { q: '', players: null, suitability: null, tag: null, archived: false }

/**
 * The games the filters keep, combined with AND: a name search (trimmed, without regard to case, `%` and `_` are plain
 * characters, and the search also reads the labels of the game's Tags (#336)), a player count the recommended range covers
 * (a game without any count never matches one), a Suitability (or one of several, #1055), a Tag the game must carry, and the list: the
 * normal one leaves Archived games out, the filter „Archiviert“ keeps only them (#467). One function for the library and both pool pickers (#173).
 * The library holds only the viewer's own games (#724), so no filter asks who made one.
 */
export function filterGames(games: GameView[], filters: GameFilters): GameView[] {
  const text = filters.q.trim().toLocaleLowerCase('de')
  const { players, suitability, tag } = filters
  return games.filter((game) => {
    if (game.archived !== filters.archived) return false
    if (text && !game.name.toLocaleLowerCase('de').includes(text) && !game.tags.some(item => item.label.toLocaleLowerCase('de').includes(text))) return false
    if (players !== null) {
      const { playersMin: min, playersMax: max } = game
      if ((min === null && max === null) || (min !== null && min > players) || (max !== null && max < players)) return false
    }
    if (suitability !== null && !suitabilitiesOf(suitability).some(wanted => game.suitabilities.includes(wanted))) return false
    return tag === null || game.tags.some(item => item.key === tag)
  })
}

/** The order of the game browser's list (#901): „Name“ is the list as it comes (by name), `last_played` is „Lange nicht gespielt“. Not a filter: it hides nothing. */
export type GameSort = 'name' | 'last_played'

/** A sort as the address or a select holds it: `last_played`, else `name` (nothing, an unknown value, a repeated parameter). */
export function parseGameSort(value: unknown): GameSort {
  return value === 'last_played' ? 'last_played' : 'name'
}

/**
 * `games` in the order of `sort` (#901), as a new array. „Name“ is the list as it comes: the server answers it by name
 * (`ORDER BY lower(name), id`), and a tie of `last_played` keeps that order, so the function expects a list by name. `last_played` puts
 * the games never played first, then by the Berlin day (ADR 0003) of their latest Result, oldest first; the hour does not count.
 * `lastPlayed` is `useGameLibrary`'s: a key only for a played game. The day is read once per game, not per comparison (~1500 games).
 */
export function sortGames(games: GameView[], sort: GameSort, lastPlayed: Record<string, string>): GameView[] {
  if (sort === 'name') return [...games]
  const keyed = games.map((game) => {
    const at = lastPlayed[game.id]
    return { game, day: at ? utcToBerlin(new Date(at)).slice(0, 10) : '' }
  })
  keyed.sort((a, b) => {
    if (a.day === b.day) return 0
    return a.day < b.day ? -1 : 1
  })
  return keyed.map(item => item.game)
}

/** What is wrong with a game name: empty after trimming, or longer than GAME_NAME_MAX characters (an emoji counts as one). Null when fine. */
export function gameNameProblem(raw: string): 'empty' | 'too_long' | null {
  return nameProblem(raw, GAME_NAME_MAX)
}

/**
 * What two game names share when they only differ in case, spaces, punctuation or accents (#689): after Unicode NFD,
 * accents removed, lower-cased (`'de'`, as `filterGames`), and everything that is no letter and no number removed.
 * Empty for a name without any letter or number.
 */
export function gameNameKey(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]/gu, '')
}

/**
 * The game of the list the typed name collides with (#689): the same `gameNameKey`, another game than `exceptId`.
 * With several, the first that is not archived, else the first Archived one; „first“ is list order (the server
 * sorts by name). A name without a key (nothing typed, only punctuation or an emoji) matches nothing.
 */
export function sameNameGame(name: string, games: readonly GameView[], exceptId?: string): GameView | null {
  const key = gameNameKey(name)
  if (key === '') return null
  const same = games.filter(game => game.id !== exceptId && gameNameKey(game.name) === key)
  return same.find(game => !game.archived) ?? same[0] ?? null
}

/** The game name: trimmed, 1 to GAME_NAME_MAX characters. Null when invalid. */
export function parseGameName(raw: unknown): string | null {
  if (typeof raw !== 'string' || gameNameProblem(raw) !== null) return null
  return raw.trim()
}

/** What is wrong with the game notes the form holds: longer than GAME_NOTES_MAX visible characters. Null when fine (#727). */
export function gameNotesProblem(doc: NotesDoc | null): 'too_long' | null {
  return doc !== null && notesLength(doc) > GAME_NOTES_MAX ? 'too_long' : null
}

/** The text of a Tag on one line: trimmed, inner whitespace collapsed to one space. */
const tagLine = (raw: string) => raw.trim().replace(/\s+/g, ' ')

/** A Tag as typed: NFC, trimmed, inner whitespace collapsed to one space (the label), lower-cased for the key. Null when nothing is left. No length check (see tagProblem). */
export function normaliseTag(raw: string): GameTag | null {
  const label = tagLine(raw).normalize('NFC')
  return label === '' ? null : { key: label.toLocaleLowerCase('de'), label }
}

/** The Tags by label in German collation (#615): the order of the library's Tag filter and of the form's „Alle Tags“. A sorted copy. */
export function sortTagsByLabel<T extends GameTag>(tags: readonly T[]): T[] {
  return [...tags].sort((a, b) => a.label.localeCompare(b.label, 'de'))
}

/** What is wrong with a Tag: nothing left after normalising, or longer than TAG_MAX characters. Null when fine (#335). */
export function tagProblem(raw: string): 'empty' | 'too_long' | null {
  const line = tagLine(raw)
  if (line === '') return 'empty'
  // The limit comes before NFC, which takes time that grows with the square of a run of marks (#1171), and again after it, for the label that is stored.
  return fitsCharacters(line, TAG_MAX) && fitsCharacters(line.normalize('NFC'), TAG_MAX) ? null : 'too_long'
}

/** The Tags of a game (#335): a list of up to TAGS_PER_GAME_MAX strings that are no problem and no key twice, in the order sent. Undefined for anything else. */
export function parseTags(raw: unknown): GameTag[] | undefined {
  if (!Array.isArray(raw) || raw.length > TAGS_PER_GAME_MAX) return undefined
  const tags: GameTag[] = []
  for (const item of raw) {
    if (typeof item !== 'string' || tagProblem(item) !== null) return undefined
    tags.push(normaliseTag(item)!)
  }
  return new Set(tags.map(tag => tag.key)).size === tags.length ? tags : undefined
}

/** The Tag „Free-to-play“ (#423): the key the rule reads and the label it is stored under. */
export const FREE_TO_PLAY_TAG: GameTag = { key: 'free-to-play', label: 'Free-to-play' }

/**
 * The Tags a game is stored with after a save (#423). Pure. `price` is the Price after the save (null for none).
 * Free-to-play is present when there is no Price or its source is free_to_play; otherwise it is removed, also when typed.
 * A missing one is appended after the others, unless eight other Tags already fill the game (the save still succeeds).
 */
export function tagsWithFreeToPlay(tags: GameTag[], price: GamePriceInput | null): GameTag[] {
  const free = price === null || price.source === 'free_to_play'
  const others = tags.filter(tag => tag.key !== FREE_TO_PLAY_TAG.key)
  if (!free) return others
  if (tags.some(tag => tag.key === FREE_TO_PLAY_TAG.key)) return tags
  if (others.length >= TAGS_PER_GAME_MAX) return tags
  return [...tags, FREE_TO_PLAY_TAG]
}

/** A Price as the form and the server read it (#337): `cents` is null exactly for Free-to-play and Abo. */
export interface GamePriceInput {
  cents: number | null
  source: PriceSource
}

/** A Price as the library shows it (#337): its amount, source and the UTC instant (ISO string) the day was last checked. */
export interface GamePrice extends GamePriceInput {
  checkedAt: string
}

/** A source that takes an amount: every one but Free-to-play and Abo (#337). */
export function priceTakesAmount(source: PriceSource): boolean {
  return source !== 'free_to_play' && source !== 'subscription'
}

/**
 * A Price as the User types it (`19,99`, `19.99`, `20`): euros with at most two decimals, from 0,01 to 999,99, as cents. Null for anything else. */
export function parsePriceAmount(text: string): number | null {
  const match = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(text.trim())
  if (!match) return null
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '0').padEnd(2, '0'))
  return cents >= 1 && cents <= PRICE_CENTS_MAX ? cents : null
}

/** Cents as the form writes them: two decimals after a comma, no currency sign (1999 → „19,99“). Compared as integers, never formatted from a float. */
export function formatPriceAmount(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`
}

function isPriceSource(value: unknown): value is PriceSource {
  return (PRICE_SOURCES as readonly unknown[]).includes(value)
}

function isPriceCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= PRICE_CENTS_MAX
}

/**
 * A Price of a request body (#337): null for no Price, the Price when it is whole, undefined when it is not. An amount needs a
 * source, and a source with an amount must take one. The caller reads an absent `price` as the game's own, as it does for `tags`.
 */
export function parsePrice(raw: unknown): GamePriceInput | null | undefined {
  if (raw === null) return null
  if (!isRecord(raw)) return undefined
  const { source, cents } = raw
  const hasCents = cents !== undefined && cents !== null
  if (source === undefined || source === null) return hasCents ? undefined : null
  if (!isPriceSource(source)) return undefined
  if (!priceTakesAmount(source)) return hasCents ? undefined : { cents: null, source }
  return isPriceCents(cents) ? { cents, source } : undefined
}

/** The longest Store link (#1025), counted as the URL parser writes it. */
export const STORE_URL_MAX = 500

/** The Store link as the URL parser writes it, or why it is refused: only `https`, at most STORE_URL_MAX characters (#1025). */
function readStoreUrl(raw: string): { href: string } | 'not_https' | 'too_long' {
  let url: URL
  try {
    url = new URL(raw.trim())
  }
  catch {
    return 'not_https'
  }
  if (url.protocol !== 'https:') return 'not_https'
  return url.href.length > STORE_URL_MAX ? 'too_long' : { href: url.href }
}

/** What the form says of a typed Store link (#1025): null when it is fine or empty (none). */
export function storeUrlProblem(raw: string): 'not_https' | 'too_long' | null {
  if (raw.trim() === '') return null
  const read = readStoreUrl(raw)
  return typeof read === 'string' ? read : null
}

/** A Store link of a request body (#1025): null for none (null or empty), the address as the URL parser writes it, undefined when refused. */
export function parseStoreUrl(raw: unknown): string | null | undefined {
  if (raw === null) return null
  if (typeof raw !== 'string') return undefined
  if (raw.trim() === '') return null
  const read = readStoreUrl(raw)
  return typeof read === 'string' ? undefined : read.href
}

/** The video id of the pasted link. Absent, null or empty means no clip (null id); undefined when the link is no YouTube link. */
export function parseYoutubeField(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null || raw === '') return null
  if (typeof raw !== 'string') return undefined
  return parseYouTubeId(raw) ?? undefined
}

/** A whole number from `min` to `max`; `fallback` when the field is absent. Undefined when it is anything else. */
function parseWholeNumber(raw: unknown, min: number, max: number, fallback: number): number | undefined {
  if (raw === undefined) return fallback
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= min && raw <= max ? raw : undefined
}

/** A recommended player count: absent or null is open, else a whole number 1 to 99. Undefined when it is anything else. */
function parsePlayerBound(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === null) return null
  return isPlayerCount(raw) ? raw : undefined
}

/** The recommended player count, both bounds optional and min ≤ max when both are set. Null bounds when absent. */
function parsePlayers(body: Record<string, unknown>): { min: number | null, max: number | null } | undefined {
  const min = parsePlayerBound(body.playersMin)
  const max = parsePlayerBound(body.playersMax)
  if (min === undefined || max === undefined) return undefined
  if (min !== null && max !== null && min > max) return undefined
  return { min, max }
}

/** The Suitabilities of a game: absent is none; else distinct values from SUITABILITIES, stored in SUITABILITIES order. Undefined when invalid. */
export function parseSuitabilities(raw: unknown): Suitability[] | undefined {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) return undefined
  if (!raw.every(suitability => (SUITABILITIES as readonly unknown[]).includes(suitability))) return undefined
  if (new Set(raw).size !== raw.length) return undefined
  return SUITABILITIES.filter(suitability => raw.includes(suitability))
}

/** What the create and edit forms send, validated: the video id is parsed from the link, the clip has its defaults. */
export interface GameInput {
  name: string
  youtubeId: string | null
  clipStart: number
  clipLength: number
  /** Recommended player count, both optional (#142). */
  playersMin: number | null
  playersMax: number | null
  /** Suitabilities in SUITABILITIES order, without duplicates (#171). */
  suitabilities: Suitability[]
  /** Game notes as a rebuilt document (parseNotes, #727); null when none (#223). */
  notes: NotesDoc | null
  /** The Tags sent (#335). Undefined when the body had none: a new game gets none, an edit keeps its own (a 0.9 tab never wipes them). */
  tags: GameTag[] | undefined
  /** The Price sent (#337): null clears it, undefined (no `price` in the body) keeps the game's own, as `tags` does. */
  price: GamePriceInput | null | undefined
  /** „Preis stimmt noch“ (#337): true restamps the stored Price's day without changing it; false when absent. The flag alone, with no other key, is the restamp (#360, see isPriceCheckOnly). */
  priceChecked: boolean
  /** The Store link sent (#1025): null clears it, undefined (no `storeUrl` in the body) keeps the game's own, as `price` does (a 0.26 tab never wipes it). */
  storeUrl: string | null | undefined
}

export type GameInputError = 'invalid_game_name' | 'invalid_youtube' | 'invalid_clip' | 'invalid_players' | 'invalid_suitabilities' | 'invalid_game_notes' | 'invalid_tags' | 'invalid_price' | 'invalid_store_url'

export function parseGameInput(input: unknown): { ok: true, game: GameInput } | { ok: false, error: GameInputError } {
  const body = asRecord(input)

  const name = parseGameName(body.name)
  if (name === null) return { ok: false, error: 'invalid_game_name' }

  const youtubeId = parseYoutubeField(body.youtubeUrl)
  if (youtubeId === undefined) return { ok: false, error: 'invalid_youtube' }

  const clipStart = parseWholeNumber(body.clipStart, 0, CLIP_START_MAX, 0)
  const clipLength = parseWholeNumber(body.clipLength, CLIP_LENGTH_MIN, CLIP_LENGTH_MAX, CLIP_LENGTH_DEFAULT)
  if (clipStart === undefined || clipLength === undefined) return { ok: false, error: 'invalid_clip' }

  const players = parsePlayers(body)
  if (!players) return { ok: false, error: 'invalid_players' }

  const suitabilities = parseSuitabilities(body.suitabilities)
  if (!suitabilities) return { ok: false, error: 'invalid_suitabilities' }

  const notes = parseNotes(body.notes, GAME_NOTES_MAX)
  if (notes === undefined) return { ok: false, error: 'invalid_game_notes' }

  const tags = body.tags === undefined ? undefined : parseTags(body.tags)
  if (body.tags !== undefined && tags === undefined) return { ok: false, error: 'invalid_tags' }

  const price = body.price === undefined ? undefined : parsePrice(body.price)
  if (body.price !== undefined && price === undefined) return { ok: false, error: 'invalid_price' }
  if (body.priceChecked !== undefined && typeof body.priceChecked !== 'boolean') return { ok: false, error: 'invalid_price' }

  const storeUrl = body.storeUrl === undefined ? undefined : parseStoreUrl(body.storeUrl)
  if (body.storeUrl !== undefined && storeUrl === undefined) return { ok: false, error: 'invalid_store_url' }

  return {
    ok: true,
    game: {
      name,
      youtubeId,
      clipStart,
      clipLength,
      playersMin: players.min,
      playersMax: players.max,
      suitabilities,
      notes,
      tags,
      price,
      priceChecked: body.priceChecked === true,
      storeUrl,
    },
  }
}

/** „Preis stimmt noch“ (#360): a body with `priceChecked: true` and no other key restamps the Price day and nothing else. */
export function isPriceCheckOnly(input: unknown): boolean {
  if (!isRecord(input)) return false
  const keys = Object.keys(input)
  return keys.length === 1 && keys[0] === 'priceChecked' && input.priceChecked === true
}

/** A clip start as the User types it: seconds (`72`), `m:ss` (`1:12`) or `h:mm:ss`, up to CLIP_START_MAX. Null for anything else.
 * `max` is the latest second it takes; Ende passes CLIP_END_MAX (#508). */
export function parseClipTime(text: string, max = CLIP_START_MAX): number | null {
  const parts = text.trim().split(':')
  if (parts.length > 3 || !parts.every(part => /^\d{1,5}$/.test(part))) return null
  const numbers = parts.map(Number)
  // Seconds and, with hours, minutes stay below 60; the first part is free (`75:00` is 4500 s).
  if (numbers.slice(1).some(number => number > 59)) return null
  const seconds = numbers.reduce((total, number, index) => (index === 0 ? number : total * 60 + number), 0)
  return seconds <= max ? seconds : null
}

/** `m:ss` (or `h:mm:ss` from one hour), for clip times: 72 → "1:12". */
export function clipTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}
