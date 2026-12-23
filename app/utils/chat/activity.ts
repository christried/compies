import { Armchair, Ban, Check, ChevronsRight, CircleCheck, Hand, Pencil, RotateCcw, ShieldX, SlidersHorizontal, Swords, Undo2, UserMinus, X } from '@lucide/vue'
import type { Component } from 'vue'
import { ACTIVITY_TYPES, type ActivityEntry, type TeamNamingType } from '~~/shared/activity'
import type { BoardTeam } from '~~/shared/event'
import { isStarted, nextSession } from '~~/shared/session-state'
import { isRecord } from '~~/shared/record'
import { formatSlotWhen } from '../common/berlin-time'
import { colourName, teamName, teamNameAt } from '../board/board'
import { joinNames } from '../common/list'
import { shownPerson } from '../common/shown-person'
import type { Translate } from '../setup/settings-summary'
import { BonusShieldIcon, CalendarCheckIcon, CalendarClockIcon, CalendarMinusIcon, CalendarPlusIcon, CalendarXIcon, CoinIcon, DieIcon, FinishFlagIcon, GamepadIcon, InviteIcon, MedalIcon, PawnsIcon, PlayIcon, ShieldIcon, TakeOutIcon, TrophyIcon, WheelIcon } from '~/utils/common/memphis-icons'

// The Activity feed's pure parts (#159, GLOSSARY: Activity feed): what an entry says, which group it sits in, and
// whether a message from the room is an entry at all.

// The names, teams and Dates of a sentence are set in bold (DS Communication § ActivityFeed). The sentence is built once, with
// markers around those values, so no sentence is written twice. A team is marked by `teamPiece` before it goes in (the sentence's
// `{team}` and each item of its `{list}`): it is bold too and carries its position, for the TeamMark beside it (#440).
const OPEN = '\u0001'
const CLOSE = '\u0002'
const TEAM_OPEN = '\u0003'
const TEAM_SEPARATOR = '\u0004'
const STRONG = new Set(['name', 'actor', 'other', 'date', 'game'])
const PIECES = new RegExp(`${OPEN}([^${CLOSE}]*)${CLOSE}|${TEAM_OPEN}(\\d+)${TEAM_SEPARATOR}([^${CLOSE}]*)${CLOSE}`, 'g')

/** One piece of a sentence: plain, or `strong` (bold); a team's name is strong and carries the team's `position`, so the feed sets its mark before it (#440). */
export interface ActivityPart { text: string, strong: boolean, team?: number }

/**
 * The sentence of an entry in pieces, its names, teams and Dates marked `strong`; null for a type without a sentence. A team's piece
 * carries its position (`team`), one piece per team, also in a list („Veto von A und B“): the separators stay plain. The Team name is the
 * one the entry stored (`teamNameOf`); `teams` are the Event's teams, which only an entry without a stored name resolves live (#273, #440).
 * `winnersHidden`: the finished page waits for the Award ceremony, so the Event's end names nobody, and no mark (#445).
 */
export function activityParts(entry: ActivityEntry, t: Translate, teams: BoardTeam[] = [], winnersHidden = false): ActivityPart[] | null {
  const marked: Translate = (key, named, plural) => t(key, named && Object.fromEntries(Object.entries(named).map(([name, value]) => [name, STRONG.has(name) ? OPEN + String(value) + CLOSE : value])), plural)
  const text = sentence(entry, marked, teams, winnersHidden)
  if (text === null) return null
  const parts: ActivityPart[] = []
  let from = 0
  for (const match of text.matchAll(PIECES)) {
    if (match.index > from) parts.push({ text: text.slice(from, match.index), strong: false })
    parts.push(match[2] === undefined ? { text: match[1]!, strong: true } : { text: match[3]!, strong: true, team: Number(match[2]) })
    from = match.index + match[0].length
  }
  if (from < text.length) parts.push({ text: text.slice(from), strong: false })
  return parts
}

/** A team as a marked piece of a sentence (see `activityParts`). */
const teamPiece = (position: number, name: string): string => TEAM_OPEN + position + TEAM_SEPARATOR + name + CLOSE

/** The kinds that showed the live Team name before 0.12 and still do for an entry stored without names: the others named the colour. */
const LIVE_WHEN_UNSTORED = new Set<TeamNamingType>(['vetoes_revealed', 'result_entered', 'event_finished'])

