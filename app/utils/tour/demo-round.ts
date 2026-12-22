import { composeTeamNames, countSeats, moveRejection, parsePlace, type Place } from '~~/shared/board'
import { clipEnded, clipWindow, drawInstants, settleAt, stopReached, vetoesSealed, windowEnded } from '~~/shared/draw-timeline'
import type { ApiErrorCode } from '~~/shared/errors'
import type { EventView, MemberView, MovedMember, TeamWordSet } from '~~/shared/event'
import { standingsAndEnd } from '~~/shared/finish'
import type { RoundGame } from '~~/shared/game'
import type { RoomMessage } from '~~/shared/realtime'
import { pointsForPlace } from '~~/shared/results'
import { drawOutcome, gamesLeft, isOpen, opensWindow, vetoesLeftByParty, vetoRejection, type DrawFacts, type DrawOutcome, type RoundFacts } from '~~/shared/rounds'
import { linearPoints, partyVetoAllowances, settingsForViewer, type EventSettings } from '~~/shared/settings'
import type { ClipView, ResultView, RoundView, SpinView, VetoCast, VetoView, WheelView } from '~~/shared/stage'
import { shownName, type AuthUser } from '~~/shared/auth'
import { parseTeamWord } from '~~/shared/team-word'
import type { EventWrite } from '~/composables/event/useEventWrites'
import { DEMO_STATES, DEMO_TEAM, type DemoState, type TourAct } from '~~/shared/tour'

// The demo Event of the Tour's second chapter (#624, spec #1095 § The demo Event): one Round with the Lucky Wheel on an Event that exists only on
// this device. Pure: the cast, the Round's instants, the read the page gets in each state at the demo's clock, and the writes the page makes, taken
// without a request. The read is built by the rules the server's read asks (`shared/draw-timeline.ts`, `shared/rounds.ts`, `shared/board.ts`,
// `shared/finish.ts`), so every piece of the page meets what it meets on a real Event, and `demoView` returns an `EventView`: a change of the read
// breaks the build until the demo follows (the spec's guard against a demo that drifts). Its people and games are invented; the User is the one real
// person in it, as themselves. `useDemoEvent` holds the state, the clock and the room.

/** The demo's slug: what a device keeps per Event (the Standings' news, a Reopen notice) never meets a real Event's. */
export const DEMO_SLUG = 'probe-abend'

// The demo's states (`DEMO_STATES`, `DemoState`) are the Tour's module's: the second chapter's steps name them (#1097).

/** The User as the demo shows them, the one real person in it (spec story 9). */
export type DemoViewer = Pick<AuthUser, 'id' | 'name' | 'displayName' | 'image'>

/** What the User did in the demo: their place on the Game board, their Team word, whether their Party cast its Veto on the first draw. */
export interface DemoFacts {
  place: Place
  teamWord: string | null
  vetoCast: boolean
}

export const DEMO_START: DemoFacts = { place: { zone: 'stands' }, teamWord: null, vetoCast: false }

const OTHER_TEAM = 2
const SESSION_ID = 'demo-session'
const ROUND_ID = 'demo-round'

/** The invented cast (D1: two teams of two, D9: an invented Host with a gender-neutral name). No pictures: each shows its initial on its tint. */
const CAST = [
  { id: 'demo-pit', name: 'Pit', isHost: false, place: { zone: 'team', team: DEMO_TEAM }, teamWord: 'Nudel' },
  { id: 'demo-frieda', name: 'Frieda', isHost: false, place: { zone: 'team', team: OTHER_TEAM }, teamWord: 'Socken' },
  { id: 'demo-bodo', name: 'Bodo', isHost: false, place: { zone: 'team', team: OTHER_TEAM }, teamWord: 'Sturm' },
  { id: 'demo-mo', name: 'Mo', isHost: false, place: { zone: 'stands' }, teamWord: null },
  { id: 'demo-kim', name: 'Kim', isHost: true, place: { zone: 'stands' }, teamWord: null },
] as const satisfies readonly { id: string, name: string, isHost: boolean, place: Place, teamWord: string | null }[]

