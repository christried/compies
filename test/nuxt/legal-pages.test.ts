import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UserMenu from '~/components/shell/UserMenu.vue'
import FeedbackDialog from '~/components/shell/FeedbackDialog.vue'
import ImpressumPage from '~/pages/impressum.vue'
import DatenschutzPage from '~/pages/datenschutz.vue'
import { kitty, signInAs } from './auth'
import { shownToasts } from './event-page'

// The back link reads the in-app history entry at click time; a direct visit has none.
const setHistoryBack = (back: string | null) => window.history.replaceState({ ...window.history.state, back }, '')
const backLink = (page: VueWrapper) => page.findAll('a').find(a => a.text().includes('Zurück'))!

describe('legal pages', () => {
  beforeEach(() => signInAs(null))

  it('render the Impressum signed out, in the bare shell', async () => {
    const page = await mountSuspended(ImpressumPage, { route: '/impressum' })

    expect(page.get('h1').text()).toBe('Impressum')
    expect(page.find('nav[aria-label="Hauptnavigation"]').exists()).toBe(false)
    expect(page.get('main').text()).toContain('Dominik Christian Gilges')
    expect(page.get('main').text()).toContain('compies@christried.me')
  })

  it('render the Datenschutzerklärung signed out, in the bare shell', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })

    expect(page.get('h1').text()).toBe('Datenschutzerklärung')
    expect(page.find('nav[aria-label="Hauptnavigation"]').exists()).toBe(false)
    expect(page.get('main').text()).toContain('Discord')
    expect(page.get('main').text()).toContain('Twitch')
  })

  it('name the YouTube player and the Cloudflare R2 image storage', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })

    expect(page.get('main').text()).toContain('YouTube')
    expect(page.get('main').text()).toContain('youtube-nocookie')
    expect(page.get('main').text()).toContain('Cloudflare')
  })

  it('say what is stored for the Tour\'s demo and what sets it, next to the Tours (#1098)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const text = page.get('main').text()

    expect(text).toContain('Für den Rundgang, der Hosts ihr eigenes Event zeigt,')
    expect(text).toContain('Für die Proberunde, die dir eine Runde mit erfundenen Leuten zeigt, merken wir uns ebenso eine eigene Version, die du gesehen hast: Sie gilt als gesehen, wenn du die Proberunde zu Ende schaust oder beendest oder ihre Karte auf der Event-Seite ausblendest; danach bietet dir die Event-Seite sie nicht mehr an. Auf der Seite „Profil“ kannst du sie jederzeit wieder starten.')
  })

  it('tell in the image and YouTube sections that Members see a game drawn or set in their Event, and the pools\' games before only while the Host shows them the pools (#225, review 0.7)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })

    const text = page.get('main').text()
    const shown = 'solange der Host ihnen die Pools vorher zeigt (Einstellung „Pool vorher zeigen“; bei verdecktem Rad nie).'
    expect(text.split(shown)).toHaveLength(3)
    expect(text).toContain('außerdem Mitglieder eines Events, sobald das Spiel dort gezogen oder gesetzt ist')
    expect(text).toContain('Vorschaubilder sehen Mitglieder eines Events von jedem Spiel, sobald es gezogen oder gesetzt ist')
    expect(text).toContain('und vorher, wenn der Spielepool des Events das Spiel enthält, solange der Host ihnen die Pools vorher zeigt')
    expect(text).toContain('von den Spielen im Spielepool, solange der Host ihnen die Pools vorher zeigt')
    expect(text).not.toContain('solange das Rad nicht verdeckt ist')
  })

  it('say in the events section that only the owning Host reads a game\'s notes and only the Event\'s Host its Event notes, and who sees a game image (#735, 0.16)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })

    const text = page.get('main').text()
    expect(text).toContain('Die Notizen eines Spiels liest und ändert nur der Host, in dessen Bibliothek es liegt, die Notizen für ein Event nur der Host dieses Events; andere Hosts, Admins und die Mitglieder eines Events sehen sie nicht.')
    expect(text).toContain('Sehen darf ein Bild der Host, in dessen Bibliothek das Spiel liegt,')
    expect(text).toContain('Sonst sehen es weder andere Hosts noch Admins.')
    expect(text).not.toContain('gemeinsame Spielebibliothek')
    expect(text).not.toContain('Lesen können sie Personen mit Host-Berechtigung und Admins')
  })

  it('name the Rounds, Vetoes, coin tosses and Results, who sees them and how long they stay (#280, spec #272)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const sections = page.findAll('section')
    const events = sections.find(s => s.get('h2').text() === '11. Events, Terminvorschläge und Stimmen')
    const retention = sections.find(s => s.get('h2').text() === '16. Speicherdauer')

    expect(events).toBeDefined()
    expect(retention).toBeDefined()
    // 0.30 „Aufholjagd“ (#1064, decision 4): the picked game, the bans, the passes and the picks by Party, never the Player who pressed, and their feed entries.
    expect(events!.text()).toContain('Zu jeder Runde eines Events speichern wir das gezogene, gesetzte oder gewählte Spiel und, sobald der Host es einträgt, das Ergebnis: die Platzierung jedes Teams und, wenn angegeben, seinen Score. Zu jedem Veto speichern wir, welches Team es eingelegt hat und wer aus dem Team, zu jedem Bonus-Veto, welches Team es bekam, und zu jedem Münzwurf, wer geworfen hat.')
    expect(events!.text()).toContain('wer geworfen hat. Bei Loser’s Advantage speichern wir zu jedem Ban, welches Team welches Spiel gebannt hat, und zu jedem „Kein Ban“, welches Team verzichtet hat; bei Loser’s Pick, welches Team ein Spiel gewählt hat. Wer aus dem Team gedrückt hat, speichern wir nicht. Bei Pick & Ban')
    // 0.31 „Pick & Ban“ (#1068, spec #1066 § Datenschutzerklärung): the turns, the choices by Party, the picks a draw left out, and who chose only until the reveal or the cancel.
    expect(events!.text()).toContain('speichern wir nicht. Bei Pick & Ban speichern wir zu jedem Bann- und Pick-Zug, wann der Host ihn gestartet hat und welches Team welches Spiel gebannt oder gepickt hat, außerdem welche Picks bei einer Auslosung leer ausgingen. Wer aus dem Team gewählt hat, speichern wir nur, bis der Zug aufgedeckt oder abgebrochen ist, damit diese Person ihre eigene Wahl sehen kann; sonst erfährt es niemand. Zum Event selbst')
    expect(events!.text()).toContain('Zum Event selbst speichern wir, wann der Host es abgeschlossen hat und wann er zuletzt die Siegerehrung gestartet hat.')
    expect(events!.text()).toContain('und wer einen Teamnamen zurückgesetzt hat, welche Spiele gezogen, gesetzt oder zurückgelegt wurden, welches Team ein Veto eingelegt hat, welches Team ein Spiel gebannt, gewählt oder gepickt oder auf einen Ban verzichtet hat, wer ein Spiel aus dem Event genommen hat, welches Team mit Bannen oder Wählen an der Reihe war, wann das Glücksrad entschieden hat, weil mehrere Teams gleichauf hinten lagen, welches Team ein Bonus-Veto bekam, wie ein Münzwurf ausging, welche Ergebnisse eingetragen oder korrigiert wurden und wie das Event endete.')
    expect(events!.text()).toContain('das Spielbrett mit Plätzen, Teamwörtern und Teamnamen, die Runden mit ihren Ergebnissen, die Tabelle und der Aktivitäts-Feed sowie Anzeigename, Profilbild, Stimmen und Anmerkungen ihrer Mitglieder sind für alle Mitglieder dieses Events sichtbar. Dass ein Team ein Veto eingelegt hat, sieht bis zum Aufdecken nur dieses Team; welcher Spieler es war, erfährt niemand. Bei „Alle gegen alle“ ist jede Person ihre eigene Partei: Dass sie ein Veto eingelegt hat, sieht bis zum Aufdecken nur sie, danach alle mit ihrem Namen. Bei Pick & Ban sieht bis zum Aufdecken nur die Person, die gewählt hat, ihre Wahl; ihr Team sieht nur, dass gewählt wurde. Bei „Alle gegen alle“ ist nach dem Aufdecken bei jeder Wahl zu sehen, von welcher Person sie ist.')
    expect(retention!.text()).toContain('Plätze, Teamwörter, Runden mit ihren Vetos und Ergebnissen, Bans, Picks, Münzwürfe und der Aktivitäts-Feed eines Events bleiben gespeichert, solange das Event besteht.')
    expect(page.get('main').text()).not.toContain('Tiebreaker')
  })

  it('keep the Tribüne and the open Team names of the 0.12 storage: the feed holds each Team name, a Teamwort stays in its entries, no name is frozen (#446, ADR 0016)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const sections = page.findAll('section')
    const events = sections.find(s => s.get('h2').text() === '11. Events, Terminvorschläge und Stimmen')
    const retention = sections.find(s => s.get('h2').text() === '16. Speicherdauer')
    const live = sections.find(s => s.get('h2').text().includes('Live-Verbindung'))

    expect(events!.text()).toContain('wo du sitzt (Tribüne oder ein Team), seit wann du in deinem Team bist und dein Teamwort, wenn du eins abgibst.')
    expect(events!.text()).toContain('Zu jeder Session speichern wir, wann der Host sie gestartet und beendet hat. Zu jeder Runde')
    expect(events!.text()).toContain('Zu jedem Eintrag, der ein Team nennt, speichert der Feed den Namen, den das Team in diesem Moment hatte, und damit die Teamwörter darin. Bei „Alle gegen alle“ speichert er stattdessen, welche Person in diesem Moment auf dem Slot saß, und zeigt deren aktuellen Anzeigenamen. Dein Teamwort bleibt in diesen Einträgen deshalb stehen, solange das Event besteht, auch wenn du dein Team verlässt oder dein Teamwort änderst.')
    expect(retention!.text()).toContain('Ein Teamwort wird gelöscht, sobald du dein Team verlässt; im aktuellen Namen des Teams steht es dann nicht mehr. Ausgenommen sind die Einträge des Aktivitäts-Feeds: Sie behalten den Teamnamen von damals, das Wort bleibt dort, solange das Event besteht (Abschnitt 11).')
    expect(live!.text()).toContain('das Zurücksetzen von Teamnamen, Start und Ende einer Session')
    // The one place a frozen name is named: Events finished before 0.12 keep the name frozen at their first Session's start (#446, Spec F1).
    expect(retention!.text()).toContain('Abschnitt 11). In Events, die vor Version 0.12 abgeschlossen wurden, bleibt außerdem der Teamname gespeichert, der beim Start der ersten Session eingefroren wurde, mit den Teamwörtern darin, solange das Event besteht.')
    const text = page.get('main').text().replace('der beim Start der ersten Session eingefroren wurde', '')
    expect(text).not.toContain('Bench')
    expect(text).not.toContain('eingefroren')
    expect(text).not.toContain('Einfrieren')
  })

  it('name the result picture of a finished Event: what it shows, that it is not stored, and the share target (#313, spec #308, #445, #446)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const events = page.findAll('section').find(s => s.get('h2').text() === '11. Events, Terminvorschläge und Stimmen')

    expect(events!.text()).toContain('Ist ein Event abgeschlossen und die Siegerehrung gestartet, kann jedes Mitglied ein Ergebnisbild herunterladen oder teilen. Es zeigt Namen und Datum des Events, wie viele Leute mitgespielt haben, die Tabelle mit Teamnamen und Punkten und die gespielten Spiele, aber keine Profilbilder. Anzeigenamen stehen nur bei „Alle gegen alle“ darin: Dort nennt die Tabelle sie anstelle der Teamnamen. Compies erzeugt das Bild bei jedem Abruf neu und speichert es nicht. Teilst du es über die Teilen-Funktion deines Geräts, gibt dein Gerät es an die App weiter, die du wählst; ab dann gelten deren Datenschutzbestimmungen.')
  })

  it('say what deleting an Event means: unreachable for every Member at once, data kept until removed on request, no automatic purge (#334, spec #332)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const sections = page.findAll('section')
    const events = sections.find(s => s.get('h2').text() === '11. Events, Terminvorschläge und Stimmen')
    const retention = sections.find(s => s.get('h2').text() === '16. Speicherdauer')

    expect(events!.text()).toContain('Der Host kann ein Event jederzeit löschen, nur nicht, solange eine Session läuft. Ein gelöschtes Event ist für alle Mitglieder sofort nicht mehr erreichbar: nicht auf der Startseite, nicht über den Link zum Event und nicht über den Einladungslink. Dort steht dann nur, dass das Event gelöscht wurde.')
    expect(retention!.text()).toContain('Die Daten eines gelöschten Events bleiben zunächst gespeichert, als gelöscht markiert, aber in Compies für niemanden mehr abrufbar. Auf Anfrage an die unter Abschnitt 1 genannte Adresse entfernen wir sie aus der Datenbank. Eine automatische Löschung gibt es nicht.')
    expect(retention!.text()).toContain('bleiben gespeichert, solange das Event besteht.')
  })

  it('name the Member a Host removes in the Activity feed entry of section 11 and what a removal deletes and keeps in section 16, word for word (#899, spec #894)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const sections = page.findAll('section')
    const events = sections.find(s => s.get('h2').text() === '11. Events, Terminvorschläge und Stimmen')
    const retention = sections.find(s => s.get('h2').text() === '16. Speicherdauer')

    expect(events!.text()).toContain('Er hält fest, wer wann beigetreten ist, wen der Host aus dem Event entfernt hat, wer den Platz gewechselt hat oder von wem verschoben wurde,')
    expect(retention!.text()).toContain('Entfernt ein Host einen Terminvorschlag, werden die Stimmen und Anmerkungen dazu mitgelöscht. Entfernt der Host dich aus einem Event, werden deine Mitgliedschaft mit Platz und Teamwort sowie deine Stimmen und Anmerkungen in diesem Event gelöscht. Deine Nachrichten im Chat und die Einträge des Aktivitäts-Feeds, die dich nennen, bleiben gespeichert, solange das Event besteht.')
  })

  it('name the Chat and the Emotes: what is stored, who reads it, how a delete works, what the room keeps and that no Emote is stored (#775, spec #719)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const sections = page.findAll('section')
    const sectionText = (heading: string) => sections.find(s => s.get('h2').text().startsWith(heading))!.text()

    expect(sectionText('4.')).toContain('Stimmen und Anmerkungen, die Nachrichten im Chat eines Events, die Spiele in der Bibliothek jedes Hosts')
    expect(sectionText('10.')).toContain('(z. B. Anmeldeversuche, Abstimmungen oder Nachrichten im Chat)')
    expect(sectionText('10.')).toContain('Einen solchen Zähler führt auch die Live-Verbindung für Emotes (Abschnitt 21).')

    const events = sectionText('11.')
    expect(events).toContain('Jedes Event hat einen Chat. Jedes Mitglied, auch auf der Tribüne, kann dort Nachrichten mit bis zu 500 Zeichen schreiben, bis das Event abgeschlossen ist; danach bleibt der Chat lesbar. Zu jeder Nachricht speichern wir ihren Text, wer sie geschrieben hat und wann.')
    expect(events).toContain('Im Aktivitäts-Feed stehen sie nicht.')
    expect(events).toContain('können sie jederzeit löschen, auch nach dem Abschluss des Events. Ihr Text wird dann entfernt, und im Chat bleibt eine Zeile, die zeigt, dass die Nachricht gelöscht wurde und ob der Host oder die Person selbst sie gelöscht hat.')
    expect(events).toContain('Compies ruft sie nicht selbst ab und zeigt keine Vorschau.')
    expect(events).toContain('Emotes, die Mitglieder auf der Event-Seite senden, speichert Compies nicht (Abschnitt 21).')

    const retention = sectionText('16.')
    expect(retention).toContain('Die Nachrichten des Chats bleiben ebenfalls gespeichert, solange das Event besteht. Löschst du eine Nachricht oder löscht der Host sie, wird ihr Text sofort in der Datenbank überschrieben und ist in Compies nirgends mehr gespeichert;')
    expect(retention).toContain('Auf einem Gerät, das die Löschung nicht sofort erreicht, bleibt der Text bis zum nächsten Laden der Seite sichtbar.')
    expect(retention).toContain('der Text deiner Nachrichten im Chat; deine Stimmen und Anmerkungen;')

    const live = sectionText('21.')
    expect(live).toContain('Auch die Nachrichten des Chats gehen so an die Mitglieder: neue mit ihrem Text und der Person, die sie geschrieben hat, gelöschte nur als Hinweis, dass sie gelöscht wurden.')
    expect(live).toContain('keine Nachrichten des Chats und keine Emotes; er reicht sie nur weiter.')
    expect(live).toContain('Diese Zeitpunkte liegen nur im Arbeitsspeicher des Dienstes, nie in einer Datenbank oder Datei.')
    expect(live).toContain('der Chat holt verpasste Nachrichten nach, sobald die Verbindung wieder steht.')
  })

  it('name the Appearance stored with the User and the changeable Display name in section 6 (#405, spec #398)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const section = page.findAll('section').find(s => s.get('h2').text() === '6. Anmeldung über Discord oder Twitch und Anzeigename')

    expect(section).toBeDefined()
    expect(section!.text()).toContain('Du kannst deinen Anzeigenamen jederzeit auf der Seite „Profil“ ändern. Der neue Name erscheint überall in Compies, auch in dem, was schon geschehen ist, etwa im Aktivitäts-Feed und in den Ergebnissen; einen früheren Anzeigenamen speichern wir nicht.')
    expect(section!.text()).toContain('Ebenso speichern wir zu deinem Nutzerkonto deine Darstellung: Hell, Dunkel oder System (System folgt der Einstellung deines Geräts). Du wählst sie auf der Seite „Profil“; solange du nichts wählst, ist es Hell. Die Wahl gilt auf jedem Gerät, auf dem du dich anmeldest. Wie ein Gerät sie für Seiten ohne Anmeldung behält, steht in Abschnitt 9.')
    expect(section!.findAll('p')).toHaveLength(8)
  })

  it('name the own Profilbild in sections 5, 6 and 7 word for word: where it is stored, who loads it, that a sign-in keeps it (#912, spec #907)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const paragraphs = (heading: string) => page.findAll('section').find(s => s.get('h2').text() === heading)!.findAll('p').map(p => p.text())

    const storage = paragraphs('5. Spielbilder und Profilbilder (Cloudflare R2)')
    const kennung = storage.findIndex(p => p.endsWith('und seine Kennung aus Spiel-ID und einer Zufallsfolge.'))
    expect(kennung).toBeGreaterThanOrEqual(0)
    expect(storage[kennung + 1]).toBe('Lädst du auf der Seite „Profil“ ein eigenes Profilbild hoch, speichern wir es im selben Speicher: das Bild selbst (256 × 256 Pixel, in deinem Browser zugeschnitten; das Original verlässt dein Gerät nicht) und seine Kennung, eine Zufallsfolge ohne Bezug zu dir. Auch dieses Bild reicht unser Server unter /api/images/ an den Browser weiter. Anders als ein Spielbild kann es jeder abrufen, der seine Adresse kennt, auch ohne Anmeldung; die Adresse lässt sich nicht erraten und erscheint nur dort, wo dein Profilbild gezeigt wird (Abschnitt 7). Lädst du ein neues Bild hoch oder entfernst du dein Bild, löschen wir das bisherige sofort aus dem Speicher.')
    expect(storage.at(-1)).toContain('Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (Bereitstellung der Spiele in der Bibliothek und in den Events sowie des Profilbilds).')

    const signIn = paragraphs('6. Anmeldung über Discord oder Twitch und Anzeigename').join('\n')
    expect(signIn).toContain('Name und Adresse des Profilbilds werden bei jeder Anmeldung aktualisiert; ein eigenes Profilbild (Abschnitt 7) bleibt davon unberührt.')
    expect(signIn).not.toContain('Name und Profilbild werden bei jeder Anmeldung aktualisiert.')

    const avatar = paragraphs('7. Profilbild')
    expect(avatar).toHaveLength(3)
    expect(avatar[0]).toBe('Neben deinem Anzeigenamen zeigt Compies ein rundes Profilbild: dir selbst, den Mitgliedern der Events, denen du angehörst, und, wenn du Host bist, allen, die einen Einladungslink zu deinem Event öffnen, auch ohne Anmeldung, sowie den Hosts, die einen Link öffnen, mit dem du Spiele teilst (Abschnitt 11). Es ist das Bild, das du auf der Seite „Profil“ hochgeladen hast, sonst dein Profilbild bei Discord bzw. Twitch, sonst dein Anfangsbuchstabe.')
    expect(avatar[2]).toMatch(/^Ein eigenes Bild liegt bei uns \(Abschnitt 5\) und wird von unserem Server geladen; Discord und Twitch erfahren davon nichts\. Du kannst es jederzeit ersetzen oder entfernen; dann gilt wieder dein Bild bei Discord bzw\. Twitch\. Wird uns ein eigenes Profilbild gemeldet, können wir es entfernen; wir löschen es dann sofort aus dem Speicher \(Abschnitt 5\), und es gilt ebenfalls wieder dein Bild bei Discord bzw\. Twitch\. Eine Benachrichtigung bekommst du darüber nicht\. Ohne eigenes Bild wird das Profilbild direkt von den Servern von Discord bzw\. Twitch geladen\. Dabei erhält der jeweilige Dienst /)
  })

  it('say in sections 16 and 18 how a User deletes the account on the Profil page, what goes and what stays, word for word (#920, spec #907)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const paragraphs = (heading: string) => page.findAll('section').find(s => s.get('h2').text() === heading)!.findAll('p').map(p => p.text())

    const retention = paragraphs('16. Speicherdauer').at(-1)!
    expect(retention.endsWith('Dein Nutzerkonto löschst du selbst auf der Seite „Profil“ („Konto löschen“); kannst du dich nicht mehr anmelden, genügt eine Nachricht an die unter Abschnitt 1 genannte Adresse. Wir löschen dein Nutzerkonto dann für dich, mit derselben Wirkung. Die Löschung gilt sofort und lässt sich nicht rückgängig machen. Gelöscht werden: dein Name, deine E-Mail-Adresse, dein Anzeigename, dein Profilbild, deine Verknüpfungen mit Discord bzw. Twitch und deine Anmeldesitzungen; alle Events, die du als Host angelegt hast, mit allem, was dazugehört, auch für die anderen Mitglieder und auch die abgeschlossenen; deine Bibliothek mit ihren Spielen, Notizen und Bildern (ein Bild erst, wenn keine Kopie eines anderen Hosts es mehr nutzt, Abschnitt 5) und die Links, mit denen du Spiele teilst; der Text deiner Nachrichten im Chat; deine Stimmen und Anmerkungen; dein Teamwort im aktuellen Teamnamen. Kopien deiner Spiele, die sich andere Hosts über einen solchen Link geholt haben, gehören ihnen und bleiben. Es bleibt ein leerer Eintrag ohne Namen, der nur festhält, wann das Konto gelöscht wurde. An ihm hängt, was in Events anderer Hosts nicht dir allein gehört: dein Platz in einem abgeschlossenen Event, die Vetos deines Teams und die Einträge des Aktivitäts-Feeds über dich; statt deines Namens steht dort „Gelöschtes Konto“. Die Einträge des Aktivitäts-Feeds behalten den Teamnamen von damals und damit auch dein Teamwort darin (Abschnitt 11). Aus Events anderer Hosts, die noch nicht abgeschlossen sind, scheidest du aus. Meldest du dich danach wieder an, entsteht ein neues Nutzerkonto ohne Verbindung zum alten. In den Wiederherstellungsdaten unseres Datenbankanbieters (Abschnitt 4) bleiben gelöschte Daten noch bis zu 6 Stunden enthalten.')).toBe(true)
    expect(retention).not.toContain('Wir entfernen dann auch deine Nachrichten im Chat.')

    const rights = paragraphs('18. Deine Rechte')
    expect(rights[0]).toBe('Du hast das Recht auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18) und Datenübertragbarkeit (Art. 20 DSGVO). Eine erteilte Einwilligung kannst du jederzeit mit Wirkung für die Zukunft widerrufen (Art. 7 Abs. 3 DSGVO); die Rechtmäßigkeit der bis dahin erfolgten Verarbeitung bleibt unberührt. Zur Ausübung genügt eine Nachricht an die unter Abschnitt 1 genannte Adresse. Dein Nutzerkonto kannst du außerdem selbst auf der Seite „Profil“ löschen (Abschnitt 16). Einen verbundenen Dienst kannst du dort ebenfalls selbst trennen, solange ein zweiter verbunden bleibt: Wir entfernen dann, was wir eigens für diesen Dienst gespeichert haben, also seine Benutzerkennung und die OAuth-Token, bei Twitch auch den ID-Token mit deiner E-Mail-Adresse dort (Abschnitt 6); stammt die Adresse deines Profilbilds von diesem Dienst, entfernen wir auch sie (Abschnitt 7). Dein Name, dein Anzeigename, die E-Mail-Adresse deines Nutzerkontos und deine Anmeldesitzungen bleiben, Name und E-Mail-Adresse auch dann, wenn sie von diesem Dienst stammen, bis deine nächste Anmeldung sie nach Abschnitt 6 ändert. Meldest du dich später wieder mit dem getrennten Dienst an, entsteht ein neues Nutzerkonto, es sei denn, der Dienst meldet dieselbe, von ihm bestätigte E-Mail-Adresse wie dein Nutzerkonto; dann gehört er wieder dazu. Der letzte verbundene Dienst lässt sich nicht trennen.')
  })

  it('say in sections 6, 7 and 18 how a User connects and disconnects a second sign-in service, what is stored and what goes, word for word (#1083, spec #1078)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const paragraphs = (heading: string) => page.findAll('section').find(s => s.get('h2').text() === heading)!.findAll('p').map(p => p.text())

    const signIn = paragraphs('6. Anmeldung über Discord oder Twitch und Anzeigename')
    expect(signIn[1]).toBe('Auf der Seite „Profil“ kannst du unter „Verbundene Konten“ den zweiten Dienst verbinden: Bist du mit Discord angemeldet, verbindest du Twitch, und umgekehrt. Dazu leitet dich Compies wie bei der Anmeldung zu dem Dienst weiter, und es gilt dasselbe wie oben. Der Dienst muss dabei eine E-Mail-Adresse melden, die er bestätigt hat; ein Dienst ohne bestätigte E-Mail-Adresse lässt sich nicht verbinden. Die Adresse darf von der E-Mail-Adresse deines Nutzerkontos abweichen. Für jeden verbundenen Dienst speichern wir seine Benutzerkennung bei ihm und die zur Anmeldung gehörenden OAuth-Token; bei Twitch gehört dazu auch ein ID-Token, in dem deine E-Mail-Adresse bei Twitch und deren Bestätigungsstatus stehen. Dein Nutzerkonto hat dagegen nur einen Namen, eine Adresse des Profilbilds und eine E-Mail-Adresse, nicht je Dienst eine: Name und Adresse des Profilbilds übernehmen wir bei jeder Anmeldung von dem Dienst, mit dem du dich anmeldest. Mit „Trennen“ auf der Seite „Profil“ löst du einen der beiden Dienste wieder; was dabei entfernt wird, steht in Abschnitt 18. Einer bleibt immer verbunden, damit du dich anmelden kannst.')
    expect(signIn[2]).toBe('Hat dein Konto keine E-Mail-Adresse, speichern wir stattdessen einen Platzhalter. Deine E-Mail-Adresse wird niemandem angezeigt. Dein Nutzerkonto hat nur eine: Sind zwei Dienste verbunden, bleibt es die von vorher, egal, mit welchem Dienst du dich anmeldest; ist nur ein Dienst verbunden, übernehmen wir bei einer Anmeldung die E-Mail-Adresse, die er meldet, es sei denn, ein anderes Nutzerkonto verwendet sie schon. Die E-Mail-Adresse des zweiten Dienstes lesen wir beim Verbinden nur, um zu prüfen, ob er sie bestätigt hat; zur E-Mail-Adresse deines Nutzerkontos wird sie dadurch nicht. Deine E-Mail-Adresse dient nur dazu, eine Anmeldung über einen Dienst, den du noch nicht verbunden hast, demselben Nutzerkonto zuzuordnen, wenn dieser Dienst dieselbe, von ihm bestätigte E-Mail-Adresse meldet.')

    const avatar = paragraphs('7. Profilbild')
    expect(avatar[1]).toBe('Sind zwei Dienste verbunden, speichern wir trotzdem nur eine Adresse eines Profilbilds, die von einem der beiden Dienste stammt. Trennst du den Dienst, von dem sie stammt, entfernen wir die Adresse; dann gilt dein eigenes Bild, sonst dein Anfangsbuchstabe, bis du dich das nächste Mal mit dem Dienst anmeldest, der verbunden bleibt, und wir seine Adresse speichern.')

    expect(paragraphs('18. Deine Rechte')[0]).toContain('Einen verbundenen Dienst kannst du dort ebenfalls selbst trennen, solange ein zweiter verbunden bleibt:')
    expect(page.get('main').text()).not.toContain('Sie dient nur dazu, eine Anmeldung über den zweiten Dienst')
  })

  it('name the Admin page in sections 6, 7, 11 and 16 word for word, and drop the 0.21 sentence on the Host list (#942, spec #938; the notice about the permission, #461)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const paragraphs = (heading: string) => page.findAll('section').find(s => s.get('h2').text() === heading)!.findAll('p').map(p => p.text())

    expect(page.get('main').text()).not.toContain('Diese Liste ändert Compies nicht selbst')

    const signIn = paragraphs('6. Anmeldung über Discord oder Twitch und Anzeigename')
    // The notice's mark sits with the other numbers kept for the account, under lit. b (#461, review 0.35), after the demo's (#1098).
    expect(signIn[4]).toBe('Außerdem speichern wir zu deinem Nutzerkonto, welche Version von Compies du unter „Was ist neu“ zuletzt gesehen hast, damit der Hinweis auf jedem Gerät nur einmal erscheint. Genauso merken wir uns, welche Version des Rundgangs über die Event-Seite du zuletzt gesehen oder übersprungen hast, damit er auf jedem Gerät nur einmal startet; startest du ihn auf der Seite „Profil“ neu, setzen wir diesen Wert zurück. Für den Rundgang, der Hosts ihr eigenes Event zeigt, merken wir uns ebenso eine eigene Version, die du zuletzt gesehen oder übersprungen hast; startest du ihn auf der Seite „Profil“ neu, setzen wir nur diesen Wert zurück. Für die Proberunde, die dir eine Runde mit erfundenen Leuten zeigt, merken wir uns ebenso eine eigene Version, die du gesehen hast: Sie gilt als gesehen, wenn du die Proberunde zu Ende schaust oder beendest oder ihre Karte auf der Event-Seite ausblendest; danach bietet dir die Event-Seite sie nicht mehr an. Auf der Seite „Profil“ kannst du sie jederzeit wieder starten. Vergeben wir dir die Host-Berechtigung (siehe unten), merken wir uns außerdem, dass ein Hinweis darauf für dich bereitliegt, damit du es beim nächsten Öffnen von Compies erfährst; schließt du den Hinweis oder entziehen wir die Berechtigung, löschen wir diesen Vermerk.')
    expect(signIn.at(-1)).toBe('Welche Nutzerkonten Events anlegen dürfen (Host-Berechtigung), legen wir in Compies fest: Wir vergeben und entziehen die Berechtigung auf einer Admin-Seite, die nur wir sehen, und vermerken sie in deinem Nutzerkonto. Löschst du dein Nutzerkonto und meldest dich wieder an, hat das neue Nutzerkonto keine Host-Berechtigung. Auf der Admin-Seite sehen wir alle Nutzerkonten mit Anzeigename, Profilbild, den verknüpften Diensten (Discord, Twitch), dem Datum der ersten Anmeldung und der Host-Berechtigung; deinen Namen bei Discord bzw. Twitch und deine E-Mail-Adresse zeigt sie nicht. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse daran, dass nur bekannte Personen Events anlegen, und an einem Überblick über den Betrieb).')

    const avatar = paragraphs('7. Profilbild')
    expect(avatar[2]).toContain('Du kannst es jederzeit ersetzen oder entfernen; dann gilt wieder dein Bild bei Discord bzw. Twitch. Wird uns ein eigenes Profilbild gemeldet, können wir es entfernen; wir löschen es dann sofort aus dem Speicher (Abschnitt 5), und es gilt ebenfalls wieder dein Bild bei Discord bzw. Twitch. Eine Benachrichtigung bekommst du darüber nicht. Ohne eigenes Bild wird das Profilbild direkt')

    const events = paragraphs('11. Events, Terminvorschläge und Stimmen')
    expect(events.at(-1)).toBe('Auf der Admin-Seite (Abschnitt 6) sehen wir eine Liste aller Events, auch der gelöschten: zu jedem Event seinen Namen, den Anzeigenamen des Hosts, seine Phase, die Zahl der Mitglieder und der Sessions und wann es angelegt und wann es abgeschlossen oder gelöscht wurde. Wer Mitglied ist, die Teamnamen, den Chat, die Stimmen, Anmerkungen und Notizen und die Spiele eines Events zeigt sie nicht; öffnen können wir ein Event nur, wenn wir selbst Mitglied sind. Rechtsgrundlage dafür ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an einem Überblick über den Betrieb, etwa um gelöschte Events auf Anfrage endgültig zu entfernen).')
    expect(events.at(-2)).toBe('Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.')

    const retention = paragraphs('16. Speicherdauer').at(-1)!
    expect(retention).toContain('genannte Adresse. Wir löschen dein Nutzerkonto dann für dich, mit derselben Wirkung. Die Löschung gilt sofort')
  })

  it('end section 17 at the Art. 22 DSGVO sentence and drop the Host-list half-sentence, since the Host permission is granted by hand on the Admin page (#1019, spec #938)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const paragraphs = (heading: string) => page.findAll('section').find(s => s.get('h2').text() === heading)!.findAll('p').map(p => p.text())

    expect(page.get('main').text()).not.toContain('Host-Liste')

    const obligation = paragraphs('17. Pflicht zur Bereitstellung und automatisierte Entscheidungen').at(-1)!
    expect(obligation.endsWith('im Sinne von Art. 22 DSGVO findet nicht statt.')).toBe(true)
  })

  it('name the Game share and the Store link in sections 4, 5, 7, 11, 14 and 16 word for word: what a share shows, to whom, that nothing about its use is stored, and what stays (#1046, spec #1042)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const sections = page.findAll('section')
    const sectionText = (heading: string) => sections.find(s => s.get('h2').text().startsWith(heading))!.text()
    const paragraphs = (heading: string) => sections.find(s => s.get('h2').text().startsWith(heading))!.findAll('p').map(p => p.text())

    expect(sectionText('4.')).toContain('die Spiele in der Bibliothek jedes Hosts mit ihren Notizen, die Links, mit denen ein Host Spiele daraus teilt, und die Notizen eines Hosts für ein Event (Abschnitt 11).')
    expect(sectionText('5.')).toContain('Teilt der Host das Spiel (Abschnitt 11), sieht das Bild außerdem, wer angemeldet ist, die Host-Berechtigung hat und den Link dazu öffnet, solange der Host den Link nicht beendet. Sonst sehen es weder andere Hosts noch Admins.')
    expect(sectionText('14.')).toContain('sowie die Mitglieder der Events, denen du angehörst, und die Hosts, die einen Link öffnen, mit dem du Spiele teilst (Abschnitt 11).')

    const events = paragraphs('11.')
    const library = events.find(p => p.startsWith('Jeder Host hat außerdem eine eigene Spielebibliothek.'))!
    expect(library).toContain('Zu den Angaben eines Spiels kann ein Link zum Shop gehören, den der Host einträgt; die Mitglieder eines Events sehen ihn als „Zum Shop“ dort, wo sie auch den Preis des Spiels sehen, und unter dem Spiel einer Runde, solange diese noch kein Ergebnis hat. Öffnest du einen Link aus Notizen oder „Zum Shop“, gelangst du auf eine fremde Seite; ab dann gelten deren Datenschutzbestimmungen.')
    expect(events[events.indexOf(library) + 1]).toBe('Mit „Spiele teilen“ kann ein Host Spiele seiner Bibliothek anderen Hosts anbieten. Dazu speichern wir, wer teilt und wann, welche Spiele dazugehören und eine Kennung, die sich nicht erraten lässt und im Link steht. Wer den Link öffnet, angemeldet ist und die Host-Berechtigung hat, sieht Anzeigename und Profilbild des Hosts, der teilt, und die angebotenen Spiele mit den Angaben und Bildern, die auch die Mitglieder eines Events sehen, ohne Notizen und ohne Tags; archivierte Spiele zeigt der Link nicht. Wer keine Host-Berechtigung hat, sieht weder Spiele noch Anzeigename und Profilbild. Hat der Host, der teilt, keine Host-Berechtigung mehr, zeigt der Link nichts. Teile den Link daher nur mit Hosts, die die Spiele bekommen sollen. Wer den Link geöffnet oder sich Spiele daraus geholt hat, speichert Compies nicht; auch der Host, der teilt, erfährt es nicht. Solange er die Host-Berechtigung hat, kann er den Link jederzeit beenden; danach führt er ins Leere. Holt sich ein Host Spiele aus dem Link, legt Compies Kopien in seiner eigenen Bibliothek an, ohne Notizen und ohne Tags. Die Kopien gehören von da an ihm: Was einer von beiden später ändert, erreicht den anderen nicht, und die Kopien bleiben, auch wenn der Link endet oder der Host, der geteilt hat, sein Nutzerkonto löscht (Abschnitt 16).')

    expect(sectionText('16.')).toContain('Ein Link, mit dem ein Host Spiele teilt, bleibt gespeichert, bis der Host ihn beendet; von selbst läuft er nicht ab.')
  })

  it('name the compies-appearance cookie in section 9 and move the Stand (#405, spec #398)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const section = page.findAll('section').find(s => s.get('h2').text() === '9. Cookies und Speicher im Browser')

    expect(section).toBeDefined()
    const text = section!.text()
    const cookie = 'Cookie (compies-appearance): merkt sich auf diesem Gerät deine Darstellung, damit auch die Seiten ohne Anmeldung, etwa die Anmeldeseite, so aussehen, wie du es gewählt hast. Es enthält nur deine Wahl („dark“ oder „system“), keine Kennung und keine Angaben zu dir. Compies setzt es nur, wenn deine Darstellung Dunkel oder System ist: sobald du sie in deinem Profil so wählst und, auf einem anderen Gerät, sobald du dich dort anmeldest. Wählst du Hell, wird es entfernt. Es läuft nach einem Jahr ab. Für diese Einstellung, die du selbst gewählt hast, ist es technisch notwendig; eine Einwilligung ist dafür nicht nötig, deshalb fragen wir sie nicht ab.'
    expect(text).toContain(cookie)
    expect(text.indexOf('Sitzungs-Cookies (Better Auth)')).toBeGreaterThanOrEqual(0)
    expect(text.indexOf('Sitzungs-Cookies (Better Auth)')).toBeLessThan(text.indexOf(cookie))
    expect(text.indexOf(cookie)).toBeLessThan(text.indexOf('Lokaler Speicher (compies-sound)'))
    expect(section!.findAll('p')).toHaveLength(16)
    // The one place the date is pinned: the day of the last change, 21 December 2026 (0.36.2, §§ 14, 15 and 22 for Feedback, #1146; on 1 December 2026 0.34, §§ 4, 9, 14, 15 and 16 for Push, #1090; 0.33, §§ 6, 7, 16 and 18 for connecting and disconnecting a second service, #1083; on 29 November 2026 0.27, §§ 4, 5, 7, 11, 14 and 16 for the Game share and the Store link, #1046; on 28 November 2026 0.25, § 9 for the Volume's three entries, #1035; § 11 for the Countdown title, #1035; 0.24, §§ 6, 7, 11 and 16 for the Admin page, #942;0.23, § 9 for the splash's cookie, #674, and for the install hint's entry, #676; on 25 November 2026 0.22, §§ 11 and 16 for the removal of a Member, #899; 0.21, §§ 6, 16 and 18 for the account deletion, #920; §§ 5, 6 and 7 for the own Profilbild, #912; before that 0.19, § 9 for the cookie of Reduced motion, #680, and for the Round card's memory, #838; before that 0.18, §4, §10, §11, §16 and §21 for the Chat and the Emotes, #775).
    expect(page.get('main').text()).toContain('Stand: 21. Dezember 2026.')
  })

  it('name the three Volume entries in section 9 right after compies-sound, and the Countdown title in section 11 (#1035, spec #1029)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const sections = page.findAll('section')

    const cookies = sections.find(s => s.get('h2').text() === '9. Cookies und Speicher im Browser')!.findAll('p').map(p => p.text())
    const sound = cookies.findIndex(p => p.startsWith('Lokaler Speicher (compies-sound)'))
    expect(cookies[sound + 1]).toBe('Lokaler Speicher (compies-volume-general): merkt sich, wie laut Compies auf diesem Gerät alles spielt, als Zahl von 0 bis 100; der Wert geht nicht an den Server.')
    expect(cookies[sound + 2]).toBe('Lokaler Speicher (compies-volume-emotes): merkt sich, wie laut die Emotes auf diesem Gerät spielen, als Zahl von 0 bis 100; der Wert geht nicht an den Server.')
    expect(cookies[sound + 3]).toBe('Lokaler Speicher (compies-volume-clip): merkt sich, wie laut der Clip auf diesem Gerät spielt, als Zahl von 0 bis 100; der Wert geht nicht an den Server.')
    expect(cookies[sound + 4]).toMatch(/^Lokaler Speicher \(compies-reopen-closed\)/)

    const events = sections.find(s => s.get('h2').text() === '11. Events, Terminvorschläge und Stimmen')!
    expect(events.text()).toContain('Stellt der Host während einer Session einen Countdown, kann er ihm einen Titel geben; alle Mitglieder des Events sehen ihn, und er wird mit dem Countdown gelöscht, sobald die Session endet.')
  })

  it('name the compies-round-notes entry in section 9, right after compies.news.seen, word for word (#838, spec #856)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const section = page.findAll('section').find(s => s.get('h2').text() === '9. Cookies und Speicher im Browser')

    const paragraphs = section!.findAll('p').map(p => p.text())
    const entry = 'Lokaler Speicher (compies-round-notes): merkt sich auf diesem Gerät, ob du als Host die Notizen an einem Spiel auf- oder zugeklappt hast, damit sie beim nächsten Spiel wieder so erscheinen. Der Eintrag enthält nur diese Wahl, keine Kennung und keine Angaben zu dir, und bleibt, bis du die Browserdaten löschst.'
    const news = paragraphs.findIndex(p => p.startsWith('Lokaler Speicher (compies.news.seen)'))
    expect(news).toBeGreaterThan(0)
    expect(paragraphs[news + 1]).toBe(entry)
  })

  it('name the compies-pwa entry in section 9, right after compies-round-notes, word for word (#676, spec #927)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const section = page.findAll('section').find(s => s.get('h2').text() === '9. Cookies und Speicher im Browser')

    const paragraphs = section!.findAll('p').map(p => p.text())
    const entry = 'Lokaler Speicher (compies-pwa): merkt sich auf diesem Gerät, dass du den Hinweis zum Installieren der App mit „Später“ ausgeblendet hast, mit dem Tag, damit er nach 14 Tagen wiederkommt, oder dass du die Anleitung für iPhone und iPad abgeschlossen hast, damit er nicht wieder erscheint. Der Eintrag enthält nur diese Angabe, keine Kennung und keine Angaben zu dir, und bleibt, bis du die Browserdaten löschst.'
    const roundNotes = paragraphs.findIndex(p => p.startsWith('Lokaler Speicher (compies-round-notes)'))
    expect(roundNotes).toBeGreaterThan(0)
    expect(paragraphs[roundNotes + 1]).toBe(entry)
    expect(paragraphs[roundNotes + 2]).toMatch(/^Lokaler Speicher \(compies-push-ask\)/)
    expect(paragraphs[roundNotes + 3]).toMatch(/^Service Worker:/)
  })

  it('name Push in sections 4, 9, 14, 15 and 16 word for word: what a registration holds, the push services as recipients, what a message contains, the compies-push-ask entry and when a registration goes (#1090, spec #1085)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const paragraphsOf = (heading: string) => page.findAll('section').find(s => s.get('h2').text() === heading)!.findAll('p').map(p => p.text())

    const database = paragraphsOf('4. Datenbank (Neon)')
    expect(database).toHaveLength(2)
    expect(database[1]).toBe('Schaltest du Push-Nachrichten für ein Gerät ein, auf der Seite „Profil“ oder mit der Frage auf der Event-Seite, speichern wir dazu eine Registrierung: dein Nutzerkonto, die Adresse, unter der der Push-Dienst deines Browsers dieses Gerät erreicht, den öffentlichen Schlüssel des Geräts und ein Geheimnis, mit denen Nachrichten für es verschlüsselt werden, und den Zeitpunkt, zu dem die Registrierung entstand. Mehr über das Gerät speichern wir nicht. Was eine Push-Nachricht enthält und wer sie weiterreicht, steht in Abschnitt 14, wann die Registrierung gelöscht wird, in Abschnitt 16. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (die Push-Nachrichten, die du für ein Gerät einschaltest).')

    const storage = paragraphsOf('9. Cookies und Speicher im Browser')
    const pwa = storage.findIndex(p => p.startsWith('Lokaler Speicher (compies-pwa)'))
    expect(storage[pwa + 1]).toBe('Lokaler Speicher (compies-push-ask): merkt sich auf diesem Gerät, dass du die Frage der Event-Seite, ob Compies dir per Push Bescheid sagen soll, beantwortet hast: mit „Später“ (Wert „later“) oder mit „Ja, gern“ bzw. „App installieren“ (Wert „answered“). Danach erscheint die Frage nicht wieder. Der Eintrag enthält nur diese Angabe, keine Kennung und keine Angaben zu dir, und bleibt, bis du die Browserdaten löschst.')
    expect(storage[pwa + 2]).toBe('Service Worker: hält eine Offline-Seite und das App-Symbol auf deinem Gerät vor, damit sich Compies wie eine installierte App verhält; Inhalte deiner Events werden dort nicht zwischengespeichert. Er nimmt außerdem Push-Nachrichten (Abschnitt 14) entgegen und zeigt sie an, wenn du Push eingeschaltet hast. Die Erlaubnis dafür und die Anmeldung beim Push-Dienst verwaltet dein Browser.')

    const recipients = paragraphsOf('14. Empfänger')
    expect(recipients).toHaveLength(3)
    expect(recipients[1]).toBe('Schaltest du Push-Nachrichten ein, gehen sie über den Push-Dienst des Herstellers deines Browsers: Google (Chrome, Android), Apple (Safari, installierte App auf iPhone und iPad), Mozilla (Firefox) oder Microsoft (Edge). Dieser Dienst ist Empfänger der Nachricht: Er erfährt die Adresse deines Geräts und den Zeitpunkt, den Inhalt erhält er nur verschlüsselt, und nur dein Gerät kann ihn lesen. Eine Push-Nachricht nennt den Namen des Events, so wie der Host ihn eingegeben hat, die Adresse der Event-Seite, die sich beim Antippen öffnet, und eine technische Kennung der Session, mit der eine neuere Nachricht zur selben Session eine ältere ersetzt. Die Nachrichten zu einem festgelegten oder verschobenen Termin und die Erinnerung nennen außerdem den Tag und die Uhrzeit des Termins (Europe/Berlin). Den Namen eines Mitglieds oder des Hosts fügt Compies nie ein. Wir schicken sie, wenn der Host den Termin einer Session festlegt, verschiebt oder neu suchen lässt, wenn der Host eine Session startet und etwa eine Stunde vor ihrem Start. Die Person, die den Anlass auslöst, bekommt dazu keine Nachricht, die Erinnerung ausgenommen. Für Mitglieder, die der Host entfernt hat, und für gelöschte oder abgeschlossene Events gibt es keine. Wir signieren die Nachrichten mit einem eigenen Schlüsselpaar; die Kontaktadresse in der Signatur ist die aus Abschnitt 1.')

    expect(paragraphsOf('15. Übermittlung in Drittländer')[0]).toContain('ebenso Google (YouTube sowie der Push-Dienst), Apple, Mozilla und Microsoft (jeweils mit ihrem Push-Dienst, Abschnitt 14) sowie Resend und GitHub (für Feedback, Abschnitt 22). Soweit')
    expect(paragraphsOf('16. Speicherdauer')[0]).toContain('Anmeldesitzungen werden mit ihrem Ablauf bzw. beim Abmelden gelöscht. Die Registrierung eines Geräts für Push-Nachrichten (Abschnitt 4) wird gelöscht, wenn du Push dort auf der Seite „Profil“ ausschaltest, wenn du dich auf dem Gerät abmeldest, wenn du dein Nutzerkonto löschst (dann alle deine Registrierungen) und wenn der Push-Dienst meldet, dass die Registrierung nicht mehr gilt. Für ein Nutzerkonto bleiben höchstens zehn Geräte registriert: Registrierst du ein elftes, wird die älteste deiner Registrierungen gelöscht. Registriert ein anderes Nutzerkonto dasselbe Gerät, geht die Registrierung auf dieses über. Missbrauchszähler')
  })

  it('name Feedback in section 22, with Resend and GitHub as recipients in section 14 and in the third countries of section 15, and move the Stand (#1146, spec #1143)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const paragraphsOf = (heading: string) => page.findAll('section').find(s => s.get('h2').text() === heading)!.findAll('p').map(p => p.text())

    const feedback = paragraphsOf('22. Feedback')
    expect(feedback).toHaveLength(4)
    expect(feedback[0]).toBe('Über „Feedback“ in der Fußzeile kannst du dem Betreiber von Compies schreiben, angemeldet oder nicht: eine Nachricht, einen Fehler oder eine Idee. Dabei schickt Compies: die Art (Nachricht, Fehler oder Idee), deinen Text, bei einer Nachricht deine Antwortadresse, wenn du sie freiwillig einträgst, die Art der Seite, auf der du warst (etwa „/e/:slug“ für die Seite eines Events, nie ihre echte Adresse mit Einladungs-Token oder Event-Kennung), und die Version von Compies. Nie geschickt werden dein Name, dein Konto, die E-Mail-Adresse deiner Anmeldung, deine IP-Adresse und Angaben zu deinem Gerät oder Browser. Das Feld für die Antwortadresse füllt Compies nie von selbst aus, auch nicht aus deiner Anmeldung; bei einem Fehler oder einer Idee gibt es dieses Feld nicht.')
    expect(feedback[1]).toBe('Compies schickt das Feedback von seinem Server aus an den eigenen Feedback-Dienst des Betreibers, der wie Compies bei Vercel gehostet wird (Abschnitt 3); dein Browser verbindet sich nie selbst mit diesem Dienst. Von dort kommt es beim Betreiber als E-Mail über Resend (Resend, Inc., USA) an. Ein Fehler oder eine Idee kommt stattdessen als Issue bei GitHub (GitHub, Inc., USA) an, solange das Code-Repository von Compies privat ist; ist es öffentlich, kommt auch sie als E-Mail an. Zu Empfängern und Übermittlung in die USA siehe Abschnitt 14 und 15.')
    expect(feedback[2]).toBe('Bist du nicht angemeldet, begrenzt Compies das Senden von Feedback, indem es deine IP-Adresse höchstens eine Stunde lang im Arbeitsspeicher hält und zählt, wie oft von ihr Feedback kam. Compies speichert sie nie, protokolliert sie nie und gibt sie nicht an den Feedback-Dienst weiter; als Teil des Hostings sieht Vercel sie wie bei jedem Aufruf (Abschnitt 3). Bist du angemeldet, zählt Compies ebenso im Arbeitsspeicher, wie oft dein Konto Feedback gesendet hat, nicht nach deiner IP-Adresse. Ein Feedback, das nicht ankam, zählt nicht mit.')
    expect(feedback[3]).toBe('Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse, Rückmeldungen zu Compies zu erhalten und das Senden vor Missbrauch zu schützen), für die Antwortadresse, die du freiwillig angibst, Art. 6 Abs. 1 lit. a DSGVO (deine Einwilligung, die du jederzeit mit Wirkung für die Zukunft widerrufen kannst). Ein Feedback wird so lange aufbewahrt, wie es zu seiner Bearbeitung nötig ist. Eine Antwort bekommst du nur auf eine Nachricht mit Antwortadresse.')

    const recipients = paragraphsOf('14. Empfänger')
    expect(recipients).toHaveLength(3)
    expect(recipients[2]).toBe('Schickst du Feedback (Abschnitt 22), ist der Feedback-Dienst des Betreibers, der bei Vercel läuft (Abschnitt 3), Empfänger und über ihn Resend, Inc. (USA), die es als E-Mail zustellt, sowie, für einen Fehler oder eine Idee, solange das Code-Repository von Compies privat ist, die GitHub, Inc. (USA), bei der es als Issue angelegt wird. Eine Antwortadresse, die du bei einer Nachricht angibst, geht mit ihr an diese Empfänger.')

    expect(paragraphsOf('15. Übermittlung in Drittländer')[0]).toContain('sowie Resend und GitHub (für Feedback, Abschnitt 22). Soweit')
    expect(page.findAll('section h2').at(-1)!.text()).toBe('23. Änderungen und Stand')
  })

  it('name the compies-motion cookie in section 9, right after compies-appearance, word for word (#680, spec #856)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const section = page.findAll('section').find(s => s.get('h2').text() === '9. Cookies und Speicher im Browser')

    const paragraphs = section!.findAll('p').map(p => p.text())
    const entry = 'Cookie (compies-motion): merkt sich auf diesem Gerät, dass du „Weniger Bewegung“ eingeschaltet hast, damit Compies die ruhigen Animationen schon beim Laden zeigt, auch auf Seiten ohne Anmeldung. Es enthält nur den Wert „reduced“, keine Kennung und keine Angaben zu dir. Compies setzt es, sobald du den Schalter in deinem Profil einschaltest, und entfernt es, wenn du ihn ausschaltest. Es läuft nach einem Jahr ab. Für diese Einstellung, die du selbst gewählt hast, ist es technisch notwendig; eine Einwilligung ist dafür nicht nötig.'
    const appearance = paragraphs.findIndex(p => p.startsWith('Cookie (compies-appearance)'))
    expect(appearance).toBeGreaterThan(0)
    expect(paragraphs[appearance + 1]).toBe(entry)
  })

  it('name the compies-boot cookie in section 9, right after compies-motion, word for word (#674, spec #927)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const section = page.findAll('section').find(s => s.get('h2').text() === '9. Cookies und Speicher im Browser')

    const paragraphs = section!.findAll('p').map(p => p.text())
    const entry = 'Cookie (compies-boot): merkt sich auf diesem Gerät, dass die Startanimation der installierten App gelaufen ist, damit sie höchstens einmal in 24 Stunden erscheint. Es enthält nur den Wert „seen“, keine Kennung und keine Angaben zu dir. Compies setzt es, nachdem die Animation gelaufen ist, und es läuft nach 24 Stunden ab.'
    const motion = paragraphs.findIndex(p => p.startsWith('Cookie (compies-motion)'))
    expect(motion).toBeGreaterThan(0)
    expect(paragraphs[motion + 1]).toBe(entry)
  })

  it('keep the Datenschutzerklärung\'s sections in order: the unnumbered intro, then 1 to 23 (#405)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const [intro, ...numbered] = page.findAll('section h2').map(h => h.text())

    expect(intro).toBe('Worum es geht')
    expect(numbered).toHaveLength(23)
    numbered.forEach((heading, index) => expect(heading.startsWith(`${index + 1}. `)).toBe(true))
  })

  it('name the live connection to Cloudflare Workers, since the browser connects there itself (#156)', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const live = page.findAll('section').find(s => s.get('h2').text().includes('Live-Verbindung'))

    expect(live?.text()).toContain('Cloudflare Workers')
    expect(live?.text()).toContain('IP-Adresse')
    expect(live?.text()).toContain('EU-Jurisdiktion')
  })

  it('ship no placeholder text', async () => {
    for (const [Page, route] of [[ImpressumPage, '/impressum'], [DatenschutzPage, '/datenschutz']] as const) {
      const page = await mountSuspended(Page, { route })

      expect(page.get('main').text()).not.toContain('PLATZHALTER')
    }
  })

  it('split a section text into paragraphs at blank lines', async () => {
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })
    const controller = page.findAll('section').find(s => s.get('h2').text() === '1. Verantwortlicher')!

    expect(controller.findAll('p')).toHaveLength(2)
    expect(controller.get('p').element.textContent).toContain('Gilges\nAugust-Thyssen-Str. 16\n52249 Eschweiler')
  })

  it('puts Profil above Abmelden, then Impressum, Datenschutz, the version and Feedback in the avatar menu, not a version pill', async () => {
    signInAs(kitty)
    const menu = await mountSuspended(UserMenu)

    await menu.get('button[aria-haspopup="menu"]').trigger('click')

    const items = menu.findAll('[role="menuitem"]')
    expect(items.map(item => item.text())).toEqual(['Profil', 'Abmelden', 'Impressum', 'Datenschutz', expect.stringMatching(/^Version \d+\.\d+\.\d+/), 'Feedback'])
    expect(items[0]!.attributes('href')).toBe('/profil')
    expect(items.slice(2, 5).map(item => item.attributes('href'))).toEqual(['/impressum', '/datenschutz', '/neuigkeiten'])
    expect(items[5]!.element.tagName).toBe('BUTTON')
    expect(menu.get('[role="none"]').text()).toContain('Kitty')
    expect(menu.findAll('*').filter(el => /^v\d+\.\d+\.\d+$/.test(el.text().trim()))).toHaveLength(0)
  })

  // Feedback from the row below md (#1144, spec #1143 story 3): the dialog lives outside the menu, so closing the menu leaves it open.
  it('closes the menu on a click on Feedback and opens the Feedback dialog over the page', async () => {
    signInAs(kitty)
    registerEndpoint('/api/feedback', { method: 'GET', handler: () => ({ canSend: true }) })
    const menu = await mountSuspended(UserMenu, { attachTo: document.body })
    await mountSuspended(FeedbackDialog)
    await menu.get('button[aria-haspopup="menu"]').trigger('click')

    await menu.findAll('[role="menuitem"]').find(item => item.text() === 'Feedback')!.trigger('click')

    expect(menu.find('[role="menu"]').exists()).toBe(false)
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Feedback'))
    menu.unmount()
  })

  describe('the row „Darstellung“ in the avatar menu (#617)', () => {
    const TOAST = 'Das hat nicht geklappt, die Darstellung ist wieder wie vorher. Versuch’s nochmal.'
    const radios = (menu: VueWrapper) => menu.findAll('[role="menu"] [role="radio"]')
    const tickedRadio = (menu: VueWrapper) => radios(menu).filter(r => r.attributes('aria-checked') === 'true').map(r => r.text())

    beforeEach(() => {
      signInAs(kitty)
      useState('toasts').value = []
    })

    it('holds Hell, Dunkel and System with the current one ticked, in a wrapper hidden from md up', async () => {
      const menu = await mountSuspended(UserMenu)

      await menu.get('button[aria-haspopup="menu"]').trigger('click')

      const group = menu.findAll('[role="menu"] [role="radiogroup"][aria-label="Darstellung"]')
      expect(group).toHaveLength(1)
      expect(radios(menu).map(r => r.text())).toEqual(['Hell', 'Dunkel', 'System'])
      expect(tickedRadio(menu)).toEqual(['Hell'])
      expect(group[0]!.element.parentElement!.classList).toContain('md:hidden')
    })

    it('is absent when signed out', async () => {
      signInAs(null)

      const menu = await mountSuspended(UserMenu)

      expect(menu.find('[role="radiogroup"]').exists()).toBe(false)
      expect(menu.find('[role="menu"]').exists()).toBe(false)
    })

    it('applies a choice at once and keeps the menu open', async () => {
      const answered = vi.fn()
      registerEndpoint('/api/me/appearance', {
        method: 'POST',
        handler: async (event) => {
          const { appearance } = await readBody(event)
          answered(appearance)
          return { appearance }
        },
      })
      const menu = await mountSuspended(UserMenu, { attachTo: document.body })
      await menu.get('button[aria-haspopup="menu"]').trigger('click')

      await radios(menu)[1]!.trigger('click')

      expect(useAuthUser().value?.appearance).toBe('dark')
      expect(tickedRadio(menu)).toEqual(['Dunkel'])
      expect(menu.find('[role="menu"]').exists()).toBe(true)
      await vi.waitFor(() => expect(answered).toHaveBeenCalledWith('dark'))
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(shownToasts()).toEqual([])
      menu.unmount()
    })

    it('puts the tick back and shows the error toast when the save fails', async () => {
      registerEndpoint('/api/me/appearance', {
        method: 'POST',
        handler: () => {
          throw createError({ statusCode: 500 })
        },
      })
      const menu = await mountSuspended(UserMenu, { attachTo: document.body })
      await menu.get('button[aria-haspopup="menu"]').trigger('click')

      await radios(menu)[1]!.trigger('click')

      await vi.waitFor(() => expect(shownToasts()).toHaveLength(1))
      expect(shownToasts()[0]).toMatchObject({ tone: 'error', text: TOAST })
      expect(tickedRadio(menu)).toEqual(['Hell'])
      expect(menu.find('[role="menu"]').exists()).toBe(true)
      menu.unmount()
    })

    it('walks with ArrowDown from the row to Profil and back with ArrowUp, and ArrowDown there does not change the Appearance', async () => {
      const menu = await mountSuspended(UserMenu, { attachTo: document.body })
      await menu.get('button[aria-haspopup="menu"]').trigger('click')
      const profil = menu.findAll('[role="menuitem"]')[0]!
      expect(document.activeElement).toBe(profil.element)
      const selected = radios(menu)[0]!

      await profil.trigger('keydown', { key: 'ArrowUp' })
      expect(document.activeElement).toBe(selected.element)

      await selected.trigger('keydown', { key: 'ArrowDown' })
      expect(document.activeElement).toBe(profil.element)
      expect(useAuthUser().value?.appearance).toBe('light')
      menu.unmount()
    })
  })

  it('closes the menu on Esc and gives focus back to the avatar button', async () => {
    signInAs(kitty)
    const menu = await mountSuspended(UserMenu, { attachTo: document.body })
    const avatar = menu.get('button[aria-haspopup="menu"]')
    await avatar.trigger('click')

    await menu.get('[role="menu"]').trigger('keydown', { key: 'Escape' })

    expect(menu.find('[role="menu"]').exists()).toBe(false)
    expect(document.activeElement).toBe(avatar.element)
    menu.unmount()
  })

  it('moves focus from Profil to Abmelden, and from Abmelden on to Impressum, on ArrowDown', async () => {
    signInAs(kitty)
    const menu = await mountSuspended(UserMenu, { attachTo: document.body })
    await menu.get('button[aria-haspopup="menu"]').trigger('click')
    const profil = menu.findAll('[role="menuitem"]')[0]!
    expect(document.activeElement).toBe(profil.element)

    await profil.trigger('keydown', { key: 'ArrowDown' })
    const abmelden = menu.findAll('[role="menuitem"]').find(item => item.text() === 'Abmelden')!
    expect(document.activeElement).toBe(abmelden.element)

    await abmelden.trigger('keydown', { key: 'ArrowDown' })

    expect(document.activeElement).toBe(menu.findAll('[role="menuitem"]')[2]!.element)
    menu.unmount()
  })

  it('closes the menu on a click on Profil', async () => {
    signInAs(kitty)
    const menu = await mountSuspended(UserMenu, { attachTo: document.body })
    await menu.get('button[aria-haspopup="menu"]').trigger('click')

    await menu.findAll('[role="menuitem"]')[0]!.trigger('click')

    expect(menu.find('[role="menu"]').exists()).toBe(false)
    menu.unmount()
  })

  it('shows the reduced-motion hover on an overlay above the avatar, not on the covered button', async () => {
    signInAs(kitty)
    const menu = await mountSuspended(UserMenu)
    const button = menu.get('button[aria-haspopup="menu"]')

    // The avatar is opaque and covers the button, so the tint sits on a layer above it.
    expect(button.classes()).not.toContain('motion-reduce:hover:tint')
    const overlay = button.get('span.pointer-events-none')
    expect(overlay.classes()).toContain('motion-reduce:group-hover:tint')
    expect(overlay.classes()).toContain('reduced:group-hover:tint')
    expect(button.classes()).toContain('group')
  })

  it('goes back in history when the visitor came from inside the app', async () => {
    signInAs(null)
    const page = await mountSuspended(ImpressumPage, { route: '/impressum' })
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {})

    setHistoryBack('/neu')
    await backLink(page).trigger('click')

    expect(go).toHaveBeenCalledWith(-1)
  })

  it('links to sign-in on a direct visit when signed out', async () => {
    signInAs(null)
    for (const [Page, route] of [[ImpressumPage, '/impressum'], [DatenschutzPage, '/datenschutz']] as const) {
      setHistoryBack(null)
      const page = await mountSuspended(Page, { route })

      expect(backLink(page).attributes('href')).toBe('/anmelden')
    }
  })

  it('links to Home on a direct visit when signed in', async () => {
    signInAs(kitty)
    setHistoryBack(null)
    const page = await mountSuspended(DatenschutzPage, { route: '/datenschutz' })

    expect(backLink(page).attributes('href')).toBe('/')
  })

  afterEach(() => {
    setHistoryBack(null)
    vi.restoreAllMocks()
  })
})
