import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import EventPage from '~/pages/e/[slug]/index.vue'
import type { EventView } from '~~/shared/event'
import { kitty, signInAs } from './auth'
import { bracketRead } from './bracket-view'
import { clickButton, dialog, serve, shownToasts, viewWithSessions, type EventOverrides } from './event-page'

// The Tournament bracket on the Event page (#693, docs/design_handoff_compies/31-turnierbaum-und-liga.md): the tree with its places, the running Pairing in place of all Parties, the
// Result for exactly two, the Host's Walkover, and the Standings that count games won. jsdom lays nothing out, so the tree and the list of a phone are both in
// the page; `data-view` tells them apart.

const LONG = 'Maximiliane Sonnenschein-Kuckuck und die anderen'
const FOUR = ['Rot', 'Blau', 'Grün', 'Gelb']
const STARTED = '2026-10-30T19:30:00.000Z'

let page: VueWrapper | undefined

type Options = EventOverrides & { host?: boolean, phase?: string, started?: boolean, ended?: boolean }
async function mount(read: ReturnType<typeof bracketRead>, { host = false, phase = 'running', started = true, ended = false, ...overrides }: Options = {}) {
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
const view = (name: 'tree' | 'stages') => page!.get(`[data-view="${name}"]`)
const card = (number: number, name: 'tree' | 'stages' = 'stages') => view(name).get(`[data-pairing="${number}"]`)
/** The texts below an element in order, with a space between two elements, as a screen reader reads them. */
function text({ element }: { element: Element }): string {
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const found: string[] = []
  while (texts.nextNode()) found.push(texts.currentNode.textContent!.trim())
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

describe('the tree', () => {
  it('shows the empty places before the draw, with the Byes and what each side waits for', async () => {
    await mount(bracketRead({ names: ['Rot', 'Blau', 'Grün'], drawn: false }), { phase: 'teams', started: false })

    expect(text(block('pairings').get('h2'))).toBe('Turnierbaum')
    expect(text(block('pairings').get('[data-now]'))).toBe('Wer gegen wen spielt, wird beim ersten Start ausgelost.')
    expect(view('tree').findAll('h3').map(text)).toEqual(['Halbfinale', 'Finale'])
    expect(card(1).findAll('[data-side]').map(text)).toEqual(['Wird ausgelost', 'Wird ausgelost'])
    expect(card(2).findAll('[data-side]').map(text)).toEqual(['Wird ausgelost Freilos', 'Wer Halbfinale gewinnt'])
  })

  it('says who plays now and who is next, and marks both cards', async () => {
    await mount(bracketRead({ names: FOUR, thirdPlace: true, rounds: [[1, null]] }))

    expect(block('pairings').findAll('[data-now]').map(text)).toEqual(['Läuft: Halbfinale 1, Rot gegen Gelb.', 'Als Nächstes: Halbfinale 2, Blau gegen Grün.'])
    expect(card(1).get('[data-tag]').text()).toBe('Läuft')
    expect(card(2).get('[data-tag]').text()).toBe('Als Nächstes')
    expect(card(3).findAll('[data-side]').map(text)).toEqual(['Wer Halbfinale 1 verliert', 'Wer Halbfinale 2 verliert'])
    expect(card(4).findAll('[data-side]').map(text)).toEqual(['Wer Halbfinale 1 gewinnt', 'Wer Halbfinale 2 gewinnt'])
  })

  it('shows the Scores, who won and a Walkover, and puts the stage that is played first on a phone', async () => {
    await mount(bracketRead({ names: FOUR, rounds: [[1, 4, ['2', '3']]], walkovers: { 2: 3 } }))

    expect(card(1).findAll('[data-side]').map(text)).toEqual(['Rot 2', 'Gelb 3 Gewonnen'])
    expect(text(card(2).get('[data-tag]'))).toBe('Kampflos')
    expect(card(2).findAll('[data-side]').map(text)).toEqual(['Blau', 'Grün Gewonnen'])
    expect(view('stages').findAll('h3').map(text)).toEqual(['Finale', 'Halbfinale'])
    expect(view('tree').findAll('h3').map(text)).toEqual(['Halbfinale', 'Finale'])
  })

  it('names every card in full for a screen reader, below its stage', async () => {
    await mount(bracketRead({ names: Array.from({ length: 8 }, (_, index) => (index === 0 ? LONG : `Team ${index + 1}`)), thirdPlace: true }))

    expect(view('stages').findAll('h4 .sr-only').map(text)).toEqual(['Viertelfinale 1', 'Viertelfinale 2', 'Viertelfinale 3', 'Viertelfinale 4', 'Halbfinale 1', 'Halbfinale 2', 'Spiel um Platz 3', 'Finale'])
    expect(card(1).text()).toContain(LONG)
    expect(card(1).findAll('button')).toHaveLength(0)
  })

  it('has no block in an Event without a Pairing plan', async () => {
    const read = bracketRead({ names: FOUR })
    await mount({ ...read, pairingPlan: null })

    expect(block('pairings').exists()).toBe(false)
  })
})

describe('the running Pairing on the stage', () => {
  it('names the two Parties on the card of the open Round', async () => {
    await mount(bracketRead({ names: FOUR, rounds: [[1, null]] }))

    expect(text(block('rounds').get('[data-matchup]'))).toBe('Halbfinale 1 Rot gegen Gelb')
  })

  it('names the Pairing the wheel turns for next', async () => {
    const read = bracketRead({ names: FOUR, rounds: [[1, 1]] })
    await mount(read, { wheel: { count: 2, slices: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], spin: null, vetoes: { left: [1, 1, 1, 1], own: null, revealed: null, draw: null } } })

    expect(text(block('wheel').get('[data-matchup]'))).toBe('Als Nächstes: Halbfinale 2 Blau gegen Grün')
  })

  it('names the Pairing above the wheel while it spins, and in the Veto window from the stop on', async () => {
    const read = bracketRead({ names: FOUR, rounds: [[1, null]] })
    const now = Date.now()
    const at = (offset: number) => new Date(now + offset).toISOString()
    const slices = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]
    const wheelAt = (stop: number, vetoEndsAt: string | null, game: unknown) => {
      const draw = { drawId: 'd1', kind: 'spin' as const, team: null, stopAt: at(stop), vetoEndsAt, game }
      return { wheel: { count: 2, slices, spin: { drawId: 'd1', resultIndex: 0, startAt: at(stop - 8000), stopAt: at(stop) } }, vetoes: { left: [1, 1, 1, 1], own: null, revealed: null, draw } } as unknown as EventOverrides
    }

    // A Member learns the end of the window and the game at the stop (#505).
    await mount({ ...read, rounds: [] }, wheelAt(4000, null, null))
    await flushPromises()
    expect(block('wheel').findAll('[data-matchup]').map(text)).toEqual(['Halbfinale 1 Rot gegen Gelb'])
    page!.unmount()

    await mount({ ...read, rounds: [] }, wheelAt(-1000, at(60_000), read.rounds[0]!.game))
    await flushPromises()
    expect(block('wheel').findAll('[data-matchup]').map(text)).toEqual(['Halbfinale 1 Rot gegen Gelb'])
  })

  it('shows only the two Parties in the Veto window, which nobody else may veto in', async () => {
    const read = bracketRead({ names: FOUR, rounds: [[1, null]] })
    const now = Date.now()
    const draw = { drawId: 'd1', kind: 'set' as const, team: null, stopAt: new Date(now - 1000).toISOString(), vetoEndsAt: new Date(now + 60_000).toISOString(), game: read.rounds[0]!.game }
    await mount({ ...read, rounds: [] }, { vetoes: { left: [1, 1, 1, 1], own: null, revealed: null, draw } })
    await flushPromises()

    expect(text(block('wheel').get('[data-matchup]'))).toBe('Halbfinale 1 Rot gegen Gelb')
    const tiles = block('wheel').get('[aria-label="Vetos der Parteien"]').findAll('li')
    expect(tiles).toHaveLength(2)
  })
})