const game = (number: number, name: string, playersMin: number, playersMax: number, suitabilities: RoundGame['suitabilities']): RoundGame => ({
  id: `demo-game-${number}`, name, imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 20, playersMin, playersMax, suitabilities, price: null, storeUrl: null,
})

/** The Game pool, invented games with the initial cover and no video: no request leaves the app for a picture or a Clip. */
const GAMES: readonly RoundGame[] = [
  game(1, 'Socken Golf', 2, 8, ['teams']),
  game(2, 'Kartoffel Kart', 2, 8, ['ffa']),
  game(3, 'Toast Royale', 4, 16, ['teams']),
  game(4, 'Turm Tumult', 2, 8, ['teams']),
  game(5, 'Nudel Derby', 2, 12, ['ffa']),
  game(6, 'Pixel Pogo', 2, 8, ['teams']),
]
const [SOCKEN_GOLF, KARTOFFEL_KART] = GAMES as [RoundGame, RoundGame]

/** Always Teams with two teams and a visible Lucky Wheel, one Veto per team (spec § The demo Event), whatever the real Event plays. */
const SETTINGS = {
  format: 'teams',
  teamCount: 2,
  teamSize: 2,
  gameCount: 3,
  pointsTable: { preset: 'linear', values: linearPoints(2) },
  selectionMode: 'lucky_wheel',
  hiddenWheel: false,
  loserAdvantage: false,
  vetoAllowance: 1,
  handicap: null,
  poolPreview: true,
  turnSeconds: null,
  vetoSeconds: 45,
  pairingPlan: null,
} as const satisfies EventSettings

/** One spin of the demo's Round, with its instants in epoch ms as `drawInstants` writes them. */
interface DemoDraw {
  id: string
  game: RoundGame
  commitAt: number
  spinStartAt: number
  stopAt: number
  vetoEndsAt: number | null
  vetoSeconds: number | null
  sliceGameIds: string[]
  resultIndex: number
  resultOffset: number
}

/** The Round's instants (epoch ms): the demo's opening, the Session's Date and start, the two spins, the Result. */
export interface DemoTimeline {
  openedAt: number
  sessionAt: number
  first: DemoDraw
  second: DemoDraw
  resultAt: number
}

const MINUTE = 60_000
const QUARTER = 15 * MINUTE

/** The teams that cast a Veto on the first draw: the other team always (so Socken Golf goes, as the hand-off's story has it), the User's when they cast. */
function firstCasts(facts: Pick<DemoFacts, 'vetoCast'>): number[] {
  return facts.vetoCast ? [DEMO_TEAM, OTHER_TEAM] : [OTHER_TEAM]
}

function spinOf(id: string, drawn: RoundGame, left: readonly RoundGame[], spin: { commitAt: number, lengthMs: number, windowOpens: boolean }): DemoDraw {
  const instants = drawInstants({ kind: 'spin', spinLengthMs: spin.lengthMs, commitAt: spin.commitAt, windowOpens: spin.windowOpens, clipLength: null, vetoSeconds: SETTINGS.vetoSeconds })
  return {
    id,
    game: drawn,
    commitAt: spin.commitAt,
    spinStartAt: instants.spinStartAt!.getTime(),
    stopAt: instants.stopAt.getTime(),
    vetoEndsAt: instants.vetoEndsAt?.getTime() ?? null,
    vetoSeconds: instants.vetoSeconds,
    sliceGameIds: left.map(entry => entry.id),
    resultIndex: left.indexOf(drawn),
    resultOffset: 0.5,
  }
}

/**
 * The Round's instants for a demo opened at `openedAt` (epoch ms): the Session's Date on the next quarter hour at least half an hour ahead („heute,
 * 20:00“), the first spin two minutes after its start, the second spin after the first window, the Result 20 minutes of play later. The second
 * spin opens a window only while a Party has a Veto left (`opensWindow`): the User's, when they did not cast.
 */
