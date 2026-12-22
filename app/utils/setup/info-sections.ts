// What InfoSheet shows for each topic (#172, D6): the sections in order, each with the paragraphs under its heading.
// Copy: heading `setup.info.sections.<section>`, paragraph `setup.info.<topic>.<part>`. The table, not the existence of a
// translation, decides what shows; test/unit/info-sections.test.ts checks that every listed key is in de.json.

export const INFO_TOPICS = ['teams', 'ffa', 'bracket', 'league', 'admin', 'wheel', 'loserPick', 'pickBan', 'end'] as const
export type InfoTopic = (typeof INFO_TOPICS)[number]

export type InfoSection = 'how' | 'hideWheel' | 'loserAdv' | 'good' | 'warn'

export interface InfoSectionParts {
  section: InfoSection
  parts: string[]
}

const BASICS: InfoSectionParts[] = [
  { section: 'how', parts: ['how'] },
  { section: 'good', parts: ['good'] },
  { section: 'warn', parts: ['warn'] },
]

/** The paragraphs that speak of a team, with their free-for-all form (#1057, spec #1053 story 28): `setup.info.<topic>.<form>`. */
const FFA_PARTS: Partial<Record<InfoTopic, Record<string, string>>> = {
  wheel: { how: 'howFfa' },
}

/** What InfoSheet shows for a topic: the table's sections, and in a free-for-all Event each paragraph in its free-for-all form where it has one. */
export function infoSections(topic: InfoTopic, ffa: boolean): InfoSectionParts[] {
  const forms = ffa ? FFA_PARTS[topic] : undefined
  if (!forms) return INFO_SECTIONS[topic]
  return INFO_SECTIONS[topic].map(({ section, parts }) => ({ section, parts: parts.map(part => forms[part] ?? part) }))
}

/**
 * „So wird gespielt“ of Pick & Ban (#1071, decision 5 of #1066): five numbered lines, the second with its free-for-all form. The setup's disclosure and the
 * Event page's „So wird gespielt“ show the same lines (PickBanHowList), copy `setup.mode.pickBanHow.<line>`.
 */
export function pickBanHowLines(ffa: boolean): string[] {
  return ['1', ffa ? '2Ffa' : '2Teams', '3', '4', '5'].map(line => `setup.mode.pickBanHow.${line}`)
}

export const INFO_SECTIONS: Record<InfoTopic, InfoSectionParts[]> = {
  teams: BASICS,
  ffa: BASICS,
  // The Tournament bracket (#693) and the League (#694), in either Format: the words say „Partei“, so free-for-all reads them as they are.
  bracket: BASICS,
  league: BASICS,
  // Host-Wahl with and without Vetoes (#1049): „So läuft’s“ ends with the Veto number staying the Host's until the start, as the wheel's does.
  admin: [
    { section: 'how', parts: ['how', 'vetoHidden'] },
    { section: 'good', parts: ['good'] },
    { section: 'warn', parts: ['warn'] },
  ],
  // The hidden wheel option ends with what the Host sees (#145); Loser's Advantage, the other option of the wheel, follows it (#1063: the mode card went, its text moved here). „So läuft’s“ ends with the Veto number staying the Host's until the start (#453).
  wheel: [
    { section: 'how', parts: ['how', 'vetoHidden'] },
    { section: 'hideWheel', parts: ['hideWheel', 'hostSees'] },
    { section: 'loserAdv', parts: ['loserAdv', 'loserAdvLocked'] },
    { section: 'good', parts: ['good'] },
    { section: 'warn', parts: ['warn'] },
  ],
  // Loser's Pick (#1064, spec #1060 story 39): who picks, the wheel that decides when nobody or several trail, and the Vetoes as the wheel's. The words say
  // „liegt hinten“, never „letzter Platz“ (decision 17), and no Team, so free-for-all reads them as they are.
  loserPick: [
    { section: 'how', parts: ['how', 'vetoHidden'] },
    { section: 'good', parts: ['good'] },
    { section: 'warn', parts: ['warn'] },
  ],
  // Pick & Ban (#1071, spec #1066 story 6): the turns, the clock and when a turn can start; the words say „Partei“, so free-for-all reads them as they are.
  pickBan: BASICS,
  // How an Event ends and what happens at a Tie (#279, ADR 0014): the step „Spiele“ points here.
  end: [
    { section: 'how', parts: ['how'] },
    { section: 'warn', parts: ['warn'] },
  ],
}