/**
 * The Team name an entry shows for a team it names (#440, ADR 0016): the one it stored, as it was in that moment (`null` is a team without
 * words, shown by its colour). An entry without a stored name was written before 0.12, or by the previous deployment during the switch-over,
 * and reads as its kind always did: a Veto, a Result and the Event's end by the Team name the team has now (the colour while `teams` is
 * empty), a move, a reset and a Bonus Veto by the colour. Nothing is invented for it.
 *
 * An entry of a free-for-all Event stored its Parties' Players (`partyPlayers`, #1057, spec #1053 story 27): the Party is the Player who was on the
 * Seat then, by the Display name the read gives now (a Deleted User reads „Gelöschtes Konto“), and a Seat nobody had is its colour name, as the
 * Party's face says (`partyFace`). No Team name and no „Team“.
 */
export function teamNameOf(entry: Extract<ActivityEntry, { type: TeamNamingType }>, position: number, t: Translate, teams: BoardTeam[] = []): string {
  const players = entry.params.partyPlayers
  if (players !== undefined) {
    const player = players[String(position)]
    return typeof player === 'string' ? entryName(entry, player, entry.people[player] ?? '', t) : colourName(position, t)
  }
  const stored = entry.params.teamNames?.[String(position)]
  if (typeof stored === 'string') return stored
  if (stored === null) return teamName(position, t)
  return LIVE_WHEN_UNSTORED.has(entry.type) ? teamNameAt(teams, position, t) : teamName(position, t)
}

/** The icon in the disc before an entry and the disc's tone (DS Communication § ActivityFeed): the date set is the good news, the start the highlight. */
export function activityIcon(entry: ActivityEntry): { icon: Component, tone: 'primary' | 'surface' | 'success' | 'hot' } {
  switch (entry.type) {
    case 'member_joined': return { icon: InviteIcon, tone: 'surface' }
    case 'member_moved': return { icon: entry.params.to.zone === 'team' ? PawnsIcon : Armchair, tone: 'surface' }
    case 'date_set': return { icon: CalendarCheckIcon, tone: 'success' }
    case 'date_rescheduled': return { icon: CalendarClockIcon, tone: 'surface' }
    case 'date_reopened': return { icon: CalendarXIcon, tone: 'surface' }
    case 'session_added': return { icon: CalendarPlusIcon, tone: 'surface' }
    case 'session_removed': return { icon: CalendarMinusIcon, tone: 'surface' }
    case 'session_started': return { icon: PlayIcon, tone: 'primary' }
    case 'session_ended': return { icon: FinishFlagIcon, tone: 'surface' }
    case 'team_name_reset': return { icon: RotateCcw, tone: 'surface' }
    case 'game_count_changed':
    case 'team_size_changed': return { icon: SlidersHorizontal, tone: 'surface' }
    // The 0.7 kinds (#226 adds them to the enum; their sentences come with the tickets that write them, see `sentence`). A game set
    // and put back have theirs (#228), and a game drawn (#229, the dice); the icons of the others are placeholders until their tickets.
    case 'game_drawn': return { icon: DieIcon, tone: 'surface' }
    case 'vetoes_revealed': return { icon: ShieldX, tone: 'surface' }
    case 'game_set': return { icon: GamepadIcon, tone: 'surface' }
    case 'game_put_back': return { icon: Undo2, tone: 'surface' }
    case 'bonus_veto_granted': return { icon: BonusShieldIcon, tone: 'surface' }
    case 'coin_tossed': return { icon: CoinIcon, tone: 'surface' }
    // The 0.8 kinds (#273): a Result has the trophy, a correction the pencil; the end of the Event (#277) has its medal.
    case 'result_entered': return { icon: TrophyIcon, tone: 'primary' }
    case 'result_corrected': return { icon: Pencil, tone: 'surface' }
    case 'event_finished': return { icon: MedalIcon, tone: 'primary' }
    case 'member_removed': return { icon: UserMinus, tone: 'surface' }
    case 'vetoes_changed': return { icon: ShieldIcon, tone: 'surface' }
    // The 0.30 kinds (#666 adds them to the enum and writes the ban's three, #665 the pick's). A ban has the Glut disc of the stage's ban (#1063,
    // 24-aufholjagd), the turn the same icon quietly, and „Kein Ban“ the check of its stamp. The pick's three are quiet (#1064): the mode's hand for the
    // turn, the stage block's check for the pick, and the ferris wheel when the wheel decides.
    case 'ban_turn': return { icon: Ban, tone: 'surface' }
    case 'game_banned': return { icon: Ban, tone: 'hot' }
    case 'ban_passed': return { icon: Check, tone: 'surface' }
    case 'pick_turn': return { icon: Hand, tone: 'surface' }
    case 'game_picked': return { icon: CircleCheck, tone: 'surface' }
    case 'wheel_decides': return { icon: WheelIcon, tone: 'surface' }
    // The 0.31 kinds (#1068, 25-pick-und-ban § ActivityFeed): a turn's ban has the Glut disc, its pick the primary one, „Herausnehmen“ a quiet one.
    case 'turn_game_banned': return { icon: Ban, tone: 'hot' }
    case 'turn_game_picked': return { icon: CircleCheck, tone: 'primary' }
    case 'pick_taken_out': return { icon: TakeOutIcon, tone: 'surface' }
    // The 0.39 kinds (#693): the draw of the Pairings is the highlight, a Walkover and its end are quiet.
    case 'pairings_drawn': return { icon: Swords, tone: 'primary' }
    case 'walkover_given': return { icon: ChevronsRight, tone: 'surface' }
    case 'walkover_revoked': return { icon: Undo2, tone: 'surface' }
    case 'turn_dropped': return { icon: X, tone: 'surface' }
  }
}