export function demoTimeline(openedAt: number, facts: Pick<DemoFacts, 'vetoCast'>): DemoTimeline {
  const sessionAt = Math.ceil((openedAt + 30 * MINUTE) / QUARTER) * QUARTER
  const first = spinOf('demo-draw-1', SOCKEN_GOLF, GAMES, { commitAt: sessionAt + 2 * MINUTE, lengthMs: 7000, windowOpens: true })
  const leftAfterFirst = vetoesLeftByParty({ allowances: partyVetoAllowances(SETTINGS), bonusTeams: [], castTeams: firstCasts(facts) })
  const second = spinOf('demo-draw-2', KARTOFFEL_KART, GAMES.filter(entry => entry !== SOCKEN_GOLF), {
    commitAt: first.vetoEndsAt! + 15_000,
    lengthMs: 8000,
    windowOpens: opensWindow(leftAfterFirst),
  })
  return { openedAt, sessionAt, first, second, resultAt: clipOver(second) + 20 * MINUTE }
}

/** A draw's Clip: its game's card (no video) from the stop, for its length, at most the Veto time. */
function clipWindowOf(draw: DemoDraw) {
  return clipWindow({ kind: 'spin', stopAt: draw.stopAt, vetoSeconds: draw.vetoSeconds }, draw.game)
}

/** The instant a draw's Clip ends. */
function clipOver(draw: DemoDraw): number {
  return clipWindowOf(draw).endsAt
}

/** Where the demo's clock runs in a state (epoch ms): from `from` to `to` in real time, then it holds at `to` until the chapter moves on. Equal ends hold at once. */
export interface DemoSpan { from: number, to: number }

/**
 * The clock of each state (spec § The demo Event: a state holds until the chapter moves on, the Veto window does not run out). The moves the demo plays
 * itself run: the spin from its commit to just after the stop, the end of the window into the reveal, the Result's arrival. The Clip holds on the card,
 * the window holds 23 s before its end, before the drumroll of its last seconds.
 */
export function demoSpan(state: DemoState, timeline: DemoTimeline): DemoSpan {
  const { first, second } = timeline
  const hold = (at: number) => ({ from: at, to: at })
  switch (state) {
    case 'teamChoice': return hold(timeline.openedAt)
    case 'spin': return { from: first.commitAt, to: first.stopAt + 1000 }
    case 'clip': return hold(clipWindowOf(first).startAt + 2000)
    case 'veto': return hold(clipOver(first) + 2000)
    case 'reveal': return { from: first.vetoEndsAt! - 1000, to: first.vetoEndsAt! + 4000 }
    case 'play': return hold(Math.max(settleAt(second).getTime(), clipOver(second)) + 1000)
    case 'result': return { from: timeline.resultAt - 500, to: timeline.resultAt + 2000 }
  }
}

/**
 * The User's facts in a state: from the Session's start on they play in their team, so the demo seats them on its free Seat if they did not take it
 * themselves (the same facts when nothing changes).
 */
export function demoFactsIn(state: DemoState, facts: DemoFacts): DemoFacts {
  if (state === 'teamChoice' || facts.place.zone === 'team') return facts
  return { ...facts, place: { zone: 'team', team: DEMO_TEAM } }
}

/** Where everybody is: the cast as written, the User where the facts put them in this state (`demoFactsIn`). */
function membersOf(state: DemoState, facts: DemoFacts, viewer: DemoViewer): MemberView[] {
  const place = demoFactsIn(state, facts).place
  const user: MemberView = {
    id: viewer.id,
    name: shownName(viewer),
    image: viewer.image,
    isHost: false,
    zone: place.zone,
    team: place.zone === 'team' ? place.team : null,
    teamWord: place.zone === 'team' ? facts.teamWord : null,
  }
  const cast = CAST.map((member): MemberView => ({
    id: member.id,
    name: member.name,
    image: null,
    isHost: member.isHost,
    zone: member.place.zone,
    team: member.place.zone === 'team' ? member.place.team : null,
    teamWord: member.teamWord,
  }))
  return [...cast, user]
}

const iso = (at: number) => new Date(at).toISOString()

/** One moment of the demo: its state, what the User did, the User, the Round's instants and the demo clock's `now`. The read and the writes take it. */
export interface DemoMoment {
  state: DemoState
  facts: DemoFacts
  viewer: DemoViewer
  timeline: DemoTimeline
  now: number
}