describe('the Result for two', () => {
  async function openSheet(read = bracketRead({ names: FOUR, rounds: [[1, null]], host: true })) {
    const served = await mount(read, { host: true })
    const puts: unknown[] = []
    registerEndpoint(`/api/e/${served.slug}/rounds/r1/result`, { method: 'PUT', handler: async (event) => {
      puts.push(await readBody(event))
      return { roundId: 'r1', number: 1 }
    } })
    return puts
  }

  it('asks who won and sends the two Places with their Scores', async () => {
    const puts = await openSheet()
    await clickButton(block('rounds').element, 'Ergebnis eintragen')

    expect(dialog()!.textContent).toContain('Halbfinale 1, Spiel 1 von 3')
    const radios = [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
    expect(radios.map(radio => radio.checked)).toEqual([false, false])
    radios[1]!.click()
    const score = dialog()!.querySelector<HTMLInputElement>('input[aria-label="Score Gelb (optional)"]')!
    score.value = ' 3 '
    score.dispatchEvent(new Event('input', { bubbles: true }))
    await clickButton(dialog(), 'Ergebnis speichern')
    await flushPromises()

    expect(puts).toEqual([{ places: [{ team: 4, place: 1, score: '3' }, { team: 1, place: 2, score: null }] }])
  })

  it('says what is missing when nobody was chosen, and sends nothing', async () => {
    const puts = await openSheet()
    await clickButton(block('rounds').element, 'Ergebnis eintragen')
    expect(dialog()!.querySelector('[role="alert"]')).toBeNull()
    await clickButton(dialog(), 'Ergebnis speichern')

    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('Wähl zuerst aus, wer gewonnen hat.')
    expect(puts).toEqual([])
  })
})

describe('the Host’s Walkover', () => {
  it('is on the cards that can be decided, for the Host alone', async () => {
    await mount(bracketRead({ names: FOUR, rounds: [[1, null]], host: true }), { host: true })

    expect(view('stages').findAll('[data-walkover]').map(button => button.attributes('aria-label'))).toEqual(['Kampflos entscheiden, Halbfinale 2'])
  })

  it('gives it to the chosen Party after the confirmation', async () => {
    const served = await mount(bracketRead({ names: FOUR, host: true }), { host: true })
    const puts: unknown[] = []
    registerEndpoint(`/api/e/${served.slug}/pairings/2/walkover`, { method: 'PUT', handler: async (event) => {
      puts.push(await readBody(event))
      return { pairing: 2, winner: 3 }
    } })
    await card(2).get('[data-walkover]').trigger('click')
    expect(dialog()!.textContent).toContain('Halbfinale 2, Blau gegen Grün.')
    await clickButton(dialog(), 'Kampflos entscheiden')
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('Wähl zuerst aus, wer gewinnt.')
    dialog()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1]!.click()
    await clickButton(dialog(), 'Kampflos entscheiden')
    await flushPromises()

    expect(puts).toEqual([{ team: 3 }])
    expect(dialog()).toBeNull()
  })

  it('takes it back with „Doch spielen“, and shows a refusal in words', async () => {
    const served = await mount(bracketRead({ names: FOUR, walkovers: { 1: 4 }, host: true }), { host: true })
    let deletes = 0
    registerEndpoint(`/api/e/${served.slug}/pairings/1/walkover`, { method: 'DELETE', handler: () => {
      deletes += 1
      throw createError({ statusCode: 409, statusMessage: 'pairing_begun' })
    } })
    await card(1).get('[data-walkover]').trigger('click')
    expect([...dialog()!.querySelectorAll('label')].map(label => label.textContent!.trim())).toEqual(['Doch spielen', 'Rot gewinnt'])
    dialog()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')[0]!.click()
    await clickButton(dialog(), 'Änderung speichern')
    await flushPromises()

    expect(deletes).toBe(1)
    expect(shownToasts()).toMatchObject([{ tone: 'error', text: 'Geht nicht mehr: Die Begegnung oder die danach hat schon begonnen.' }])
    expect(dialog()).not.toBeNull()
  })
})