function sentence(entry: ActivityEntry, t: Translate, teams: BoardTeam[], winnersHidden: boolean): string | null {
  const name = actorName(entry, t)
  /** One team of the entry as a marked piece, by the name the entry stored. */
  const team = (position: number) => teamPiece(position, teamNameOf(entry as Extract<ActivityEntry, { type: TeamNamingType }>, position, t, teams))
  switch (entry.type) {
    case 'member_joined':
      return t('activity.join', { name })
    case 'date_set':
      return entry.params.number === null
        ? t('activity.date', { date: formatSlotWhen(new Date(entry.params.startsAt)) })
        : t('activity.dateSet', { n: entry.params.number, date: formatSlotWhen(new Date(entry.params.startsAt)) })
    case 'date_rescheduled': {
      const date = formatSlotWhen(new Date(entry.params.to))
      return entry.params.number === null
        ? t('activity.dateRescheduledSingle', { name, date })
        : t('activity.dateRescheduled', { name, n: entry.params.number, date })
    }
    case 'date_reopened':
      return entry.params.number === null
        ? t('activity.dateReopenedSingle', { name })
        : t('activity.dateReopened', { name, n: entry.params.number })
    case 'session_added':
      return t('activity.sessionAdded', { name })
    case 'session_removed':
      return entry.params.number === null
        ? t('activity.sessionRemovedSingle', { name })
        : t('activity.sessionRemoved', { name, n: entry.params.number })
    case 'game_count_changed':
      return t('activity.gameCount', { name, to: entry.params.to })
    case 'team_size_changed':
      return t('activity.teamSize', { name, to: entry.params.to })
    case 'member_moved':
      return movedText(entry, t, team)
    // The entry stores the Team name the Host removed (#440), so the sentence names it as it was, not the colour it is now.
    case 'team_name_reset':
      return t('activity.teamNameReset', { name, team: team(entry.params.team) })
    case 'session_started':
      return entry.params.number === null ? t('activity.sessionStartedSingle', { name }) : t('activity.sessionStarted', { name, n: entry.params.number })
    case 'session_ended':
      return entry.params.number === null ? t('activity.sessionEndedSingle', { name }) : t('activity.sessionEnded', { name, n: entry.params.number })
    // A game set and put back name the game, from the entry's `games`: the server names only a game everyone may know (a game that was
    // set, from the moment it is set). Without a name there is no sentence, so a Hidden wheel stays hidden in the feed (#228).
    case 'game_set':
      return gameSentence(entry, 'activity.hostSet', t)
    case 'game_put_back':
      return gameSentence(entry, 'activity.gamePutBack', t)
    // What the wheel drew (#229) is in the feed from its stop on, and the server names the game only then (the same rule).
    case 'game_drawn':
      return entry.games[entry.params.gameId] === undefined ? null : t('activity.wheel', { game: entry.games[entry.params.gameId] })
    // The Vetoes of a draw, from the end of its Veto window on (#231): the Parties that cast them, by the Team name the entry stored, never the Player (#355;
    // an entry stored before that may still hold a `userId`, which is not read). It names no game, so a Hidden wheel stays hidden.
    case 'vetoes_revealed': {
      const list = joinNames(entry.params.vetoes.map(veto => team(veto.team)))
      return t('activity.veto', { list })
    }
    // A coin toss says its side from the landing on (#235): the entry is written with the landing as its instant, so the feed has it then.
    case 'coin_tossed':
      return t('activity.coin', { side: t(`coin.side.${entry.params.side}`) })
    // The Party that got the Bonus Veto is named by its Team name of that moment (#233, #440): a Team name that changes later does not rewrite the entry.
    case 'bonus_veto_granted':
      return t('activity.bonusVeto', { name, team: team(entry.params.team) })
    // A Result names its game (from `games`, as a set game does) and every Party on Place 1 (#273), each by the Team name the entry stored (#440);
    // `count` picks the singular or the plural form.
    case 'result_entered': {
      const game = entry.games[entry.params.gameId]
      if (game === undefined) return null
      const list = joinNames(entry.params.first.map(team))
      // A League's level game (#694) has nobody who won.
      if (entry.params.level) return t('activity.resultLevel', { n: entry.params.number, game, list })
      return t('activity.resultEntered', { n: entry.params.number, game, list, count: entry.params.first.length })
    }
    // A Correction (#275) names the actor, the Round's number and its game, from `games` like a Result does: without the game's name there is no sentence.
    case 'result_corrected': {
      const game = entry.games[entry.params.gameId]
      return game === undefined ? null : t('activity.resultCorrected', { name, n: entry.params.number, game })
    }
    // The end of the Event (#277): one winner is named like a Result's; several are a Tie and read „Unentschieden“ with every Party on rank 1 (#278).
    case 'event_finished': {
      const { winners } = entry.params
      if (winners.length === 0) return null
      if (winnersHidden) return t('activity.eventFinishedPlain')
      const list = joinNames(winners.map(team))
      return winners.length === 1 ? t('activity.eventFinished', { list, count: 1 }, 1) : t('activity.eventFinishedTie', { list })
    }
    // The Host removed a Member (#697): the sentence names the removed User and never the Host. The name comes from `people`, a User who deleted their account later reads „Gelöschtes Konto“.
    case 'member_removed':
      return t('activity.memberRemoved', { name: entryName(entry, entry.params.userId, entry.people[entry.params.userId] ?? '', t) })
    case 'vetoes_changed':
      return vetoesChangedText(entry, name, t, team)
    // Loser's Advantage (#1063, spec #1060 stories 21 and 37): the Party by the Team name the entry stored, never a Player. A ban names its game from
    // `games` (the server names a banned game, namedGames), and without the name there is no sentence, as for a game set.
    case 'ban_turn':
      return t('activity.banTurn', { team: team(entry.params.team) })
    case 'game_banned': {
      const game = entry.games[entry.params.gameId]
      return game === undefined ? null : t('activity.ban', { team: team(entry.params.team), game })
    }
    case 'ban_passed':
      return t('activity.banPassed', { team: team(entry.params.team) })
    // Loser's Pick (#1064, spec #1060 stories 28, 33, 36 and 37): the turn and the pick name the Party as the ban's do; a pick names its game from `games`
    // (named at once: the game is everyone's from its commit), and without the name there is no sentence. The wheel's turn names no Party.
    case 'pick_turn':
      return t('activity.pickTurn', { team: team(entry.params.team), n: entry.params.number })
    case 'game_picked': {
      const game = entry.games[entry.params.gameId]
      return game === undefined ? null : t('activity.picked', { team: team(entry.params.team), game })
    }
    case 'wheel_decides':
      return t('activity.wheelDecides', { n: entry.params.number })
    // Pick & Ban (#1068, spec #1066 § The Activity feed): a turn's ban and pick name their Party by the name the entry stored and never who chose; a
    // pick says when the draw did not take it. The server names the game from the reveal on (namedGames), and without the name there is no sentence.
    case 'turn_game_banned': {
      const game = entry.games[entry.params.gameId]
      return game === undefined ? null : t('activity.ban', { team: team(entry.params.team), game })
    }
    case 'turn_game_picked': {
      const game = entry.games[entry.params.gameId]
      return game === undefined ? null : t(entry.params.taken ? 'activity.turnPick' : 'activity.turnPickNotDrawn', { team: team(entry.params.team), game })
    }
    // „Herausnehmen“ (#1070 writes it): the Host took a waiting pick out of the Event.
    case 'pick_taken_out': {
      const game = entry.games[entry.params.gameId]
      return game === undefined ? null : t('activity.pickTakenOut', { name, game })
    }
    // The Pairing plan (#693): the seeding has no actor; a Walkover names the Host and the Party that goes on, by the name the entry stored.
    case 'pairings_drawn':
      return t('activity.pairingsDrawn')
    case 'walkover_given':
      return t('activity.walkoverGiven', { name, team: team(entry.params.team) })
    case 'walkover_revoked':
      return t('activity.walkoverRevoked', { name })
    case 'turn_dropped':
      return t('activity.turnDropped', { turn: t(entry.params.kind === 'ban' ? 'pickBan.turnBan' : 'pickBan.turnPick') })
  }
}