/** The read of the demo at a moment: the Member's read the server would send for these facts (`EventView`, the type guard). */
export function demoView({ state, facts, viewer, timeline, now }: DemoMoment): EventView {
  const reached = (from: DemoState) => DEMO_STATES.indexOf(state) >= DEMO_STATES.indexOf(from)
  const started = reached('spin')
  const phase = started ? 'running' : 'date_set'
  const members = membersOf(state, facts, viewer)
  // The Team names as the read composes them: the words in the order the Seats were taken (the cast first, the User last).
  const teams = composeTeamNames({ members: members.map((member, index) => ({ team: member.team, teamWord: member.teamWord, teamJoinedAt: new Date(index) })), teamCount: SETTINGS.teamCount, stored: null })
  const { settings, vetoAllowanceHidden } = settingsForViewer(SETTINGS, { isHost: false, phase })

  const draws = !started ? [] : reached('play') ? [timeline.second, timeline.first] : [timeline.first]
  const castsOn = (draw: DemoDraw) => (draw === timeline.first && stopReached(draw, now) ? firstCasts(facts) : [])
  const outcomeOf = (draw: DemoDraw): DrawOutcome | null => {
    if (draw.vetoEndsAt === null) return stopReached(draw, now) ? 'set' : null
    return windowEnded(draw, now) ? drawOutcome(castsOn(draw).length) : null
  }
  const settled = draws.find(draw => outcomeOf(draw) === 'set')
  const resultAt = reached('result') ? timeline.resultAt : null
  const setAt = settled ? iso(settleAt(settled).getTime()) : null
  const round: RoundFacts = { id: ROUND_ID, setAt, putBackAt: null, resultAt: resultAt === null ? null : iso(resultAt) }
  const rounds: RoundView[] = started && isOpen(round) && settled && setAt ? [{ id: ROUND_ID, startedAt: iso(timeline.first.commitAt), setAt, game: settled.game }] : []

  const results: ResultView[] = resultAt !== null && settled
    ? [{
        roundId: ROUND_ID,
        number: 1,
        game: settled.game,
        places: [DEMO_TEAM, OTHER_TEAM].map((team, index) => ({ team, place: index + 1, points: pointsForPlace(index + 1, SETTINGS.pointsTable), score: null })),
        corrected: false,
        correctedAt: null,
        resultAt: iso(resultAt),
      }]
    : []
  const { standings, end } = standingsAndEnd(results.map(result => result.places), SETTINGS)

  return {
    event: { slug: DEMO_SLUG, name: 'Probe-Abend', phase, isHost: false },
    settings,
    vetoAllowanceHidden,
    settingsFloors: null,
    pool: GAMES.map(({ id, name, imageUrl, youtubeId, price, storeUrl, playersMin, playersMax, suitabilities }) => ({ id, name, imageUrl, youtubeId, price, storeUrl, playersMin, playersMax, suitabilities })),
    hostGames: null,
    eventNotes: null,
    sessions: [{ id: SESSION_ID, number: null, startsAt: iso(timeline.sessionAt), previousStartsAt: null, notes: [], startedAt: started ? iso(timeline.sessionAt) : null, endedAt: null }],
    removedSessions: [],
    missingDates: 0,
    viewerId: viewer.id,
    slots: [],
    votes: [],
    members,
    teams,
    teamChoiceOpen: !started,
    runningSessionId: started ? SESSION_ID : null,
    start: null,
    rounds,
    results,
    standings,
    end: { ...end, finish: null, lastGame: null },
    setGame: null,
    wheel: started ? wheelOf(draws, round, { now, outcomeOf, castsOn }) : null,
    vetoes: started ? vetoesOf(draws, { now, outcomeOf, castsOn }) : null,
    bans: null,
    picks: null,
    pickBan: null,
    pairingPlan: null,
    wheelUncovered: false,
    finishedWheel: null,
    uncover: null,
    roundBeingDrawn: false,
    clip: started ? clipOf(draws, now) : null,
    countdown: null,
    coin: null,
    ceremony: null,
    ceremonyShown: false,
    bonusVetoes: null,
    bestSlotId: null,
    progress: { voted: members.length, total: members.length },
    inviteUrl: null,
  }
}

interface DrawReading {
  now: number
  outcomeOf: (draw: DemoDraw) => DrawOutcome | null
  castsOn: (draw: DemoDraw) => number[]
}

