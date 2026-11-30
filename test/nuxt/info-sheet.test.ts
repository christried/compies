import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import InfoSheet from '~/components/setup/InfoSheet.vue'

// InfoSheet (02-components § InfoSheet): what a Format or Selection mode means, from the product brief §17.

describe('InfoSheet', () => {
  it('explains Teams with „So läuft’s“, „Gut für“ and „Achtung“ as headings', async () => {
    const page = await mountSuspended(InfoSheet, { props: { topic: 'teams' } })

    expect(page.findAll('h3').map(heading => heading.text())).toEqual(['So läuft’s', 'Gut für', 'Achtung'])
    expect(page.text()).toContain('Du legst fest, wie viele Teams es gibt (2 bis 8).')
    expect(page.text()).toContain('1v1 bis 6v6')
  })

  it('gives „Achtung“ the Hinweis tint, so the warning stands out from the page (#172)', async () => {
    const page = await mountSuspended(InfoSheet, { props: { topic: 'teams' } })

    const warn = page.findAll('section').find(section => section.find('h3').text() === 'Achtung')!
    expect(warn.classes()).toContain('bg-warning-tint')
    expect(warn.classes()).not.toContain('bg-surface-2')
  })

  it('leaves out the sections a topic does not have', async () => {
    const page = await mountSuspended(InfoSheet, { props: { topic: 'admin' } })

    expect(page.findAll('h3').map(heading => heading.text())).toEqual(['So läuft’s', 'Gut für', 'Achtung'])
  })

  it('explains how an Event ends and what a Tie asks of the Host, under „So läuft’s“ and „Achtung“ (#279)', async () => {
    const page = await mountSuspended(InfoSheet, { props: { topic: 'end' } })

    expect(page.findAll('h3').map(heading => heading.text())).toEqual(['So läuft’s', 'Achtung'])
    expect(page.text()).toContain('Sind alle Spiele bis zur eingestellten Anzahl gespielt und haben ihr Ergebnis, schließt du das Event ab.')
    expect(page.text()).toContain('Teilen sich am Ende mehrere Parteien Platz 1, entscheidest du')
  })

  // The Glücksrad's two options (#145, #1063): Pseudo-Games, then Loser's Advantage, whose text moved here from its mode card.
  it('adds the hidden wheel option and Loser’s Advantage for the Glücksrad', async () => {
    const page = await mountSuspended(InfoSheet, { props: { topic: 'wheel' } })

    expect(page.findAll('h3').map(heading => heading.text())).toEqual(['So läuft’s', 'Pseudo-Games', 'Loser’s Advantage', 'Gut für', 'Achtung'])
    expect(page.text()).toContain('Ein gebanntes Spiel ist für das ganze Event raus.')
    expect(page.text()).toContain('Mit Pseudo-Games geht Loser’s Advantage nicht')
  })

  it('tells the Host that they see the hidden wheel’s games too, under the hidden wheel option (#145)', async () => {
    const page = await mountSuspended(InfoSheet, { props: { topic: 'wheel' } })

    const hidden = page.findAll('section').find(section => section.find('h3').text() === 'Pseudo-Games')
    expect(hidden!.text()).toContain('Du als Host siehst bei Pseudo-Games die echten Spiele trotzdem, auch wenn du mitspielst.')
  })

  it('explains the Veto allowance in the words of the product brief (#145)', async () => {
    const page = await mountSuspended(InfoSheet, { props: { topic: 'wheel' } })

    expect(page.text()).toContain('Jede Partei hat ihre Vetos für das ganze Event, die Zahl legst du fest. Im Team darf jedes Mitglied sie einsetzen.')
    expect(page.text()).not.toContain('Jeder Spieler bringt 1 Veto mit')
  })

  it('tells the Host, under „So läuft’s“ of the Glücksrad and of Host-Wahl, that the others see the Veto number only from the start on (#453, #1049)', async () => {
    const sentence = 'Die Teilnehmenden sehen die Zahl der Vetos erst, wenn die erste Session startet.'
    for (const topic of ['wheel', 'admin'] as const) {
      const page = await mountSuspended(InfoSheet, { props: { topic } })
      const how = page.findAll('section').find(section => section.find('h3').text() === 'So läuft’s')
      expect(how!.findAll('p').map(paragraph => paragraph.text()).at(-1), topic).toBe(sentence)
    }

    for (const topic of ['teams', 'ffa', 'end'] as const) {
      expect((await mountSuspended(InfoSheet, { props: { topic } })).text(), topic).not.toContain(sentence)
    }
  })

  // #1123: the texts of the modes with Vetoes name the draft's Veto time, never a fixed 30 seconds.
  it('names the draft’s Veto time in „So läuft’s“ of every mode with Vetoes, 30 s by default', async () => {
    for (const [topic, ffa] of [['admin', false], ['wheel', false], ['wheel', true], ['loserPick', false]] as const) {
      const page = await mountSuspended(InfoSheet, { props: { topic, ffa, vetoSeconds: 90 } })
      expect(page.text(), topic).toContain('noch 90 Sekunden danach')
      expect(page.text(), topic).not.toContain('30 Sekunden')
      expect((await mountSuspended(InfoSheet, { props: { topic, ffa } })).text(), topic).toContain('noch 30 Sekunden danach')
    }
  })

  it('switches with the topic', async () => {
    const page = await mountSuspended(InfoSheet, { props: { topic: 'teams' } })

    await page.setProps({ topic: 'admin' })

    expect(page.text()).toContain('Du als Host bestimmst jedes Spiel selbst.')
    expect(page.text()).not.toContain('Du legst fest, wie viele Teams es gibt')
  })
})