/**
 * The name an entry shows for a User id: the name the server sent, or „Gelöschtes Konto“ when the entry lists the id as a Deleted User (#915, ADR 0020).
 * The one place the feed's sentences get a person's name from; the Team names of the entry's moment are not touched (teamNameOf, ADR 0016).
 */
function entryName(entry: ActivityEntry, id: string | undefined, name: string, t: Translate): string {
  return shownPerson({ name, deleted: id !== undefined && entry.deleted?.includes(id) }, t).name
}

/** The shown name of the entry's actor, empty without one. */
function actorName(entry: ActivityEntry, t: Translate): string {
  return entryName(entry, entry.actor?.id, entry.actor?.name ?? '', t)
}

/** The sentence of an entry about one game (`params.gameId`): the actor and the game's name, or null while the viewer may not name the game. */
function gameSentence(entry: Extract<ActivityEntry, { type: 'game_set' | 'game_put_back' }>, key: string, t: Translate): string | null {
  const game = entry.games[entry.params.gameId]
  return game === undefined ? null : t(key, { name: actorName(entry, t), game })
}

/**
 * A move on the Game board (#160): a Member's own move says where they are now, a Host's move says who moved them. A team is named by
 * the Team name the entry stored (#440): a name that changes later must not rewrite history (#161); an entry from before 0.12 stored none
 * and names the colour (teamNameOf). Every place that is no team reads as the Tribüne (#437): the entries the Bench wrote before 0.12 still
 * hold `{ zone: 'bench' }`, which the `Place` type no longer has, and they are not rewritten. In free-for-all (#1057) the place is a Seat: the
 * sentence says „Slot“ and the Seat's colour name. An entry whose Seat had its Player is the Host's swap (#1120) and names both: the two changed
 * Slots, or somebody came from the Tribüne for the Seat's Player. A Host who is one of the two reads as the one who did it.
 */
