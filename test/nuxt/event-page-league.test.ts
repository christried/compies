import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import { kitty, signInAs } from './auth'
import { clickButton, dialog, serve, viewWithSessions, type EventOverrides } from './event-page'
import { leagueRead } from './league-view'

// The League on the Event page (#694, docs/design_handoff_compies/31-turnierbaum-und-liga.md § The screens of the Liga): the Matchdays with the one that is on first, who has the day off, a
// level game, the Walkover, the table with its games and the reason for its order, and the Tie that nobody plays off. jsdom lays nothing out, so the wide
// table's columns and the narrow table's second line are both in the page.

const FOUR = ['Rot', 'Blau', 'Grün', 'Gelb']
const STARTED = '2026-10-30T19:30:00.000Z'

let page: VueWrapper | undefined

type Options = EventOverrides & { host?: boolean, phase?: string, started?: boolean, ended?: boolean }
async function mount(read: ReturnType<typeof leagueRead>, { host = false, phase = 'running', started = true, ended = false, ...overrides }: Options = {}) {
  const served = serve(slug => viewWithSessions(slug, [{ number: null, startsAt: '2026-10-30T19:00:00.000Z', startedAt: started ? STARTED : null, endedAt: ended ? STARTED : null }], 0, {
    event: { isHost: host, phase },
    runningSessionId: started && !ended ? `session-${slug}-0` : null,
    ...read,
    ...overrides,
  }))
  page = await mountSuspended(EventPage, { route: `/e/${served.slug}`, attachTo: document.body })
  return served
}

const block = (name: string) => page!.find(`[data-block="${name}"]`)
const day = (matchday: number) => block('pairings').get(`[data-matchday="${matchday}"]`)
const card = (number: number) => block('pairings').get(`[data-pairing="${number}"]`)
/** The texts below an element in order, with a space between two elements, as a screen reader reads them; what is hidden from it is left out. */
function text({ element }: { element: Element }): string {
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const found: string[] = []
  while (texts.nextNode()) if (!texts.currentNode.parentElement!.closest('[aria-hidden="true"]')) found.push(texts.currentNode.textContent!.trim())
  return found.filter(Boolean).join(' ')
}

beforeEach(() => {
  signInAs(kitty)
  useState('toasts').value = []
  document.body.innerHTML = ''
})
afterEach(() => {
  page?.unmount()
  page = undefined
})