describe('the Standings of a bracket', () => {
  const rows = () => block('standings').findAll('tr[data-team]').map(row => row.findAll('td').map(text))

  it('counts games won, shows who is still in without a rank and who is out with one', async () => {
    await mount(bracketRead({ names: FOUR, rounds: [[1, 4]] }))

    expect(text(block('standings').get('p'))).toBe('Nach Spiel 1 von 3, noch 3 dabei')
    expect(block('standings').findAll('th').map(text)).toEqual(['Rang', 'Partei', 'Siege'])
    expect(rows().map(([rank, name]) => [rank, name])).toEqual([['– noch dabei', 'Blau'], ['– noch dabei', 'Grün'], ['– noch dabei', 'Gelb'], ['3.', 'Rot']])
  })

  it('stand after a Walkover alone', async () => {
    await mount(bracketRead({ names: FOUR, walkovers: { 1: 4 } }))

    expect(text(block('standings').get('p'))).toBe('Noch 3 dabei')
    expect(rows()).toHaveLength(4)
  })

  it('give the winner of the final rank 1', async () => {
    await mount(bracketRead({ names: FOUR, rounds: [[1, 4], [2, 2], [3, 4]] }))

    expect(rows().map(([rank, name]) => [rank, name])).toEqual([['1.', 'Gelb'], ['2.', 'Blau'], ['3.', 'Rot'], ['3.', 'Grün']])
    expect(block('pairings').get('[data-now]').text()).toBe('Gelb gewinnt das Finale.')
  })
})

describe('the finished bracket', () => {
  const read = (): Partial<EventView> => bracketRead({ names: FOUR, rounds: [[1, 4], [2, 2], [3, 4]] })

  it('offers no Battle replay, and names the Pairing of every game without points', async () => {
    await mount(read() as ReturnType<typeof bracketRead>, { phase: 'finished', ended: true })

    expect(block('actions').findAll('button').map(text)).toEqual(['Bild teilen'])
    expect(block('history').findAll('[data-pairing-title]').map(text)).toEqual(['Halbfinale 1', 'Halbfinale 2', 'Finale'])
    expect(block('history').find('[data-earns]').exists()).toBe(false)
  })

  it('keeps the tree away until the Award ceremony has been shown: it names the winner', async () => {
    await mount(read() as ReturnType<typeof bracketRead>, { phase: 'finished', ended: true, ceremonyShown: false })

    expect(block('pairings').exists()).toBe(false)
  })
})