const factsOf = (draw: DemoDraw, outcome: DrawOutcome | null): DrawFacts => ({ roundId: ROUND_ID, gameId: draw.game.id, source: 'pool', outcome })

/** The wheel as a Member reads it on a visible wheel: the games left, the latest spin, its game from the stop on (`stopReached`, the read's edge). */
function wheelOf(latestFirst: readonly DemoDraw[], round: RoundFacts, reading: DrawReading): WheelView {
  const left = gamesLeft(GAMES.map(entry => entry.id), latestFirst.map(draw => factsOf(draw, reading.outcomeOf(draw))), [round])
  const spin = latestFirst[0]!
  const nameOf = (id: string) => GAMES.find(entry => entry.id === id)?.name ?? ''
  const spinView: SpinView = {
    roundId: ROUND_ID,
    drawId: spin.id,
    spinStartAt: iso(spin.spinStartAt),
    stopAt: iso(spin.stopAt),
    slices: spin.sliceGameIds.length,
    resultIndex: spin.resultIndex,
    resultOffset: spin.resultOffset,
    labels: spin.sliceGameIds.map(nameOf),
    game: stopReached(spin, reading.now) ? spin.game : null,
    current: reading.outcomeOf(spin) !== 'vetoed',
  }
  return { count: left.length, slices: left.map(id => ({ id, name: nameOf(id) })), spin: spinView, vetoes: vetoesOf(latestFirst, reading) }
}

/**
 * The Vetoes as the User reads them: another team's cast counts only from the end of its window on (`vetoesSealed`), the own team's at once; the
 * window's draw is the latest draw while it has a window, its end and game from the stop on; `own.rejection` is the rule the route asks.
 */
function vetoesOf(latestFirst: readonly DemoDraw[], { now, outcomeOf, castsOn }: DrawReading): VetoView {
  const allowances = partyVetoAllowances(SETTINGS)
  const known = latestFirst.flatMap(draw => castsOn(draw).filter(team => team === DEMO_TEAM || !vetoesSealed(draw, now)))
  const all = latestFirst.flatMap(castsOn)
  const windowDraw = latestFirst[0]?.vetoEndsAt === null ? undefined : latestFirst[0]
  const casts = windowDraw ? castsOn(windowDraw) : []
  const ownLeft = vetoesLeftByParty({ allowances, bonusTeams: [], castTeams: all })[DEMO_TEAM - 1]!
  const windowKnown = windowDraw !== undefined && stopReached(windowDraw, now)
  return {
    left: vetoesLeftByParty({ allowances, bonusTeams: [], castTeams: known }),
    own: {
      team: DEMO_TEAM,
      cast: casts.includes(DEMO_TEAM),
      rejection: vetoRejection({
        viewerTeam: DEMO_TEAM,
        draw: windowDraw ? { stopAt: windowDraw.stopAt, vetoEndsAt: windowDraw.vetoEndsAt, outcome: outcomeOf(windowDraw), team: null } : null,
        now,
        running: true,
        castTeams: casts,
        left: ownLeft,
      }),
    },
    revealed: windowDraw && windowEnded(windowDraw, now) ? [...casts].sort((a, b) => a - b).map(team => ({ team })) : null,
    draw: windowDraw
      ? { drawId: windowDraw.id, kind: 'spin', team: null, stopAt: iso(windowDraw.stopAt), vetoEndsAt: windowKnown ? iso(windowDraw.vetoEndsAt!) : null, game: windowKnown ? windowDraw.game : null }
      : null,
  }
}

/** The Clip of the latest draw that has stopped, until its end: the game's card, since no demo game has a video (D4). */
function clipOf(latestFirst: readonly DemoDraw[], now: number): ClipView | null {
  const latest = latestFirst.find(draw => stopReached(draw, now))
  if (!latest) return null
  const window = clipWindowOf(latest)
  if (clipEnded(window, now)) return null
  return { drawId: latest.id, startAt: iso(window.startAt), endsAt: iso(window.endsAt), game: latest.game }
}