describe('the Matchdays', () => {
  it('are only announced before the draw: how many games on how many days, and the day off', async () => {
    await mount(leagueRead({ names: ['Rot', 'Blau', 'Grün'], drawn: false }), { phase: 'teams', started: false })

    expect(text(block('pairings').get('h2'))).toBe('Spieltage')
    expect(block('pairings').findAll('[data-now]').map(text)).toEqual(['Wer gegen wen spielt, wird beim ersten Start ausgelost.', '3 Spiele an 3 Spieltagen. Jede Partei trifft einmal auf jede andere.', 'An jedem Spieltag hat eine Partei spielfrei.'])
    expect(block('pairings').findAll('[data-matchday]')).toHaveLength(0)
  })

  it('put the one that is on first and open, with the next Pairing on top', async () => {
    await mount(leagueRead({ names: FOUR, rounds: [[1, 1], [2, 'level'], [3, 1]] }))

    expect(text(block('pairings').get('p'))).toBe('Spieltag 2 von 3')
    expect(block('pairings').findAll('[data-now]').map(text)).toEqual(['Als Nächstes: Spieltag 2, Begegnung 2, Blau gegen Gelb.'])
    expect(block('pairings').findAll('h3').map(text)).toEqual(['Spieltag 2', 'Spieltag 3', 'Spieltag 1'])
    expect(block('pairings').findAll('details').map(details => details.attributes('open') !== undefined)).toEqual([true, false, false])
    expect(day(2).findAll('[data-pairing]').map(pairing => pairing.attributes('data-pairing'))).toEqual(['4', '3'])
    expect(card(4).get('[data-tag]').text()).toBe('Als Nächstes')
    expect(day(2).get('[data-decided]').text()).toBe('1 von 2 entschieden')
    expect(day(1).get('[data-decided]').text()).toBe('Alle entschieden')
  })

  it('name the next Pairing on top of the stage while no game runs, once and also beside the wheel', async () => {
    const wheel = { count: 2, slices: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], spin: null, vetoes: { left: [1, 1, 1, 1], own: null, revealed: null, draw: null } }
    await mount(leagueRead({ names: FOUR, rounds: [[1, 1]] }), { wheel })

    expect(text(block('upNext'))).toBe('Als Nächstes: Spieltag 1, Begegnung 2 Blau gegen Grün')
    expect(block('wheel').find('[data-matchup]').exists()).toBe(false)
    page!.unmount()

    await mount(leagueRead({ names: FOUR, rounds: [[1, null]] }))
    expect(block('upNext').exists()).toBe(false)
  })

  it('say who has the day off', async () => {
    await mount(leagueRead({ names: ['Rot', 'Blau', 'Grün'] }))

    expect([1, 2, 3].map(matchday => day(matchday).get('[data-off]').text())).toEqual(['Rot hat spielfrei.', 'Blau hat spielfrei.', 'Grün hat spielfrei.'])
  })

  it('show a level game with its Score and no winner, and a Walkover', async () => {
    await mount(leagueRead({ names: FOUR, rounds: [[1, 'level', ['2', '2']]], walkovers: { 2: 3 } }))

    expect(card(1).get('[data-tag]').text()).toBe('Unentschieden')
    expect(card(1).findAll('[data-side]').map(text)).toEqual(['Rot 2', 'Gelb 2'])
    expect(card(2).get('[data-tag]').text()).toBe('Kampflos')
    expect(card(2).findAll('[data-side]').map(text)).toEqual(['Blau', 'Grün Gewonnen'])
    expect(card(1).get('h4').text()).toContain('Spieltag 1, Begegnung 1')
  })

  it('let the Host decide any open Pairing without a game, and say that the table counts it', async () => {
    const served = await mount(leagueRead({ names: FOUR, host: true }), { host: true })
    const puts: unknown[] = []
    registerEndpoint(`/api/e/${served.slug}/pairings/5/walkover`, { method: 'PUT', handler: async (event) => {
      puts.push(await readBody(event))
      return { pairing: 5, winner: 2 }
    } })
    await card(5).get('[data-walkover]').trigger('click')
    expect(dialog()!.textContent).toContain('Spieltag 3, Begegnung 1, Rot gegen Blau. In der Tabelle zählt das als Sieg und als Niederlage')
    dialog()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1]!.click()
    await clickButton(dialog(), 'Kampflos entscheiden')
    await flushPromises()

    expect(puts).toEqual([{ team: 2 }])
  })
})