function movedText(entry: Extract<ActivityEntry, { type: 'member_moved' }>, t: Translate, teamOf: (position: number) => string): string {
  const { userId, to } = entry.params
  const name = entryName(entry, userId, entry.people[userId] ?? '', t)
  const own = entry.actor?.id === userId
  const actor = actorName(entry, t)
  if (to.zone === 'team') {
    const { partyPlayers, from } = entry.params
    const team = partyPlayers === undefined ? teamOf(to.team) : teamPiece(to.team, colourName(to.team, t))
    const occupant = partyPlayers?.[String(to.team)]
    if (typeof occupant === 'string') {
      const other = entryName(entry, occupant, entry.people[occupant] ?? '', t)
      const byOccupant = entry.actor?.id === occupant
      if (from.zone === 'team') return own ? t('activity.swapFfa', { name, other }) : byOccupant ? t('activity.swapFfa', { name: other, other: name }) : t('activity.swappedFfa', { actor, name, other })
      return own ? t('activity.replaceFfa', { name, other, team }) : byOccupant ? t('activity.handedSeatFfa', { name, other, team }) : t('activity.replacedFfa', { actor, name, other, team })
    }
    if (partyPlayers !== undefined) return own ? t('activity.moveTeamFfa', { name, team }) : t('activity.movedTeamFfa', { actor, name, team })
    return own ? t('activity.moveTeam', { name, team }) : t('activity.movedTeam', { actor, name, team })
  }
  return own ? t('activity.moveStands', { name }) : t('activity.movedStands', { actor, name })
}

/**
 * Changed Vetoes (#1051): one Party's number names that Party by the Team name the entry stored; several numbers say the number every Party has now when
 * no Handicap is on (the common number), else only that they changed; no number at all is the Handicap's switch alone.
 */
function vetoesChangedText(entry: Extract<ActivityEntry, { type: 'vetoes_changed' }>, name: string, t: Translate, teamOf: (position: number) => string): string {
  const { handicap, parties } = entry.params
  const [first] = parties
  if (first === undefined) return t(handicap ? 'activity.handicapOn' : 'activity.handicapOff', { name })
  if (parties.length === 1) return t('activity.vetoesParty', { name, team: teamOf(first.team), n: first.vetoes })
  return handicap ? t('activity.vetoesParties', { name }) : t('activity.vetoesCommon', { name, n: first.vetoes })
}

