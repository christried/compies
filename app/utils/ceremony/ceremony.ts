import { ceremonyRunning, GRID_FROM_WINNERS } from '~~/shared/ceremony'
import type { EventView } from '~~/shared/event'
import { leadersOf } from '~~/shared/finish'
import { partyFace, type Parties, type PartyFace } from '../board/party-face'
import { joinNames } from '../common/list'
import type { Translate } from '../setup/settings-summary'
import { shownPerson } from '../common/shown-person'

// What the Award ceremony's end frame shows (#309, spec #308, AwardCeremony.dc.html): the Winners and their points, the places from last to
// second, each Winner's Players as avatars and the sentence the live region reads. A Tie (#315, 12-siegerehrung-unentschieden.md) has several
// Winners, each with its own people. A pure model of the Event read; the layer draws it. In free-for-all (#1058, 23-alle-gegen-alle § E) a Party is
// its Player: the Winner and every row carry the Party's face (`partyFace`), and a Winner has no cells of people, since its card shows the picture.

/** The avatars the ceremony shows at most per Winner: 6 cells, the last one „+N“ when there are more people (the reference's rule). */
const CELLS = 6

/** One cell of a Winner's people: a Player, the TeamMark of a Winner without Players, or the „+N“ that counts the rest. */
export type CeremonyPerson
  = { kind: 'player', id: string, name: string, image: string | null, deleted?: true, team: number }
    | { kind: 'mark', team: number, name: string }
    | { kind: 'more', n: number }

/** A Party on rank 1 with its points and its people, at most CELLS cells. */
export interface CeremonyWinner {
  team: number
  name: string
  points: number
  /** Empty in free-for-all: the Player is the card's picture. */
  people: CeremonyPerson[]
  /** In free-for-all only: the Party's face, the Player with their picture (`partyFace`). */
  face?: PartyFace
}

/** One Standing below rank 1. `face` as a Winner's: in free-for-all only. */
export interface CeremonyRow { team: number, name: string, rank: number, points: number, face?: PartyFace }

export interface CeremonyModel {
  /** The Parties on rank 1, ascending by team position. Several of them are a Tie (GLOSSARY: Tie). */
  winners: CeremonyWinner[]
  /** The Winners' shared points. */
  points: number
  /** Every Standing below rank 1 in the read's order, with its own rank (equal points share it: 2, 2, 4). */
  rows: CeremonyRow[]
  /** The line under the banner (#312): who stands level in a Tie with somebody below or both of 2 (#802); none for a sole Winner and for all level. */
  sub: string | null
  /** What the polite live region says once the stamp has landed. */
  live: string
}

/** A Player's cell. A Deleted Player is shown as „Gelöschtes Konto“ with the neutral picture (#915, ADR 0020), and still counts for the cut below. */
function playerCell(member: EventView['members'][number], team: number, t: Translate): CeremonyPerson {
  const shown = shownPerson(member, t)
  return { kind: 'player', id: member.id, name: shown.name, image: shown.image, ...(shown.deleted && { deleted: true as const }), team }
}

/** The cells of one Winner's people: its Players (a Deleted Player is one), or its TeamMark when it has none; 5 and „+N“ above CELLS. */
function peopleOf(members: EventView['members'], team: number, name: string, t: Translate): CeremonyPerson[] {
  const players = members.filter(member => member.zone === 'team' && member.team === team)
  const everyone: CeremonyPerson[] = players.length === 0 ? [{ kind: 'mark', team, name }] : players.map(member => playerCell(member, team, t))
  return everyone.length > CELLS ? [...everyone.slice(0, CELLS - 1), { kind: 'more', n: everyone.length - (CELLS - 1) }] : everyone
}

/**
 * The model of the end frame, or null without a ceremony, without Standings or without anybody on rank 1. `parties` is what the Party face reads
 * (`partiesOf` of the Event read); without it the Parties are the read's teams, by their Team names.
 */