/** What the demo makes of one of the page's writes: taken, with the facts after it, the answer the route would give and the room's message; or refused with the route's code. */
export type DemoWriteResult
  = | { taken: true, facts: DemoFacts, answer: MovedMember | VetoCast | TeamWordSet, message: RoomMessage | null }
    | { taken: false, code: ApiErrorCode }

/**
 * Takes one of the page's writes in the demo by the rules its route enforces, and sends nothing (spec story 13): the User's move on the Game board
 * (`moveRejection`), their Team word (`parseTeamWord`, only in a team), their Party's Veto (the read's own rejection at `now`). A Member's page can
 * reach no other write; anything else is refused as the Host's (`not_host`).
 */
export function demoWrite(write: EventWrite, moment: DemoMoment): DemoWriteResult {
  const view = demoView(moment)
  const body = write.body ?? {}
  const own = view.members.find(member => member.id === moment.viewer.id)!
  const from: Place = own.zone === 'team' ? { zone: 'team', team: own.team! } : { zone: 'stands' }

  if (write.method === 'POST' && write.path === 'move') {
    const to = parsePlace(body.to)
    if (to === null || typeof body.userId !== 'string') return { taken: false, code: 'invalid_value' }
    const started = view.runningSessionId !== null
    const seats = countSeats(view.members.map(member => (member.zone === 'team' ? { zone: 'team', team: member.team! } : { zone: 'stands' })))
    const rejection = moveRejection({ actorId: moment.viewer.id, actorIsHost: false, userId: body.userId, from, to, settings: SETTINGS, teamChoiceOpen: view.teamChoiceOpen, started, seats })
    if (rejection) return { taken: false, code: rejection }
    return {
      taken: true,
      facts: { ...moment.facts, place: to, teamWord: to.zone === 'team' ? moment.facts.teamWord : null },
      answer: { userId: moment.viewer.id, to },
      message: { type: 'member.moved', userId: moment.viewer.id, from, to, by: moment.viewer.id },
    }
  }

  if (write.method === 'POST' && write.path === 'team-word') {
    if (from.zone !== 'team') return { taken: false, code: 'not_in_team' }
    const parsed = parseTeamWord(body.word)
    if (!parsed.ok) return { taken: false, code: parsed.error }
    return { taken: true, facts: { ...moment.facts, teamWord: parsed.word }, answer: { team: from.team, word: parsed.word }, message: null }
  }

  const drawId = /^draws\/([^/]+)\/veto$/.exec(write.path)?.[1]
  if (write.method === 'POST' && drawId !== undefined) {
    const vetoes = view.vetoes
    if (!vetoes?.own || vetoes.draw?.drawId !== drawId) return { taken: false, code: 'no_veto_window' }
    if (vetoes.own.rejection) return { taken: false, code: vetoes.own.rejection }
    return { taken: true, facts: { ...moment.facts, vetoCast: true }, answer: { drawId, team: DEMO_TEAM }, message: { type: 'veto.cast', drawId, team: DEMO_TEAM } }
  }

  return { taken: false, code: 'not_host' }
}

/**
 * The write the page would send for a step's action (#691), which the demo makes for the User on „Überspringen“: the board's move of the User onto
 * their team's free Seat, or the Veto bar's cast on the window's draw. `demoWrite` takes it like any of the page's writes.
 */
export function demoActWrite(action: TourAct, { view, viewerId }: { view: Pick<EventView, 'vetoes'> | undefined, viewerId: string | undefined }): EventWrite {
  const writes: Record<TourAct, () => EventWrite> = {
    seat: () => ({ method: 'POST', path: 'move', body: { userId: viewerId, to: { zone: 'team', team: DEMO_TEAM } } }),
    veto: () => ({ method: 'POST', path: `draws/${view?.vetoes?.draw?.drawId ?? ''}/veto` }),
  }
  return writes[action]()
}

/**
 * Whether the real Event the demo was opened on ends it (spec story 16): the real page stopped being calm, since a Session of it runs now, or the Event
 * is gone for this User (its read ended with an error and no Event). The demo then leaves, and the real page shows what happened.
 */
export function demoInterrupted({ view, failed }: { view: Pick<EventView, 'runningSessionId'> | undefined, failed: boolean }): boolean {
  return view ? view.runningSessionId !== null : failed
}