describe('the Result of a League’s game', () => {
  it('can be level: both Parties on Place 1 with their Scores', async () => {
    const served = await mount(leagueRead({ names: FOUR, rounds: [[1, null]], host: true }), { host: true })
    const puts: unknown[] = []
    registerEndpoint(`/api/e/${served.slug}/rounds/r1/result`, { method: 'PUT', handler: async (event) => {
      puts.push(await readBody(event))
      return { roundId: 'r1', number: 1 }
    } })
    expect(text(block('rounds').get('[data-matchup]'))).toBe('Spieltag 1, Begegnung 1 Rot gegen Gelb')
    await clickButton(block('rounds').element, 'Ergebnis eintragen')

    expect(dialog()!.textContent).toContain('Spieltag 1, Begegnung 1, Spiel 1 von 6')
    expect([...dialog()!.querySelectorAll('label b')].map(label => label.textContent)).toEqual(['Rot', 'Gelb', 'Niemand, unentschieden'])
    dialog()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')[2]!.click()
    for (const name of ['Rot', 'Gelb']) {
      const score = dialog()!.querySelector<HTMLInputElement>(`input[aria-label="Score ${name} (optional)"]`)!
      score.value = '2'
      score.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await clickButton(dialog(), 'Ergebnis speichern')
    await flushPromises()

    expect(puts).toEqual([{ places: [{ team: 1, place: 1, score: '2' }, { team: 4, place: 1, score: '2' }] }])
  })
})

describe('the table of a League', () => {
  const rows = () => block('standings').findAll('tr[data-team]').map(row => text(row))

  it('has the games played, won, level and lost beside the points', async () => {
    await mount(leagueRead({ names: FOUR, rounds: [[1, 1], [2, 'level']] }))

    expect(block('standings').findAll('th').map(text)).toEqual(['Rang', 'Partei', 'Spiele', 'Siege', 'Unentschieden', 'Niederlagen', 'Punkte'])
    expect(block('standings').findAll('tr[data-team="1"] [data-tally]').map(cell => cell.text()).slice(1)).toEqual(['1', '1', '0', '0'])
    expect(block('standings').get('tr[data-team="2"] div[data-tally] .sr-only').text()).toBe('1 Spiel, 0 Siege, 1 unentschieden, 0 Niederlagen')
    expect(rows()[0]).toMatch(/^1\. Rot/)
    expect(text(block('standings').get('p'))).toBe('Nach Spiel 2 von 6')
  })

  it('explains the direct meeting where it decides, and nothing where the points do', async () => {
    // Rot and Blau have six points each, and Blau beat Rot.
    await mount(leagueRead({ names: FOUR, rounds: [[1, 1], [2, 2], [3, 1], [4, 'level'], [5, 2], [6, 'level']] }))
    expect(block('standings').find('[data-tie-breaks]').exists()).toBe(false)
    page!.unmount()

    await mount(leagueRead({ names: FOUR, rounds: [[1, 1], [2, 2], [3, 1], [4, 4], [5, 2], [6, 'level']] }))
    expect(block('standings').get('[data-tie-breaks]').findAll('p').map(text)).toContain('Blau steht vor Rot: Das direkte Duell ging an Blau.')
  })

  it('has no letters and no reasons in an ordinary Event', async () => {
    await mount({ ...leagueRead({ names: FOUR, rounds: [[1, 1]] }), pairingPlan: null })

    expect(block('standings').find('[data-tally]').exists()).toBe(false)
    expect(block('standings').findAll('th')).toHaveLength(3)
  })
})

describe('the end of a League', () => {
  const circle = () => leagueRead({ names: ['Rot', 'Blau', 'Grün'], rounds: [[1, 2], [2, 3], [3, 1]] })

  it('says at a Tie that everybody on Place 1 wins', async () => {
    await mount(circle())
    expect(block('tie').text()).toBe('Gleichstand auf Platz 1. Beendet der Host das Event, gewinnen alle auf Platz 1 gemeinsam.')
  })

  it('names the level game in the Spielverlauf, and what each game brought', async () => {
    await mount(leagueRead({ names: ['Rot', 'Blau', 'Grün'], finished: true, rounds: [[1, 'level'], [2, 1], [3, 1]] }), { phase: 'finished', ended: true })

    expect(block('history').findAll('[data-winners]').map(text)).toEqual(['Unentschieden: Blau und Grün', 'Gewonnen von Rot', 'Gewonnen von Rot'])
    expect(block('history').findAll('[data-pairing-title]').map(text)).toEqual(['Spieltag 1', 'Spieltag 2', 'Spieltag 3'])
    expect(block('history').findAll('[data-earns]').map(text)).toEqual(['+1 Punkt', '+1 Punkt', '+3 Punkte', '+0 Punkte', '+3 Punkte', '+0 Punkte'])
    expect(block('actions').findAll('button').map(text)).toEqual(['Bild teilen'])
    expect(block('pairings').findAll('h3').map(text)).toEqual(['Spieltag 1', 'Spieltag 2', 'Spieltag 3'])
  })
})