export function ceremonyModel({ standings, members, teams, ceremony, pairingPlan }: Pick<EventView, 'standings' | 'members' | 'teams' | 'ceremony'> & Partial<Pick<EventView, 'pairingPlan'>>, t: Translate, parties?: Parties): CeremonyModel | null {
  if (!ceremony || !standings) return null
  const first = leadersOf(standings)
  if (first.length === 0) return null
  const points = standings.find(row => row.team === first[0])!.points
  // Every name is the Party face's: a Team name in Teams, where the model keeps no `face` (the card shows the team's people), else the Player.
  const shown: Parties = parties ?? { format: 'teams', teams, members, viewerId: null }
  // The Winner is whoever is in the Party at the Finish (GLOSSARY: Winner): the face of its Seat now, as the finished Event's rows are frozen.
  const winners = first.map((team): CeremonyWinner => {
    const face = partyFace(team, shown, t)
    if (face.kind === 'team') return { team, name: face.name, points, people: peopleOf(members, team, face.name, t) }
    return { team, name: face.name, points, people: [], face }
  })
  const rows = standings.filter(row => row.rank >= 2).map((row): CeremonyRow => {
    const face = partyFace(row.team, shown, t)
    const place = { team: row.team, name: face.name, rank: row.rank, points: row.points }
    return face.kind === 'team' ? place : { ...place, face }
  })
  const names = joinNames(winners.map(winner => winner.name))
  if (winners.length === 1) {
    const live = t('ceremony.live', { list: names, points: t(pairingPlan?.kind === 'bracket' ? 'table.wins' : 'table.points', { n: points }, points) })
    return { winners, points, rows, sub: null, live }
  }
  // A Tie (#315): who stands level, in the three variants of the design (somebody finished below, both of 2, all of 3 or more).
  const k = winners.length
  const variant = rows.length > 0 ? '' : k === 2 ? 'Both' : 'All'
  const named = { k, n: points, names }
  const sub = variant === 'All' ? null : t(`ceremony.tie.sub${variant}`, named, points)
  const live = t(`ceremony.tie.live${variant}`, named, points)
  return { winners, points, rows, sub, live }
}

/** How the Winners and the places below them stand (12-siegerehrung-unentschieden.md § States). */
export interface CeremonyLayout {
  /** One card (a sole Winner), a chain of cards joined by „=“ under the plate, or a grid of compact cards. */
  stage: 'single' | 'chain' | 'grid'
  /** The places below: beside the cards, below them, one line of chips, or none (nobody finished below). */
  rows: 'side' | 'below' | 'chips' | 'none'
  /** The cards of a chain, or the columns of a grid. */
  cols: number
}

/**
 * The layout of `winners` Winners with `below` Parties under them. A wide screen (`roomy`) chains 2 and 3 Winners and grids from
 * GRID_FROM_WINNERS (the server's default, shared/ceremony.ts) in 4 columns; a phone chains 2 and grids from 3 in 2 columns. A sole
 * Winner is today's single card.
 */
export function ceremonyLayout(winners: number, below: number, roomy: boolean): CeremonyLayout {
  if (winners <= 1) return { stage: 'single', rows: below > 0 ? 'side' : 'none', cols: 1 }
  const chain = winners === 2 || (roomy && winners < GRID_FROM_WINNERS)
  if (!chain) return { stage: 'grid', rows: below > 0 ? 'chips' : 'none', cols: roomy ? 4 : 2 }
  const rows = below === 0 ? 'none' : winners === 2 ? (roomy ? 'side' : 'below') : 'chips'
  return { stage: 'chain', rows, cols: winners }
}

/**
 * Whether the Award ceremony is pending or running on this page (#755, spec #718 § Engine changes): a finished Event (with settings, as pageFacts
 * reads it) whose ceremony the Host has not started, or whose latest run has not reached its stored end (ceremonyRunning: the end every device reads).
 * No role here: the Host's read and a Member's are the same. Not finished: false, so a Tour page (tourMayStart needs beforeFinish, shared/phase.ts)
 * never reaches it.
 */
export function ceremonyAwaitsSound(view: Pick<EventView, 'ceremony' | 'settings'> & { event: Pick<EventView['event'], 'phase'> }, nowMs: number): boolean {
  if (view.event.phase !== 'finished' || view.settings === null) return false
  return view.ceremony === null || ceremonyRunning(view.ceremony, nowMs)
}