/** A Session that has started, as the feed's groups need it: its shown number (null for the only Session) and when it ran (ISO instants). */
export interface FeedSession { id: string, number: number | null, startedAt: string, endedAt: string | null }

/**
 * One stretch of the feed under a header (11-event-seite § SidePanel). `beforeStart`: until the first start. `session`:
 * from a start to its end. `before`: after an end until the next start, of Session `number`. `after`: after the last
 * Session ended with none left, of Session `number`. A `number` of null is the only Session of an Event.
 */
export interface ActivityGroup {
  key: string
  kind: 'beforeStart' | 'session' | 'before' | 'after'
  number: number | null
  entries: ActivityEntry[]
}

/**
 * The entries (oldest first) in the groups the feed puts headers over (11-event-seite § SidePanel, #164): „Vor dem
 * Start“ until the first Session starts, then „Session n“ from a start to its end, then „Vor Session m“ until the next
 * start (m is the next started Session's number, or `nextNumber`, the number of the next dated Session, after the last
 * one), or „Nach Session n“ when none is left. The entry that ends a Session belongs to that Session although it is
 * written just after the end. A group without entries is left out.
 */
export function groupActivity(entries: ActivityEntry[], sessions: FeedSession[], nextNumber: number | null): ActivityGroup[] {
  const ordered = [...sessions].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
  const segments: (Omit<ActivityGroup, 'entries'> & { from: number, to: number })[] = [
    { key: 'beforeStart', kind: 'beforeStart', number: null, from: -Infinity, to: ordered[0] ? Date.parse(ordered[0].startedAt) : Infinity },
  ]
  ordered.forEach((session, index) => {
    const end = session.endedAt === null ? Infinity : Date.parse(session.endedAt)
    segments.push({ key: `session-${index}`, kind: 'session', number: session.number, from: Date.parse(session.startedAt), to: end })
    if (end === Infinity) return
    const next = ordered[index + 1]
    const upcoming = next ? next.number : nextNumber
    segments.push({
      key: `gap-${index}`,
      kind: next || nextNumber !== null ? 'before' : 'after',
      number: next || nextNumber !== null ? upcoming : session.number,
      from: end,
      to: next ? Date.parse(next.startedAt) : Infinity,
    })
  })

  const grouped = new Map<string, ActivityEntry[]>()
  for (const entry of entries) {
    const at = Date.parse(entry.at)
    const closed = entry.type === 'session_ended' ? ordered.findIndex(session => session.id === entry.params.sessionId) : -1
    const key = closed >= 0 ? `session-${closed}` : segments.find(segment => segment.from <= at && at < segment.to)?.key
    if (key !== undefined) grouped.set(key, [...(grouped.get(key) ?? []), entry])
  }
  return segments.flatMap(({ from: _from, to: _to, ...segment }) => (grouped.has(segment.key) ? [{ ...segment, entries: grouped.get(segment.key)! }] : []))
}

/**
 * What the feed's groups need of the Event's Sessions (#164): the ones that have started, and the number of the next
 * dated Session that has not (null when there is none, or the Event has one Session). `sessions` is the Event read's.
 */
export function feedSessions(sessions: { id: string, number: number | null, startsAt: string | null, startedAt: string | null, endedAt: string | null }[]): { started: FeedSession[], nextNumber: number | null } {
  const started = sessions.flatMap(session => (isStarted(session) ? [{ id: session.id, number: session.number, startedAt: session.startedAt, endedAt: session.endedAt }] : []))
  return { started, nextNumber: nextSession(sessions)?.number ?? null }
}

/** An entry from the room or the feed endpoint, or null when it is not one (a malformed message is ignored). */
export function readEntry(value: unknown): ActivityEntry | null {
  if (!isRecord(value)) return null
  const { id, at, type, params, people, actor, games } = value
  if (typeof id !== 'string' || typeof at !== 'string' || !ACTIVITY_TYPES.some(known => known === type)) return null
  if (!isRecord(params) || !isRecord(people) || (actor !== null && !isRecord(actor))) return null
  // The server wrote this entry (shared/activity.ts); only its outer shape is checked here. An entry without `games` (from before
  // #228) names no game.
  return { ...value, games: isRecord(games) ? games : {} } as unknown as ActivityEntry
}
